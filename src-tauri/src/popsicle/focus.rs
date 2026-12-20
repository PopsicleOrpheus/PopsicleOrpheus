//! Paste where the user was when the recording started.
//!
//! Handy pastes into whatever has focus when the recording *ends*. If the
//! user started in a text field and focus has since moved somewhere that is
//! not a text field (another window, the desktop, a page), the text was lost
//! or landed in the wrong place. So: remember the focused element at the
//! start; before pasting, if focus is no longer on a text field, bring the
//! starting app forward and refocus that field. If the user has clicked into
//! another text field on purpose, paste there as before.
//!
//! Also tells whether anything takes text right now, for the bar's "not
//! pasted" notice.
//!
//! Uses the Accessibility API, which Popsicle already needs for pasting.

/// Whether what has the keyboard takes text.
#[derive(Clone, Copy, Debug, PartialEq, Eq)]
pub enum Field {
    /// A text field, a text area, an editor.
    Text,
    /// Something that takes no text: the desktop, a button, a page.
    NotText,
    /// No answer: the app doesn't say what has focus (or Popsicle isn't
    /// allowed to ask). Then nobody is told the text went nowhere.
    Unknown,
}

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::{c_void, CStr};
    use std::ptr::null;
    use std::sync::Mutex;
    use std::time::Duration;

    use log::{debug, info};
    use objc2_app_kit::NSWorkspace;

    use super::Field;

    type CFTypeRef = *const c_void;
    type CFStringRef = *const c_void;
    type AXUIElementRef = *const c_void;
    type AXError = i32;

    const AX_SUCCESS: AXError = 0;
    const UTF8: u32 = 0x0800_0100; // kCFStringEncodingUTF8

    #[link(name = "ApplicationServices", kind = "framework")]
    extern "C" {
        fn AXUIElementCreateSystemWide() -> AXUIElementRef;
        fn AXUIElementCreateApplication(pid: i32) -> AXUIElementRef;
        fn AXUIElementCopyAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: *mut CFTypeRef,
        ) -> AXError;
        fn AXUIElementSetAttributeValue(
            element: AXUIElementRef,
            attribute: CFStringRef,
            value: CFTypeRef,
        ) -> AXError;
        fn AXUIElementIsAttributeSettable(
            element: AXUIElementRef,
            attribute: CFStringRef,
            settable: *mut u8,
        ) -> AXError;
        fn AXUIElementGetPid(element: AXUIElementRef, pid: *mut i32) -> AXError;
        fn AXIsProcessTrusted() -> u8;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        static kCFBooleanTrue: CFTypeRef;
        fn CFRelease(cf: CFTypeRef);
        fn CFEqual(a: CFTypeRef, b: CFTypeRef) -> u8;
        fn CFGetTypeID(cf: CFTypeRef) -> usize;
        fn CFStringGetTypeID() -> usize;
        fn CFStringCreateWithCString(
            alloc: *const c_void,
            text: *const std::ffi::c_char,
            encoding: u32,
        ) -> CFStringRef;
        fn CFStringGetCString(
            string: CFStringRef,
            buffer: *mut std::ffi::c_char,
            size: isize,
            encoding: u32,
        ) -> u8;
    }

    /// An owned Core Foundation object (AX elements included), released on drop.
    struct Cf(CFTypeRef);

    // SAFETY: CF objects and AXUIElements may be retained, released and
    // queried from any thread.
    unsafe impl Send for Cf {}

    impl Drop for Cf {
        fn drop(&mut self) {
            if !self.0.is_null() {
                // SAFETY: we own one reference to a live CF object.
                unsafe { CFRelease(self.0) }
            }
        }
    }

    fn cf_string(text: &CStr) -> Cf {
        // SAFETY: `text` is a valid NUL-terminated UTF-8 string.
        Cf(unsafe { CFStringCreateWithCString(null(), text.as_ptr(), UTF8) })
    }

    fn attribute(element: AXUIElementRef, name: &CStr) -> Option<Cf> {
        let key = cf_string(name);
        let mut value: CFTypeRef = null();
        // SAFETY: valid element and key; on success we own `value`.
        let err = unsafe { AXUIElementCopyAttributeValue(element, key.0, &mut value) };
        (err == AX_SUCCESS && !value.is_null()).then(|| Cf(value))
    }

    fn as_string(value: &Cf) -> Option<String> {
        // SAFETY: type check before treating it as a CFString.
        if unsafe { CFGetTypeID(value.0) != CFStringGetTypeID() } {
            return None;
        }
        let mut buffer = [0 as std::ffi::c_char; 128];
        // SAFETY: buffer and size match.
        let ok = unsafe {
            CFStringGetCString(value.0, buffer.as_mut_ptr(), buffer.len() as isize, UTF8)
        };
        // SAFETY: CFStringGetCString NUL-terminates on success.
        (ok != 0).then(|| {
            unsafe { CStr::from_ptr(buffer.as_ptr()) }
                .to_string_lossy()
                .into()
        })
    }

    fn set_true(element: AXUIElementRef, name: &CStr) -> bool {
        let key = cf_string(name);
        // SAFETY: valid element, key and the shared kCFBooleanTrue.
        unsafe { AXUIElementSetAttributeValue(element, key.0, kCFBooleanTrue) == AX_SUCCESS }
    }

    /// Text fields by role, or anything whose value can be edited (covers
    /// most web and Electron editors that report a generic role).
    fn is_text_input(element: AXUIElementRef) -> bool {
        let role = attribute(element, c"AXRole").and_then(|r| as_string(&r));
        if matches!(
            role.as_deref(),
            Some("AXTextField" | "AXTextArea" | "AXComboBox" | "AXSearchField")
        ) {
            return true;
        }
        // An editable value, or a caret that can be moved (web editors).
        [c"AXValue", c"AXSelectedTextRange"].iter().any(|name| {
            let key = cf_string(name);
            let mut settable = 0u8;
            // SAFETY: valid element, key and out-pointer.
            let err = unsafe { AXUIElementIsAttributeSettable(element, key.0, &mut settable) };
            err == AX_SUCCESS && settable != 0
        })
    }

    struct Focus {
        pid: i32,
        element: Cf,
        text_input: bool,
    }

    /// Asks the app in front what has its focus. Chromium and Electron
    /// apps (Chrome, Claude, Slack, VS Code…) don't answer the system-wide
    /// question until they're asked to build their accessibility tree; once
    /// asked, they answer from then on. `patient` waits a moment for that.
    fn focus_of_frontmost(patient: bool) -> Option<Cf> {
        let pid = NSWorkspace::sharedWorkspace()
            .frontmostApplication()?
            .processIdentifier();
        // SAFETY: creates an owned application element for a pid.
        let app = Cf(unsafe { AXUIElementCreateApplication(pid) });
        if let Some(element) = attribute(app.0, c"AXFocusedUIElement") {
            return Some(element);
        }
        // Asked once per app (process): turned on, it stays on until the app
        // quits and makes it heavier, and asking again at every dictation
        // changed nothing (C, 1 Dec). An app that still doesn't answer is
        // left alone; the paste goes ahead without knowing.
        static ASKED: std::sync::Mutex<Vec<i32>> = std::sync::Mutex::new(Vec::new());
        let first = ASKED.lock().is_ok_and(|mut asked| {
            if asked.contains(&pid) {
                return false;
            }
            // Old pids aren't reused soon; a short list is plenty.
            if asked.len() >= 64 {
                asked.remove(0);
            }
            asked.push(pid);
            true
        });
        if !first || !set_true(app.0, c"AXManualAccessibility") {
            return None;
        }
        debug!("Popsicle focus: asked pid {pid} to turn its accessibility on");
        for _ in 0..if patient { 4 } else { 1 } {
            if let Some(element) = attribute(app.0, c"AXFocusedUIElement") {
                return Some(element);
            }
            if patient {
                std::thread::sleep(Duration::from_millis(40));
            }
        }
        None
    }

    fn current_focus(patient: bool) -> Option<Focus> {
        // SAFETY: creates an owned system-wide element.
        let system = Cf(unsafe { AXUIElementCreateSystemWide() });
        let element =
            attribute(system.0, c"AXFocusedUIElement").or_else(|| focus_of_frontmost(patient))?;
        let mut pid = 0;
        // SAFETY: valid element and out-pointer.
        unsafe { AXUIElementGetPid(element.0, &mut pid) };
        let text_input = is_text_input(element.0);
        Some(Focus {
            pid,
            element,
            text_input,
        })
    }

    /// Whether what has the keyboard right now takes text. May wait up to
    /// ~150 ms for an app to answer: not on the main thread.
    pub fn field() -> Field {
        let field = match current_focus(true) {
            Some(focus) if focus.text_input => Field::Text,
            Some(_) => Field::NotText,
            None => Field::Unknown,
        };
        if field == Field::Unknown {
            // SAFETY: a plain query.
            let trusted = unsafe { AXIsProcessTrusted() } != 0;
            debug!("Popsicle focus: no answer about the focus (accessibility allowed: {trusted})");
        }
        field
    }

    /// A text field the user was in, to check later that they still are.
    pub struct Spot(Focus);

    /// The text field that has the keyboard now, if it's one. May wait up
    /// to ~150 ms for an app to answer: not on the main thread.
    pub fn spot() -> Option<Spot> {
        current_focus(true)
            .filter(|focus| focus.text_input)
            .map(Spot)
    }

    /// Whether that same field still has the keyboard (same app, same
    /// element). Same wait as `spot`.
    pub fn still_at(spot: &Spot) -> bool {
        let Some(now) = current_focus(true) else {
            return false;
        };
        // SAFETY: both are live AX elements.
        now.pid == spot.0.pid && unsafe { CFEqual(now.element.0, spot.0.element.0) } != 0
    }

    static TARGET: Mutex<Option<Focus>> = Mutex::new(None);

    pub fn remember_target() {
        // Not patient: the recording is starting. Asking still wakes an
        // Electron app up, so it answers by the time the text is pasted.
        let focus = current_focus(false);
        debug!(
            "Popsicle focus: recording started in pid {:?}, text field: {:?}",
            focus.as_ref().map(|f| f.pid),
            focus.as_ref().map(|f| f.text_input)
        );
        if let Ok(mut target) = TARGET.lock() {
            *target = focus;
        }
    }

    pub fn restore_before_paste() {
        let Some(target) = TARGET.lock().ok().and_then(|mut t| t.take()) else {
            return;
        };
        if !target.text_input {
            return;
        }
        if let Some(now) = current_focus(true) {
            // Same field, or the user picked another text field on purpose.
            // SAFETY: both are live AX elements.
            let same =
                now.pid == target.pid && unsafe { CFEqual(now.element.0, target.element.0) } != 0;
            if same || now.text_input {
                return;
            }
        }

        // SAFETY: creates an owned application element for a pid.
        let app = Cf(unsafe { AXUIElementCreateApplication(target.pid) });
        let raised = set_true(app.0, c"AXFrontmost");
        let focused = set_true(target.element.0, c"AXFocused");
        info!(
            "Popsicle focus: focus had moved off a text field; back to pid {} (raised: {raised}, focused: {focused})",
            target.pid
        );
        // Let the app come forward before the paste keystroke goes out.
        std::thread::sleep(Duration::from_millis(150));
    }
}

#[cfg(target_os = "macos")]
pub use imp::{field, remember_target, restore_before_paste, spot, still_at, Spot};

#[cfg(not(target_os = "macos"))]
pub struct Spot;

#[cfg(not(target_os = "macos"))]
pub fn spot() -> Option<Spot> {
    None
}

#[cfg(not(target_os = "macos"))]
pub fn still_at(_spot: &Spot) -> bool {
    false
}

#[cfg(not(target_os = "macos"))]
pub fn remember_target() {}

#[cfg(not(target_os = "macos"))]
pub fn restore_before_paste() {}

#[cfg(not(target_os = "macos"))]
pub fn field() -> Field {
    Field::Unknown
}
