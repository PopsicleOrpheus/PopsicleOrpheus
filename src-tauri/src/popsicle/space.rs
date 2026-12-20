//! A Space of our own that never slides, for the bar and what opens out of
//! it (notepad, Freezer, Settings in their frame).
//!
//! Even on every Space, `stationary` and at screen-saver level, macOS draws
//! a window into each Space separately: swiping between Spaces slides it out
//! with the old one and back in with the new one. A private Space shown above
//! all the others doesn't take part in the swipe, so what lives in it stays
//! put. "Notch" apps keep their windows on screen the same way.
//!
//! These are private window-server calls. If they ever go away the windows
//! simply behave as before (on every Space, sliding with the swipe).

#[cfg(target_os = "macos")]
mod imp {
    use std::ffi::c_void;
    use std::sync::OnceLock;

    use log::{info, warn};
    use objc2::rc::Retained;
    use objc2_app_kit::NSWindow;
    use objc2_foundation::{NSArray, NSNumber};

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGSMainConnectionID() -> i32;
        fn CGSSpaceCreate(cid: i32, flag: i32, options: *const c_void) -> u64;
        fn CGSSpaceSetAbsoluteLevel(cid: i32, space: u64, level: i32);
        fn CGSShowSpaces(cid: i32, spaces: *const c_void);
        fn CGSAddWindowsToSpaces(cid: i32, windows: *const c_void, spaces: *const c_void);
        fn CGSRemoveWindowsFromSpaces(cid: i32, windows: *const c_void, spaces: *const c_void);
        fn CGSGetActiveSpace(cid: i32) -> u64;
        fn CGSSpaceGetType(cid: i32, space: u64) -> i32;
    }

    /// The window server's kind of Space for an app in full screen.
    const FULL_SCREEN_SPACE: i32 = 4;

    /// Whether the Space you're on is an app's full-screen Space. Asks the
    /// window server, so it needs no permission (Accessibility may be the
    /// very thing missing) and works with Popsicle itself in front.
    pub fn active_is_full_screen() -> Option<bool> {
        // SAFETY: plain C calls on our own connection.
        unsafe {
            let cid = CGSMainConnectionID();
            let space = CGSGetActiveSpace(cid);
            (space != 0).then(|| CGSSpaceGetType(cid, space) == FULL_SCREEN_SPACE)
        }
    }

    /// Where our Space sits among Spaces: above the regular ones and
    /// full-screen apps, below the system's own (lock screen and the like).
    const LEVEL: i32 = 100;
    /// "A plain Space": any other value and Finder draws desktop icons in it.
    const FLAG: i32 = 1;

    static SPACE: OnceLock<u64> = OnceLock::new();

    fn space() -> Option<u64> {
        let id = *SPACE.get_or_init(|| {
            // SAFETY: plain C calls on our own connection; the arrays are
            // toll-free bridged CFArrays of CFNumbers that outlive the calls.
            unsafe {
                let cid = CGSMainConnectionID();
                let space = CGSSpaceCreate(cid, FLAG, std::ptr::null());
                if space != 0 {
                    CGSSpaceSetAbsoluteLevel(cid, space, LEVEL);
                    let spaces = NSArray::from_retained_slice(&[NSNumber::new_u64(space)]);
                    CGSShowSpaces(cid, Retained::as_ptr(&spaces).cast());
                    info!("Popsicle: own Space {space} for the bar");
                } else {
                    warn!("Popsicle: couldn't create a Space; the bar slides with Spaces");
                }
                space
            }
        });
        (id != 0).then_some(id)
    }

    /// Puts `window` in our Space. Safe to call again (after showing it).
    pub fn join(window: &NSWindow) {
        move_window(window, true);
    }

    /// Takes `window` out of our Space, back among the regular ones (where
    /// it slides with the swipe). Nothing happens if it wasn't in it.
    pub fn leave(window: &NSWindow) {
        move_window(window, false);
    }

    /// `into` our Space, or out of it: put on the Space you're on first, so
    /// it never ends up on none (a window on every Space is on the others
    /// as soon as you go there).
    fn move_window(window: &NSWindow, into: bool) {
        let Some(space) = space() else {
            return;
        };
        let number = window.windowNumber();
        if number <= 0 {
            return;
        }
        let windows = NSArray::from_retained_slice(&[NSNumber::new_isize(number)]);
        let spaces = NSArray::from_retained_slice(&[NSNumber::new_u64(space)]);
        // SAFETY: as above; the window number is a live window of ours.
        unsafe {
            let (cid, windows, spaces) = (
                CGSMainConnectionID(),
                Retained::as_ptr(&windows).cast(),
                Retained::as_ptr(&spaces).cast(),
            );
            if into {
                CGSAddWindowsToSpaces(cid, windows, spaces);
                return;
            }
            let active = CGSGetActiveSpace(cid);
            if active != 0 && active != space {
                let here = NSArray::from_retained_slice(&[NSNumber::new_u64(active)]);
                CGSAddWindowsToSpaces(cid, windows, Retained::as_ptr(&here).cast());
            }
            CGSRemoveWindowsFromSpaces(cid, windows, spaces);
        }
    }
}

#[cfg(target_os = "macos")]
pub use imp::{active_is_full_screen, join, leave};
