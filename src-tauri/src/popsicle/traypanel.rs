//! The panel under the menu bar icon (a left click), like the one onboarding
//! shows on its last screen: languages, voice model, shortcut, start at
//! login, and a few actions. A right click still opens the full menu.
//! It hides as soon as it loses focus, like a menu.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use log::warn;
use tauri::{
    AppHandle, Emitter, Manager, PhysicalPosition, Rect, WebviewUrl, WebviewWindowBuilder,
    WindowEvent,
};

pub const TRAY_PANEL_LABEL: &str = "popsicle_tray";
/// Sent each time the panel opens, so it reads fresh settings.
const SHOWN_EVENT: &str = "popsicle-tray-shown";
/// Logical size; the page resizes the height to fit what it shows.
const WIDTH: f64 = 340.0;
const HEIGHT: f64 = 420.0;
/// Gap under the menu bar.
const GAP: f64 = 4.0;

/// When the panel last hid by losing focus: the click on the icon that
/// caused it must not open it again right away.
static HIDDEN_AT: Mutex<Option<Instant>> = Mutex::new(None);
/// The last toggle: one click comes once, whichever way it arrives (the
/// tray event or the icon's button, traybutton.rs).
static TOGGLED_AT: Mutex<Option<Instant>> = Mutex::new(None);

fn create(app: &AppHandle) -> Option<tauri::WebviewWindow> {
    let built = WebviewWindowBuilder::new(
        app,
        TRAY_PANEL_LABEL,
        WebviewUrl::App("src/popsicle/tray/index.html".into()),
    )
    .title("PopsicleOrpheus")
    .inner_size(WIDTH, HEIGHT)
    .resizable(false)
    .decorations(false)
    .transparent(true)
    .shadow(false)
    .always_on_top(true)
    .skip_taskbar(true)
    .visible_on_all_workspaces(true)
    .visible(false)
    .build();
    match built {
        Ok(window) => {
            // Over a full-screen app too, where the icon was clicked.
            #[cfg(target_os = "macos")]
            if let Some(ns) = super::nswindow::ns_window_of(&window) {
                use objc2_app_kit::NSWindowCollectionBehavior;
                ns.setCollectionBehavior(
                    ns.collectionBehavior()
                        | NSWindowCollectionBehavior::CanJoinAllSpaces
                        | NSWindowCollectionBehavior::FullScreenAuxiliary,
                );
            }
            let handle = window.clone();
            window.on_window_event(move |event| {
                if let WindowEvent::Focused(false) = event {
                    if let Ok(mut at) = HIDDEN_AT.lock() {
                        *at = Some(Instant::now());
                    }
                    let _ = handle.hide();
                }
            });
            Some(window)
        }
        Err(e) => {
            warn!("Popsicle tray panel: failed to create: {e}");
            None
        }
    }
}

/// Opens the panel under the icon at `rect`, or closes it.
pub fn toggle(app: &AppHandle, rect: Rect) {
    if let Ok(mut at) = TOGGLED_AT.lock() {
        if at.is_some_and(|at| at.elapsed() < Duration::from_millis(300)) {
            return;
        }
        *at = Some(Instant::now());
    }
    // Before the panel takes the focus: is the app in front full screen?
    // (Settings opened from the panel then stay on that Space.)
    super::focusmode::front_is_full_screen();
    let window = match app.get_webview_window(TRAY_PANEL_LABEL) {
        Some(w) => w,
        None => match create(app) {
            Some(w) => w,
            None => return,
        },
    };
    if window.is_visible().unwrap_or(false) {
        let _ = window.hide();
        return;
    }
    // That click just closed it (it took the focus away).
    let just_hid = HIDDEN_AT
        .lock()
        .ok()
        .and_then(|at| *at)
        .is_some_and(|at| at.elapsed() < Duration::from_millis(350));
    if just_hid {
        return;
    }
    let scale = app
        .monitor_from_point(
            rect.position.to_physical::<f64>(1.0).x,
            rect.position.to_physical::<f64>(1.0).y,
        )
        .ok()
        .flatten()
        .map(|m| m.scale_factor())
        .unwrap_or(2.0);
    let pos = rect.position.to_physical::<f64>(scale);
    let size = rect.size.to_physical::<f64>(scale);
    let x = pos.x + size.width / 2.0 - WIDTH * scale / 2.0;
    let y = pos.y + size.height + GAP * scale;
    let _ = window.set_position(PhysicalPosition::new(x.round(), y.round()));
    let _ = window.show();
    let _ = window.set_focus();
    let _ = window.emit(SHOWN_EVENT, ());
}

/// The page asks to close (after an action that opens something else).
#[tauri::command]
#[specta::specta]
pub fn popsicle_tray_hide(app: AppHandle) {
    if let Some(window) = app.get_webview_window(TRAY_PANEL_LABEL) {
        let _ = window.hide();
    }
}
