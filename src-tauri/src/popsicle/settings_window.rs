//! The settings window ("main"), out of the bar. Opening Settings from the
//! gear they grow out of it the Freezer's way, over the bar, in a frame
//! that takes the bar in its bottom edge ("framed", below); the bar keeps
//! lying where it is. With too little room above the bar it glides down
//! first (`push_down`) and back up after; with no room even then (a very
//! short screen) Settings show as a window of their own.
//!
//! Settings open on the Space you're on, full-screen apps included. While
//! they're open they're on every Space, so they come along with the bar;
//! in their frame they're in the bar's own Space as well
//! (popsicle/space.rs), so swiping between Spaces they stay put with it
//! instead of sliding away and leaving the bar's keys alone on the screen.
//! While a dialog is up (a file to pick, a question, macOS asking for
//! Accessibility) they step back among the regular Spaces, where it shows:
//! the bar's Space is drawn over all of them (`aside`).
//! (macOS's "move to the active Space" isn't used: it pulled Settings in
//! front each time Popsicle became the active app.) The bar's gear and the
//! shortcut open them, and close them when they're open.

use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use log::{info, warn};
use serde::Serialize;
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use super::BAR_LABEL;

/// Settings' size (points) until it's changed by dragging the frame's
/// edges (popsicle/resize.rs). At 600×540 too little showed (Paolo, 16
/// nov); 50 taller since the sections are keys along the top
/// (SectionKeys.tsx) instead of a sidebar.
const PANEL_WIDTH: f64 = 700.0;
const PANEL_HEIGHT: f64 = 650.0;
/// No smaller than this: the section keys and a page still fit.
const PANEL_MIN_WIDTH: f64 = 540.0;
const PANEL_MIN_HEIGHT: f64 = 420.0;
/// The size dragged to, in popsicle.json: `{ "w": …, "h": … }`.
const SIZE_KEY: &str = "settingsSize";
const STORE_FILE: &str = "popsicle.json";
/// Settings and the bar keep this far from the screen's edges (and the Dock).
const SCREEN_MARGIN: f64 = 14.0;
/// A rectangle in screen points, origin bottom-left (as AppKit's).
#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub(crate) struct Rect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}

/// The window is dressed as the bar's panel (small, no title bar).
static PANEL: AtomicBool = AtomicBool::new(false);
// ---------- framed: out of the gear, the bar in the frame's bottom edge ----------

/// Settings are open in their frame over the bar.
static FRAMED: AtomicBool = AtomicBool::new(false);
/// Going back into the gear (hidden right after).
static FRAME_CLOSING: AtomicBool = AtomicBool::new(false);
/// Asked to open again while going back into the gear: they come out
/// again once they're in (the click isn't lost).
static REOPEN: AtomicBool = AtomicBool::new(false);
/// The key Settings grow out of, from the bar (bar-window points from the
/// top-left), for the next opening.
static GEAR: Mutex<Option<(f64, f64)>> = Mutex::new(None);
/// The last frame told to the page, for a page that (re)loads.
static LAST_FRAME: Mutex<Option<FrameView>> = Mutex::new(None);
/// The window around the frame as the page draws it, and the frame in it
/// (screen points). macOS may move a window as it shows it: it goes back.
static PLACED: Mutex<Option<(Rect, Rect)>> = Mutex::new(None);
/// Settings' size (width, height), once read from popsicle.json.
static PANEL_SIZE: Mutex<Option<(f64, f64)>> = Mutex::new(None);
/// A dialog is up over Settings (ours or macOS's): they're out of the
/// bar's Space meanwhile, or it would show under them.
static ASIDE: AtomicBool = AtomicBool::new(false);
/// Settings pushed the bar down to make room over it: where its window
/// was, and where it went. Closing, it goes back (if it wasn't moved).
static PUSHED: Mutex<Option<(Origin, Origin)>> = Mutex::new(None);

/// Settings on their way out of the gear (the bar going down first, the
/// frame being placed): a second click meanwhile would start over from
/// halfway and keep that as the bar's home. It waits; never stuck for
/// longer than `OPENING_AT_MOST`, should an ending be missed.
static OPENING: Mutex<Option<Instant>> = Mutex::new(None);
const OPENING_AT_MOST: Duration = Duration::from_secs(2);

fn opening() -> bool {
    OPENING
        .lock()
        .ok()
        .and_then(|o| *o)
        .is_some_and(|since| since.elapsed() < OPENING_AT_MOST)
}

fn set_opening(on: bool) {
    if let Ok(mut o) = OPENING.lock() {
        *o = on.then(Instant::now);
    }
}
/// A window's bottom-left corner (screen points).
type Origin = (f64, f64);
/// How long the bar takes to go down (and back up).
const PUSH_SECONDS: f64 = 0.3;
/// Pushed down, the bar stays this far above the screen's free area (the
/// Dock).
const PUSH_FLOOR: f64 = 10.0;
/// `FrameView` to the page and the bar.
const FRAME_EVENT: &str = "popsicle-settings-frame";
/// To the page: no frame (a window of its own).
const FRAME_OFF_EVENT: &str = "popsicle-settings-frame-off";
/// Room around the frame for its shadow (the page draws it): the sheet's
/// shadow above and on its sides, the bar's below, and the spring's
/// overshoot as it rises.
const FRAME_MARGIN: f64 = 36.0;
/// The frame is at least this much wider than the pill on each side.
const FRAME_SIDE: f64 = 24.0;
/// Settings shorter than this don't open in the frame (a window of their own).
const FRAMED_MIN_HEIGHT: f64 = 380.0;
/// How long they take to go back into the gear.
const FRAME_CLOSE: Duration = Duration::from_millis(440);
/// Between telling the page and showing the window: the page is ready to
/// grow out of the gear instead of showing whole for a frame.
const FRAME_SHOW_DELAY: Duration = Duration::from_millis(60);

/// For the page: the frame inside the window (its margins, side by side:
/// the window keeps on screen, so they aren't always the same) and `bezel`,
/// the bar's height at its bottom; where it grows from (page points,
/// top-left), and whether it's open.
#[derive(Clone, Copy, Debug, PartialEq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FrameView {
    pub open: bool,
    pub animate: bool,
    pub origin_x: f64,
    pub origin_y: f64,
    pub margin_left: f64,
    pub margin_top: f64,
    pub margin_right: f64,
    pub margin_bottom: f64,
    pub bezel: f64,
    /// The pill, from the frame's left edge, and its width: lying under
    /// Settings, the bar is the frame's bottom edge widened to Settings'
    /// width, and the page grows it from there.
    pub bar_left: f64,
    pub bar_width: f64,
}

/// The frame's least room beside the bar, when the screen's edge is close.
const FRAME_SIDE_MIN: f64 = 6.0;

/// A size kept to the smallest Settings may be.
fn clamp_size((w, h): (f64, f64)) -> (f64, f64) {
    (
        w.max(PANEL_MIN_WIDTH).round(),
        h.max(PANEL_MIN_HEIGHT).round(),
    )
}

/// Settings' size: as last dragged (popsicle.json), or the default.
pub(crate) fn panel_size(app: &AppHandle) -> (f64, f64) {
    if let Some(size) = PANEL_SIZE.lock().ok().and_then(|s| *s) {
        return size;
    }
    use tauri_plugin_store::StoreExt;
    let stored = app.store(STORE_FILE).ok().and_then(|store| {
        let v = store.get(SIZE_KEY)?;
        Some((v.get("w")?.as_f64()?, v.get("h")?.as_f64()?))
    });
    let size = clamp_size(stored.unwrap_or((PANEL_WIDTH, PANEL_HEIGHT)));
    if let Ok(mut s) = PANEL_SIZE.lock() {
        *s = Some(size);
    }
    size
}

/// Settings take this size from now on (not yet saved: `save_panel_size`).
pub(crate) fn set_panel_size(size: (f64, f64)) {
    if let Ok(mut s) = PANEL_SIZE.lock() {
        *s = Some(clamp_size(size));
    }
}

/// The size kept for next time (popsicle.json).
pub(crate) fn save_panel_size(app: &AppHandle) {
    let (w, h) = panel_size(app);
    use tauri_plugin_store::StoreExt;
    match app.store(STORE_FILE) {
        Ok(store) => {
            store.set(SIZE_KEY, json!({ "w": w, "h": h }));
            if let Err(e) = store.save() {
                warn!("Popsicle settings: failed to save their size: {e}");
            }
        }
        Err(e) => warn!("Popsicle settings: can't open {STORE_FILE}: {e}"),
    }
    info!("Popsicle settings: size {w}x{h}");
}

/// Back to the size they came with.
pub(crate) fn reset_panel_size(app: &AppHandle) {
    set_panel_size((PANEL_WIDTH, PANEL_HEIGHT));
    save_panel_size(app);
}

/// The size Settings show at now, in their frame over the bar (the screen
/// may leave less room than asked).
pub(crate) fn shown_size() -> Option<(f64, f64)> {
    let (_, frame) = PLACED.lock().ok().and_then(|p| *p)?;
    let view = LAST_FRAME.lock().ok().and_then(|f| *f)?;
    Some((frame.w, frame.h - view.bezel))
}

/// The window around `frame`, with room for its shadow, kept on `screen`
/// (macOS would move a window that leaves it, and the frame with it).
fn window_around(frame: Rect, screen: Rect) -> Rect {
    let left = (frame.x - FRAME_MARGIN).max(screen.x);
    let bottom = (frame.y - FRAME_MARGIN).max(screen.y);
    let right = (frame.x + frame.w + FRAME_MARGIN).min(screen.x + screen.w);
    let top = (frame.y + frame.h + FRAME_MARGIN).min(screen.y + screen.h);
    Rect {
        x: left,
        y: bottom,
        w: right - left,
        h: top - bottom,
    }
}

/// The frame's margins inside the window: left, top, right, bottom.
fn margins(window: Rect, frame: Rect) -> (f64, f64, f64, f64) {
    (
        frame.x - window.x,
        window.y + window.h - (frame.y + frame.h),
        window.x + window.w - (frame.x + frame.w),
        frame.y - window.y,
    )
}

/// Settings are in their frame over the bar.
pub(crate) fn is_framed() -> bool {
    FRAMED.load(Ordering::SeqCst)
}

/// Settings hold the bar where it is (framed): it isn't moved, hidden into
/// its tab or hung with the notepad meanwhile.
pub(crate) fn holds_bar() -> bool {
    is_framed()
}

/// The window around the frame and the frame (screen points, origin
/// bottom-left). The frame's bottom edge takes the bar in: it starts just
/// under the pill and Settings sit above it. None without room above the
/// bar for Settings at least `FRAMED_MIN_HEIGHT` tall.
#[derive(Clone, Copy, Debug, PartialEq)]
struct FramePlan {
    window: Rect,
    frame: Rect,
    bezel: f64,
}

fn frame_plan(area: Rect, screen: Rect, pill: Rect, size: (f64, f64)) -> Option<FramePlan> {
    let width = size
        .0
        .min(area.w - 2.0 * SCREEN_MARGIN)
        .max(pill.w + 2.0 * FRAME_SIDE);
    // One slab: the bottom edge is the bar itself, widened to Settings'
    // width, and the sheet rests right on it, with no edge around it.
    let bottom = pill.y.max(screen.y);
    let bezel = pill.y + pill.h - bottom;
    let top_limit = area.y + area.h - SCREEN_MARGIN;
    let room = top_limit - bottom - bezel;
    let screen_h = size.1.min(room);
    if screen_h < FRAMED_MIN_HEIGHT {
        return None;
    }
    let height = screen_h + bezel;
    let min_x = area.x + SCREEN_MARGIN;
    let max_x = (area.x + area.w - SCREEN_MARGIN - width).max(min_x);
    // Centered on the bar, inside the free area; but never leaving part
    // of the bar outside, near the screen's side.
    let x = (pill.x + pill.w / 2.0 - width / 2.0)
        .clamp(min_x, max_x)
        .min(pill.x - FRAME_SIDE_MIN)
        .max(pill.x + pill.w + FRAME_SIDE_MIN - width);
    let frame = Rect {
        x,
        y: bottom,
        w: width,
        h: height,
    };
    let window = window_around(frame, screen);
    Some(FramePlan {
        window,
        frame,
        bezel,
    })
}

/// The same place, give or take half a point.
fn same_rect(a: Rect, b: Rect) -> bool {
    (a.x - b.x).abs() < 0.5
        && (a.y - b.y).abs() < 0.5
        && (a.w - b.w).abs() < 0.5
        && (a.h - b.h).abs() < 0.5
}

/// A point on screen (origin bottom-left) in the window's page (top-left).
fn page_point(window: Rect, x: f64, y: f64) -> (f64, f64) {
    (x - window.x, window.y + window.h - y)
}

fn tell_frame(app: &AppHandle, view: FrameView) {
    if let Ok(mut last) = LAST_FRAME.lock() {
        *last = Some(view);
    }
    for label in ["main", BAR_LABEL] {
        if let Err(e) = app.emit_to(label, FRAME_EVENT, view) {
            warn!("Popsicle settings: failed to tell {label} about the frame: {e}");
        }
    }
    // The bar's native glass goes while only its keys show in the frame.
    super::refresh_bar_glass(app);
}

/// The page leaves the frame: Settings show as a window of their own.
fn unframe(app: &AppHandle) {
    if let Ok(mut last) = LAST_FRAME.lock() {
        *last = None;
    }
    if let Ok(mut placed) = PLACED.lock() {
        *placed = None;
    }
    if let Err(e) = app.emit_to("main", FRAME_OFF_EVENT, ()) {
        warn!("Popsicle settings: failed to tell the page: {e}");
    }
}

/// The frame's margins in its window (left, top, right, bottom), while
/// Settings show in it: carrying them with the bar (popsicle/carry.rs).
pub(crate) fn frame_margins() -> Option<(f64, f64, f64, f64)> {
    LAST_FRAME
        .lock()
        .ok()
        .and_then(|f| *f)
        .map(|v| (v.margin_left, v.margin_top, v.margin_right, v.margin_bottom))
}

/// The bar and Settings were carried together: the frame is placed again
/// around the bar. `bar_origin`: the bar window's origin now. The bar saves
/// where it is by itself only once nothing holds it (popsicle/mod.rs), so
/// quitting with Settings still open lost the move: it's saved here.
pub(crate) fn carried(app: &AppHandle, bar_origin: (f64, f64)) {
    if is_framed() {
        super::save_origin(app, bar_origin);
        follow_bar(app);
    }
}

/// Shows Settings in their frame over the bar. macOS may
/// move a window as it shows it: low on the screen, the frame's window came
/// up some 30 points and the bar's keys stood out of its bottom edge. It
/// goes back where the frame was drawn, now and once things have settled.
fn show_placed(app: &AppHandle) {
    crate::show_main_window_plain(app);
    let settle = |app: &AppHandle| {
        let handle = app.clone();
        if let Err(e) = app.run_on_main_thread(move || {
            #[cfg(target_os = "macos")]
            {
                mac::hold_still(&handle);
                mac::settle(&handle);
            }
            #[cfg(not(target_os = "macos"))]
            let _ = handle;
        }) {
            warn!("Popsicle settings: failed to reach the main thread: {e}");
        }
    };
    settle(app);
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(150));
        settle(&handle);
    });
}

/// The frame as it is now, for a page that (re)loads.
#[tauri::command]
#[specta::specta]
pub fn popsicle_settings_frame() -> Option<FrameView> {
    LAST_FRAME.lock().ok().and_then(|f| *f)
}

/// The page is about to show a dialog (`aside`), or it's gone: Settings
/// leave the bar's Space meanwhile, so it shows over them, and go back
/// in after (src/popsicle/settings/aside.ts).
#[tauri::command]
#[specta::specta]
pub fn popsicle_settings_aside(app: AppHandle, aside: bool) {
    ASIDE.store(aside, Ordering::SeqCst);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        if aside {
            if let Some(main) = super::nswindow::ns_window(&handle, "main") {
                crate::popsicle::space::leave(main);
            }
        } else {
            mac::hold_still(&handle);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = handle;
    });
    info!(
        "Popsicle settings: a dialog {}",
        if aside { "is up" } else { "is gone" }
    );
}

/// Framed Settings go back into the gear, then hide.
fn close_framed(app: &AppHandle) {
    if FRAME_CLOSING.swap(true, Ordering::SeqCst) {
        // Closed again after asking to reopen: they stay closed.
        REOPEN.store(false, Ordering::SeqCst);
        return;
    }
    REOPEN.store(false, Ordering::SeqCst);
    info!("Popsicle settings: back into the gear");
    let view = LAST_FRAME.lock().ok().and_then(|f| *f).map(|v| FrameView {
        open: false,
        animate: true,
        ..v
    });
    if let Some(view) = view {
        tell_frame(app, view);
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(FRAME_CLOSE);
        if let Some(window) = handle.get_webview_window("main") {
            let _ = window.hide();
        }
        FRAMED.store(false, Ordering::SeqCst);
        FRAME_CLOSING.store(false, Ordering::SeqCst);
        ASIDE.store(false, Ordering::SeqCst);
        super::refresh_bar_glass(&handle);
        crate::settings_window_hidden(&handle);
        // Pushed down to make room: back up where it was.
        #[cfg(target_os = "macos")]
        let pushed_back = PUSHED
            .lock()
            .ok()
            .and_then(|mut p| p.take())
            .map(|(home, pushed)| {
                let h = handle.clone();
                let _ = handle.run_on_main_thread(move || mac::push_back(&h, home, pushed));
            })
            .is_some();
        #[cfg(not(target_os = "macos"))]
        let pushed_back = false;
        // Asked for again while closing: out of the gear again (the
        // section asked for is already waiting, PENDING_SECTION); once the
        // bar is back up, or the frame would be placed around it on its
        // way and left behind.
        if REOPEN.swap(false, Ordering::SeqCst) {
            if pushed_back {
                std::thread::sleep(Duration::from_secs_f64(PUSH_SECONDS + 0.05));
            }
            info!("Popsicle settings: asked for again while closing, opening");
            let h = handle.clone();
            let _ = handle.run_on_main_thread(move || open_from_bar(&h, None));
        }
    });
}

/// Settings changed size (popsicle/resize.rs, on the main thread): the
/// frame is drawn again around the bar at the new size. False if there's
/// no room for it.
pub(crate) fn reframe(app: &AppHandle) -> bool {
    if !is_framed() || FRAME_CLOSING.load(Ordering::SeqCst) {
        return false;
    }
    #[cfg(target_os = "macos")]
    return mac::frame_place(app, false);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        false
    }
}

/// The bar changed size: the frame follows it (no animation). Closed when
/// there's no longer room for it above the bar.
pub fn follow_bar(app: &AppHandle) {
    if !is_framed() || FRAME_CLOSING.load(Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        if !mac::frame_place(&handle, false) {
            close_framed(&handle);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = handle;
    });
}

/// Settings open over the bar once onboarding is done and the bar is there,
/// on the screen: with Popsicle out in its place the bar is hidden, and a
/// frame around it would be an invisible window taking the clicks.
fn available(app: &AppHandle) -> bool {
    cfg!(target_os = "macos")
        && super::bar_replaces_main_window(&crate::settings::get_settings(app))
        && app.get_webview_window(BAR_LABEL).is_some()
        && !super::buddy::is_shown()
}

fn main_visible(app: &AppHandle) -> bool {
    app.get_webview_window("main")
        .and_then(|w| w.is_visible().ok())
        .unwrap_or(false)
}

/// The section Settings were last asked to open on, until the page takes
/// it: a hidden page may not get to the event before it shows.
static PENDING_SECTION: Mutex<Option<String>> = Mutex::new(None);

/// Asks the page to switch to `section`, now and when it next shows.
fn switch_section(app: &AppHandle, section: &str) {
    if let Ok(mut pending) = PENDING_SECTION.lock() {
        *pending = Some(section.to_string());
    }
    if let Err(e) = app.emit_to("main", super::SHOW_SECTION_EVENT, section) {
        warn!("Popsicle settings: failed to switch section: {e}");
    }
}

/// The page, shown or focused: the section it was asked for, once.
#[tauri::command]
#[specta::specta]
pub fn popsicle_take_section() -> Option<String> {
    PENDING_SECTION.lock().ok().and_then(|mut p| p.take())
}

/// Shows Settings over the bar (every way of opening them goes through
/// here). False when there's no bar to open them over: shown as a plain
/// window.
pub fn open_over_bar(app: &AppHandle, section: Option<String>) -> bool {
    if !available(app) {
        return false;
    }
    if let Some(section) = &section {
        switch_section(app, section);
    }
    if is_framed() {
        if FRAME_CLOSING.load(Ordering::SeqCst) {
            // Going back into the gear: they come out again after.
            REOPEN.store(true, Ordering::SeqCst);
            return true;
        }
        // Already out of the gear: just shown and focused again.
        show_placed(app);
        return true;
    }
    if opening() {
        return true;
    }
    if main_visible(app) {
        // Shown as a plain window before the bar was there (onboarding).
        return false;
    }
    set_opening(true);
    // The notepad and the Freezer hang from the bar: they close first.
    super::notepad::set_open(app, false);
    super::freezer::set_open(app, false, None);
    let was_collapsed = super::bar_collapsed();
    let app = app.clone();
    std::thread::spawn(move || {
        if was_collapsed {
            // Out of the tab first.
            super::set_collapsed(&app, false);
            std::thread::sleep(Duration::from_millis(240));
        }
        let handle = app.clone();
        if let Err(e) = app.run_on_main_thread(move || {
            #[cfg(target_os = "macos")]
            {
                // Not enough room over the bar: it goes down first, then
                // Settings come out of the gear over it.
                if let Some(wait) = mac::push_down(&handle) {
                    let later = handle.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(Duration::from_secs_f64(wait));
                        let h = later.clone();
                        let _ = later.run_on_main_thread(move || {
                            set_opening(false);
                            if mac::frame_place(&h, true) {
                                let shown = h.clone();
                                std::thread::spawn(move || {
                                    std::thread::sleep(FRAME_SHOW_DELAY);
                                    show_placed(&shown);
                                });
                            } else {
                                open_as_window(&h, was_collapsed);
                            }
                        });
                    });
                    return;
                }
                // Out of the gear, over the bar; with no room above it
                // even low on the screen, a window of their own.
                set_opening(false);
                if mac::frame_place(&handle, true) {
                    let shown = handle.clone();
                    std::thread::spawn(move || {
                        std::thread::sleep(FRAME_SHOW_DELAY);
                        show_placed(&shown);
                    });
                } else {
                    open_as_window(&handle, was_collapsed);
                }
            }
        }) {
            set_opening(false);
            warn!("Popsicle settings: failed to reach the main thread: {e}");
        }
    });
    true
}

/// No room for the frame, even with the bar pushed down: Settings open as
/// a window of their own, and the bar goes back as it was (up where it
/// was, into its tab if it was there). The gear's place is forgotten, or
/// the next frame would grow out of it wherever the bar is by then.
#[cfg(target_os = "macos")]
fn open_as_window(app: &AppHandle, was_collapsed: bool) {
    forget_gear();
    let pushed = PUSHED.lock().ok().and_then(|mut p| p.take());
    if let Some((home, to)) = pushed {
        mac::push_back(app, home, to);
    }
    if was_collapsed {
        let handle = app.clone();
        std::thread::spawn(move || {
            if pushed.is_some() {
                // Back up first (PUSH_SECONDS), then into the tab.
                std::thread::sleep(Duration::from_millis(350));
            }
            super::set_collapsed(&handle, true);
        });
    }
    show_full_window(app);
}

fn forget_gear() {
    if let Ok(mut gear) = GEAR.lock() {
        *gear = None;
    }
}

/// Settings were asked to close: framed, they go back into the gear. False
/// when they weren't framed.
pub fn close_over_bar(app: &AppHandle) -> bool {
    if !is_framed() {
        return false;
    }
    close_framed(app);
    true
}

/// The window as a window of its own, at full size, for the screens that
/// aren't Settings (permissions after an update, the model update): never
/// the bar's small panel, where they were cut short.
pub fn show_full_window(app: &AppHandle) {
    unframe(app);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        if let Some(main) = super::nswindow::ns_window(&handle, "main") {
            mac::window_style(main);
        }
        #[cfg(not(target_os = "macos"))]
        let _ = handle;
    });
    crate::show_main_window_plain(app);
}

/// Opens Settings out of the bar, or closes them if they're open (the bar's
/// gear, the shortcut).
pub fn toggle_from_bar(app: &AppHandle, section: Option<String>) {
    // Still visible while going back into the gear: a click then opens
    // them again, as it would a moment later.
    if main_visible(app) && !FRAME_CLOSING.load(Ordering::SeqCst) {
        // Like the window's close button: framed, they go back into the
        // gear; and the Dock icon goes.
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.close();
        }
        return;
    }
    open_from_bar(app, section);
}

/// Shows Settings (on `section`, if given): over the bar, or as a plain
/// window when there's no bar yet.
pub fn open_from_bar(app: &AppHandle, section: Option<String>) {
    if open_over_bar(app, section.clone()) {
        return;
    }
    // Not out of the gear: its place is for no one.
    forget_gear();
    if let Some(section) = &section {
        switch_section(app, section);
    }
    // A window of its own: out of the frame's look if it was in it
    // (transparent, borderless), or nothing would show.
    show_full_window(app);
}

/// The bar's gear: opens Settings, or closes them when they're open.
/// `origin_x`/`origin_y`: the gear, risen over the bar, in bar-window
/// points from the top-left: Settings grow out of it.
#[tauri::command]
#[specta::specta]
pub fn popsicle_toggle_settings(app: AppHandle, origin_x: Option<f64>, origin_y: Option<f64>) {
    if let (Some(x), Some(y)) = (origin_x, origin_y) {
        if x.is_finite() && y.is_finite() {
            if let Ok(mut gear) = GEAR.lock() {
                *gear = Some((x, y));
            }
        }
    }
    toggle_from_bar(&app, Some("home".to_string()));
}

/// Makes Settings come to the current Space when shown (every show path
/// calls this first).
pub fn follow_space(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            if let Some(window) = super::nswindow::ns_window(&handle, "main") {
                mac::bring_to_this_space(window);
            }
        });
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// Opens Settings, from the bar (the "open settings" shortcut).
pub struct OpenSettingsAction;

impl crate::actions::ShortcutAction for OpenSettingsAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        if super::guide::holds(app, "settings") {
            return;
        }
        toggle_from_bar(app, None);
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {}
}

#[cfg(target_os = "macos")]
mod mac {
    use objc2_app_kit::{
        NSColor, NSWindow, NSWindowButton, NSWindowCollectionBehavior, NSWindowStyleMask,
        NSWindowTitleVisibility,
    };
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use tauri::AppHandle;

    use super::Rect;
    use crate::popsicle::nswindow::ns_window;
    use crate::popsicle::BAR_LABEL;

    fn ns_rect(r: Rect) -> NSRect {
        NSRect::new(NSPoint::new(r.x, r.y), NSSize::new(r.w, r.h))
    }

    fn rect(r: NSRect) -> Rect {
        Rect {
            x: r.origin.x,
            y: r.origin.y,
            w: r.size.width,
            h: r.size.height,
        }
    }

    /// Before it's shown: on every Space, full-screen apps included (so it
    /// comes along when you switch, and macOS needn't switch to a desktop
    /// to show it); if it's open somewhere it isn't drawn here, it's taken
    /// off first, so showing it puts it here.
    pub(super) fn bring_to_this_space(window: &NSWindow) {
        let behavior = window
            .collectionBehavior()
            .difference(NSWindowCollectionBehavior::MoveToActiveSpace)
            | NSWindowCollectionBehavior::CanJoinAllSpaces
            | NSWindowCollectionBehavior::FullScreenAuxiliary;
        window.setCollectionBehavior(behavior);
        if window.isVisible() && !window.isOnActiveSpace() {
            window.orderOut(None);
        }
        if !window.isVisible() {
            // Whatever an earlier slide left, it shows whole.
            window.setAlphaValue(1.0);
        }
    }

    /// Framed, Settings are a panel of the bar: no title bar or traffic
    /// lights, not moved or resized on their own (the bar's gear closes
    /// them, as does the ✕ among the section keys).
    fn panel_style(window: &NSWindow) {
        let mask = (window.styleMask() | NSWindowStyleMask::FullSizeContentView)
            .difference(NSWindowStyleMask::Resizable | NSWindowStyleMask::Miniaturizable);
        window.setStyleMask(mask);
        window.setTitlebarAppearsTransparent(true);
        window.setTitleVisibility(NSWindowTitleVisibility::Hidden);
        for button in [
            NSWindowButton::CloseButton,
            NSWindowButton::MiniaturizeButton,
            NSWindowButton::ZoomButton,
        ] {
            if let Some(view) = window.standardWindowButton(button) {
                view.setHidden(true);
            }
        }
        window.setMovable(false);
        window.setContentMinSize(NSSize::new(320.0, 240.0));
        super::PANEL.store(true, std::sync::atomic::Ordering::SeqCst);
    }

    /// Back to a window of its own, Handy's size, centered (undoes
    /// `panel_style`; nothing to do if it isn't the panel).
    pub(super) fn window_style(window: &NSWindow) {
        if !super::PANEL.swap(false, std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        let mask =
            (window.styleMask() | NSWindowStyleMask::Resizable | NSWindowStyleMask::Miniaturizable)
                .difference(NSWindowStyleMask::FullSizeContentView);
        window.setStyleMask(mask);
        window.setTitlebarAppearsTransparent(false);
        window.setTitleVisibility(NSWindowTitleVisibility::Visible);
        for button in [
            NSWindowButton::CloseButton,
            NSWindowButton::MiniaturizeButton,
            NSWindowButton::ZoomButton,
        ] {
            if let Some(view) = window.standardWindowButton(button) {
                view.setHidden(false);
            }
        }
        window.setMovable(true);
        // Out of the frame: a window of its own again, among the others
        // (the bar's Space is drawn over every window).
        crate::popsicle::space::leave(window);
        window.setHasShadow(true);
        window.setLevel(NORMAL_LEVEL);
        let (width, height) = crate::utils::MAIN_WINDOW_SIZE;
        let size = NSSize::new(width, height);
        window.setContentMinSize(size);
        window.setContentSize(size);
        window.setAlphaValue(1.0);
        window.center();
    }

    /// The web page stops painting white behind its own background (as a
    /// transparent window's would), so outside the frame shows the desktop.
    fn clear_page_background(app: &AppHandle) {
        use tauri::Manager;
        let Some(window) = app.get_webview_window("main") else {
            return;
        };
        let result = window.with_webview(|webview| {
            let view = webview.inner() as *mut objc2::runtime::AnyObject;
            if view.is_null() {
                return;
            }
            let no = objc2_foundation::NSNumber::new_bool(false);
            let key = objc2_foundation::NSString::from_str("drawsBackground");
            // SAFETY: `inner` is the live WKWebView of this window, on the
            // main thread; `drawsBackground` is the key Tauri itself sets
            // for transparent webviews.
            unsafe {
                let _: () = objc2::msg_send![&*view, setValue: &*no, forKey: &*key];
            }
        });
        if let Err(e) = result {
            log::warn!("Popsicle settings: can't clear the page background: {e}");
        }
    }

    /// AppKit's normal and floating window levels.
    const NORMAL_LEVEL: isize = 0;
    const FLOATING_LEVEL: isize = 3;

    /// Not enough room over the bar for Settings at their size: the bar
    /// glides down as far as needed (never under the screen's free area),
    /// so they open over it. Gives how long to wait for it; None if the
    /// bar stays.
    pub(super) fn push_down(app: &AppHandle) -> Option<f64> {
        let bar = ns_window(app, BAR_LABEL)?;
        let (screen, layout) = (bar.screen()?, crate::popsicle::current_layout()?);
        if !bar.isVisible() {
            return None;
        }
        let bar_frame = rect(bar.frame());
        let pill_y = bar_frame.y + layout.inset_bottom;
        let pill_h = bar_frame.h - layout.inset_top - layout.inset_bottom;
        let area = rect(screen.visibleFrame());
        let top_limit = area.y + area.h - super::SCREEN_MARGIN;
        let floor = area.y + super::PUSH_FLOOR;
        // As tall as they're set, or as the screen allows.
        let want = super::panel_size(app).1.min(top_limit - floor - pill_h);
        let room = top_limit - pill_y - pill_h;
        if room >= want - 1.0 {
            return None;
        }
        let to_pill = (top_limit - want - pill_h).max(floor);
        let dy = pill_y - to_pill;
        if dy < 2.0 {
            return None;
        }
        let home = (bar_frame.x, bar_frame.y);
        let to = (bar_frame.x, bar_frame.y - dy);
        log::info!("Popsicle settings: no room over the bar, it goes down {dy:.0} points");
        if let Ok(mut pushed) = super::PUSHED.lock() {
            *pushed = Some((home, to));
        }
        crate::popsicle::glide_bar(app, to, super::PUSH_SECONDS);
        Some(super::PUSH_SECONDS + 0.04)
    }

    /// Settings closed: the bar they pushed down goes back up, unless it
    /// was moved meanwhile (carried with Settings).
    pub(super) fn push_back(app: &AppHandle, home: (f64, f64), pushed: (f64, f64)) {
        let Some(bar) = ns_window(app, BAR_LABEL) else {
            return;
        };
        let now = bar.frame().origin;
        if (now.x - pushed.0).abs() > 2.0 || (now.y - pushed.1).abs() > 2.0 {
            log::info!("Popsicle settings: the bar was moved, it stays");
            return;
        }
        crate::popsicle::glide_bar(app, home, super::PUSH_SECONDS);
    }

    /// Framed Settings over the bar: plans the frame around the bar as it
    /// is now and puts the window there, telling the page (growing out of
    /// the gear when `opening`). False without room above the bar.
    pub(super) fn frame_place(app: &AppHandle, opening: bool) -> bool {
        let Some(bar) = ns_window(app, BAR_LABEL) else {
            return false;
        };
        let (Some(screen), Some(layout)) = (bar.screen(), crate::popsicle::current_layout()) else {
            return false;
        };
        if !bar.isVisible() {
            return false;
        }
        let bar_frame = rect(bar.frame());
        let pill = Rect {
            x: bar_frame.x + layout.inset_left,
            y: bar_frame.y + layout.inset_bottom,
            w: bar_frame.w - layout.inset_left - layout.inset_right,
            h: bar_frame.h - layout.inset_top - layout.inset_bottom,
        };
        let Some(plan) = super::frame_plan(
            rect(screen.visibleFrame()),
            rect(screen.frame()),
            pill,
            super::panel_size(app),
        ) else {
            log::info!("Popsicle settings: no room above the bar for the frame");
            return false;
        };
        let Some(main) = ns_window(app, "main") else {
            return false;
        };
        // Where it grows from: the gear, risen over the bar, or the top of
        // the bar's middle.
        let gear = super::GEAR.lock().ok().and_then(|mut g| g.take());
        let (gx, gy) = gear
            .map(|(x, y)| (bar_frame.x + x, bar_frame.y + bar_frame.h - y))
            .unwrap_or((pill.x + pill.w / 2.0, pill.y + pill.h));

        if opening {
            log::info!("Popsicle settings: out of the gear, {plan:?}");
            super::FRAMED.store(true, std::sync::atomic::Ordering::SeqCst);
            // The page draws the frame and its shadow; the rest is clear.
            // Over other apps' windows, under the bar (and system dialogs).
            clear_for_frame(app, main);
        }
        main.setFrame_display(ns_rect(plan.window), true);
        main.setAlphaValue(1.0);
        // Where the window really is (macOS may have nudged it): the frame
        // is drawn from there, so it lines up with the bar.
        let window = rect(main.frame());
        if let Ok(mut placed) = super::PLACED.lock() {
            *placed = Some((window, plan.frame));
        }
        let (origin_x, origin_y) = if opening {
            super::page_point(window, gx, gy)
        } else {
            // Following the bar: the same gear, moved with the frame.
            super::LAST_FRAME
                .lock()
                .ok()
                .and_then(|f| f.map(|v| (v.origin_x, v.origin_y)))
                .unwrap_or_else(|| super::page_point(window, gx, gy))
        };
        let (margin_left, margin_top, margin_right, margin_bottom) =
            super::margins(window, plan.frame);
        super::tell_frame(
            app,
            super::FrameView {
                open: true,
                animate: opening,
                origin_x,
                origin_y,
                margin_left,
                margin_top,
                margin_right,
                margin_bottom,
                bezel: plan.bezel,
                bar_left: pill.x - plan.frame.x,
                bar_width: pill.w,
            },
        );
        true
    }

    /// In their frame, Settings go in the bar's Space, so they
    /// don't slide away when you swipe to another Space and leave the bar
    /// (only its keys, in the frame) alone; not while a dialog is up.
    pub(super) fn hold_still(app: &AppHandle) {
        if !super::holds_bar() || super::ASIDE.load(std::sync::atomic::Ordering::SeqCst) {
            return;
        }
        if let Some(main) = ns_window(app, "main").filter(|m| m.isVisible()) {
            crate::popsicle::space::join(main);
        }
    }

    /// The framed window back where the frame was drawn, if macOS moved it
    /// as it showed it; if it won't go, the frame is drawn where it is.
    pub(super) fn settle(app: &AppHandle) {
        if !super::is_framed() {
            return;
        }
        if crate::popsicle::carry::is_carrying() || crate::popsicle::resize::is_resizing() {
            return;
        }
        let Some((drawn, frame)) = super::PLACED.lock().ok().and_then(|p| *p) else {
            return;
        };
        let Some(main) = ns_window(app, "main") else {
            return;
        };
        if !main.isVisible() {
            return;
        }
        let now = rect(main.frame());
        if super::same_rect(now, drawn) {
            return;
        }
        main.setFrame_display(ns_rect(drawn), true);
        let after = rect(main.frame());
        log::info!(
            "Popsicle settings: macOS moved the frame's window to {now:?} as it showed it, back to {after:?}"
        );
        if super::same_rect(after, drawn) {
            return;
        }
        // It stays where macOS wants it: the frame follows, in the window.
        if let Ok(mut placed) = super::PLACED.lock() {
            *placed = Some((after, frame));
        }
        let Some(view) = super::LAST_FRAME.lock().ok().and_then(|f| *f) else {
            return;
        };
        let (margin_left, margin_top, margin_right, margin_bottom) = super::margins(after, frame);
        super::tell_frame(
            app,
            super::FrameView {
                animate: false,
                origin_x: view.origin_x - (after.x - drawn.x),
                origin_y: view.origin_y + (after.y + after.h) - (drawn.y + drawn.h),
                margin_left,
                margin_top,
                margin_right,
                margin_bottom,
                ..view
            },
        );
    }

    /// The page stops painting behind the frame, the window goes clear and
    /// floats over other apps' windows, under the bar.
    fn clear_for_frame(app: &AppHandle, main: &NSWindow) {
        panel_style(main);
        main.setOpaque(false);
        main.setBackgroundColor(Some(&NSColor::clearColor()));
        main.setHasShadow(false);
        clear_page_background(app);
        main.setLevel(FLOATING_LEVEL);
        bring_to_this_space(main);
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const DEFAULT_SIZE: (f64, f64) = (PANEL_WIDTH, PANEL_HEIGHT);

    // A 1440×900 MacBook screen, and its visible area above the Dock.
    const SCREEN: Rect = Rect {
        x: 0.0,
        y: 0.0,
        w: 1440.0,
        h: 900.0,
    };
    const AREA: Rect = Rect {
        x: 0.0,
        y: 60.0,
        w: 1440.0,
        h: 815.0,
    };

    fn pill_at(y: f64) -> Rect {
        Rect {
            x: 540.0,
            y,
            w: 400.0,
            h: 56.0,
        }
    }

    #[test]
    fn the_frame_holds_the_bar_in_its_bottom_edge() {
        let pill = pill_at(132.0);
        let p =
            frame_plan(AREA, SCREEN, pill, DEFAULT_SIZE).expect("room above a bar at the bottom");
        // The bar is the frame's bottom edge, centered.
        assert_eq!(p.frame.y, pill.y);
        assert!(p.frame.x <= pill.x && p.frame.x + p.frame.w >= pill.x + pill.w);
        assert!((p.frame.x + p.frame.w / 2.0 - (pill.x + pill.w / 2.0)).abs() < 0.5);
        assert_eq!(p.bezel, pill.h);
        // Settings at full size right on it, on screen.
        assert_eq!(p.frame.h, PANEL_HEIGHT + p.bezel);
        assert!(p.frame.y + p.frame.h <= AREA.y + AREA.h - SCREEN_MARGIN);
        // The window is the frame with room for its shadow.
        assert_eq!(p.window.w, p.frame.w + 2.0 * FRAME_MARGIN);
        assert_eq!(p.window.y, p.frame.y - FRAME_MARGIN);
    }

    #[test]
    fn a_bar_at_the_very_bottom_stays_inside_the_frame() {
        // The pill 4 pt above the screen's bottom edge (over the Dock).
        let pill = Rect {
            x: 540.0,
            y: 4.0,
            w: 400.0,
            h: 56.0,
        };
        let p = frame_plan(AREA, SCREEN, pill, DEFAULT_SIZE).expect("room above");
        // Window and frame on screen: macOS has nothing to move.
        assert!(p.window.y >= SCREEN.y && p.frame.y >= SCREEN.y);
        // The bar still inside, the bezel reaching under it.
        assert!(p.frame.y <= pill.y);
        assert!(p.frame.y + p.bezel >= pill.y + pill.h);
        let (_, top, _, bottom) = margins(p.window, p.frame);
        assert!(bottom >= 0.0 && top >= 0.0);
    }

    #[test]
    fn a_bar_at_the_side_stays_inside_the_frame() {
        // A long bar against the screen's right edge.
        let pill = Rect {
            x: 1000.0,
            y: 132.0,
            w: 434.0,
            h: 56.0,
        };
        let p = frame_plan(AREA, SCREEN, pill, DEFAULT_SIZE).expect("room above");
        assert!(p.frame.x <= pill.x, "{p:?}");
        assert!(p.frame.x + p.frame.w >= pill.x + pill.w, "{p:?}");
        assert!(p.window.x + p.window.w <= SCREEN.x + SCREEN.w);
    }

    #[test]
    fn a_bar_high_up_gets_smaller_settings_then_none() {
        // Less room: Settings shorter, but still framed.
        let pill = pill_at(220.0);
        let p = frame_plan(AREA, SCREEN, pill, DEFAULT_SIZE).expect("still room");
        assert!(p.frame.h - p.bezel < PANEL_HEIGHT);
        assert!(p.frame.y + p.frame.h <= AREA.y + AREA.h - SCREEN_MARGIN + 0.01);
        // A bar near the top: no frame (a window of their own instead).
        let pill = pill_at(600.0);
        assert_eq!(frame_plan(AREA, SCREEN, pill, DEFAULT_SIZE), None);
    }

    #[test]
    fn the_gear_in_page_points() {
        let window = Rect {
            x: 100.0,
            y: 50.0,
            w: 400.0,
            h: 300.0,
        };
        assert_eq!(page_point(window, 150.0, 330.0), (50.0, 20.0));
    }

    #[test]
    fn a_smaller_size_makes_a_smaller_frame() {
        let pill = Rect {
            x: 520.0,
            y: 80.0,
            w: 400.0,
            h: 56.0,
        };
        let big = frame_plan(AREA, SCREEN, pill, DEFAULT_SIZE).expect("room");
        let small = frame_plan(AREA, SCREEN, pill, (560.0, 450.0)).expect("room");
        assert_eq!(small.frame.w, 560.0);
        assert_eq!(small.frame.h, big.frame.h - (PANEL_HEIGHT - 450.0));
        // Still centered on the bar, its bottom edge still around it.
        assert_eq!(small.frame.x + small.frame.w / 2.0, pill.x + pill.w / 2.0);
        assert_eq!(small.frame.y, big.frame.y);
    }

    #[test]
    fn a_size_never_goes_below_the_least_nor_past_the_screen() {
        assert_eq!(
            clamp_size((100.0, 100.0)),
            (PANEL_MIN_WIDTH, PANEL_MIN_HEIGHT)
        );
        let pill = Rect {
            x: 520.0,
            y: 80.0,
            w: 400.0,
            h: 56.0,
        };
        let huge = frame_plan(AREA, SCREEN, pill, (5000.0, 5000.0)).expect("room");
        assert_eq!(huge.frame.w, AREA.w - 2.0 * SCREEN_MARGIN);
        assert!(huge.frame.y + huge.frame.h <= AREA.y + AREA.h - SCREEN_MARGIN);
    }
}
