//! The two sides of a call, straight from Core Audio:
//!
//! - the others: a process tap (macOS 14.2+) on the call app's processes, so
//!   only its sound is heard (no screen recording); macOS asks once for
//!   "system audio recording" (NSAudioCaptureUsageDescription);
//! - you: the microphone, read directly (Popsicle already may use it).
//!
//! Each side hands mono samples at its device's rate to a callback, on
//! Core Audio's thread: copy and go.
//!
//! Also which processes are using the microphone, for noticing a call.

use std::ffi::c_void;

/// One audio-using process, as Core Audio sees it.
#[derive(Debug, Clone)]
pub struct AudioProcess {
    /// Core Audio's object for the process (what a tap takes).
    pub object: u32,
    pub pid: i32,
    pub bundle: String,
    /// Recording from a microphone right now.
    pub input: bool,
    /// Playing sound right now.
    pub output: bool,
}

/// Mono samples from one side, and their rate.
pub type OnSamples = Box<dyn FnMut(&[f32]) + Send>;

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use log::{debug, info};
    use objc2::msg_send;
    use objc2::rc::{Allocated, Retained};
    use objc2::runtime::{AnyClass, AnyObject, Bool};
    use objc2_foundation::{NSArray, NSNumber, NSString};

    type OSStatus = i32;
    type ObjectId = u32;
    type IoProcId = *mut c_void;

    const SYSTEM_OBJECT: ObjectId = 1;

    const fn fourcc(s: &[u8; 4]) -> u32 {
        (s[0] as u32) << 24 | (s[1] as u32) << 16 | (s[2] as u32) << 8 | s[3] as u32
    }

    const SCOPE_GLOBAL: u32 = fourcc(b"glob");
    const SCOPE_INPUT: u32 = fourcc(b"inpt");
    const PROCESS_LIST: u32 = fourcc(b"prs#");
    const PROCESS_PID: u32 = fourcc(b"ppid");
    const PROCESS_BUNDLE: u32 = fourcc(b"pbid");
    const PROCESS_INPUT: u32 = fourcc(b"piri");
    const PROCESS_OUTPUT: u32 = fourcc(b"piro");
    const PID_TO_PROCESS: u32 = fourcc(b"id2p");
    const DEFAULT_INPUT: u32 = fourcc(b"dIn ");
    const DEFAULT_OUTPUT: u32 = fourcc(b"dOut");
    const DEVICES: u32 = fourcc(b"dev#");
    const DEVICE_UID: u32 = fourcc(b"uid ");
    const OBJECT_NAME: u32 = fourcc(b"lnam");
    const STREAM_CONFIGURATION: u32 = fourcc(b"slay");
    const NOMINAL_RATE: u32 = fourcc(b"nsrt");
    const TAP_FORMAT: u32 = fourcc(b"tfmt");

    #[repr(C)]
    struct Address {
        selector: u32,
        scope: u32,
        element: u32,
    }

    #[repr(C)]
    struct AudioBuffer {
        channels: u32,
        bytes: u32,
        data: *mut c_void,
    }

    #[repr(C)]
    struct AudioBufferList {
        count: u32,
        buffers: [AudioBuffer; 1],
    }

    #[repr(C)]
    #[derive(Default)]
    struct StreamFormat {
        sample_rate: f64,
        format: u32,
        flags: u32,
        bytes_per_packet: u32,
        frames_per_packet: u32,
        bytes_per_frame: u32,
        channels: u32,
        bits: u32,
        reserved: u32,
    }

    type IoProc = unsafe extern "C" fn(
        ObjectId,
        *const c_void,
        *const AudioBufferList,
        *const c_void,
        *mut AudioBufferList,
        *const c_void,
        *mut c_void,
    ) -> OSStatus;

    #[link(name = "CoreAudio", kind = "framework")]
    extern "C" {
        fn AudioObjectGetPropertyDataSize(
            object: ObjectId,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: *mut u32,
        ) -> OSStatus;
        fn AudioObjectGetPropertyData(
            object: ObjectId,
            address: *const Address,
            qualifier_size: u32,
            qualifier: *const c_void,
            size: *mut u32,
            data: *mut c_void,
        ) -> OSStatus;
        fn AudioHardwareCreateProcessTap(
            description: *const c_void,
            tap: *mut ObjectId,
        ) -> OSStatus;
        fn AudioHardwareDestroyProcessTap(tap: ObjectId) -> OSStatus;
        fn AudioHardwareCreateAggregateDevice(
            description: *const c_void,
            device: *mut ObjectId,
        ) -> OSStatus;
        fn AudioHardwareDestroyAggregateDevice(device: ObjectId) -> OSStatus;
        fn AudioDeviceCreateIOProcID(
            device: ObjectId,
            proc_: IoProc,
            client: *mut c_void,
            id: *mut IoProcId,
        ) -> OSStatus;
        fn AudioDeviceDestroyIOProcID(device: ObjectId, id: IoProcId) -> OSStatus;
        fn AudioDeviceStart(device: ObjectId, id: IoProcId) -> OSStatus;
        fn AudioDeviceStop(device: ObjectId, id: IoProcId) -> OSStatus;
    }

    fn address(selector: u32, scope: u32) -> Address {
        Address {
            selector,
            scope,
            element: 0,
        }
    }

    /// A fixed-size property (a number, an id).
    fn get<T: Default>(
        object: ObjectId,
        selector: u32,
        scope: u32,
        qualifier: Option<&i32>,
    ) -> Option<T> {
        let addr = address(selector, scope);
        let mut value = T::default();
        let mut size = std::mem::size_of::<T>() as u32;
        let (q_size, q_ptr) = match qualifier {
            Some(q) => (
                std::mem::size_of::<i32>() as u32,
                q as *const i32 as *const c_void,
            ),
            None => (0, std::ptr::null()),
        };
        // SAFETY: `value` is a `T` of `size` bytes for Core Audio to fill.
        let status = unsafe {
            AudioObjectGetPropertyData(
                object,
                &addr,
                q_size,
                q_ptr,
                &mut size,
                &mut value as *mut T as *mut c_void,
            )
        };
        (status == 0).then_some(value)
    }

    /// A list of object ids.
    fn get_ids(object: ObjectId, selector: u32) -> Vec<ObjectId> {
        let addr = address(selector, SCOPE_GLOBAL);
        let mut size = 0u32;
        // SAFETY: asks only for the size.
        let status = unsafe {
            AudioObjectGetPropertyDataSize(object, &addr, 0, std::ptr::null(), &mut size)
        };
        if status != 0 || size == 0 {
            return Vec::new();
        }
        let mut ids = vec![0 as ObjectId; size as usize / std::mem::size_of::<ObjectId>()];
        // SAFETY: `ids` holds `size` bytes.
        let status = unsafe {
            AudioObjectGetPropertyData(
                object,
                &addr,
                0,
                std::ptr::null(),
                &mut size,
                ids.as_mut_ptr() as *mut c_void,
            )
        };
        if status != 0 {
            return Vec::new();
        }
        ids.truncate(size as usize / std::mem::size_of::<ObjectId>());
        ids
    }

    /// A string property (a CFString Core Audio hands over).
    fn get_string(object: ObjectId, selector: u32) -> Option<String> {
        let addr = address(selector, SCOPE_GLOBAL);
        let mut value: *mut NSString = std::ptr::null_mut();
        let mut size = std::mem::size_of::<*mut NSString>() as u32;
        // SAFETY: Core Audio writes a retained CFString pointer.
        let status = unsafe {
            AudioObjectGetPropertyData(
                object,
                &addr,
                0,
                std::ptr::null(),
                &mut size,
                &mut value as *mut *mut NSString as *mut c_void,
            )
        };
        if status != 0 || value.is_null() {
            return None;
        }
        // SAFETY: a +1 CFString, toll-free bridged to NSString; released on drop.
        let string = unsafe { Retained::from_raw(value) }?;
        Some(string.to_string())
    }

    pub fn audio_processes() -> Vec<AudioProcess> {
        get_ids(SYSTEM_OBJECT, PROCESS_LIST)
            .into_iter()
            .filter_map(|object| {
                Some(AudioProcess {
                    object,
                    pid: get::<i32>(object, PROCESS_PID, SCOPE_GLOBAL, None)?,
                    bundle: get_string(object, PROCESS_BUNDLE).unwrap_or_default(),
                    input: get::<u32>(object, PROCESS_INPUT, SCOPE_GLOBAL, None).unwrap_or(0) != 0,
                    output: get::<u32>(object, PROCESS_OUTPUT, SCOPE_GLOBAL, None).unwrap_or(0)
                        != 0,
                })
            })
            .collect()
    }

    fn own_process() -> Option<ObjectId> {
        let pid = std::process::id() as i32;
        get::<ObjectId>(SYSTEM_OBJECT, PID_TO_PROCESS, SCOPE_GLOBAL, Some(&pid)).filter(|&o| o != 0)
    }

    fn input_channels(device: ObjectId) -> u32 {
        let addr = address(STREAM_CONFIGURATION, SCOPE_INPUT);
        let mut size = 0u32;
        // SAFETY: asks only for the size.
        if unsafe { AudioObjectGetPropertyDataSize(device, &addr, 0, std::ptr::null(), &mut size) }
            != 0
            || size == 0
        {
            return 0;
        }
        // A buffer list, 8-byte aligned.
        let mut raw = vec![0u64; (size as usize).div_ceil(8)];
        // SAFETY: `raw` holds `size` bytes.
        if unsafe {
            AudioObjectGetPropertyData(
                device,
                &addr,
                0,
                std::ptr::null(),
                &mut size,
                raw.as_mut_ptr() as *mut c_void,
            )
        } != 0
        {
            return 0;
        }
        // SAFETY: Core Audio wrote an AudioBufferList.
        let list = unsafe { &*(raw.as_ptr() as *const AudioBufferList) };
        let buffers =
            // SAFETY: `count` buffers follow, within `raw`.
            unsafe { std::slice::from_raw_parts(list.buffers.as_ptr(), list.count as usize) };
        buffers.iter().map(|b| b.channels).sum()
    }

    /// The microphone: the one picked in Settings when it's there, else
    /// the Mac's default input.
    fn microphone(name: Option<&str>) -> Option<ObjectId> {
        if let Some(name) = name.filter(|n| !n.is_empty() && *n != "default") {
            let found = get_ids(SYSTEM_OBJECT, DEVICES).into_iter().find(|&d| {
                input_channels(d) > 0 && get_string(d, OBJECT_NAME).as_deref() == Some(name)
            });
            if found.is_some() {
                return found;
            }
            debug!("Popsicle call: microphone {name:?} not found, using the default");
        }
        get::<ObjectId>(SYSTEM_OBJECT, DEFAULT_INPUT, SCOPE_GLOBAL, None).filter(|&d| d != 0)
    }

    /// What the IOProc owns: the callback for the samples, and a buffer.
    struct Client {
        on_samples: OnSamples,
        mono: Vec<f32>,
    }

    /// Mixes every buffer's channels to mono and passes it on.
    unsafe extern "C" fn io_proc(
        _device: ObjectId,
        _now: *const c_void,
        input: *const AudioBufferList,
        _input_time: *const c_void,
        _output: *mut AudioBufferList,
        _output_time: *const c_void,
        client: *mut c_void,
    ) -> OSStatus {
        if input.is_null() || client.is_null() {
            return 0;
        }
        // SAFETY: `client` is the Box<Client> this IOProc was created with,
        // alive until it is destroyed; Core Audio calls it on one thread.
        let client = unsafe { &mut *(client as *mut Client) };
        // SAFETY: Core Audio passes a valid list of `count` buffers.
        let list = unsafe { &*input };
        let buffers =
            unsafe { std::slice::from_raw_parts(list.buffers.as_ptr(), list.count as usize) };
        let total_channels: u32 = buffers.iter().map(|b| b.channels.max(1)).sum();
        let Some(first) = buffers.first() else {
            return 0;
        };
        let frames = first.bytes as usize / 4 / first.channels.max(1) as usize;
        client.mono.clear();
        client.mono.resize(frames, 0.0);
        for buffer in buffers {
            if buffer.data.is_null() {
                continue;
            }
            let channels = buffer.channels.max(1) as usize;
            let len = (buffer.bytes as usize / 4).min(frames * channels);
            // SAFETY: Float32 samples, `bytes` long.
            let samples = unsafe { std::slice::from_raw_parts(buffer.data as *const f32, len) };
            for (frame, chunk) in client.mono.iter_mut().zip(samples.chunks_exact(channels)) {
                *frame += chunk.iter().sum::<f32>();
            }
        }
        let scale = 1.0 / total_channels.max(1) as f32;
        for v in client.mono.iter_mut() {
            *v *= scale;
        }
        (client.on_samples)(&client.mono);
        0
    }

    /// A running IOProc on a device, with what to undo when it stops.
    struct Running {
        device: ObjectId,
        proc_id: IoProcId,
        client: *mut Client,
        aggregate: bool,
        tap: Option<ObjectId>,
    }

    // SAFETY: the raw pointers are only used to stop and free, once.
    unsafe impl Send for Running {}

    impl Running {
        fn start(device: ObjectId, on_samples: OnSamples) -> Result<Self, String> {
            let client = Box::into_raw(Box::new(Client {
                on_samples,
                mono: Vec::with_capacity(4096),
            }));
            let mut proc_id: IoProcId = std::ptr::null_mut();
            // SAFETY: `client` lives until `stop` frees it after destroying the IOProc.
            let status = unsafe {
                AudioDeviceCreateIOProcID(device, io_proc, client as *mut c_void, &mut proc_id)
            };
            if status != 0 {
                // SAFETY: never handed to Core Audio.
                drop(unsafe { Box::from_raw(client) });
                return Err(format!("can't read device {device} (error {status})"));
            }
            // SAFETY: a valid device and IOProc.
            let status = unsafe { AudioDeviceStart(device, proc_id) };
            if status != 0 {
                // SAFETY: the IOProc was created above and never started.
                unsafe { AudioDeviceDestroyIOProcID(device, proc_id) };
                drop(unsafe { Box::from_raw(client) });
                return Err(format!("can't start device {device} (error {status})"));
            }
            Ok(Self {
                device,
                proc_id,
                client,
                aggregate: false,
                tap: None,
            })
        }

        fn stop(self) {
            // SAFETY: what `start` (and the tap setup) created, undone once.
            unsafe {
                AudioDeviceStop(self.device, self.proc_id);
                AudioDeviceDestroyIOProcID(self.device, self.proc_id);
                drop(Box::from_raw(self.client));
                if self.aggregate {
                    AudioHardwareDestroyAggregateDevice(self.device);
                }
                if let Some(tap) = self.tap {
                    AudioHardwareDestroyProcessTap(tap);
                }
            }
        }
    }

    /// The tap's description: the given processes mixed to stereo, or
    /// everything but Popsicle when none is given. Private: only Popsicle
    /// sees it; the app keeps playing as usual.
    fn tap_description(processes: &[ObjectId]) -> Option<Retained<AnyObject>> {
        let class = AnyClass::get(c"CATapDescription")?;
        let numbers: Vec<Retained<NSNumber>> = if processes.is_empty() {
            own_process().into_iter().map(NSNumber::new_u32).collect()
        } else {
            processes.iter().map(|&o| NSNumber::new_u32(o)).collect()
        };
        let list = NSArray::from_retained_slice(&numbers);
        // SAFETY: CATapDescription's documented initializers, with an NSArray
        // of NSNumbers; it's alloc'd here and initialized once.
        let description: Option<Retained<AnyObject>> = unsafe {
            let allocated: Allocated<AnyObject> = msg_send![class, alloc];
            if processes.is_empty() {
                msg_send![allocated, initStereoGlobalTapButExcludeProcesses: &*list]
            } else {
                msg_send![allocated, initStereoMixdownOfProcesses: &*list]
            }
        };
        let description = description?;
        // SAFETY: plain property setters on the description.
        unsafe {
            let _: () = msg_send![&*description, setPrivate: Bool::YES];
            let name = NSString::from_str("Popsicle call");
            let _: () = msg_send![&*description, setName: &*name];
        }
        Some(description)
    }

    fn uuid_string(description: &AnyObject) -> Option<String> {
        // SAFETY: `UUID` is an NSUUID property; `UUIDString` an NSString.
        unsafe {
            let uuid: Option<Retained<AnyObject>> = msg_send![description, UUID];
            let string: Option<Retained<NSString>> = msg_send![&*uuid?, UUIDString];
            string.map(|s| s.to_string())
        }
    }

    /// The aggregate device that reads the tap, clocked by the output device.
    fn aggregate_with_tap(tap_uid: &str) -> Result<ObjectId, String> {
        let output = get::<ObjectId>(SYSTEM_OBJECT, DEFAULT_OUTPUT, SCOPE_GLOBAL, None)
            .filter(|&d| d != 0)
            .ok_or("no output device")?;
        let output_uid = get_string(output, DEVICE_UID).ok_or("no output device uid")?;
        let own_uid = format!("popsicle-call-{}", std::process::id());
        // SAFETY: building an NSDictionary of plist values for Core Audio,
        // with Foundation's own classes.
        let description: Retained<AnyObject> = unsafe {
            let dict_class =
                AnyClass::get(c"NSMutableDictionary").ok_or("no NSMutableDictionary")?;
            let dict: Retained<AnyObject> = msg_send![dict_class, new];
            let set = |key: &str, value: &AnyObject| {
                let key = NSString::from_str(key);
                let _: () = msg_send![&*dict, setObject: value, forKey: &*key];
            };
            set("name", &NSString::from_str("Popsicle call"));
            set("uid", &NSString::from_str(&own_uid));
            set("master", &NSString::from_str(&output_uid));
            set("private", &NSNumber::new_bool(true));
            set("stacked", &NSNumber::new_bool(false));
            set("tapautostart", &NSNumber::new_bool(true));

            let sub_class = dict_class;
            let sub: Retained<AnyObject> = msg_send![sub_class, new];
            let uid_key = NSString::from_str("uid");
            let output_uid_value = NSString::from_str(&output_uid);
            let _: () = msg_send![&*sub, setObject: &*output_uid_value, forKey: &*uid_key];
            let subs = NSArray::from_retained_slice(&[sub]);
            set("subdevices", &subs);

            let tap: Retained<AnyObject> = msg_send![dict_class, new];
            let tap_uid_value = NSString::from_str(tap_uid);
            let drift_key = NSString::from_str("drift");
            let _: () = msg_send![&*tap, setObject: &*tap_uid_value, forKey: &*uid_key];
            let _: () =
                msg_send![&*tap, setObject: &*NSNumber::new_bool(true), forKey: &*drift_key];
            let taps = NSArray::from_retained_slice(&[tap]);
            set("taps", &taps);
            dict
        };
        let mut device: ObjectId = 0;
        // SAFETY: an NSDictionary is a CFDictionary (toll-free bridged).
        let status = unsafe {
            AudioHardwareCreateAggregateDevice(
                Retained::as_ptr(&description) as *const c_void,
                &mut device,
            )
        };
        if status != 0 || device == 0 {
            return Err(format!(
                "can't make the device that reads the call (error {status})"
            ));
        }
        Ok(device)
    }

    /// Hears the processes given (the call app), or everything but Popsicle.
    pub struct OthersCapture {
        running: Running,
        pub rate: f64,
    }

    impl OthersCapture {
        pub fn start(processes: &[ObjectId], on_samples: OnSamples) -> Result<Self, String> {
            let description =
                tap_description(processes).ok_or("Core Audio taps need macOS 14.2")?;
            let tap_uid = uuid_string(&description).ok_or("the tap has no id")?;
            let mut tap: ObjectId = 0;
            // SAFETY: a CATapDescription, as the function takes.
            let status = unsafe {
                AudioHardwareCreateProcessTap(
                    Retained::as_ptr(&description) as *const c_void,
                    &mut tap,
                )
            };
            if status != 0 || tap == 0 {
                return Err(format!("can't listen to the call app (error {status})"));
            }
            let format: StreamFormat = get(tap, TAP_FORMAT, SCOPE_GLOBAL, None).unwrap_or_default();
            let device = match aggregate_with_tap(&tap_uid) {
                Ok(device) => device,
                Err(e) => {
                    // SAFETY: the tap made just above.
                    unsafe { AudioHardwareDestroyProcessTap(tap) };
                    return Err(e);
                }
            };
            let rate = if format.sample_rate > 0.0 {
                format.sample_rate
            } else {
                get::<f64>(device, NOMINAL_RATE, SCOPE_GLOBAL, None).unwrap_or(48_000.0)
            };
            let mut running = match Running::start(device, on_samples) {
                Ok(r) => r,
                Err(e) => {
                    // SAFETY: made above, not started.
                    unsafe {
                        AudioHardwareDestroyAggregateDevice(device);
                        AudioHardwareDestroyProcessTap(tap);
                    }
                    return Err(e);
                }
            };
            running.aggregate = true;
            running.tap = Some(tap);
            info!(
                "Popsicle call: listening to {} at {rate} Hz",
                if processes.is_empty() {
                    "all apps".to_string()
                } else {
                    format!("{} process(es)", processes.len())
                }
            );
            Ok(Self { running, rate })
        }

        pub fn stop(self) {
            self.running.stop();
        }
    }

    /// Hears the microphone.
    pub struct MicCapture {
        running: Running,
        pub rate: f64,
    }

    impl MicCapture {
        pub fn start(name: Option<&str>, on_samples: OnSamples) -> Result<Self, String> {
            let device = microphone(name).ok_or("no microphone")?;
            let rate = get::<f64>(device, NOMINAL_RATE, SCOPE_GLOBAL, None).unwrap_or(48_000.0);
            let running = Running::start(device, on_samples)?;
            info!("Popsicle call: microphone {device} at {rate} Hz");
            Ok(Self { running, rate })
        }

        pub fn stop(self) {
            self.running.stop();
        }
    }
}

#[cfg(target_os = "macos")]
pub use mac::{audio_processes, MicCapture, OthersCapture};

#[cfg(not(target_os = "macos"))]
pub fn audio_processes() -> Vec<AudioProcess> {
    Vec::new()
}

#[cfg(not(target_os = "macos"))]
pub struct OthersCapture {
    pub rate: f64,
}

#[cfg(not(target_os = "macos"))]
impl OthersCapture {
    pub fn start(_processes: &[u32], _on: OnSamples) -> Result<Self, String> {
        Err("calls are recorded on macOS only".into())
    }
    pub fn stop(self) {}
}

#[cfg(not(target_os = "macos"))]
pub struct MicCapture {
    pub rate: f64,
}

#[cfg(not(target_os = "macos"))]
impl MicCapture {
    pub fn start(_name: Option<&str>, _on: OnSamples) -> Result<Self, String> {
        Err("calls are recorded on macOS only".into())
    }
    pub fn stop(self) {}
}
