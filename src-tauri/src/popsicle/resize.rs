//! Making Settings smaller or bigger by dragging their frame's edges (the
//! sides, the top, the top corners; frame.tsx). The frame stays centered
//! on the bar with the bar in its bottom edge, so a side grows both sides
//! at once and the top grows upward. Like carrying (carry.rs), the pointer
//! is followed here until the button is let go; then the size is kept for
//! next time (popsicle.json, settings_window.rs). A double click puts the
//! size back as it came.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use log::warn;
use tauri::AppHandle;

use super::settings_window;

/// How often the frame follows the pointer.
const STEP: Duration = Duration::from_millis(16);
/// A drag that never sees the button let go ends anyway.
const LONGEST: Duration = Duration::from_secs(60);

static RESIZING: AtomicBool = AtomicBool::new(false);
static RELEASED: AtomicBool = AtomicBool::new(false);

/// Settings are being resized: nothing else moves their window meanwhile.
pub fn is_resizing() -> bool {
    RESIZING.load(Ordering::SeqCst)
}

/// Which edge is dragged.
#[derive(Clone, Copy, Debug, PartialEq, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum ResizeEdge {
    Left,
    Right,
    Top,
    TopLeft,
    TopRight,
}

/// The size for a drag of (`dx`, `dy`) (screen points, y up) from `start`:
/// the sides count twice, the frame being centered on the bar.
fn size_for(edge: ResizeEdge, start: (f64, f64), dx: f64, dy: f64) -> (f64, f64) {
    let (w, h) = start;
    let wide = match edge {
        ResizeEdge::Left | ResizeEdge::TopLeft => w - 2.0 * dx,
        ResizeEdge::Right | ResizeEdge::TopRight => w + 2.0 * dx,
        ResizeEdge::Top => w,
    };
    let tall = match edge {
        ResizeEdge::Top | ResizeEdge::TopLeft | ResizeEdge::TopRight => h + dy,
        ResizeEdge::Left | ResizeEdge::Right => h,
    };
    (wide, tall)
}

/// An edge of the frame was pressed: Settings follow the pointer until the
/// button is let go.
#[tauri::command]
#[specta::specta]
pub fn popsicle_settings_resize(app: AppHandle, edge: ResizeEdge) {
    if !settings_window::is_framed() || RESIZING.swap(true, Ordering::SeqCst) {
        return;
    }
    RELEASED.store(false, Ordering::SeqCst);
    std::thread::spawn(move || {
        let started = Instant::now();
        let run = |f: Box<dyn FnOnce(&AppHandle) + Send>| {
            let handle = app.clone();
            if let Err(e) = app.run_on_main_thread(move || f(&handle)) {
                warn!("Popsicle resize: failed to reach the main thread: {e}");
            }
        };
        run(Box::new(move |app| mac::begin(app, edge)));
        while !RELEASED.load(Ordering::SeqCst) && started.elapsed() < LONGEST {
            std::thread::sleep(STEP);
            run(Box::new(mac::step));
        }
        run(Box::new(mac::finish));
    });
}

/// A double click on an edge: Settings back to the size they came with.
#[tauri::command]
#[specta::specta]
pub fn popsicle_settings_reset_size(app: AppHandle) {
    settings_window::reset_panel_size(&app);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        settings_window::reframe(&handle);
    });
}

#[cfg(target_os = "macos")]
mod mac {
    use std::sync::Mutex;

    use objc2_app_kit::NSEvent;
    use tauri::AppHandle;

    use super::{size_for, Ordering, ResizeEdge, RELEASED, RESIZING};
    use crate::popsicle::settings_window;

    struct Drag {
        edge: ResizeEdge,
        mouse: (f64, f64),
        start: (f64, f64),
        last: (f64, f64),
    }

    static DRAG: Mutex<Option<Drag>> = Mutex::new(None);

    fn stop() {
        RELEASED.store(true, Ordering::SeqCst);
    }

    pub(super) fn begin(app: &AppHandle, edge: ResizeEdge) {
        // From the size it shows at (the screen may give it less room than
        // was asked), so the frame moves as soon as the pointer does.
        let start =
            settings_window::shown_size().unwrap_or_else(|| settings_window::panel_size(app));
        let mouse = NSEvent::mouseLocation();
        if let Ok(mut drag) = DRAG.lock() {
            *drag = Some(Drag {
                edge,
                mouse: (mouse.x, mouse.y),
                start,
                last: start,
            });
        }
    }

    pub(super) fn step(app: &AppHandle) {
        if RELEASED.load(Ordering::SeqCst) {
            return;
        }
        let Ok(mut guard) = DRAG.lock() else {
            return stop();
        };
        let Some(drag) = guard.as_mut() else {
            return stop();
        };
        if NSEvent::pressedMouseButtons() & 1 == 0 {
            return stop();
        }
        let mouse = NSEvent::mouseLocation();
        let size = size_for(
            drag.edge,
            drag.start,
            mouse.x - drag.mouse.0,
            mouse.y - drag.mouse.1,
        );
        if (size.0 - drag.last.0).abs() < 1.0 && (size.1 - drag.last.1).abs() < 1.0 {
            return;
        }
        drag.last = size;
        settings_window::set_panel_size(size);
        settings_window::reframe(app);
    }

    pub(super) fn finish(app: &AppHandle) {
        let drag = DRAG.lock().ok().and_then(|mut d| d.take());
        RESIZING.store(false, Ordering::SeqCst);
        if drag.is_some_and(|d| d.last != d.start) {
            // Kept as it shows: no bigger than the screen allowed.
            if let Some(shown) = settings_window::shown_size() {
                settings_window::set_panel_size(shown);
            }
            settings_window::save_panel_size(app);
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    use super::{Ordering, ResizeEdge, RELEASED, RESIZING};
    use tauri::AppHandle;

    pub(super) fn begin(_app: &AppHandle, _edge: ResizeEdge) {
        RELEASED.store(true, Ordering::SeqCst);
    }
    pub(super) fn step(_app: &AppHandle) {}
    pub(super) fn finish(_app: &AppHandle) {
        RESIZING.store(false, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_sides_grow_both_ways_and_the_top_grows_up() {
        let start = (700.0, 650.0);
        assert_eq!(
            size_for(ResizeEdge::Right, start, 20.0, 5.0),
            (740.0, 650.0)
        );
        assert_eq!(size_for(ResizeEdge::Left, start, 20.0, 5.0), (660.0, 650.0));
        assert_eq!(
            size_for(ResizeEdge::Top, start, 20.0, -50.0),
            (700.0, 600.0)
        );
        assert_eq!(
            size_for(ResizeEdge::TopLeft, start, -10.0, 30.0),
            (720.0, 680.0)
        );
        assert_eq!(
            size_for(ResizeEdge::TopRight, start, -10.0, 30.0),
            (680.0, 680.0)
        );
    }
}
