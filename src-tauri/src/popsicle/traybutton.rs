//! The menu bar icon's clicks, handled by Popsicle itself: a left click
//! opens our panel (traypanel.rs), a right click (or ctrl-click) the full
//! menu.
//!
//! tray-icon puts a view of its own over the icon to tell the clicks apart,
//! and attaches the menu to the icon. Since macOS 27 the menu bar draws the
//! apps' icons itself (in its own process): a click never reaches that view,
//! and macOS opens the attached menu on any click, so the left click showed
//! the plain menu instead of the panel (Giacomo, 29 Nov). Now the menu is
//! taken off the icon each time it's set, and the icon's own button sends
//! its clicks here; the menu comes back only for the moment it's open. On
//! earlier macOS the view still takes the left click (lib.rs, the tray
//! event), and its right click lands here too.

#[cfg(target_os = "macos")]
mod imp {
    use std::cell::RefCell;
    use std::sync::OnceLock;

    use log::{info, warn};
    use objc2::rc::Retained;
    use objc2::runtime::AnyObject;
    use objc2::{define_class, msg_send, sel, MainThreadMarker, MainThreadOnly};
    use objc2_app_kit::{
        NSApplication, NSEvent, NSEventModifierFlags, NSEventType, NSMenu, NSScreen, NSStatusBar,
        NSStatusItem,
    };
    use objc2_foundation::NSObject;
    use tauri::tray::TrayIcon;
    use tauri::{AppHandle, LogicalPosition, LogicalSize, Manager, Rect};

    static APP: OnceLock<AppHandle> = OnceLock::new();

    thread_local! {
        /// The full menu, kept off the icon.
        static MENU: RefCell<Option<Retained<NSMenu>>> = const { RefCell::new(None) };
        /// The object the icon's button sends its clicks to.
        static TARGET: RefCell<Option<Retained<ClickTarget>>> = const { RefCell::new(None) };
    }

    define_class!(
        // SAFETY: NSObject has no subclassing requirements; no ivars.
        #[unsafe(super(NSObject))]
        #[thread_kind = MainThreadOnly]
        #[name = "PopsicleTrayClick"]
        struct ClickTarget;

        impl ClickTarget {
            #[unsafe(method(click:))]
            fn click(&self, _sender: Option<&AnyObject>) {
                let mtm = MainThreadMarker::from(self);
                clicked(mtm);
            }
        }
    );

    impl ClickTarget {
        fn new(mtm: MainThreadMarker) -> Retained<Self> {
            let this = Self::alloc(mtm).set_ivars(());
            // SAFETY: NSObject's plain initializer.
            unsafe { msg_send![super(this), init] }
        }
    }

    fn status_item(app: &AppHandle) -> Option<Retained<NSStatusItem>> {
        let tray = app.try_state::<TrayIcon>()?;
        // The item crosses Tauri's call as an address (it's only `Send` as
        // one); tray-icon holds it, and we're on the main thread.
        let ptr = tray
            .with_inner_tray_icon(|inner| {
                inner
                    .ns_status_item()
                    .map(|item| Retained::as_ptr(&item) as usize)
            })
            .ok()
            .flatten()?;
        // SAFETY: a live NSStatusItem tray-icon keeps; retained here.
        unsafe { Retained::retain(ptr as *mut NSStatusItem) }
    }

    /// The menu was (re)set on the icon: off it again, and the icon's
    /// clicks to us. Call after building the tray and after each menu set.
    pub fn take_over(app: &AppHandle) {
        let _ = APP.set(app.clone());
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(mtm) = MainThreadMarker::new() else {
                return;
            };
            let Some(item) = status_item(&handle) else {
                return;
            };
            if let Some(menu) = item.menu(mtm) {
                MENU.with(|m| *m.borrow_mut() = Some(menu));
                item.setMenu(None);
            }
            let Some(button) = item.button(mtm) else {
                warn!("Popsicle tray: the icon has no button");
                return;
            };
            TARGET.with(|t| {
                let mut t = t.borrow_mut();
                let target = t.get_or_insert_with(|| ClickTarget::new(mtm));
                // SAFETY: the target lives in TARGET for the app's life; the
                // selector is the method above.
                unsafe {
                    button.setTarget(Some(&**target as &AnyObject));
                    button.setAction(Some(sel!(click:)));
                }
            });
            button.sendActionOn(
                objc2_app_kit::NSEventMask::LeftMouseUp | objc2_app_kit::NSEventMask::RightMouseUp,
            );
        });
    }

    fn clicked(mtm: MainThreadMarker) {
        let Some(app) = APP.get() else {
            return;
        };
        let event = NSApplication::sharedApplication(mtm).currentEvent();
        let right = event.as_ref().is_some_and(|e| {
            let kind = e.r#type();
            kind == NSEventType::RightMouseUp
                || kind == NSEventType::RightMouseDown
                || e.modifierFlags().contains(NSEventModifierFlags::Control)
        });
        if right {
            show_menu(app, mtm);
        } else {
            super::super::traypanel::toggle(app, under_pointer(mtm));
        }
    }

    /// The full menu, opened from the icon, then off it again.
    fn show_menu(app: &AppHandle, mtm: MainThreadMarker) {
        let Some(item) = status_item(app) else {
            return;
        };
        let Some(menu) = MENU.with(|m| m.borrow().clone()) else {
            return;
        };
        let Some(button) = item.button(mtm) else {
            return;
        };
        item.setMenu(Some(&menu));
        // Opens the menu and returns once it's closed.
        // SAFETY: a click on our own status item's button, on the main
        // thread.
        unsafe { button.performClick(None) };
        item.setMenu(None);
    }

    /// Where the clicked icon is: under the pointer, in the menu bar of the
    /// screen it's on (top-left points, as Tauri counts). The icon's own
    /// frame isn't ours to read any more (the menu bar draws it).
    fn under_pointer(mtm: MainThreadMarker) -> Rect {
        let mouse = NSEvent::mouseLocation();
        let screens = NSScreen::screens(mtm);
        let primary_top = screens
            .firstObject()
            .map(|s| s.frame().size.height)
            .unwrap_or(0.0);
        let screen = screens.iter().find(|s| {
            let f = s.frame();
            mouse.x >= f.origin.x
                && mouse.x <= f.origin.x + f.size.width
                && mouse.y >= f.origin.y
                && mouse.y <= f.origin.y + f.size.height
        });
        let (top, bar) = match screen {
            Some(s) => {
                let f = s.frame();
                let v = s.visibleFrame();
                let top = f.origin.y + f.size.height;
                (top, top - (v.origin.y + v.size.height))
            }
            None => (primary_top, 0.0),
        };
        let bar = bar.max(NSStatusBar::systemStatusBar().thickness());
        info!("Popsicle tray: clicked at x {:.0}", mouse.x);
        Rect {
            position: LogicalPosition::new(mouse.x - 11.0, primary_top - top).into(),
            size: LogicalSize::new(22.0, bar).into(),
        }
    }
}

#[cfg(target_os = "macos")]
pub use imp::take_over;

#[cfg(not(target_os = "macos"))]
pub fn take_over(_app: &tauri::AppHandle) {}
