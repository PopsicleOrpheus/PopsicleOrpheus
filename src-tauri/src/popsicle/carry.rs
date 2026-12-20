//! Carrying the bar with what's open around it: Settings in their frame
//! over the bar, and the Freezer. A grip
//! on top of the panel starts it; bar and panel move as one piece, kept on
//! the screen under the pointer, until the button is let go. The Freezer is
//! a child window of the bar and moves with it by itself; Settings are
//! moved along here, then placed again around the bar.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::{Duration, Instant};

use log::{info, warn};
use tauri::AppHandle;

use super::settings_window::Rect;

/// How often the pieces follow the pointer.
const STEP: Duration = Duration::from_millis(8);
/// A carry that never sees the button let go ends anyway.
const LONGEST: Duration = Duration::from_secs(60);
/// Kept this far from the screen's sides and top (as Settings and the
/// Freezer are placed).
const SCREEN_MARGIN: f64 = 14.0;

static CARRYING: AtomicBool = AtomicBool::new(false);
/// The button was let go: the last step has run.
static RELEASED: AtomicBool = AtomicBool::new(false);

/// Bar and panel are being carried: nothing else moves them meanwhile.
pub fn is_carrying() -> bool {
    CARRYING.load(Ordering::SeqCst)
}

/// How far the group may move by (`dx`, `dy`): as asked, but with `group`
/// kept inside `bounds` (pinned to its bottom-left when it doesn't fit).
fn clamp_move(group: Rect, bounds: Rect, dx: f64, dy: f64) -> (f64, f64) {
    let max_x = (bounds.x + bounds.w - group.w).max(bounds.x);
    let max_y = (bounds.y + bounds.h - group.h).max(bounds.y);
    let x = (group.x + dx).clamp(bounds.x, max_x);
    let y = (group.y + dy).clamp(bounds.y, max_y);
    (x - group.x, y - group.y)
}

/// Where a group may go on a screen: its free area, a margin from its sides
/// and top; down to the screen's bottom edge (over the Dock, as the bar).
fn bounds_on(screen: Rect, visible: Rect) -> Rect {
    let top = visible.y + visible.h - SCREEN_MARGIN;
    Rect {
        x: visible.x + SCREEN_MARGIN,
        y: screen.y,
        w: visible.w - 2.0 * SCREEN_MARGIN,
        h: top - screen.y,
    }
}

/// The grip on top of framed Settings or the Freezer was pressed: bar and
/// panel follow the pointer until the button is let go.
#[tauri::command]
#[specta::specta]
pub fn popsicle_carry(app: AppHandle) {
    if CARRYING.swap(true, Ordering::SeqCst) {
        return;
    }
    RELEASED.store(false, Ordering::SeqCst);
    std::thread::spawn(move || {
        let started = Instant::now();
        let on_main = |f: fn(&AppHandle)| {
            let handle = app.clone();
            if let Err(e) = app.run_on_main_thread(move || f(&handle)) {
                warn!("Popsicle carry: failed to reach the main thread: {e}");
            }
        };
        on_main(mac::begin);
        while !RELEASED.load(Ordering::SeqCst) && started.elapsed() < LONGEST {
            std::thread::sleep(STEP);
            on_main(mac::step);
        }
        on_main(mac::finish);
    });
}

#[cfg(target_os = "macos")]
mod mac {
    use std::sync::Mutex;

    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSEvent, NSScreen, NSWindow};
    use objc2_foundation::{NSPoint, NSRect};
    use tauri::AppHandle;

    use super::{info, Ordering, Rect, CARRYING, RELEASED};
    use crate::popsicle::nswindow::ns_window;
    use crate::popsicle::{freezer, notepad, settings_window, BAR_LABEL};

    struct Carry {
        /// The pointer when it started.
        mouse: (f64, f64),
        /// The bar window's origin then.
        bar: (f64, f64),
        /// Settings' window origin then, when they come along.
        main: Option<(f64, f64)>,
        /// Everything that shows (the frame, or the pill and the Freezer).
        group: Rect,
        /// How far it has gone.
        moved: (f64, f64),
    }

    static CARRY: Mutex<Option<Carry>> = Mutex::new(None);

    fn rect(r: NSRect) -> Rect {
        Rect {
            x: r.origin.x,
            y: r.origin.y,
            w: r.size.width,
            h: r.size.height,
        }
    }

    fn union(a: Rect, b: Rect) -> Rect {
        let x = a.x.min(b.x);
        let y = a.y.min(b.y);
        Rect {
            x,
            y,
            w: (a.x + a.w).max(b.x + b.w) - x,
            h: (a.y + a.h).max(b.y + b.h) - y,
        }
    }

    fn stop() {
        RELEASED.store(true, Ordering::SeqCst);
    }

    pub(super) fn begin(app: &AppHandle) {
        let Some(bar) = ns_window(app, BAR_LABEL) else {
            return stop();
        };
        let bar_frame = rect(bar.frame());
        let mut main_origin = None;
        let group = if settings_window::holds_bar() {
            // The frame takes the bar in: it is the whole piece.
            let (Some(main), Some((left, top, right, bottom))) =
                (ns_window(app, "main"), settings_window::frame_margins())
            else {
                return stop();
            };
            let window = rect(main.frame());
            main_origin = Some((window.x, window.y));
            Rect {
                x: window.x + left,
                y: window.y + bottom,
                w: window.w - left - right,
                h: window.h - top - bottom,
            }
        } else {
            let Some(layout) = crate::popsicle::current_layout() else {
                return stop();
            };
            let pill = Rect {
                x: bar_frame.x + layout.inset_left,
                y: bar_frame.y + layout.inset_bottom,
                w: bar_frame.w - layout.inset_left - layout.inset_right,
                h: bar_frame.h - layout.inset_top - layout.inset_bottom,
            };
            // The Freezer or the notepad over the bar come along (they're
            // its child windows) and must stay on screen too.
            match (
                ns_window(app, freezer::FREEZER_LABEL),
                ns_window(app, notepad::NOTE_LABEL),
            ) {
                (Some(room), _) if freezer::is_open() => union(pill, rect(room.frame())),
                (_, Some(page)) if notepad::is_docked() => union(pill, rect(page.frame())),
                _ => pill,
            }
        };
        let mouse = NSEvent::mouseLocation();
        info!("Popsicle carry: picked up {group:?}");
        if let Ok(mut carry) = CARRY.lock() {
            *carry = Some(Carry {
                mouse: (mouse.x, mouse.y),
                bar: (bar_frame.x, bar_frame.y),
                main: main_origin,
                group,
                moved: (0.0, 0.0),
            });
        }
    }

    /// The screen under the pointer: its frame and free area.
    fn screen_under(mouse: NSPoint, bar: &NSWindow) -> Option<(Rect, Rect)> {
        let mtm = MainThreadMarker::new()?;
        let screens = NSScreen::screens(mtm);
        screens
            .iter()
            .find(|s| {
                let f = rect(s.frame());
                mouse.x >= f.x && mouse.x <= f.x + f.w && mouse.y >= f.y && mouse.y <= f.y + f.h
            })
            .or_else(|| bar.screen())
            .map(|s| (rect(s.frame()), rect(s.visibleFrame())))
    }

    pub(super) fn step(app: &AppHandle) {
        if RELEASED.load(Ordering::SeqCst) {
            return;
        }
        let Ok(mut guard) = CARRY.lock() else {
            return stop();
        };
        let Some(carry) = guard.as_mut() else {
            return stop();
        };
        // Let go: this was the last step.
        if NSEvent::pressedMouseButtons() & 1 == 0 {
            return stop();
        }
        let Some(bar) = ns_window(app, BAR_LABEL) else {
            return stop();
        };
        let mouse = NSEvent::mouseLocation();
        let Some((screen, visible)) = screen_under(mouse, bar) else {
            return;
        };
        let (dx, dy) = super::clamp_move(
            carry.group,
            super::bounds_on(screen, visible),
            mouse.x - carry.mouse.0,
            mouse.y - carry.mouse.1,
        );
        if (dx, dy) == carry.moved {
            return;
        }
        carry.moved = (dx, dy);
        bar.setFrameOrigin(NSPoint::new(carry.bar.0 + dx, carry.bar.1 + dy));
        if let (Some((x, y)), Some(main)) = (carry.main, ns_window(app, "main")) {
            main.setFrameOrigin(NSPoint::new(x + dx, y + dy));
        }
    }

    pub(super) fn finish(app: &AppHandle) {
        let carry = CARRY.lock().ok().and_then(|mut c| c.take());
        CARRYING.store(false, Ordering::SeqCst);
        let Some(carry) = carry else {
            return;
        };
        let (dx, dy) = carry.moved;
        info!("Popsicle carry: put down, moved by ({dx}, {dy})");
        if dx == 0.0 && dy == 0.0 {
            return;
        }
        // Each piece placed again around the bar where it is now (and
        // closed if it no longer fits there).
        if carry.main.is_some() {
            settings_window::carried(app, (carry.bar.0 + dx, carry.bar.1 + dy));
        }
        freezer::follow_bar(app);
        notepad::follow_bar(app);
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    use super::{Ordering, CARRYING, RELEASED};
    use tauri::AppHandle;

    pub(super) fn begin(_app: &AppHandle) {
        RELEASED.store(true, Ordering::SeqCst);
    }
    pub(super) fn step(_app: &AppHandle) {}
    pub(super) fn finish(_app: &AppHandle) {
        CARRYING.store(false, Ordering::SeqCst);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const SCREEN: Rect = Rect {
        x: 0.0,
        y: 0.0,
        w: 1440.0,
        h: 900.0,
    };
    const VISIBLE: Rect = Rect {
        x: 0.0,
        y: 70.0,
        w: 1440.0,
        h: 805.0,
    };

    fn frame_at(x: f64, y: f64) -> Rect {
        Rect {
            x,
            y,
            w: 700.0,
            h: 676.0,
        }
    }

    #[test]
    fn a_carry_inside_the_screen_goes_as_asked() {
        let bounds = bounds_on(SCREEN, VISIBLE);
        let group = Rect {
            x: 370.0,
            y: 40.0,
            w: 700.0,
            h: 600.0,
        };
        assert_eq!(clamp_move(group, bounds, 50.0, 30.0), (50.0, 30.0));
    }

    #[test]
    fn the_piece_stops_at_the_screens_edges() {
        let bounds = bounds_on(SCREEN, VISIBLE);
        let group = frame_at(370.0, 40.0);
        // Far left: stops at the margin.
        let (dx, _) = clamp_move(group, bounds, -2000.0, 0.0);
        assert_eq!(group.x + dx, SCREEN_MARGIN);
        // Far right.
        let (dx, _) = clamp_move(group, bounds, 2000.0, 0.0);
        assert_eq!(group.x + dx + group.w, 1440.0 - SCREEN_MARGIN);
        // Down to the screen's bottom edge (over the Dock), no further.
        let (_, dy) = clamp_move(group, bounds, 0.0, -500.0);
        assert_eq!(group.y + dy, 0.0);
        // Up to under the menu bar.
        let (_, dy) = clamp_move(group, bounds, 0.0, 500.0);
        assert_eq!(group.y + dy + group.h, 875.0 - SCREEN_MARGIN);
    }

    #[test]
    fn a_piece_taller_than_the_screen_keeps_its_bottom_on_it() {
        let bounds = bounds_on(SCREEN, VISIBLE);
        let group = Rect {
            x: 370.0,
            y: 40.0,
            w: 700.0,
            h: 1200.0,
        };
        let (_, dy) = clamp_move(group, bounds, 0.0, 300.0);
        assert_eq!(group.y + dy, 0.0);
    }
}
