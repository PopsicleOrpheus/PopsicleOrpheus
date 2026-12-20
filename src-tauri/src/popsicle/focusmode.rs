//! Focus mode, off unless the user turns it on (Settings → Bar): the bar
//! steps aside to its tab while the app in front is full screen (a
//! presentation, a film) or is a video-call app, and comes back after.
//! Popsicle on the screen (buddy.rs), out instead of the bar, steps aside
//! the same way: hidden until it's over. Never
//! while dictating, and if the user brings the bar back by hand it stays
//! until that app is gone. Will matter more once Popsicle records video.
//!
//! What's in front is read with NSWorkspace and the Accessibility API (the
//! focused window's AXFullScreen, or a window as big as the screen), which
//! Popsicle already has for pasting: no new permission.

use std::sync::Arc;
use std::time::{Duration, Instant};

use log::info;
use tauri::{AppHandle, Manager};
use tauri_plugin_store::StoreExt;

use crate::managers::audio::AudioRecordingManager;

/// `bool` in popsicle.json, set from Settings → Bar.
const KEY: &str = "focusMode";
const CHECK_EVERY: Duration = Duration::from_millis(900);
/// After asking the bar to step aside, how long it may take to get there:
/// with the Freezer open it closes first (up to 2.2 s), then slides. Seen
/// still out before that, it isn't "brought back by hand".
const HIDE_GRACE: Duration = Duration::from_secs(4);

/// Apps that are, when in front, a video call.
const CALL_APPS: &[&str] = &[
    "us.zoom.xos",
    "com.microsoft.teams",
    "com.microsoft.teams2",
    "com.apple.FaceTime",
    "com.cisco.webexmeetingsapp",
    "Cisco-Systems.Spark",
    "com.webex.meetingmanager",
];

fn enabled(app: &AppHandle) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY))
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

fn recording(app: &AppHandle) -> bool {
    app.try_state::<Arc<AudioRecordingManager>>()
        .is_some_and(|audio| audio.is_recording())
}

/// Starts watching what's in front (a thread that wakes up once a second).
pub fn start(app: &AppHandle) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-focus-mode".into())
        .spawn(move || {
            // We hid the bar, and will bring it back.
            let mut hidden = false;
            // The user brought it back by hand: leave it until that app goes.
            let mut overridden = false;
            // Popsicle on the screen (buddy.rs) stepped aside instead.
            let mut buddy_aside = false;
            // When we last asked the bar to step aside.
            let mut asked_at: Option<Instant> = None;
            loop {
                std::thread::sleep(CHECK_EVERY);
                let wanted = enabled(&app) && !recording(&app) && mac::should_step_aside();
                if !wanted {
                    overridden = false;
                    buddy_aside = false;
                    super::buddy::set_away(&app, false);
                    if hidden {
                        hidden = false;
                        if super::is_collapsed() {
                            info!("Popsicle focus mode: bar back");
                            super::set_collapsed(&app, false);
                        }
                    }
                    continue;
                }
                // Popsicle out instead of the bar: it steps aside the same
                // way (unless brought out by hand during the call).
                if super::buddy::is_shown() {
                    buddy_aside = !overridden;
                    super::buddy::set_away(&app, buddy_aside);
                    continue;
                }
                // It was aside and the bar is back: brought back by hand.
                if buddy_aside {
                    buddy_aside = false;
                    overridden = true;
                }
                if hidden && !super::is_collapsed() {
                    // Still on its way (the Freezer closing first): not
                    // brought back. It was, and after the call the bar
                    // stayed in its tab.
                    if asked_at.is_some_and(|at| at.elapsed() < HIDE_GRACE) {
                        continue;
                    }
                    // Brought back while the call or presentation goes on.
                    hidden = false;
                    overridden = true;
                }
                if !hidden && !overridden && !super::is_collapsed() {
                    // Settings hold the bar out: it waits for them to close
                    // (it used to count as brought back by hand, and gave
                    // up for the rest of the call).
                    if super::settings_window::holds_bar() {
                        continue;
                    }
                    info!("Popsicle focus mode: bar steps aside");
                    hidden = true;
                    asked_at = Some(Instant::now());
                    super::set_collapsed(&app, true);
                }
            }
        });
    if let Err(e) = spawned {
        log::error!("Popsicle focus mode: failed to start: {e}");
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use std::ffi::{c_void, CStr};

    use objc2_app_kit::NSWorkspace;

    use super::CALL_APPS;

    type CFTypeRef = *const c_void;
    type AXUIElementRef = *const c_void;

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct CGSize {
        width: f64,
        height: f64,
    }

    #[repr(C)]
    #[derive(Default, Clone, Copy)]
    struct CGRect {
        x: f64,
        y: f64,
        width: f64,
        height: f64,
    }

    const AX_VALUE_CGSIZE: u32 = 2;

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateApplication(pid: i32) -> AXUIElementRef;
        fn AXUIElementCopyAttributeValue(
            element: AXUIElementRef,
            attribute: CFTypeRef,
            value: *mut CFTypeRef,
        ) -> i32;
        fn AXValueGetValue(value: CFTypeRef, kind: u32, out: *mut c_void) -> u8;
        fn CGMainDisplayID() -> u32;
        fn CGDisplayBounds(display: u32) -> CGRect;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFBooleanTrue: CFTypeRef;
        fn CFRelease(cf: CFTypeRef);
        fn CFStringCreateWithCString(
            alloc: *const c_void,
            text: *const std::ffi::c_char,
            encoding: u32,
        ) -> CFTypeRef;
    }

    /// Owned Core Foundation object, released on drop.
    struct Cf(CFTypeRef);

    impl Drop for Cf {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: we own this reference (Create/Copy rule).
                unsafe { CFRelease(self.0) };
            }
        }
    }

    fn cf_string(text: &CStr) -> Cf {
        // SAFETY: a valid NUL-terminated UTF-8 string.
        Cf(unsafe { CFStringCreateWithCString(std::ptr::null(), text.as_ptr(), 0x0800_0100) })
    }

    fn attribute(element: CFTypeRef, name: &CStr) -> Option<Cf> {
        let key = cf_string(name);
        let mut value: CFTypeRef = std::ptr::null();
        // SAFETY: element is a live AXUIElement, key a CFString; on success
        // we own `value`.
        let err = unsafe { AXUIElementCopyAttributeValue(element, key.0, &mut value) };
        (err == 0 && !value.is_null()).then_some(Cf(value))
    }

    /// The app in front: its pid and bundle id (not when it's Popsicle).
    fn frontmost() -> Option<(i32, String)> {
        let app = NSWorkspace::sharedWorkspace().frontmostApplication()?;
        let pid = app.processIdentifier();
        if pid as u32 == std::process::id() {
            return None;
        }
        let bundle = app
            .bundleIdentifier()
            .map(|b| b.to_string())
            .unwrap_or_default();
        Some((pid, bundle))
    }

    pub(super) fn should_step_aside() -> bool {
        let Some((pid, bundle)) = frontmost() else {
            return false;
        };
        if CALL_APPS.contains(&bundle.as_str()) {
            return true;
        }
        full_screen(pid)
    }

    /// Whether the app in front is full screen; None when it's Popsicle.
    pub(super) fn front_full_screen() -> Option<bool> {
        let (pid, _) = frontmost()?;
        Some(full_screen(pid))
    }

    /// The app's focused window is in macOS full screen, or covers the
    /// whole screen (a presentation).
    fn full_screen(pid: i32) -> bool {
        // SAFETY: creating an AX element for a pid is always allowed; it is
        // released by Cf.
        let app = Cf(unsafe { AXUIElementCreateApplication(pid) });
        let Some(window) = attribute(app.0, c"AXFocusedWindow") else {
            return false;
        };
        if let Some(full) = attribute(window.0, c"AXFullScreen") {
            // SAFETY: reading a CF constant.
            if full.0 == unsafe { kCFBooleanTrue } {
                return true;
            }
        }
        // A presentation that covers the screen without macOS full screen.
        let Some(size) = attribute(window.0, c"AXSize") else {
            return false;
        };
        let mut s = CGSize::default();
        // SAFETY: `size` is an AXValue; we ask for the CGSize it holds.
        let ok = unsafe {
            AXValueGetValue(
                size.0,
                AX_VALUE_CGSIZE,
                &mut s as *mut CGSize as *mut c_void,
            )
        };
        if ok == 0 {
            return false;
        }
        // SAFETY: plain CoreGraphics queries.
        let screen = unsafe { CGDisplayBounds(CGMainDisplayID()) };
        s.width >= screen.width - 1.0 && s.height >= screen.height - 1.0
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    pub(super) fn should_step_aside() -> bool {
        false
    }
    pub(super) fn front_full_screen() -> Option<bool> {
        Some(false)
    }
}

/// The last answer about the app in front, kept for when Popsicle itself
/// is in front (its menu bar panel, the notepad).
static FRONT_FULL_SCREEN: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether you're on a full-screen app (its own Space) right now. Settings
/// opened there stay there (settings_window.rs, lib.rs `show_main_window`).
pub fn front_is_full_screen() -> bool {
    use std::sync::atomic::Ordering;
    // The Space first: it needs no permission (the Accessibility asked for
    // at launch may be missing, and then the app in front can't be read:
    // Popsicle became a Dock app and macOS left for a desktop) and holds
    // with Popsicle itself in front (just launched).
    #[cfg(target_os = "macos")]
    if super::space::active_is_full_screen() == Some(true) {
        FRONT_FULL_SCREEN.store(true, Ordering::Relaxed);
        return true;
    }
    match mac::front_full_screen() {
        Some(full) => {
            FRONT_FULL_SCREEN.store(full, Ordering::Relaxed);
            full
        }
        None => FRONT_FULL_SCREEN.load(Ordering::Relaxed),
    }
}
