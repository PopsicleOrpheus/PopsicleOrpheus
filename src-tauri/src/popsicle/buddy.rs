//! Popsicle on the screen (`src/popsicle/buddy/` draws it, in 3D): the bar's
//! left key closes the bar and Popsicle takes its place. It's picked up and
//! carried with the mouse (dangling under the pointer), and let go it falls
//! onto the first thing under it: the bottom of the screen (above the Dock),
//! or the top of another app's window; thrown, it flies a little first. Let
//! go by a side of the screen it holds on to it there, half behind it: that's
//! where it starts (half way up the right side), far from the Dock,
//! Downloads and the Trash. Where it was left is kept for next time.
//! Touched, it dictates like the mic; its balloon brings the bar back.
//!
//! A small clear panel around Popsicle, moved here as it's carried and as it
//! falls (like carrying the bar, carry.rs): the page only draws it. Its head
//! is always at the same point of the panel (`HEAD_X`, `HEAD_Y`). It takes
//! clicks only on Popsicle and its balloon (the page says where), never the
//! keyboard, and is over every app, full-screen ones too. The webview gets
//! no mouse moves while another app is active, so the pointer comes from the
//! bar's poller (`tick`).

use std::collections::VecDeque;
use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use log::{error, info, warn};
use serde::Serialize;
use tauri::{AppHandle, Manager};

use super::settings_window::Rect;
use super::BAR_LABEL;

pub const BUDDY_LABEL: &str = "popsicle_buddy";

/// A part of the page that takes clicks (page points, origin top-left).
#[derive(Clone, Copy, Debug, serde::Deserialize, specta::Type)]
pub struct HotRect {
    pub x: f64,
    pub y: f64,
    pub w: f64,
    pub h: f64,
}
/// The pointer, in page points, while it's near Popsicle.
#[cfg(target_os = "macos")]
const POINTER_EVENT: &str = "popsicle-buddy-pointer";
/// The pointer went far away.
#[cfg(target_os = "macos")]
const POINTER_OUT_EVENT: &str = "popsicle-buddy-pointer-out";
/// How Popsicle is now (held, falling, standing, holding on to a side).
const VIEW_EVENT: &str = "popsicle-buddy-view";
/// Shown or hidden (focus mode, the bar back): the page draws only when
/// shown.
const VISIBLE_EVENT: &str = "popsicle-buddy-visible";
/// Going away, the longest it waits for the page to wipe its picture.
#[cfg(target_os = "macos")]
const WIPE_WAIT: Duration = Duration::from_millis(250);
/// It just landed (how hard, 0…1).
const LAND_EVENT: &str = "popsicle-buddy-land";

/// The panel: room for Popsicle dangling either way, its balloon and the
/// keys around it.
const BOX: f64 = 300.0;
/// Its head in the panel (from the top-left). Must match Buddy.tsx.
const HEAD_X: f64 = 150.0;
const HEAD_Y: f64 = 120.0;
/// From the top of its head to the end of its stick, at the medium size.
/// Must match Buddy.tsx.
pub const TALL: f64 = 110.0;
/// Its size (Settings → Mascot, "buddySize"): how many times `TALL`.
const SIZE_KEY: &str = "buddySize";
static SIZE: AtomicU64 = AtomicU64::new(0x3FF0_0000_0000_0000); // 1.0

/// How tall it is now (points).
fn tall() -> f64 {
    TALL * f64::from_bits(SIZE.load(Ordering::Relaxed))
}

/// "small", "medium", "large" → the scale.
fn scale_of(size: &str) -> f64 {
    match size {
        "small" => 0.8,
        "large" => 1.3,
        _ => 1.0,
    }
}
/// Let go this close to a side of the screen (part of its width), it holds
/// on to that side.
const SIDE_REACH: f64 = 0.06;
/// Points per second², and how much of its speed the air takes per second.
const GRAVITY: f64 = 2800.0;
const AIR: f64 = 0.5;
/// The fastest it's thrown.
const THROW: f64 = 2200.0;
/// How often it moves while held or falling.
const STEP: Duration = Duration::from_millis(8);
/// A carry or a fall that never ends, ends anyway.
const LONGEST: Duration = Duration::from_secs(90);
/// Where it was left, in popsicle.json.
const SPOT_KEY: &str = "buddySpot";
const STORE_FILE: &str = "popsicle.json";

/// Popsicle is out (and the bar is away).
static SHOWN: AtomicBool = AtomicBool::new(false);
/// Out, but stepped aside for a video call or a full-screen app (focus
/// mode): hidden until it's over, the bar stays away.
static AWAY: AtomicBool = AtomicBool::new(false);
/// The page has wiped its picture (`popsicle_buddy_wiped`).
static WIPED: AtomicBool = AtomicBool::new(false);
/// Counts shows and hides: a hide waiting for the page is dropped if
/// Popsicle came back meanwhile.
static TURN: AtomicU64 = AtomicU64::new(0);
/// Held or falling: the panel is being moved.
static MOVING: AtomicBool = AtomicBool::new(false);

/// Being carried or falling (the bar's poller keeps its pace meanwhile).
pub(crate) fn is_moving() -> bool {
    MOVING.load(Ordering::SeqCst)
}
/// Popsicle and its balloon, where clicks are its own.
static HOT: Mutex<Vec<HotRect>> = Mutex::new(Vec::new());

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum BuddyMode {
    /// Standing on something.
    Stand,
    /// Holding on to a side of the screen, half behind it.
    Peek,
    /// Carried by the mouse, by its head.
    Held,
    /// Falling (or thrown).
    Fall,
}

#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, serde::Deserialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub enum BuddySide {
    Left,
    Right,
}

/// For the page: how Popsicle is, how fast it goes sideways (points per
/// second, for its swing), and where the screen's sides are in the panel
/// (nothing of it is drawn past them, onto another screen).
#[derive(Clone, Copy, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct BuddyView {
    pub mode: BuddyMode,
    pub side: Option<BuddySide>,
    pub vx: f64,
    pub clip_left: f64,
    pub clip_right: f64,
}

/// Something to stand on: a level (screen points, y up) from x1 to x2.
#[derive(Clone, Copy, Debug, PartialEq)]
struct Floor {
    x1: f64,
    x2: f64,
    y: f64,
    /// The top of a window (it may move or go away), not the screen's.
    window: bool,
}

struct Body {
    mode: BuddyMode,
    side: Option<BuddySide>,
    /// The top of its head (screen points, y up).
    head: (f64, f64),
    v: (f64, f64),
    /// Held: from the pointer to its head, shrinking to nothing.
    off: (f64, f64),
    samples: VecDeque<(Instant, f64, f64)>,
    floors: Vec<Floor>,
    /// What it stands on.
    on: Option<Floor>,
}

static BODY: Mutex<Body> = Mutex::new(Body {
    mode: BuddyMode::Peek,
    side: Some(BuddySide::Right),
    head: (0.0, 0.0),
    v: (0.0, 0.0),
    off: (0.0, 0.0),
    samples: VecDeque::new(),
    floors: Vec::new(),
    on: None,
});

pub fn is_shown() -> bool {
    SHOWN.load(Ordering::SeqCst)
}

/* ---------------- the physics, without a screen ---------------- */

/// The panel's origin (bottom-left) for the head at `head`.
fn panel_origin(head: (f64, f64)) -> (f64, f64) {
    (head.0 - HEAD_X, head.1 - (BOX - HEAD_Y))
}

/// What there is to stand on, on a screen: the bottom of its free area
/// (above the Dock), and the top edges of `windows` (front to back), each
/// without the parts that windows in front of it cover.
fn floors_on(screen: Rect, visible: Rect, windows: &[Rect]) -> Vec<Floor> {
    let mut floors = vec![Floor {
        x1: screen.x,
        x2: screen.x + screen.w,
        y: visible.y,
        window: false,
    }];
    for (i, w) in windows.iter().enumerate() {
        let top = w.y + w.h;
        // Not on this screen's free area, or too narrow to stand on.
        if top <= visible.y + tall() * 0.5 || top >= visible.y + visible.h || w.w < 120.0 {
            continue;
        }
        let mut pieces = vec![(w.x.max(screen.x), (w.x + w.w).min(screen.x + screen.w))];
        for front in &windows[..i] {
            if front.y < top && front.y + front.h > top {
                let (a, b) = (front.x, front.x + front.w);
                pieces = pieces
                    .into_iter()
                    .flat_map(|(x1, x2)| {
                        let mut out = Vec::new();
                        if a > x1 {
                            out.push((x1, a.min(x2)));
                        }
                        if b < x2 {
                            out.push((b.max(x1), x2));
                        }
                        out
                    })
                    .collect();
            }
        }
        for (x1, x2) in pieces {
            if x2 - x1 >= 60.0 {
                floors.push(Floor {
                    x1,
                    x2,
                    y: top,
                    window: true,
                });
            }
        }
    }
    floors
}

/// The floor its feet crossed going from `before` to `after` (feet's
/// height) at `x`: the highest of them.
fn landing(floors: &[Floor], x: f64, before: f64, after: f64) -> Option<Floor> {
    floors
        .iter()
        .filter(|f| x >= f.x1 + 8.0 && x <= f.x2 - 8.0 && before >= f.y && after <= f.y)
        .copied()
        .max_by(|a, b| a.y.total_cmp(&b.y))
}

/// Where it stands coming back, its feet at `feet` over `x`: the highest
/// floor at or under them (the window it was on, if still there; else
/// what's below now). It comes back standing, never falling into place.
fn rest_on(floors: &[Floor], x: f64, feet: f64) -> Option<Floor> {
    floors
        .iter()
        .filter(|f| x >= f.x1 + 8.0 && x <= f.x2 - 8.0 && f.y <= feet + 2.0)
        .copied()
        .max_by(|a, b| a.y.total_cmp(&b.y))
}

/// Standing with its feet at `feet` over `x`, after something changed
/// under it: what to do now.
#[derive(Debug, PartialEq)]
enum Settle {
    /// What it stands on is still there.
    Stay,
    /// The screen's free area now starts higher (the Dock came back): up
    /// onto it, standing, never inside the Dock.
    StepUp(f64),
    /// What it stood on went away (a window moved, closed or got covered,
    /// or the Dock went away): it falls onto what's under it now.
    Fall,
}

fn settle(floors: &[Floor], x: f64, feet: f64) -> Settle {
    let over = |f: &&Floor| x >= f.x1 && x <= f.x2;
    if floors.iter().filter(over).any(|f| (f.y - feet).abs() < 2.0) {
        return Settle::Stay;
    }
    match floors
        .iter()
        .filter(over)
        .filter(|f| !f.window && f.y > feet && f.y - feet <= tall())
        .map(|f| f.y)
        .max_by(f64::total_cmp)
    {
        Some(y) => Settle::StepUp(y),
        None => Settle::Fall,
    }
}

/// Let go at `x`: by a side of `visible`, which one.
fn side_near(visible: Rect, x: f64) -> Option<BuddySide> {
    let reach = visible.w * SIDE_REACH;
    if x < visible.x + reach {
        Some(BuddySide::Left)
    } else if x > visible.x + visible.w - reach {
        Some(BuddySide::Right)
    } else {
        None
    }
}

/// Holding on to `side` of `screen` (its frame): the head's place, its feet
/// at `feet_y`, kept on the free area.
fn peek_head(screen: Rect, visible: Rect, side: BuddySide, feet_y: f64) -> (f64, f64) {
    let x = match side {
        BuddySide::Left => screen.x + 2.0,
        BuddySide::Right => screen.x + screen.w - 2.0,
    };
    let lowest = visible.y + 8.0;
    let highest = (visible.y + visible.h - tall() - 20.0).max(lowest);
    (x, feet_y.clamp(lowest, highest) + tall())
}

/// A throw's speed from the pointer's last moves (points per second).
fn throw_speed(samples: &VecDeque<(Instant, f64, f64)>) -> (f64, f64) {
    let (Some(a), Some(b)) = (samples.front(), samples.back()) else {
        return (0.0, 0.0);
    };
    let dt = b.0.duration_since(a.0).as_secs_f64().max(0.016);
    (
        ((b.1 - a.1) / dt).clamp(-THROW, THROW),
        ((b.2 - a.2) / dt).clamp(-THROW, THROW),
    )
}

/* ---------------- the page's commands ---------------- */

/// The page, as it loads: the first time the panel is made, the "in"
/// event goes out before the page listens, so it asks.
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_is_shown() -> bool {
    is_shown()
}

/// The page: where Popsicle and its balloon are now.
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_hot(rects: Vec<HotRect>) {
    if let Ok(mut hot) = HOT.lock() {
        *hot = rects;
    }
}

/// The bar's left key: the bar goes away, Popsicle comes out.
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_show(app: AppHandle) {
    if SHOWN.swap(true, Ordering::SeqCst) {
        return;
    }
    info!("Popsicle buddy: out, the bar goes away");
    super::notepad::set_open(&app, false);
    let handle = app.clone();
    let result = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::show(&handle);
    });
    if let Err(e) = result {
        error!("Popsicle buddy: failed to reach the main thread: {e}");
    }
}

/// Its balloon (or the shortcut that shows the bar): Popsicle goes, the bar
/// comes back.
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_hide(app: AppHandle) {
    hide(&app);
}

pub fn hide(app: &AppHandle) {
    if !SHOWN.swap(false, Ordering::SeqCst) {
        return;
    }
    AWAY.store(false, Ordering::SeqCst);
    info!("Popsicle buddy: back in the bar");
    if let Ok(mut hot) = HOT.lock() {
        hot.clear();
    }
    let handle = app.clone();
    let result = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::hide(&handle);
    });
    if let Err(e) = result {
        error!("Popsicle buddy: failed to reach the main thread: {e}");
    }
}

/// How long the bar takes to pop back out of its mic (`BUDDY_BACK_MS` in
/// Bar.tsx), and a little more.
const BAR_BACK: Duration = Duration::from_millis(600);

/// Something that hangs from the bar is opening (the notepad, the Freezer,
/// the opening's film ending in it). With Popsicle out in its place the bar
/// is hidden: it comes back first, and that waits this long. None: the bar
/// is there already.
pub fn bring_bar_back(app: &AppHandle) -> Option<Duration> {
    if !is_shown() {
        return None;
    }
    info!("Popsicle buddy: something opens from the bar, it comes back first");
    hide(app);
    Some(BAR_BACK)
}

/// Focus mode (focusmode.rs): during a video call or with an app full
/// screen Popsicle steps aside, as the bar does, and comes back where it
/// was after. Unlike `hide`, the bar doesn't come back meanwhile.
pub fn set_away(app: &AppHandle, away: bool) {
    let away = away && is_shown();
    if AWAY.swap(away, Ordering::SeqCst) == away {
        return;
    }
    info!(
        "Popsicle buddy: {}",
        if away {
            "steps aside (focus mode)"
        } else {
            "back after focus mode"
        }
    );
    let handle = app.clone();
    let result = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::set_away(&handle, away);
    });
    if let Err(e) = result {
        error!("Popsicle buddy: failed to reach the main thread: {e}");
    }
}

/// How Popsicle is now, for a page that (re)loads.
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_view(app: AppHandle) -> Option<BuddyView> {
    #[cfg(target_os = "macos")]
    return mac::view(&app);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        None
    }
}

/// The page: Popsicle was pressed and the pointer moved; it's picked up.
/// `off_x`/`off_y`: from the pointer to its head (page points, y down).
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_grab(app: AppHandle, off_x: f64, off_y: f64) {
    if !is_shown() || MOVING.swap(true, Ordering::SeqCst) {
        return;
    }
    // Held from now on, before the first step can look.
    if let Ok(mut body) = BODY.lock() {
        body.mode = BuddyMode::Held;
        body.side = None;
        body.on = None;
        body.off = (off_x, -off_y);
        body.v = (0.0, 0.0);
        body.samples.clear();
    }
    let started = {
        let handle = app.clone();
        app.run_on_main_thread(move || {
            #[cfg(target_os = "macos")]
            mac::grab(&handle, (off_x, -off_y));
        })
    };
    if let Err(e) = started {
        warn!("Popsicle buddy: failed to reach the main thread: {e}");
        MOVING.store(false, Ordering::SeqCst);
        return;
    }
    run_motion(app);
}

/// Text dropped on Popsicle (from another app): what was dragged. Tauri
/// only passes files on; the text is still on the drag's pasteboard.
/// Also remembers the text field the text came from (if it came from one),
/// so the result goes back there and nowhere else.
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_drag_text() -> Option<String> {
    #[cfg(target_os = "macos")]
    let text = mac::drag_text();
    #[cfg(not(target_os = "macos"))]
    let text: Option<String> = None;
    if let Ok(mut fed) = FED_FROM.lock() {
        *fed = None;
    }
    if text.is_some() {
        // Asking an app what has its focus can take a moment: not here,
        // on the main thread. Done long before the user picks what to make.
        std::thread::spawn(|| {
            let spot = crate::popsicle::focus::spot();
            if let Ok(mut fed) = FED_FROM.lock() {
                *fed = spot;
            }
        });
    }
    text
}

/// The text field dropped text came from, while the model works on it.
static FED_FROM: Mutex<Option<crate::popsicle::focus::Spot>> = Mutex::new(None);

/// What Popsicle made of dropped text, back where it came from: pasted
/// over the text that's still selected there, only if that same field
/// still has the keyboard. Seconds pass while the model works, and the
/// user may be elsewhere by then. False: not pasted (the page offers Copy).
#[tauri::command]
#[specta::specta]
pub async fn popsicle_buddy_put(app: AppHandle, text: String) -> bool {
    let spot = FED_FROM.lock().ok().and_then(|mut fed| fed.take());
    let Some(spot) = spot else {
        info!("Popsicle buddy: the text didn't come from a text field; not pasting");
        return false;
    };
    tauri::async_runtime::spawn_blocking(move || {
        if !crate::popsicle::focus::still_at(&spot) {
            info!("Popsicle buddy: the text's field no longer has the keyboard; not pasting");
            return false;
        }
        match crate::clipboard::paste_waiting_at_least(text, app, 450) {
            Ok(outcome) => outcome == crate::clipboard::PasteOutcome::Pasted,
            Err(e) => {
                warn!("Popsicle buddy: failed to paste: {e}");
                false
            }
        }
    })
    .await
    .unwrap_or(false)
}

/// The page, going away: it drew nothing (so it doesn't come back showing
/// how it looked before, a new look only arriving after).
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_wiped() {
    WIPED.store(true, Ordering::SeqCst);
}

/// Settings → Mascot: its size changed (a scale of the medium size). It
/// grows or shrinks where it is, its feet staying put.
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_resize(app: AppHandle, scale: f64) {
    let scale = if scale.is_finite() {
        scale.clamp(0.6, 1.6)
    } else {
        1.0
    };
    let before = tall();
    SIZE.store(scale.to_bits(), Ordering::Relaxed);
    if !is_shown() || MOVING.load(Ordering::SeqCst) {
        return;
    }
    let grew = tall() - before;
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::regrow(&handle, grew);
    });
}

/// Its balloon's "Copy".
#[tauri::command]
#[specta::specta]
pub fn popsicle_buddy_copy(app: AppHandle, text: String) {
    use tauri_plugin_clipboard_manager::ClipboardExt;
    if let Err(e) = app.clipboard().write_text(text) {
        warn!("Popsicle buddy: failed to copy: {e}");
    }
}

/// Moves it every `STEP` until it's put down (held, then falling).
fn run_motion(app: AppHandle) {
    std::thread::spawn(move || {
        let start = Instant::now();
        while MOVING.load(Ordering::SeqCst) && is_shown() && start.elapsed() < LONGEST {
            std::thread::sleep(STEP);
            let handle = app.clone();
            if app
                .run_on_main_thread(move || {
                    #[cfg(target_os = "macos")]
                    mac::step(&handle);
                })
                .is_err()
            {
                break;
            }
        }
        MOVING.store(false, Ordering::SeqCst);
    });
}

/// Every tick of the bar's pointer poller (main thread).
pub fn tick(app: &AppHandle) {
    #[cfg(target_os = "macos")]
    if is_shown() {
        mac::tick(app);
    }
    #[cfg(not(target_os = "macos"))]
    let _ = app;
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use std::cell::Cell;
    use std::ffi::c_void;

    use objc2::MainThreadMarker;
    use objc2_app_kit::{NSEvent, NSScreen, NSWindow};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use serde_json::json;
    use tauri::Emitter;
    use tauri_nspanel::ManagerExt;
    use tauri_plugin_store::StoreExt;

    use crate::popsicle::nswindow::{self, ns_window};
    use panel::PopsicleBuddyPanel;

    mod panel {
        #[allow(unused_imports)]
        use tauri::Manager;

        tauri_nspanel::tauri_panel! {
            panel!(PopsicleBuddyPanel {
                config: {
                    can_become_key_window: false,
                    can_become_main_window: false,
                    is_floating_panel: true
                }
            })
        }
    }

    thread_local! {
        /// The last pointer sent to the page (None: out of reach).
        static LAST: Cell<Option<(i32, i32)>> = const { Cell::new(None) };
        /// Ticks since the window it stands on was last looked at.
        static CHECK: Cell<u32> = const { Cell::new(0) };
    }

    /* ---- other apps' windows (Core Graphics) ---- */

    #[repr(C)]
    #[derive(Default)]
    struct CGPoint {
        x: f64,
        y: f64,
    }
    #[repr(C)]
    #[derive(Default)]
    struct CGSize {
        width: f64,
        height: f64,
    }
    #[repr(C)]
    #[derive(Default)]
    struct CGRect {
        origin: CGPoint,
        size: CGSize,
    }

    #[link(name = "CoreGraphics", kind = "framework")]
    extern "C" {
        fn CGWindowListCopyWindowInfo(option: u32, relative_to: u32) -> *const c_void;
        fn CGRectMakeWithDictionaryRepresentation(dict: *const c_void, rect: *mut CGRect) -> bool;
        static kCGWindowBounds: *const c_void;
        static kCGWindowLayer: *const c_void;
        static kCGWindowOwnerPID: *const c_void;
        static kCGWindowAlpha: *const c_void;
    }

    #[link(name = "CoreFoundation", kind = "framework")]
    extern "C" {
        fn CFArrayGetCount(array: *const c_void) -> isize;
        fn CFArrayGetValueAtIndex(array: *const c_void, index: isize) -> *const c_void;
        fn CFDictionaryGetValue(dict: *const c_void, key: *const c_void) -> *const c_void;
        fn CFNumberGetValue(number: *const c_void, kind: isize, out: *mut c_void) -> bool;
        fn CFRelease(cf: *const c_void);
    }

    const ON_SCREEN_ONLY: u32 = 1 << 0;
    const EXCLUDE_DESKTOP: u32 = 1 << 4;
    const CF_NUMBER_SINT32: isize = 3;
    const CF_NUMBER_DOUBLE: isize = 13;

    /// Other apps' normal windows on screen, front to back, in AppKit's
    /// points (origin bottom-left of the main screen).
    fn other_windows(main_height: f64) -> Vec<Rect> {
        let mut out = Vec::new();
        // SAFETY: Core Graphics hands back an owned CFArray of
        // CFDictionaries (or null); each value is read with the type its
        // key documents, and the array is released at the end.
        unsafe {
            let list = CGWindowListCopyWindowInfo(ON_SCREEN_ONLY | EXCLUDE_DESKTOP, 0);
            if list.is_null() {
                return out;
            }
            let ours = std::process::id() as i32;
            for i in 0..CFArrayGetCount(list) {
                let dict = CFArrayGetValueAtIndex(list, i);
                let number = |key: *const c_void, kind: isize| -> Option<f64> {
                    let v = CFDictionaryGetValue(dict, key);
                    if v.is_null() {
                        return None;
                    }
                    if kind == CF_NUMBER_DOUBLE {
                        let mut d = 0f64;
                        CFNumberGetValue(v, kind, &mut d as *mut f64 as *mut c_void).then_some(d)
                    } else {
                        let mut n = 0i32;
                        CFNumberGetValue(v, kind, &mut n as *mut i32 as *mut c_void)
                            .then_some(n as f64)
                    }
                };
                if number(kCGWindowLayer, CF_NUMBER_SINT32) != Some(0.0) {
                    continue;
                }
                if number(kCGWindowOwnerPID, CF_NUMBER_SINT32) == Some(ours as f64) {
                    continue;
                }
                if number(kCGWindowAlpha, CF_NUMBER_DOUBLE).is_some_and(|a| a < 0.1) {
                    continue;
                }
                let bounds = CFDictionaryGetValue(dict, kCGWindowBounds);
                let mut r = CGRect::default();
                if bounds.is_null() || !CGRectMakeWithDictionaryRepresentation(bounds, &mut r) {
                    continue;
                }
                out.push(Rect {
                    x: r.origin.x,
                    y: main_height - r.origin.y - r.size.height,
                    w: r.size.width,
                    h: r.size.height,
                });
            }
            CFRelease(list);
        }
        out
    }

    fn rect(r: NSRect) -> Rect {
        Rect {
            x: r.origin.x,
            y: r.origin.y,
            w: r.size.width,
            h: r.size.height,
        }
    }

    fn contains(r: Rect, x: f64, y: f64) -> bool {
        x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h
    }

    /// Every screen: its frame and free area; the main one's height.
    fn screens() -> (Vec<(Rect, Rect)>, f64) {
        let Some(mtm) = MainThreadMarker::new() else {
            return (Vec::new(), 0.0);
        };
        let list: Vec<(Rect, Rect)> = NSScreen::screens(mtm)
            .iter()
            .map(|s| (rect(s.frame()), rect(s.visibleFrame())))
            .collect();
        let main_height = list.first().map(|(f, _)| f.h).unwrap_or(0.0);
        (list, main_height)
    }

    /// The screen at (x, y), or the nearest one sideways.
    fn screen_at(list: &[(Rect, Rect)], x: f64, y: f64) -> Option<(Rect, Rect)> {
        list.iter()
            .find(|(f, _)| contains(*f, x, y))
            .or_else(|| list.iter().find(|(f, _)| x >= f.x && x <= f.x + f.w))
            .or_else(|| {
                list.iter().min_by(|a, b| {
                    let da = (a.0.x + a.0.w / 2.0 - x).abs();
                    let db = (b.0.x + b.0.w / 2.0 - x).abs();
                    da.total_cmp(&db)
                })
            })
            .copied()
    }

    fn buddy_window(app: &AppHandle) -> Option<(tauri::WebviewWindow, &NSWindow)> {
        let window = app.get_webview_window(BUDDY_LABEL)?;
        let ns = ns_window(app, BUDDY_LABEL)?;
        Some((window, ns))
    }

    fn create(app: &AppHandle) -> bool {
        let result = nswindow::panel::<PopsicleBuddyPanel>(
            app,
            BUDDY_LABEL,
            "src/popsicle/buddy/index.html",
            (BOX, BOX),
            false,
        )
        .build();
        if let Err(e) = result {
            error!("Popsicle buddy: failed to create panel: {e}");
            return false;
        }
        true
    }

    fn bar_window(app: &AppHandle) -> Option<&NSWindow> {
        ns_window(app, BAR_LABEL)
    }

    /// The panel where the head is, and the page told.
    fn place(app: &AppHandle, body: &Body) {
        let Some((window, ns)) = buddy_window(app) else {
            return;
        };
        let (x, y) = panel_origin(body.head);
        ns.setFrame_display(
            NSRect::new(NSPoint::new(x, y), NSSize::new(BOX, BOX)),
            false,
        );
        let _ = window.emit(VIEW_EVENT, view_of(body, x));
    }

    fn view_of(body: &Body, origin_x: f64) -> BuddyView {
        let (list, _) = screens();
        let screen = screen_at(&list, body.head.0, body.head.1 - tall() / 2.0)
            .map(|(f, _)| f)
            .unwrap_or(Rect {
                x: origin_x - 10_000.0,
                y: 0.0,
                w: 20_000.0 + BOX,
                h: 0.0,
            });
        BuddyView {
            mode: body.mode,
            side: body.side,
            vx: body.v.0,
            clip_left: screen.x - origin_x,
            clip_right: screen.x + screen.w - origin_x,
        }
    }

    pub(super) fn view(app: &AppHandle) -> Option<BuddyView> {
        let (_, ns) = buddy_window(app)?;
        let body = BODY.lock().ok()?;
        Some(view_of(&body, ns.frame().origin.x))
    }

    /// Holding on to a side, with its feet at `feet_y`.
    fn cling(body: &mut Body, screen: Rect, visible: Rect, side: BuddySide, feet_y: f64) {
        body.mode = BuddyMode::Peek;
        body.side = Some(side);
        body.head = peek_head(screen, visible, side, feet_y);
        body.v = (0.0, 0.0);
        body.on = None;
    }

    /// Starts falling from where its head is.
    fn fall_from_here(body: &mut Body, v: (f64, f64)) {
        let (list, main_height) = screens();
        body.mode = BuddyMode::Fall;
        body.side = None;
        body.on = None;
        body.v = v;
        body.floors = floors_around(&list, main_height, body.head.0, body.head.1);
    }

    fn floors_around(list: &[(Rect, Rect)], main_height: f64, x: f64, y: f64) -> Vec<Floor> {
        let windows = other_windows(main_height);
        list.iter()
            .filter(|(f, _)| x >= f.x - BOX && x <= f.x + f.w + BOX || contains(*f, x, y))
            .flat_map(|(f, v)| floors_on(*f, *v, &windows))
            .collect()
    }

    /// The bar goes away; Popsicle comes back where it was left (holding
    /// on to a side, or falling from where it stood onto what's there now),
    /// or the first time half way up the right side of the bar's screen.
    pub(super) fn show(app: &AppHandle) {
        load_size(app);
        TURN.fetch_add(1, Ordering::SeqCst);
        let bar = bar_window(app);
        let bar_screen = bar
            .and_then(|b| b.screen())
            .or_else(|| MainThreadMarker::new().and_then(NSScreen::mainScreen));
        if let Some(bar) = bar {
            bar.orderOut(None);
        }
        if app.get_webview_window(BUDDY_LABEL).is_none() && !create(app) {
            return;
        }
        let Some((window, ns)) = buddy_window(app) else {
            return;
        };
        let (list, _) = screens();
        let spot = saved_spot(app, &list);
        if let Ok(mut body) = BODY.lock() {
            match spot {
                Some(Spot::BuddySide(screen, visible, side, feet_y)) => {
                    cling(&mut body, screen, visible, side, feet_y)
                }
                Some(Spot::At(head)) => {
                    // Back on what's under its feet now, standing (it came
                    // back falling when the window it stood on had moved or
                    // the Dock had changed).
                    let (list, main_height) = screens();
                    let floors = floors_around(&list, main_height, head.0, head.1);
                    match rest_on(&floors, head.0, head.1 - tall()) {
                        Some(floor) => {
                            body.mode = BuddyMode::Stand;
                            body.side = None;
                            body.head = (head.0, floor.y + tall());
                            body.v = (0.0, 0.0);
                            body.on = Some(floor);
                            body.floors = floors;
                        }
                        None => {
                            body.head = head;
                            fall_from_here(&mut body, (0.0, 0.0));
                        }
                    }
                }
                None => {
                    if let Some(s) = bar_screen {
                        let (screen, visible) = (rect(s.frame()), rect(s.visibleFrame()));
                        let feet = visible.y + visible.h * 0.38;
                        cling(&mut body, screen, visible, BuddySide::Right, feet);
                    }
                }
            }
            place(app, &body);
        }
        match app.get_webview_panel(BUDDY_LABEL) {
            Ok(panel) => panel.show(),
            Err(_) => {
                let _ = window.show();
            }
        }
        crate::popsicle::space::join(ns);
        // Until the page says where Popsicle is, clicks go through.
        ns.setIgnoresMouseEvents(true);
        let _ = window.emit(VISIBLE_EVENT, true);
        let _ = window.emit("popsicle-buddy-in", ());
        // Left standing somewhere: it drops onto what's there now.
        let falling = BODY
            .lock()
            .map(|b| b.mode == BuddyMode::Fall)
            .unwrap_or(false);
        if falling && !MOVING.swap(true, Ordering::SeqCst) {
            run_motion(app.clone());
        }
    }

    /// Stepped aside: hidden where it is; back: shown there again, still
    /// letting clicks through until the page says where it is.
    pub(super) fn set_away(app: &AppHandle, away: bool) {
        let Some((window, ns)) = buddy_window(app) else {
            return;
        };
        if away {
            hide_wiped(app, &window);
            LAST.with(|l| l.set(None));
            return;
        }
        TURN.fetch_add(1, Ordering::SeqCst);
        // Brought back by hand meanwhile (the bar's shortcut): not again.
        if !SHOWN.load(Ordering::SeqCst) {
            return;
        }
        match app.get_webview_panel(BUDDY_LABEL) {
            Ok(panel) => panel.show(),
            Err(_) => {
                let _ = window.show();
            }
        }
        crate::popsicle::space::join(ns);
        ns.setIgnoresMouseEvents(true);
        let _ = window.emit(VISIBLE_EVENT, true);
    }

    /// Its size changed by `grew` points: the head moves so the feet stay.
    pub(super) fn regrow(app: &AppHandle, grew: f64) {
        if let Ok(mut body) = BODY.lock() {
            body.head.1 += grew;
            place(app, &body);
        }
    }

    /// The size chosen in Settings, as it comes out.
    fn load_size(app: &AppHandle) {
        let size = app
            .store(STORE_FILE)
            .ok()
            .and_then(|s| s.get(SIZE_KEY))
            .and_then(|v| v.as_str().map(scale_of))
            .unwrap_or(1.0);
        SIZE.store(size.to_bits(), Ordering::Relaxed);
    }

    /// Hides the panel once the page has wiped its picture (or after a
    /// moment): a hidden window keeps its last picture, and showing it
    /// again showed the old look until the page drew the new one.
    fn hide_wiped(app: &AppHandle, window: &tauri::WebviewWindow) {
        WIPED.store(false, Ordering::SeqCst);
        let turn = TURN.fetch_add(1, Ordering::SeqCst) + 1;
        let _ = window.emit(VISIBLE_EVENT, false);
        let handle = app.clone();
        std::thread::spawn(move || {
            let start = Instant::now();
            while !WIPED.load(Ordering::SeqCst) && start.elapsed() < WIPE_WAIT {
                std::thread::sleep(Duration::from_millis(8));
            }
            let h = handle.clone();
            let _ = handle.run_on_main_thread(move || {
                // Back out meanwhile: it stays.
                if TURN.load(Ordering::SeqCst) != turn {
                    return;
                }
                if let Some(w) = h.get_webview_window(BUDDY_LABEL) {
                    let _ = w.hide();
                }
            });
        });
    }

    /// Popsicle goes; the bar comes back where it was.
    pub(super) fn hide(app: &AppHandle) {
        MOVING.store(false, Ordering::SeqCst);
        if let Some(window) = app.get_webview_window(BUDDY_LABEL) {
            hide_wiped(app, &window);
        }
        LAST.with(|l| l.set(None));
        if let Some(bar) = bar_window(app) {
            bar.orderFrontRegardless();
            crate::popsicle::space::join(bar);
        }
        if let Some(bar) = app.get_webview_window(BAR_LABEL) {
            let _ = bar.emit("popsicle-bar-back", ());
        }
    }

    /// Picked up: its head follows the pointer, `off` away at first.
    pub(super) fn grab(app: &AppHandle, off: (f64, f64)) {
        let Ok(mut body) = BODY.lock() else {
            return;
        };
        let mouse = NSEvent::mouseLocation();
        body.head = (mouse.x + off.0, mouse.y + off.1);
        body.samples.push_back((Instant::now(), mouse.x, mouse.y));
        info!("Popsicle buddy: picked up");
        place(app, &body);
    }

    pub(super) fn step(app: &AppHandle) {
        let Ok(mut body) = BODY.lock() else {
            MOVING.store(false, Ordering::SeqCst);
            return;
        };
        let dt = STEP.as_secs_f64();
        match body.mode {
            BuddyMode::Held => {
                let mouse = NSEvent::mouseLocation();
                let now = Instant::now();
                body.samples.push_back((now, mouse.x, mouse.y));
                while body.samples.len() > 2
                    && body
                        .samples
                        .front()
                        .is_some_and(|s| now.duration_since(s.0) > Duration::from_millis(90))
                {
                    body.samples.pop_front();
                }
                body.off = (body.off.0 * 0.86, body.off.1 * 0.86);
                let head = (mouse.x + body.off.0, mouse.y + body.off.1);
                body.v = ((head.0 - body.head.0) / dt, (head.1 - body.head.1) / dt);
                body.head = head;
                if NSEvent::pressedMouseButtons() & 1 == 0 {
                    let_go(app, &mut body, (mouse.x, mouse.y));
                }
                place(app, &body);
            }
            BuddyMode::Fall => {
                let before = body.head.1 - tall();
                body.v.1 -= GRAVITY * dt;
                body.v.0 *= 1.0 - AIR * dt;
                let mut head = (body.head.0 + body.v.0 * dt, body.head.1 + body.v.1 * dt);
                // Off every screen sideways: it bounces back.
                let (list, _) = screens();
                if !list
                    .iter()
                    .any(|(f, _)| head.0 >= f.x && head.0 <= f.x + f.w)
                {
                    head.0 = body.head.0;
                    body.v.0 = -body.v.0 * 0.35;
                }
                let after = head.1 - tall();
                body.head = head;
                let hit = landing(&body.floors, head.0, before, after).or_else(|| {
                    // Below everything: the free area of the screen it's over.
                    screen_at(&list, head.0, head.1)
                        .filter(|(_, v)| after < v.y - 400.0)
                        .map(|(f, v)| Floor {
                            x1: f.x,
                            x2: f.x + f.w,
                            y: v.y,
                            window: false,
                        })
                });
                if let Some(floor) = hit {
                    let strength = (-body.v.1 / 1600.0).clamp(0.0, 1.0);
                    body.head.1 = floor.y + tall();
                    body.mode = BuddyMode::Stand;
                    body.on = Some(floor);
                    body.v = (0.0, 0.0);
                    // Landed by a side: it holds on to it.
                    if let Some((screen, visible)) = screen_at(&list, head.0, floor.y + 1.0) {
                        if let Some(side) = side_near(visible, head.0).filter(|_| !floor.window) {
                            cling(&mut body, screen, visible, side, floor.y);
                        }
                    }
                    MOVING.store(false, Ordering::SeqCst);
                    if let Some((window, _)) = buddy_window(app) {
                        let _ = window.emit(LAND_EVENT, strength);
                    }
                    save_spot(app, &body);
                }
                place(app, &body);
            }
            BuddyMode::Stand | BuddyMode::Peek => {
                MOVING.store(false, Ordering::SeqCst);
            }
        }
    }

    /// The button went up while held: by a side it holds on; otherwise it
    /// falls, with the pointer's speed.
    fn let_go(app: &AppHandle, body: &mut Body, mouse: (f64, f64)) {
        let (list, _) = screens();
        if let Some((screen, visible)) = screen_at(&list, mouse.0, mouse.1) {
            if let Some(side) = side_near(visible, mouse.0) {
                cling(body, screen, visible, side, body.head.1 - tall());
                MOVING.store(false, Ordering::SeqCst);
                if let Some((window, _)) = buddy_window(app) {
                    let _ = window.emit(LAND_EVENT, 0.4);
                }
                save_spot(app, body);
                return;
            }
        }
        let v = throw_speed(&body.samples);
        fall_from_here(body, v);
    }

    pub(super) fn tick(app: &AppHandle) {
        let Some((window, buddy)) = buddy_window(app) else {
            return;
        };
        if !buddy.isVisible() {
            return;
        }
        let frame = buddy.frame();
        let mouse = NSEvent::mouseLocation();
        let x = mouse.x - frame.origin.x;
        let y = frame.origin.y + frame.size.height - mouse.y;
        let moving = MOVING.load(Ordering::SeqCst);
        let over = moving
            || HOT
                .lock()
                .map(|hot| {
                    hot.iter()
                        .any(|r| x >= r.x && x <= r.x + r.w && y >= r.y && y <= r.y + r.h)
                })
                .unwrap_or(false);
        if buddy.ignoresMouseEvents() == over {
            buddy.setIgnoresMouseEvents(!over);
        }
        // The pointer, for its eyes and its balloon, while it's not far.
        let near = x > -600.0 && y > -500.0 && x < BOX + 600.0 && y < BOX + 500.0;
        let now = near.then(|| (x.round() as i32, y.round() as i32));
        if LAST.with(|l| l.replace(now)) != now {
            match now {
                Some((x, y)) => {
                    let _ = window.emit(POINTER_EVENT, (x, y));
                }
                None => {
                    let _ = window.emit(POINTER_OUT_EVENT, ());
                }
            }
        }
        // Standing: if what's under it changed (a window moved, closed or
        // got covered, the Dock went away or came back), it follows.
        if moving {
            return;
        }
        let n = CHECK.with(|c| {
            let n = c.get() + 1;
            c.set(n % 12);
            n
        });
        if n < 12 {
            return;
        }
        let Ok(mut body) = BODY.lock() else {
            return;
        };
        if body.mode != BuddyMode::Stand {
            return;
        }
        let on = body.on;
        let (list, main_height) = screens();
        let feet = body.head.1 - tall();
        let floors = floors_around(&list, main_height, body.head.0, body.head.1);
        match settle(&floors, body.head.0, feet) {
            Settle::Stay => {}
            Settle::StepUp(y) => {
                info!("Popsicle buddy: the Dock came back, up onto it ({feet} -> {y})");
                body.head.1 = y + tall();
                body.on = floors.iter().find(|f| !f.window && f.y == y).copied();
                body.floors = floors;
                place(app, &body);
                save_spot(app, &body);
            }
            Settle::Fall => {
                info!("Popsicle buddy: what it stood on went away, it falls ({on:?})");
                fall_from_here(&mut body, (0.0, 0.0));
                drop(body);
                if !MOVING.swap(true, Ordering::SeqCst) {
                    run_motion(app.clone());
                }
            }
        }
    }

    /// The text on the drag's pasteboard, if any.
    pub(super) fn drag_text() -> Option<String> {
        use objc2_app_kit::{NSPasteboard, NSPasteboardNameDrag, NSPasteboardTypeString};
        // SAFETY: AppKit's named pasteboards and type constants.
        let text = unsafe {
            NSPasteboard::pasteboardWithName(NSPasteboardNameDrag)
                .stringForType(NSPasteboardTypeString)
        }?;
        let text = text.to_string();
        (!text.trim().is_empty()).then_some(text)
    }

    /* ---- where it was left ---- */

    enum Spot {
        /// Holding on to a side: the screen, its free area, the side, the
        /// feet's height.
        BuddySide(Rect, Rect, BuddySide, f64),
        /// Standing: its head, to fall from onto what's there now.
        At((f64, f64)),
    }

    fn save_spot(app: &AppHandle, body: &Body) {
        let (list, _) = screens();
        let Some((screen, visible)) = screen_at(&list, body.head.0, body.head.1 - tall() / 2.0)
        else {
            return;
        };
        let value = json!({
            "screen": [screen.x, screen.y, screen.w, screen.h],
            "side": body.side,
            // From the screen's free area's bottom-left, in points.
            "x": body.head.0 - visible.x,
            "feet": body.head.1 - tall() - visible.y,
        });
        match app.store(STORE_FILE) {
            Ok(store) => {
                store.set(SPOT_KEY, value);
                if let Err(e) = store.save() {
                    warn!("Popsicle buddy: failed to save where it is: {e}");
                }
            }
            Err(e) => warn!("Popsicle buddy: can't open {STORE_FILE}: {e}"),
        }
    }

    fn saved_spot(app: &AppHandle, list: &[(Rect, Rect)]) -> Option<Spot> {
        let store = app.store(STORE_FILE).ok()?;
        let v = store.get(SPOT_KEY)?;
        let s = v.get("screen")?.as_array()?;
        let at: Vec<f64> = s.iter().filter_map(|n| n.as_f64()).collect();
        let (screen, visible) = *list.iter().find(|(f, _)| {
            at.len() == 4 && (f.x - at[0]).abs() < 1.0 && (f.y - at[1]).abs() < 1.0
        })?;
        let x = v.get("x")?.as_f64()?;
        let feet = v.get("feet")?.as_f64()?;
        let side: Option<BuddySide> = serde_json::from_value(v.get("side")?.clone()).ok()?;
        Some(match side {
            Some(side) => Spot::BuddySide(screen, visible, side, visible.y + feet),
            None => Spot::At((
                (visible.x + x).clamp(visible.x + 30.0, visible.x + visible.w - 30.0),
                (visible.y + feet + tall()).min(visible.y + visible.h - 10.0),
            )),
        })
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
    /// Above a 60-point Dock, under the menu bar.
    const VISIBLE: Rect = Rect {
        x: 0.0,
        y: 60.0,
        w: 1440.0,
        h: 815.0,
    };

    fn window(x: f64, y: f64, w: f64, h: f64) -> Rect {
        Rect { x, y, w, h }
    }

    #[test]
    fn the_free_area_is_a_floor_and_so_are_window_tops() {
        let floors = floors_on(SCREEN, VISIBLE, &[window(100.0, 200.0, 600.0, 400.0)]);
        assert_eq!(floors[0].y, 60.0);
        assert!(!floors[0].window);
        assert_eq!(
            floors[1],
            Floor {
                x1: 100.0,
                x2: 700.0,
                y: 600.0,
                window: true
            }
        );
    }

    #[test]
    fn a_window_in_front_cuts_the_top_of_one_behind() {
        // The front one covers the middle of the back one's top edge.
        let front = window(300.0, 400.0, 200.0, 400.0);
        let back = window(100.0, 200.0, 600.0, 400.0);
        let floors = floors_on(SCREEN, VISIBLE, &[front, back]);
        let tops: Vec<(f64, f64)> = floors
            .iter()
            .filter(|f| f.window && f.y == 600.0)
            .map(|f| (f.x1, f.x2))
            .collect();
        assert_eq!(tops, vec![(100.0, 300.0), (500.0, 700.0)]);
    }

    #[test]
    fn it_comes_back_standing_on_what_is_under_its_feet() {
        let floors = floors_on(SCREEN, VISIBLE, &[window(100.0, 300.0, 400.0, 200.0)]);
        // Left on the window's top (at 500): there again.
        let on = rest_on(&floors, 300.0, 500.0).map(|f| f.y);
        assert_eq!(on, Some(500.0));
        // The window has gone lower: on its top, not floating.
        let floors = floors_on(SCREEN, VISIBLE, &[window(100.0, 200.0, 400.0, 150.0)]);
        assert_eq!(rest_on(&floors, 300.0, 500.0).map(|f| f.y), Some(350.0));
        // Gone: on the free area's bottom, above the Dock.
        let floors = floors_on(SCREEN, VISIBLE, &[]);
        assert_eq!(rest_on(&floors, 300.0, 500.0).map(|f| f.y), Some(VISIBLE.y));
    }

    #[test]
    fn standing_it_follows_what_is_under_it() {
        let with_dock = floors_on(SCREEN, VISIBLE, &[window(100.0, 300.0, 400.0, 200.0)]);
        // On the window, the window still there: it stays.
        assert_eq!(settle(&with_dock, 300.0, 500.0), Settle::Stay);
        // Above the Dock, the Dock still there: it stays.
        assert_eq!(settle(&with_dock, 900.0, 60.0), Settle::Stay);
        // The Dock went away (another app, or hidden): the free area now
        // starts at the screen's bottom, so it falls instead of floating.
        let no_dock = Rect {
            y: 4.0,
            h: 871.0,
            ..VISIBLE
        };
        assert_eq!(
            settle(&floors_on(SCREEN, no_dock, &[]), 900.0, 60.0),
            Settle::Fall
        );
        // The Dock came back while it stood at the bottom: up onto it.
        assert_eq!(
            settle(&floors_on(SCREEN, VISIBLE, &[]), 900.0, 4.0),
            Settle::StepUp(60.0)
        );
        // The window it stood on got covered or went away: it falls.
        assert_eq!(
            settle(&floors_on(SCREEN, VISIBLE, &[]), 300.0, 500.0),
            Settle::Fall
        );
    }

    #[test]
    fn it_lands_on_the_highest_floor_it_crossed() {
        let floors = floors_on(SCREEN, VISIBLE, &[window(100.0, 200.0, 600.0, 400.0)]);
        // Over the window: on its top.
        assert_eq!(
            landing(&floors, 400.0, 610.0, 590.0).map(|f| f.y),
            Some(600.0)
        );
        // Beside it: down to the free area.
        assert_eq!(landing(&floors, 900.0, 610.0, 590.0), None);
        assert_eq!(landing(&floors, 900.0, 70.0, 50.0).map(|f| f.y), Some(60.0));
    }

    #[test]
    fn let_go_by_a_side_it_holds_on_there() {
        assert_eq!(side_near(VISIBLE, 30.0), Some(BuddySide::Left));
        assert_eq!(side_near(VISIBLE, 1420.0), Some(BuddySide::Right));
        assert_eq!(side_near(VISIBLE, 700.0), None);
        let head = peek_head(SCREEN, VISIBLE, BuddySide::Right, 400.0);
        assert_eq!(head, (1438.0, 400.0 + TALL));
        // Never below the Dock, never into the menu bar.
        assert_eq!(
            peek_head(SCREEN, VISIBLE, BuddySide::Left, 0.0).1,
            68.0 + TALL
        );
        assert!(peek_head(SCREEN, VISIBLE, BuddySide::Left, 5000.0).1 < 875.0);
    }

    #[test]
    fn a_throw_goes_as_fast_as_the_pointer_did() {
        let t0 = Instant::now();
        let mut s = VecDeque::new();
        s.push_back((t0, 0.0, 0.0));
        s.push_back((t0 + Duration::from_millis(50), 50.0, -25.0));
        let (vx, vy) = throw_speed(&s);
        assert!((vx - 1000.0).abs() < 1.0 && (vy + 500.0).abs() < 1.0);
    }

    #[test]
    fn the_panel_keeps_its_head_in_place() {
        assert_eq!(panel_origin((500.0, 400.0)), (350.0, 220.0));
    }
}
