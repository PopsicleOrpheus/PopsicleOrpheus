//! The Freezer (docs/PREMI.md): the mascot's home, where the rewards are
//! things in a room (a wardrobe with a mirror, paintings, a trophy cabinet,
//! a porthole with the season outside).
//!
//! It takes the bar in: the room opens over the bar, and the bar sits in the
//! Freezer's base, under the floor, its keys still working. On the bar the
//! Freezer's key rises and opens, the mascot jumps into it (tugging the
//! bar), and the room grows out of that key (`Bar.tsx`, `freezer/`).
//!
//! A child panel of the bar, like the notepad: it moves with the bar, sits
//! under it (the bar is drawn over the base), never takes the keyboard. One
//! thing hangs from the bar at a time: opening it closes the notepad, and
//! the other way round; it closes when Settings dock to the bar, and stays
//! open while you dictate from the bar in its base. The page gets no mouse moves while another app is in
//! front, so the pointer comes from the bar's poller (`tick`), and the hand
//! cursor over the things you can touch is set from here.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use log::{error, info, warn};
use serde_json::json;
use tauri::{AppHandle, Emitter, Manager};

use super::BAR_LABEL;

pub const FREEZER_LABEL: &str = "popsicle_freezer";
/// `bool`, to the bar and the Freezer: open or closed.
const OPEN_EVENT: &str = "popsicle-freezer-open";
/// To the Freezer and the bar, before it opens: `{ originX, originY, base }`,
/// where the room grows from (the key, risen over the bar, in Freezer page
/// points) and how tall its base is (where the bar sits, only its keys
/// showing; 0 when the room had to go under the bar).
const STAGE_EVENT: &str = "popsicle-freezer-stage";
/// To the Freezer: `{ x, y }` (page points) or `null`, where the pointer is.
const POINTER_EVENT: &str = "popsicle-freezer-pointer";
/// To the bar: the Freezer didn't open, there's no room above the bar to
/// take it in (it says so in a bubble).
const NO_ROOM_EVENT: &str = "popsicle-freezer-no-room";

/// The room itself, above the base, at the medium size.
const ROOM_WIDTH: f64 = 640.0;
const ROOM_HEIGHT: f64 = 430.0;
/// How big the Freezer is (Settings → Bar and look → Mascot, "freezerSize"
/// in popsicle.json): how many times the medium room. Match
/// `freezer/useFreezerSize.ts`.
const SIZE_KEY: &str = "freezerSize";
const STORE_FILE: &str = "popsicle.json";
static ROOM_SCALE: AtomicU64 = AtomicU64::new(0x3FF0_0000_0000_0000); // 1.0

fn size_scale(size: &str) -> f64 {
    match size {
        "small" => 0.85,
        "large" => 1.2,
        _ => 1.0,
    }
}

fn room_scale() -> f64 {
    f64::from_bits(ROOM_SCALE.load(Ordering::Relaxed))
}

/// The widest the open Freezer has been: it doesn't narrow again while open,
/// so a bar that changes width (the dictation's keys, Paolo 25 Nov: the
/// room jumped and zoomed at each dictation) leaves the room as it is.
static WIDEST: AtomicU64 = AtomicU64::new(0);

fn widest() -> f64 {
    f64::from_bits(WIDEST.load(Ordering::Relaxed))
}

fn room_width() -> f64 {
    ROOM_WIDTH * room_scale()
}

fn room_height() -> f64 {
    ROOM_HEIGHT * room_scale()
}

/// The size chosen in Settings, read again.
fn load_size(app: &AppHandle) {
    use tauri_plugin_store::StoreExt;
    let scale = app
        .store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(SIZE_KEY))
        .and_then(|v| v.as_str().map(size_scale))
        .unwrap_or(1.0);
    ROOM_SCALE.store(scale.to_bits(), Ordering::Relaxed);
    WIDEST.store(0, Ordering::Relaxed);
}

/// The page: the Freezer's size changed in Settings; an open Freezer takes
/// it at once.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_resize(app: AppHandle) {
    load_size(&app);
    if is_open() {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || follow_bar(&handle));
    }
}
/// The page's margin around the room (its shadow).
const PAGE_MARGIN: f64 = 10.0;
/// Room in the base around the bar's pill.
const BASE_PAD: f64 = 6.0;
/// The base is at least this much wider than the pill on each side.
const BASE_SIDE: f64 = 26.0;
/// Space kept from the edges of the screen.
const MARGIN: f64 = 12.0;
/// The longest the page's film takes to fold the room back into the key
/// (freezer/film.ts) before the window goes anyway; it says when it's done
/// (`popsicle_freezer_film`).
const CLOSE_MS: u64 = 2200;
/// To the bar: the film is done, the room is in (it comes out of its key
/// into the room's base), or the room is folded away (out onto the screen).
const INSIDE_EVENT: &str = "popsicle-freezer-inside";
const OUTSIDE_EVENT: &str = "popsicle-freezer-outside";
/// Time for a bar coming out of its tab before the Freezer opens over it.
const AFTER_SLIDE_MS: u64 = 240;

static OPEN: AtomicBool = AtomicBool::new(false);
/// Closed, and the page's film still folding the room away.
static CLOSING: AtomicBool = AtomicBool::new(false);
/// The page says the pointer is on something you can touch.
static HAND: AtomicBool = AtomicBool::new(false);
/// Where the room grows from: the key, in bar-window points from the
/// top-left.
static ORIGIN: Mutex<Option<(f64, Option<f64>)>> = Mutex::new(None);
/// Where the room grows from and how tall its base is (`STAGE_EVENT`).
#[derive(Clone, Copy, Debug, serde::Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct FreezerStage {
    pub origin_x: f64,
    pub origin_y: f64,
    pub base: f64,
}

/// The last stage told, for a page that loads after it was sent.
static LAST_STAGE: Mutex<Option<FreezerStage>> = Mutex::new(None);
/// Time for Settings to slide away and the bar to lie down before the
/// Freezer opens instead.
const AFTER_SETTINGS_MS: u64 = 1300;

pub fn is_open() -> bool {
    OPEN.load(Ordering::SeqCst)
}

fn emit_open(app: &AppHandle, open: bool) {
    for label in [BAR_LABEL, FREEZER_LABEL] {
        let _ = app.emit_to(label, OPEN_EVENT, open);
    }
}

/// Opens or closes the Freezer; `origin`: the key it was opened from, in
/// bar-window points from the top-left (the room grows out of it).
pub fn set_open(app: &AppHandle, open: bool, origin: Option<(f64, Option<f64>)>) {
    if is_open() == open {
        return;
    }
    // Its room stands on the bar: with Popsicle out instead, the bar first.
    if open {
        if let Some(wait) = super::buddy::bring_bar_back(app) {
            let handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(wait);
                set_open(&handle, true, origin);
            });
            return;
        }
    }
    if open && super::settings_window::holds_bar() {
        // Settings go first (the bar lies down again), then the Freezer.
        info!("Popsicle Freezer: closing Settings first");
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.close();
        }
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(AFTER_SETTINGS_MS));
            let waited = std::time::Instant::now();
            while super::settings_window::holds_bar() && waited.elapsed() < Duration::from_secs(3) {
                std::thread::sleep(Duration::from_millis(100));
            }
            // Still there: it gives up, as the notepad does. Asking again
            // would close them again and wait again, every few seconds.
            if super::settings_window::holds_bar() {
                warn!("Popsicle Freezer: Settings didn't close, it doesn't open");
                emit_open(&handle, false);
                return;
            }
            set_open(&handle, true, None);
        });
        return;
    }
    info!("Popsicle Freezer: {}", if open { "open" } else { "closed" });
    if open {
        WIDEST.store(0, Ordering::Relaxed);
        load_size(app);
    }
    OPEN.store(open, Ordering::SeqCst);
    // The bar's native glass goes while only its keys show.
    super::refresh_bar_glass(app);
    if !open {
        HAND.store(false, Ordering::SeqCst);
        CLOSING.store(true, Ordering::SeqCst);
        emit_open(app, false);
        // The page folds the room back into the key first, and says when.
        let handle = app.clone();
        std::thread::spawn(move || {
            wait_closed();
            finish_close(&handle);
        });
        return;
    }
    CLOSING.store(false, Ordering::SeqCst);
    if let Ok(mut o) = ORIGIN.lock() {
        *o = origin;
    }
    if super::is_collapsed() {
        super::set_collapsed(app, false);
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(Duration::from_millis(AFTER_SLIDE_MS));
            if is_open() {
                mac::show(&handle);
            }
        });
    } else {
        mac::show(app);
    }
}

/// The room is folded away (or it took too long): the window goes, and the
/// bar comes back out of its key.
fn finish_close(app: &AppHandle) {
    if !CLOSING.swap(false, Ordering::SeqCst) || is_open() {
        return;
    }
    mac::hide(app);
    let _ = app.emit_to(BAR_LABEL, OUTSIDE_EVENT, ());
}

/// Waits, at most `CLOSE_MS`, for the page to fold the room away.
pub(super) fn wait_closed() {
    let started = std::time::Instant::now();
    while CLOSING.load(Ordering::SeqCst) && started.elapsed() < Duration::from_millis(CLOSE_MS) {
        std::thread::sleep(Duration::from_millis(20));
    }
}

/// The page's film (freezer/film.ts) is done: `"inside"`, the room is in;
/// `"closed"`, it's folded back into the key.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_film(app: AppHandle, phase: String) {
    match phase.as_str() {
        "inside" => {
            if is_open() {
                let _ = app.emit_to(BAR_LABEL, INSIDE_EVENT, ());
            }
        }
        "closed" => finish_close(&app),
        _ => {}
    }
}

/// The bar changed size or place: the open Freezer stays around it.
pub fn follow_bar(app: &AppHandle) {
    if is_open() {
        mac::replace(app);
    }
}

/// Every pointer tick of the bar (main thread): where the pointer is on the
/// Freezer, and the hand cursor over the things you can touch.
pub fn tick(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    mac::tick(app);
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// The bar's Freezer key and the Rewards page: open (`originX`: the key, in
/// bar-window points) or close.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_set_open(
    app: AppHandle,
    open: bool,
    origin_x: Option<f64>,
    origin_y: Option<f64>,
) {
    let origin = origin_x
        .filter(|x| x.is_finite())
        .map(|x| (x, origin_y.filter(|y| y.is_finite())));
    set_open(&app, open, origin);
}

/// Whether it's open, for a page that (re)loads.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_open() -> bool {
    is_open()
}

/// The stage of the last opening (`{ originX, originY, base }`), for a page
/// that loaded too late to hear it.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_stage() -> Option<FreezerStage> {
    LAST_STAGE.lock().ok().and_then(|s| *s)
}

/// Whether there's room above the bar for the room with the bar in its
/// base: the bar asks before its key's animation. A bar hidden in its tab
/// comes out first; it's checked again then (`show`). A sync command runs on
/// the main thread, where the windows can be read.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_fits(app: AppHandle) -> bool {
    if super::is_collapsed() {
        return true;
    }
    #[cfg(target_os = "macos")]
    {
        mac::fits(&app)
    }
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        true
    }
}

/// The page: you clicked to write to Popsicle. Popsicle comes forward and
/// the Freezer takes the keyboard (as the notepad does), so the app you
/// were in lets go of it; a dictation then lands in the chat.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_take_keyboard(app: AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || {
            let Some(mtm) = objc2::MainThreadMarker::new() else {
                return;
            };
            objc2_app_kit::NSApplication::sharedApplication(mtm).activate();
            if let Some(ns) = super::nswindow::ns_window(&handle, FREEZER_LABEL) {
                ns.makeKeyWindow();
            }
        });
        if let Err(e) = result {
            error!("Popsicle Freezer: failed to reach the main thread: {e}");
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// The page: a click anywhere but the chat. The Freezer panel can take the
/// keyboard (for the chat), and a click on it took it from the app you
/// were writing in, so a dictation was pasted into the Freezer instead of
/// your text field (Paolo, 23 Nov). It gives the keyboard back: the app in
/// front gets it again, the Freezer never activates Popsicle.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_release_keyboard(app: AppHandle) {
    #[cfg(target_os = "macos")]
    {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || {
            let Some(ns) = super::nswindow::ns_window(&handle, FREEZER_LABEL) else {
                return;
            };
            if !ns.isKeyWindow() {
                return;
            }
            ns.resignKeyWindow();
            // The app in front (never Popsicle: the Freezer doesn't
            // activate it) takes its keyboard back.
            let front = objc2_app_kit::NSWorkspace::sharedWorkspace().frontmostApplication();
            if let Some(front) = front {
                if front.processIdentifier() != std::process::id() as i32 {
                    #[allow(deprecated)]
                    front.activateWithOptions(
                        objc2_app_kit::NSApplicationActivationOptions::empty(),
                    );
                }
            }
            info!("Popsicle Freezer: keyboard given back to the app in front");
        });
        if let Err(e) = result {
            error!("Popsicle Freezer: failed to reach the main thread: {e}");
        }
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

/// The page: the pointer is (or isn't) on something you can touch.
#[tauri::command]
#[specta::specta]
pub fn popsicle_freezer_hand(hand: bool) {
    HAND.store(hand, Ordering::SeqCst);
}

/// Where everything goes, in screen points (origin bottom-left): the window,
/// and the base's height (0 when the room goes under the bar).
#[derive(Clone, Copy, Debug, PartialEq)]
struct Spot {
    x: f64,
    y: f64,
    width: f64,
    height: f64,
    base: f64,
}

/// The room over the bar with the bar in its base, centered on the pill and
/// kept on screen; with no room above (a bar at the top), under the bar.
fn place(
    pill: (f64, f64, f64, f64),
    visible: Option<(f64, f64, f64, f64)>,
    min_width: f64,
) -> Spot {
    let (px, py, pw, ph) = pill;
    let base = ph + 2.0 * BASE_PAD;
    let width = (room_width() + 2.0 * PAGE_MARGIN)
        .max(pw + 2.0 * (BASE_SIDE + PAGE_MARGIN))
        .max(min_width);
    // A margin under the base too, so its bottom edge and shadow show
    // (Paolo, 23 Nov: the Freezer had no bottom edge, the window cut it).
    let height = PAGE_MARGIN + room_height() + base + PAGE_MARGIN;
    let mut x = px + pw / 2.0 - width / 2.0;
    let mut y = py - BASE_PAD - PAGE_MARGIN;
    let mut base_shown = base;
    if let Some((vx, vy, vw, vh)) = visible {
        if y + height > vy + vh - MARGIN {
            // No room above: the room alone, under the bar.
            base_shown = 0.0;
            y = (py - (2.0 * PAGE_MARGIN + room_height())).max(vy + MARGIN);
        }
        let max_x = vx + vw - width - MARGIN;
        x = x.clamp(vx + MARGIN, max_x.max(vx + MARGIN));
    }
    let height = if base_shown > 0.0 {
        height
    } else {
        2.0 * PAGE_MARGIN + room_height()
    };
    Spot {
        x,
        y,
        width,
        height,
        base: base_shown,
    }
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use objc2_app_kit::{NSCursor, NSEvent, NSWindow, NSWindowOrderingMode};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use tauri_nspanel::ManagerExt;

    use crate::popsicle::nswindow::{self, ns_window_of};
    use panel::PopsicleFreezerPanel;

    /// Its own module: the macro brings AppKit names into scope.
    mod panel {
        #[allow(unused_imports)]
        use tauri::Manager;

        tauri_nspanel::tauri_panel! {
            panel!(PopsicleFreezerPanel {
                config: {
                    // For the chat with Popsicle (`take_keyboard`): it
                    // takes the keyboard only when you click to write.
                    can_become_key_window: true,
                    can_become_main_window: false,
                    is_floating_panel: true
                }
            })
        }
    }

    /// The last pointer sent to the page, and whether the hand is showing.
    static LAST: Mutex<(Option<(i32, i32)>, bool)> = Mutex::new((None, false));

    fn create(app: &AppHandle) -> bool {
        let result = nswindow::panel::<PopsicleFreezerPanel>(
            app,
            FREEZER_LABEL,
            "src/popsicle/freezer/index.html",
            (
                room_width() + 2.0 * PAGE_MARGIN,
                room_height() + PAGE_MARGIN,
            ),
            false,
        )
        .build();
        if let Err(e) = result {
            error!("Popsicle Freezer: failed to create panel: {e}");
            return false;
        }
        true
    }

    /// Where the Freezer goes around the bar, as it is now.
    fn spot_for(bar: &NSWindow) -> Spot {
        let bar_frame = bar.frame();
        let (inset_top, inset_bottom, inset_left, inset_right) = crate::popsicle::current_layout()
            .map(|l| (l.inset_top, l.inset_bottom, l.inset_left, l.inset_right))
            .unwrap_or((0.0, 0.0, 0.0, 0.0));
        let pill = (
            bar_frame.origin.x + inset_left,
            bar_frame.origin.y + inset_bottom,
            bar_frame.size.width - inset_left - inset_right,
            bar_frame.size.height - inset_top - inset_bottom,
        );
        let visible = bar.screen().map(|s| {
            let v = s.visibleFrame();
            (v.origin.x, v.origin.y, v.size.width, v.size.height)
        });
        let spot = super::place(pill, visible, if is_open() { widest() } else { 0.0 });
        if is_open() && spot.width > widest() {
            WIDEST.store(spot.width.to_bits(), Ordering::Relaxed);
        }
        spot
    }

    /// Room above the bar for the room, with the bar in its base.
    pub(super) fn fits(app: &AppHandle) -> bool {
        app.get_webview_window(BAR_LABEL)
            .as_ref()
            .and_then(ns_window_of)
            .is_none_or(|bar| spot_for(bar).base > 0.0)
    }

    /// Puts the window around the bar; tells the page where the room grows
    /// from and how tall its base is.
    fn place_window(app: &AppHandle, bar: &NSWindow, freezer: &NSWindow, tell: bool) {
        let bar_frame = bar.frame();
        let spot = spot_for(bar);
        let frame = NSRect::new(
            NSPoint::new(spot.x, spot.y),
            NSSize::new(spot.width, spot.height),
        );
        if freezer.frame() != frame {
            freezer.setFrame_display(frame, true);
        }
        if tell {
            // The key, from bar-window points to page points (y from the
            // top); without one, the middle of the base.
            let origin = ORIGIN.lock().ok().and_then(|o| *o);
            let origin_x = origin
                .map(|(x, _)| bar_frame.origin.x + x - spot.x)
                .unwrap_or(spot.width / 2.0);
            let bar_top = bar_frame.origin.y + bar_frame.size.height;
            let page_top = spot.y + spot.height;
            let origin_y = origin
                .and_then(|(_, y)| y)
                .map(|y| page_top - (bar_top - y))
                .unwrap_or(spot.height - PAGE_MARGIN - spot.base / 2.0);
            let stage = FreezerStage {
                origin_x,
                origin_y,
                base: spot.base,
            };
            if let Ok(mut last) = LAST_STAGE.lock() {
                *last = Some(stage);
            }
            for label in [FREEZER_LABEL, BAR_LABEL] {
                let _ = app.emit_to(label, STAGE_EVENT, stage);
            }
        }
    }

    pub(super) fn show(app: &AppHandle) {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || {
            if handle.get_webview_window(FREEZER_LABEL).is_none() && !create(&handle) {
                OPEN.store(false, Ordering::SeqCst);
                emit_open(&handle, false);
                return;
            }
            let (Some(bar), Some(freezer)) = (
                handle.get_webview_window(BAR_LABEL),
                handle.get_webview_window(FREEZER_LABEL),
            ) else {
                warn!("Popsicle Freezer: bar or Freezer window missing");
                return;
            };
            let (Some(bar_ns), Some(freezer_ns)) = (ns_window_of(&bar), ns_window_of(&freezer))
            else {
                return;
            };
            // No room above the bar to take it in (a bar near the top of the
            // screen): it doesn't open, the bar says why.
            if spot_for(bar_ns).base <= 0.0 {
                info!("Popsicle Freezer: no room above the bar, not opening");
                OPEN.store(false, Ordering::SeqCst);
                super::super::refresh_bar_glass(&handle);
                emit_open(&handle, false);
                let _ = handle.emit_to(BAR_LABEL, NO_ROOM_EVENT, ());
                return;
            }
            // One thing hangs from the bar at a time.
            super::super::notepad::set_open(&handle, false);
            place_window(&handle, bar_ns, freezer_ns, true);
            match handle.get_webview_panel(FREEZER_LABEL) {
                Ok(panel) => panel.show(),
                Err(_) => {
                    let _ = freezer.show();
                }
            }
            // Moves with the bar, drawn under it: the bar sits in its base.
            // SAFETY: both are live windows of this app, on the main thread;
            // the child is removed again in `hide`.
            unsafe { bar_ns.addChildWindow_ordered(freezer_ns, NSWindowOrderingMode::Below) };
            super::super::space::join(freezer_ns);
            // After the stage: a page already there opens now, one that is
            // just loading asks when it's ready.
            emit_open(&handle, true);
        });
        if let Err(e) = result {
            error!("Popsicle Freezer: failed to reach the main thread: {e}");
        }
    }

    pub(super) fn replace(app: &AppHandle) {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let (Some(bar), Some(freezer)) = (
                handle.get_webview_window(BAR_LABEL),
                handle.get_webview_window(FREEZER_LABEL),
            ) else {
                return;
            };
            if let (Some(bar_ns), Some(freezer_ns)) = (ns_window_of(&bar), ns_window_of(&freezer)) {
                // The bar went where the room can't take it in: it closes.
                if spot_for(bar_ns).base <= 0.0 {
                    info!("Popsicle Freezer: no room above the bar any more, closing");
                    super::set_open(&handle, false, None);
                    return;
                }
                place_window(&handle, bar_ns, freezer_ns, false);
            }
        });
    }

    pub(super) fn hide(app: &AppHandle) {
        let handle = app.clone();
        let _ = app.run_on_main_thread(move || {
            let Some(freezer) = handle.get_webview_window(FREEZER_LABEL) else {
                return;
            };
            if let (Some(bar), Some(freezer_ns)) =
                (handle.get_webview_window(BAR_LABEL), ns_window_of(&freezer))
            {
                if let Some(bar_ns) = ns_window_of(&bar) {
                    bar_ns.removeChildWindow(freezer_ns);
                }
            }
            match handle.get_webview_panel(FREEZER_LABEL) {
                Ok(panel) => panel.hide(),
                Err(_) => {
                    let _ = freezer.hide();
                }
            }
            if let Ok(mut last) = LAST.lock() {
                if last.1 {
                    NSCursor::arrowCursor().set();
                }
                *last = (None, false);
            }
        });
    }

    pub(super) fn tick(app: &AppHandle) {
        if !is_open() {
            return;
        }
        let Some(freezer) = app.get_webview_window(FREEZER_LABEL) else {
            return;
        };
        let Some(ns) = ns_window_of(&freezer) else {
            return;
        };
        let frame = ns.frame();
        let mouse = NSEvent::mouseLocation();
        let inside = mouse.x >= frame.origin.x
            && mouse.x <= frame.origin.x + frame.size.width
            && mouse.y >= frame.origin.y
            && mouse.y <= frame.origin.y + frame.size.height;
        let at = inside.then(|| {
            (
                (mouse.x - frame.origin.x).round() as i32,
                (frame.origin.y + frame.size.height - mouse.y).round() as i32,
            )
        });
        let Ok(mut last) = LAST.lock() else {
            return;
        };
        if last.0 != at {
            last.0 = at;
            let payload = at.map(|(x, y)| json!({ "x": x, "y": y }));
            let _ = app.emit_to(FREEZER_LABEL, POINTER_EVENT, payload);
        }
        let hand = inside && HAND.load(Ordering::SeqCst);
        if hand {
            crate::popsicle::allow_background_cursor();
            // Every tick: the app in front may set its own.
            NSCursor::pointingHandCursor().set();
        } else if last.1 {
            NSCursor::arrowCursor().set();
        }
        last.1 = hand;
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    use super::*;
    pub(super) fn show(_app: &AppHandle) {}
    pub(super) fn replace(_app: &AppHandle) {}
    pub(super) fn hide(_app: &AppHandle) {}
}

#[cfg(test)]
mod tests {
    use super::*;

    // A 1440×900 screen, the free area above the Dock.
    const SCREEN: (f64, f64, f64, f64) = (0.0, 60.0, 1440.0, 815.0);

    #[test]
    fn the_bar_sits_in_the_base() {
        let pill = (540.0, 132.0, 360.0, 50.0);
        let spot = place(pill, Some(SCREEN), 0.0);
        assert_eq!(spot.base, 50.0 + 2.0 * BASE_PAD);
        // The pill inside the base, centered.
        assert_eq!(spot.y, pill.1 - BASE_PAD - PAGE_MARGIN);
        assert!(spot.y + PAGE_MARGIN + spot.base >= pill.1 + pill.3);
        assert_eq!(spot.x + spot.width / 2.0, pill.0 + pill.2 / 2.0);
        assert_eq!(spot.height, 2.0 * PAGE_MARGIN + ROOM_HEIGHT + spot.base);
    }

    #[test]
    fn a_wide_bar_widens_the_base() {
        let pill = (300.0, 132.0, 760.0, 50.0);
        let spot = place(pill, Some(SCREEN), 0.0);
        assert!(spot.width >= 760.0 + 2.0 * BASE_SIDE);
    }

    #[test]
    fn a_bar_that_narrows_keeps_the_room_as_wide() {
        let wide = place((300.0, 132.0, 760.0, 50.0), Some(SCREEN), 0.0);
        let narrow = place((400.0, 132.0, 560.0, 50.0), Some(SCREEN), wide.width);
        assert_eq!(narrow.width, wide.width);
        assert_eq!(narrow.x + narrow.width / 2.0, 400.0 + 280.0);
    }

    #[test]
    fn a_bar_at_the_top_gets_the_room_under_it() {
        let pill = (540.0, 800.0, 360.0, 50.0);
        let spot = place(pill, Some(SCREEN), 0.0);
        assert_eq!(spot.base, 0.0);
        assert!(spot.y + spot.height <= pill.1 + 0.5);
        assert!(spot.y >= SCREEN.1 + MARGIN);
    }
}
