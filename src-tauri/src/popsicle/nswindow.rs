//! What Popsicle's windows share on the AppKit side: the `NSWindow` behind a
//! webview window, and the panel all of ours are built as (bar, notepad,
//! Freezer, guide, opening, Popsicle on screen).

use objc2_app_kit::NSWindow;
use tauri::{AppHandle, Manager, WebviewUrl, WebviewWindow, Wry};
use tauri_nspanel::{CollectionBehavior, FromWindow, PanelBuilder, PanelLevel, StyleMask};

// SAFETY, for both: Tauri hands back the live NSWindow of the webview window,
// and the window keeps it alive as long as it lives (closing one of ours only
// hides it). Callers are on the main thread and use it within the call, never
// keeping it past it; that is why the label's one is not tied to a borrow.

/// The NSWindow behind `window`.
pub(crate) fn ns_window_of(window: &WebviewWindow) -> Option<&NSWindow> {
    let ptr = window.ns_window().ok()?;
    // SAFETY: see above.
    Some(unsafe { &*(ptr as *const NSWindow) })
}

/// The NSWindow of the webview window called `label`, if there is one.
pub(crate) fn ns_window<'a>(app: &AppHandle, label: &str) -> Option<&'a NSWindow> {
    let window = app.get_webview_window(label)?;
    let ptr = window.ns_window().ok()?;
    // SAFETY: see above.
    Some(unsafe { &*(ptr as *const NSWindow) })
}

/// A Popsicle panel, `page` its page, `width` × `height` points, hidden
/// until it's shown: borderless and transparent, no shadow (the page draws
/// its own), never activating Popsicle. Screen-saver level, as the bar: it
/// keeps above full-screen apps and in place while switching Spaces (Apple
/// DTS, macOS 26), above menus too, fine for windows this small. On every
/// Space and over full-screen apps; `stationary` keeps it in place instead
/// of sliding away when switching Spaces; out of ⌘` cycling.
///
/// `focusable`: only the notepad, where a click to write takes the keyboard;
/// the others are never focused (the Freezer takes it on its own, for the
/// chat). What differs (where it goes, its level later) is the caller's.
pub(crate) fn panel<'a, T: FromWindow<Wry> + 'static>(
    app: &'a AppHandle,
    label: &str,
    page: &str,
    (width, height): (f64, f64),
    focusable: bool,
) -> PanelBuilder<'a, Wry, T> {
    PanelBuilder::<_, T>::new(app, label)
        .url(WebviewUrl::App(page.into()))
        .title("PopsicleOrpheus")
        .size(tauri::Size::Logical(tauri::LogicalSize { width, height }))
        .level(PanelLevel::ScreenSaver)
        .has_shadow(false)
        .transparent(true)
        .no_activate(!focusable)
        .corner_radius(0.0)
        .style_mask(StyleMask::empty().borderless().nonactivating_panel())
        .with_window(move |w| {
            let w = w
                .decorations(false)
                .transparent(true)
                .accept_first_mouse(true)
                .skip_taskbar(true)
                .visible(false);
            if focusable {
                w
            } else {
                w.focusable(false)
            }
        })
        .collection_behavior(
            CollectionBehavior::new()
                .can_join_all_spaces()
                .stationary()
                .full_screen_auxiliary()
                .ignores_cycle(),
        )
}
