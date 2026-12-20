//! Popsicle's dictation bar: an always-visible panel the user can drag
//! anywhere on screen.
//!
//! The bar is a non-activating `NSPanel`: clicking it never takes focus from
//! the app the user is typing in, so a transcript pasted afterwards lands in
//! that app. It collapses to a tab on the nearest side edge of the screen.
//!
//! The webview (`src/popsicle/bar/`) draws the bar and the tab. Rust owns the
//! window: position (saved across launches), size, slide animations, and a
//! pointer poller that
//! - lets clicks through the transparent margin around the bar,
//! - grows the tab when the pointer comes near it.

use std::sync::Mutex;
use std::time::{Duration, Instant};

use log::{error, info, warn};
use serde::{Deserialize, Serialize};
use serde_json::json;
use specta::Type;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

use crate::actions::ShortcutAction;
use crate::settings::AppSettings;

pub mod anglicisms;
pub mod appicon;
pub mod archive;
pub mod buddy;
pub mod calls;
pub mod carry;
pub mod companion;
pub mod favorites;
pub mod filters;
pub mod focus;
pub mod focusmode;
pub mod freezer;
pub mod guide;
pub mod habits;
pub mod intro;
pub mod language;
pub mod llm;
#[cfg(target_os = "macos")]
pub mod migrate;
pub mod noise;
pub mod notepad;
pub mod notes;
#[cfg(target_os = "macos")]
pub(crate) mod nswindow;
pub mod permissions;
pub mod prompts;
pub mod recording;
pub mod resize;
pub mod rewards;
pub mod settings_window;
pub mod space;
pub mod theme;
pub mod tips;
pub mod traybutton;
pub mod traypanel;
pub mod usage;
pub mod voice;
pub mod wake;
pub mod warm;
pub mod worktime;

pub const BAR_LABEL: &str = "popsicle_bar";
pub const TOGGLE_BAR_BINDING: &str = "popsicle_toggle_bar";
pub const RESET_BAR_BINDING: &str = "popsicle_reset_bar";
/// Opens Settings (out of the bar).
pub const OPEN_SETTINGS_BINDING: &str = "popsicle_open_settings";
/// Event asking the settings window to switch section.
pub const SHOW_SECTION_EVENT: &str = "popsicle-show-section";

/// `{ collapsed: bool, side: "left" | "right" }` for the bar webview.
const STATE_EVENT: &str = "popsicle-bar-state";
/// `bool`: the pointer is near the collapsed tab.
const TAB_NEAR_EVENT: &str = "popsicle-bar-tab-near";
/// The pointer left the bar (clicks pass through again).
const POINTER_OUT_EVENT: &str = "popsicle-bar-pointer-out";
/// The pointer came onto the bar. The webview can't tell by itself: macOS
/// sends no mouse moves to a panel of an app that isn't active.
const POINTER_IN_EVENT: &str = "popsicle-bar-pointer-in";
/// `{ x, y }`: where the pointer is on the bar, in webview points. The
/// webview gets no mouse moves while another app is active, so hover (the
/// tip bubble, buttons popping out) is driven from here.
const POINTER_AT_EVENT: &str = "popsicle-bar-pointer-at";
/// `{ x, y }` or `null`: where the pointer is while it is near the bar (on
/// it or around it), in webview points, so the mascot can look at it;
/// `null` once it goes away.
const GAZE_EVENT: &str = "popsicle-bar-gaze";
/// How far from the bar (points) the mascot still notices the pointer.
const GAZE_RADIUS: f64 = 240.0;
/// `f32` 0–1: how loud the voice is while recording; the mascot's mouth
/// follows it.
const LEVEL_EVENT: &str = "popsicle-bar-level";
/// The mascot only needs a rough level: far fewer events than the overlay's
/// waveform, which keeps the webview's per-event work low.
const LEVEL_THROTTLE: Duration = Duration::from_millis(70);

/// Shared with the bar and settings webviews (`src/popsicle/bar/appearance.ts`).
const STORE_FILE: &str = "popsicle.json";
const ORIGIN_KEY: &str = "barOrigin";

/// Window size before the webview measures the bar (logical points).
const INITIAL_WIDTH: f64 = 440.0;
const INITIAL_HEIGHT: f64 = 140.0;
/// The bar's home is bottom center: its pill this far above the bottom edge
/// of the screen, about 1.5 cm on most Macs (100–130 points per inch)...
const HOME_GAP: f64 = 72.0;
/// ...and this far right of the middle: the mic, the heaviest part, sits at
/// the left end, and exactly centered the bar looked off to the left.
const HOME_NUDGE_RIGHT: f64 = 20.0;
/// ...and never closer than this to the Dock.
const DOCK_GAP: f64 = 10.0;
/// Before the webview measures it, roughly: the margin under the pill.
const MARGIN_BOTTOM_GUESS: f64 = 40.0;

/// Collapsed, the window shrinks to just this strip at the screen edge, so it
/// never spills onto a neighbouring display. The tab inside is `TAB_WIDTH`
/// wide and sticks out to `TAB_WIDTH_HOVER` under the pointer, no animation.
/// The rest of the strip lets clicks through. Must match `--pb-tab-*` in
/// bar.css.
const TAB_STRIP: f64 = 60.0;
const TAB_WIDTH: f64 = 22.0;
const TAB_WIDTH_HOVER: f64 = 44.0;
/// The tab sticks out when the pointer is this close to it (points).
const HOVER_SLOP: f64 = 10.0;
/// The pointer counts as on the bar this far outside it, so the webview sees
/// it leave the buttons before clicks start passing through.
const HIT_SLOP: f64 = 8.0;
/// Around the pill, the bar's edge: it takes clicks there and a press moves
/// it (Bar.tsx, startDrag), so it's easy to grab without a handle.
const EDGE_GRAB: f64 = 14.0;
const POLL_INTERVAL: Duration = Duration::from_millis(40);
/// With the pointer still for a second (no button, nothing moving, the
/// Freezer closed), the poller looks less often; a move brings it back.
/// 25 times a second always, on the main thread, it worked with nothing
/// to do (C, 1 Dec). Popsicle on the screen checks what's under its feet
/// every 12 ticks: about every second and a half then.
const IDLE_POLL_INTERVAL: Duration = Duration::from_millis(120);
const IDLE_AFTER_TICKS: u32 = 25;
/// Ticks in a row with nothing going on (`mac::tick`).
static STILL_TICKS: std::sync::atomic::AtomicU32 = std::sync::atomic::AtomicU32::new(0);
#[cfg(target_os = "macos")]
const SLIDE_SECONDS: f64 = 0.16;
/// How far from its screen's edges a bar left past them comes back to.
const EDGE_GAP: f64 = 6.0;

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum Side {
    Left,
    Right,
}

/// What the bar webview draws: the bar, or the tab on `side`; `glass` when
/// the native Liquid Glass sits behind the bar (macOS 26+), so the webview
/// leaves the pill background transparent.
#[derive(Clone, Copy, Debug, Serialize, Type)]
pub struct BarStatus {
    pub collapsed: bool,
    pub side: Side,
    pub glass: bool,
}

/// What the webview measured: the window size it needs and where the pill
/// sits inside it (logical points). The rest of the window is shadow margin.
#[derive(Clone, Copy, Debug, Deserialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct BarLayout {
    pub width: f64,
    pub height: f64,
    pub inset_top: f64,
    pub inset_right: f64,
    pub inset_bottom: f64,
    pub inset_left: f64,
    pub tab_height: f64,
    /// Keep the window's left edge in place instead of re-centering: while
    /// the bar shrinks to (or grows back from) just the mic, the mic stays put.
    #[serde(default)]
    pub anchor_left: bool,
    /// Clickable room under the pill (the notepad's tab hangs there).
    #[serde(default)]
    pub hit_bottom: f64,
    /// Clickable room above the pill (the grip sticks out there).
    #[serde(default)]
    pub hit_top: f64,
    /// The grip, in window points from the top-left: the pointer turns
    /// into a hand over it.
    #[serde(default)]
    pub grip_x: f64,
    #[serde(default)]
    pub grip_y: f64,
    #[serde(default)]
    pub grip_w: f64,
    #[serde(default)]
    pub grip_h: f64,
    /// One more clickable area, in window points from the top-left (a
    /// notice above the pill with its × button); zero size when none.
    #[serde(default)]
    pub extra_x: f64,
    #[serde(default)]
    pub extra_y: f64,
    #[serde(default)]
    pub extra_w: f64,
    #[serde(default)]
    pub extra_h: f64,
}

struct BarState {
    collapsed: bool,
    side: Side,
    /// Window origin (AppKit, bottom-left) to slide back to when expanding.
    expanded_origin: Option<(f64, f64)>,
    tab_near: bool,
    layout: Option<BarLayout>,
    /// Skip pointer logic until a slide or grow animation has finished.
    animating_until: Option<Instant>,
    ignoring_mouse: Option<bool>,
    saved_origin: Option<(f64, f64)>,
    /// Last pointer position sent to the webview (window points).
    last_pointer: Option<(i32, i32)>,
    /// Last position sent for the mascot's gaze; `None` when the pointer is
    /// far away.
    last_gaze: Option<(i32, i32)>,
    glass: bool,
    /// The hand cursor is showing because the pointer is on the grip.
    grip_cursor: bool,
    /// The pointing hand is showing because the pointer is on a key.
    key_cursor: bool,
}

/// The page: the pointer is on one of the bar's keys (`popsicle_bar_hand`).
/// WebKit draws CSS cursors only while Popsicle is the active app, and it
/// almost never is: without the hand the keys didn't look pressable.
static KEY_HAND: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// Whether the current style wants the native glass (the flat "bubble" bar
/// doesn't). Set from the webview with `popsicle_bar_set_glass`.
static GLASS_WANTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(true);
/// The page lifted the bar to move it (held, then dragged): the poller tells
/// it when the mouse goes up, so its white edge goes out.
static LIFTED: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);
const DROPPED_EVENT: &str = "popsicle-bar-dropped";

static STATE: Mutex<BarState> = Mutex::new(BarState {
    collapsed: false,
    side: Side::Right,
    expanded_origin: None,
    tab_near: false,
    layout: None,
    animating_until: None,
    ignoring_mouse: None,
    saved_origin: None,
    last_pointer: None,
    last_gaze: None,
    glass: false,
    grip_cursor: false,
    key_cursor: false,
});

#[cfg(target_os = "macos")]
tauri_nspanel::tauri_panel! {
    panel!(PopsicleBarPanel {
        config: {
            can_become_key_window: false,
            can_become_main_window: false,
            is_floating_panel: true
        }
        with: {
            tracking_area: {
                options: tauri_nspanel::TrackingAreaOptions::new()
                    .active_always()
                    .mouse_entered_and_exited()
                    .mouse_moved(),
                auto_resize: true
            }
        }
    })
}

/// Once set up, Popsicle starts with only the bar: the settings window opens
/// from the bar's settings button. First run still shows it (permissions,
/// model download).
pub fn bar_replaces_main_window(settings: &AppSettings) -> bool {
    cfg!(target_os = "macos") && settings.onboarding_completed
}

/// At launch only the bar (and its opening) comes out, never the settings
/// window: on macOS the welcome too is asked by the opening, beside
/// Popsicle (intro.rs). Elsewhere, as `bar_replaces_main_window`.
pub fn starts_with_the_bar(settings: &AppSettings) -> bool {
    cfg!(target_os = "macos") || bar_replaces_main_window(settings)
}

/// Bottom center of the primary monitor, `HOME_GAP` up from its bottom edge
/// (above the Dock), in logical points with the origin top-left: where the
/// bar starts until the user moves it.
fn initial_position(app: &AppHandle) -> Option<(f64, f64)> {
    let monitor = app.primary_monitor().ok().flatten()?;
    let scale = monitor.scale_factor();
    let work = monitor.work_area();
    let x = monitor.position().x as f64 / scale
        + (monitor.size().width as f64 / scale - INITIAL_WIDTH) / 2.0
        + HOME_NUDGE_RIGHT;
    let screen_bottom = (monitor.position().y as f64 + monitor.size().height as f64) / scale;
    let work_bottom = (work.position.y as f64 + work.size.height as f64) / scale;
    let pill_bottom = (screen_bottom - HOME_GAP).min(work_bottom - DOCK_GAP);
    let y = pill_bottom + MARGIN_BOTTOM_GUESS - INITIAL_HEIGHT;
    Some((x, y))
}

fn load_saved_origin(app: &AppHandle) -> Option<(f64, f64)> {
    let store = app.store(STORE_FILE).ok()?;
    let value = store.get(ORIGIN_KEY)?;
    Some((value.get("x")?.as_f64()?, value.get("y")?.as_f64()?))
}

/// How far to move a span (`start`, `len`) so it sits inside `lo`…`hi`,
/// `EDGE_GAP` from the ends: 0 when it already does, or when it can't fit.
fn shift_into(start: f64, len: f64, lo: f64, hi: f64) -> f64 {
    let (lo, hi) = (lo + EDGE_GAP, hi - EDGE_GAP);
    if len > hi - lo {
        0.0
    } else if start < lo {
        lo - start
    } else if start + len > hi {
        hi - (start + len)
    } else {
        0.0
    }
}

pub(crate) fn save_origin(app: &AppHandle, origin: (f64, f64)) {
    let handle = app.clone();
    std::thread::spawn(move || match handle.store(STORE_FILE) {
        Ok(store) => {
            store.set(ORIGIN_KEY, json!({ "x": origin.0, "y": origin.1 }));
            if let Err(e) = store.save() {
                warn!("Popsicle bar: failed to save position: {e}");
            }
        }
        Err(e) => warn!("Popsicle bar: failed to open {STORE_FILE}: {e}"),
    });
}

fn current_status() -> BarStatus {
    STATE
        .lock()
        .map(|s| BarStatus {
            collapsed: s.collapsed,
            side: s.side,
            glass: s.glass,
        })
        .unwrap_or(BarStatus {
            collapsed: false,
            side: Side::Right,
            glass: false,
        })
}

fn emit_state(app: &AppHandle) {
    if let Err(e) = app.emit_to(BAR_LABEL, STATE_EVENT, current_status()) {
        warn!("Popsicle bar: failed to emit state: {e}");
    }
}

/// Creates the bar panel, puts it where the user last left it and shows it.
/// macOS only for v1.
#[cfg(target_os = "macos")]
pub fn create_bar(app: &AppHandle) {
    let Some((x, y)) = initial_position(app) else {
        error!("Popsicle bar: no primary monitor, bar not created");
        return;
    };

    // Hidden until it's time: the welcome or the opening may come first
    // (intro.rs), and it shows below.
    let result = nswindow::panel::<PopsicleBarPanel>(
        app,
        BAR_LABEL,
        "src/popsicle/bar/index.html",
        (INITIAL_WIDTH, INITIAL_HEIGHT),
        false,
    )
    .position(tauri::Position::Logical(tauri::LogicalPosition { x, y }))
    .build();

    let panel = match result {
        Ok(panel) => panel,
        Err(e) => {
            error!("Popsicle bar: failed to create panel: {e}");
            return;
        }
    };

    let saved = load_saved_origin(app);
    let handle = app.clone();
    mac::on_bar_window(app, move |ns_window| {
        mac::restore_origin(ns_window, saved);
        mac::join_all_apps(ns_window);
        if mac::install_glass(ns_window) {
            log::info!("Popsicle bar: native Liquid Glass enabled");
            if let Ok(mut state) = STATE.lock() {
                state.glass = true;
            }
            emit_state(&handle);
        }
    });
    // The opening plays first (intro.rs); the bar comes out of it.
    if !intro::begin(app) {
        panel.show();
    }
    // In our own Space: it stays put while swiping between Spaces.
    mac::on_bar_window(app, space::join);
    start_pointer_poller(app);
    focusmode::start(app);
    // Rewards: once, what History holds from before them.
    rewards::start(app);
    // Microphone and Accessibility, taken back or granted while it runs.
    permissions::watch(app);
    #[cfg(target_os = "macos")]
    migrate::report();
}

#[cfg(not(target_os = "macos"))]
pub fn create_bar(_app: &AppHandle) {}

fn start_pointer_poller(app: &AppHandle) {
    let handle = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-bar-pointer".into())
        .spawn(move || loop {
            let still = STILL_TICKS.load(std::sync::atomic::Ordering::Relaxed);
            std::thread::sleep(if still >= IDLE_AFTER_TICKS {
                IDLE_POLL_INTERVAL
            } else {
                POLL_INTERVAL
            });
            let tick_handle = handle.clone();
            if handle
                .run_on_main_thread(move || mac::tick(&tick_handle))
                .is_err()
            {
                break;
            }
        });
    if let Err(e) = spawned {
        error!("Popsicle bar: failed to start pointer poller: {e}");
    }
}

/// Lets Popsicle set the cursor while another app is in front (the
/// Freezer's hand over the things you can touch). Main thread.
#[cfg(target_os = "macos")]
pub(crate) fn allow_background_cursor() {
    static ONCE: std::sync::Once = std::sync::Once::new();
    ONCE.call_once(mac::allow_background_cursor);
}

pub(crate) fn bar_collapsed() -> bool {
    is_collapsed()
}

/// Glides the bar's window to `origin` (bottom-left, screen points) in
/// `seconds`: Settings push it down to make room, and bring it back. Not
/// saved as where you left the bar.
#[cfg(target_os = "macos")]
pub(crate) fn glide_bar(app: &AppHandle, origin: (f64, f64), seconds: f64) {
    mac::on_bar_window(app, move |ns_window| {
        mac::glide_to(ns_window, origin, seconds)
    });
}

/// The native glass, again for the bar's current state.
pub(crate) fn refresh_bar_glass(app: &AppHandle) {
    mac::on_bar_window(app, mac::refresh_glass);
}

pub(crate) fn current_layout() -> Option<BarLayout> {
    STATE.lock().ok().and_then(|s| s.layout)
}

fn is_collapsed() -> bool {
    STATE.lock().map(|s| s.collapsed).unwrap_or(false)
}

/// Forwards the microphone level to the bar while recording (called with
/// the overlay's level buckets), throttled. Nothing is sent while the bar is
/// a tab, since the mascot is hidden.
pub fn emit_level(app: &AppHandle, levels: &[f32]) {
    static LAST: Mutex<Option<Instant>> = Mutex::new(None);
    let now = Instant::now();
    {
        let Ok(mut last) = LAST.lock() else {
            return;
        };
        if last.is_some_and(|t| now.duration_since(t) < LEVEL_THROTTLE) {
            return;
        }
        *last = Some(now);
    }
    if is_collapsed() || levels.is_empty() {
        return;
    }
    // The lower buckets carry the voice.
    let voice = &levels[..levels.len().min(8)];
    let level = (voice.iter().sum::<f32>() / voice.len() as f32).clamp(0.0, 1.0);
    let _ = app.emit_to(BAR_LABEL, LEVEL_EVENT, level);
}

/// Hidden or shown by hand (the shortcut, the bar's arrow, the menu bar
/// panel). With Settings holding the bar out, they close first, then the
/// bar slides away (Paolo, 1 Dec: the shortcut did nothing). Focus mode
/// keeps `set_collapsed`, which leaves open Settings alone.
pub fn set_collapsed_by_hand(app: &AppHandle, collapse: bool) {
    if !collapse || is_collapsed() || !settings_window::holds_bar() {
        set_collapsed(app, collapse);
        return;
    }
    info!("Popsicle bar: closing Settings before hiding");
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.close();
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        let waited = Instant::now();
        while settings_window::holds_bar() && waited.elapsed() < Duration::from_secs(3) {
            std::thread::sleep(Duration::from_millis(50));
        }
        // A bar Settings pushed down glides back up first (PUSH_SECONDS).
        std::thread::sleep(Duration::from_millis(350));
        if settings_window::holds_bar() {
            warn!("Popsicle bar: Settings didn't close, the bar stays");
            return;
        }
        set_collapsed(&handle, true);
    });
}

/// Slides the bar to a tab on the nearest side edge, or back.
pub fn set_collapsed(app: &AppHandle, collapse: bool) {
    if is_collapsed() == collapse {
        return;
    }
    // In Settings' frame it stays out (focus mode waits).
    if settings_window::holds_bar() {
        info!("Popsicle bar: in Settings' frame, stays out");
        return;
    }
    // The notepad hangs from the bar: it goes away with it.
    if collapse {
        notepad::set_open(app, false);
    }
    // The Freezer holds the bar: it closes into its key first, then the
    // bar slides away.
    if collapse && freezer::is_open() {
        info!("Popsicle bar: closing the Freezer before hiding");
        freezer::set_open(app, false, None);
        let handle = app.clone();
        std::thread::spawn(move || {
            freezer::wait_closed();
            std::thread::sleep(Duration::from_millis(80));
            if !freezer::is_open() {
                set_collapsed(&handle, true);
            }
        });
        return;
    }
    let handle = app.clone();
    mac::on_bar_window(app, move |ns_window| {
        mac::slide(&handle, ns_window, collapse)
    });
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use std::cell::RefCell;

    use objc2::rc::Retained;
    use objc2_app_kit::{
        NSAnimatablePropertyContainer, NSAnimationContext, NSColor, NSCursor, NSEvent,
        NSGlassEffectView, NSGlassEffectViewStyle, NSScreen, NSWindow, NSWindowCollectionBehavior,
        NSWindowOrderingMode,
    };
    use objc2_foundation::{NSPoint, NSRect, NSSize};

    thread_local! {
        /// The Liquid Glass behind the pill. Main thread only.
        static GLASS: RefCell<Option<Retained<NSGlassEffectView>>> = const { RefCell::new(None) };
    }

    /// macOS ignores cursor changes from an app that isn't in front, and
    /// Popsicle almost never is. This private window-server switch (used by
    /// many menu-bar utilities) lets the grip show its hand anyway; if it
    /// ever goes away, the hand only shows while Popsicle is in front.
    pub(super) fn allow_background_cursor() {
        use objc2_foundation::{NSNumber, NSString};
        use std::ffi::c_void;
        #[link(name = "CoreGraphics", kind = "framework")]
        extern "C" {
            fn CGSMainConnectionID() -> i32;
            fn CGSSetConnectionProperty(
                cid: i32,
                target: i32,
                key: *const c_void,
                value: *const c_void,
            ) -> i32;
        }
        let key = NSString::from_str("SetsCursorInBackground");
        let value = NSNumber::new_bool(true);
        // SAFETY: both are plain C calls; NSString and NSNumber(bool) are
        // toll-free bridged to the CFString / CFBoolean they expect, and
        // both outlive the call.
        let err = unsafe {
            let cid = CGSMainConnectionID();
            CGSSetConnectionProperty(
                cid,
                cid,
                Retained::as_ptr(&key).cast(),
                Retained::as_ptr(&value).cast(),
            )
        };
        if err != 0 {
            warn!("Popsicle bar: can't set the cursor in the background ({err})");
        }
    }

    /// Also show on other apps' full-screen Spaces (the panel already joins
    /// all Spaces and is full-screen auxiliary).
    pub(super) fn join_all_apps(ns_window: &NSWindow) {
        ns_window.setCollectionBehavior(
            ns_window.collectionBehavior() | NSWindowCollectionBehavior::CanJoinAllApplications,
        );
    }

    /// Puts a native Liquid Glass view behind the webview, sized to the pill
    /// later by `apply_layout`. Returns false before macOS 26.
    pub(super) fn install_glass(ns_window: &NSWindow) -> bool {
        if objc2::runtime::AnyClass::get(c"NSGlassEffectView").is_none() {
            return false;
        }
        let (Some(mtm), Some(content)) = (objc2::MainThreadMarker::new(), ns_window.contentView())
        else {
            return false;
        };
        let glass = NSGlassEffectView::new(mtm);
        glass.setStyle(NSGlassEffectViewStyle::Regular);
        glass.setHidden(true);
        content.addSubview_positioned_relativeTo(&glass, NSWindowOrderingMode::Below, None);
        GLASS.with(|g| *g.borrow_mut() = Some(glass));
        true
    }

    /// Fits the glass to the pill, or hides it while the bar is a tab.
    /// Slides the bar home: bottom center of the main screen (the one with
    /// the menu bar), its pill `HOME_GAP` above the bottom edge and clear of
    /// the Dock.
    pub(super) fn move_home(_app: &AppHandle, ns_window: &NSWindow) {
        let Some(mtm) = objc2::MainThreadMarker::new() else {
            return;
        };
        let screens = NSScreen::screens(mtm);
        let Some(screen) = screens.iter().next() else {
            return;
        };
        let visible = screen.visibleFrame();
        let full = screen.frame();
        let mut frame = ns_window.frame();
        let mut inset_bottom = MARGIN_BOTTOM_GUESS;
        // Where the pill sits in the window: the window isn't always
        // symmetric (the mini bar keeps room on its right for the bubbles).
        let mut pill_left = 0.0;
        let mut pill_width = frame.size.width;
        if let Ok(state) = STATE.lock() {
            if let Some(layout) = state.layout {
                frame.size = NSSize::new(layout.width, layout.height);
                inset_bottom = layout.inset_bottom;
                pill_left = layout.inset_left;
                pill_width = layout.width - layout.inset_left - layout.inset_right;
            }
        }
        // AppKit's origin is bottom-left: up is +y. The pill's middle on the
        // screen's middle (the whole screen: a Dock on the side would shift
        // the visible part), a touch to the right.
        let pill_bottom = (full.origin.y + HOME_GAP).max(visible.origin.y + DOCK_GAP);
        frame.origin = NSPoint::new(
            full.origin.x + full.size.width / 2.0 - pill_width / 2.0 - pill_left + HOME_NUDGE_RIGHT,
            pill_bottom - inset_bottom,
        );
        if let Ok(mut state) = STATE.lock() {
            state.animating_until =
                Some(Instant::now() + Duration::from_secs_f64(SLIDE_SECONDS + 0.05));
        }
        animate(ns_window, frame, SLIDE_SECONDS);
    }

    /// Re-applies the glass for the current state (after a style change).
    pub(super) fn refresh_glass(ns_window: &NSWindow) {
        let Some((layout, collapsed)) = STATE
            .lock()
            .ok()
            .and_then(|s| s.layout.map(|l| (l, s.collapsed)))
        else {
            return;
        };
        update_glass(ns_window, layout, collapsed);
    }

    fn update_glass(ns_window: &NSWindow, layout: BarLayout, collapsed: bool) {
        let Some(content) = ns_window.contentView() else {
            return;
        };
        GLASS.with(|g| {
            let Some(glass) = g.borrow().clone() else {
                return;
            };
            let width = layout.width - layout.inset_left - layout.inset_right;
            let height = layout.height - layout.inset_top - layout.inset_bottom;
            let y = if content.isFlipped() {
                layout.inset_top
            } else {
                layout.inset_bottom
            };
            glass.setFrame(NSRect::new(
                NSPoint::new(layout.inset_left, y),
                NSSize::new(width.max(0.0), height.max(0.0)),
            ));
            // A capsule.
            glass.setCornerRadius(height.min(width).max(0.0) / 2.0);
            glass.setHidden(
                collapsed
                    || !GLASS_WANTED.load(std::sync::atomic::Ordering::Relaxed)
                    // In the Freezer, or in Settings' frame, only the keys
                    // show.
                    || freezer::is_open()
                    || settings_window::is_framed()
                    // Or in the notepad's frame, built out of the bar.
                    || notepad::is_docked(),
            );
        });
    }

    /// Tints the glass with the user's bar color at `alpha` (how far the glass
    /// leans toward it); `None` for untinted glass.
    /// A light tap on the trackpad, for picking a button up on the bar.
    pub(super) fn haptic() {
        use objc2_app_kit::{
            NSHapticFeedbackManager, NSHapticFeedbackPattern, NSHapticFeedbackPerformanceTime,
            NSHapticFeedbackPerformer,
        };
        NSHapticFeedbackManager::defaultPerformer().performFeedbackPattern_performanceTime(
            NSHapticFeedbackPattern::Generic,
            NSHapticFeedbackPerformanceTime::Now,
        );
    }

    pub(super) fn tint_glass(rgb: Option<(f64, f64, f64)>, alpha: f64) {
        GLASS.with(|g| {
            if let Some(glass) = g.borrow().as_ref() {
                let color = rgb
                    .map(|(r, gr, b)| NSColor::colorWithSRGBRed_green_blue_alpha(r, gr, b, alpha));
                glass.setTintColor(color.as_deref());
            }
        });
    }
    use objc2_quartz_core::{kCAMediaTimingFunctionEaseOut, CAMediaTimingFunction};

    /// Runs `f` on the main thread with the bar's NSWindow (an NSPanel).
    pub(super) fn on_bar_window<F>(app: &AppHandle, f: F)
    where
        F: FnOnce(&NSWindow) + Send + 'static,
    {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || with_bar_window(&handle, f));
        if let Err(e) = result {
            error!("Popsicle bar: failed to reach the main thread: {e}");
        }
    }

    /// Same, for code already on the main thread.
    fn with_bar_window<F>(app: &AppHandle, f: F)
    where
        F: FnOnce(&NSWindow),
    {
        if let Some(ns_window) = super::nswindow::ns_window(app, BAR_LABEL) {
            f(ns_window);
        }
    }

    /// The window to `origin`, gliding; the poller neither saves nor
    /// re-places it on the way.
    pub(super) fn glide_to(ns_window: &NSWindow, origin: (f64, f64), seconds: f64) {
        if let Ok(mut state) = STATE.lock() {
            // A little longer than the glide: Settings take the bar right
            // after, before the poller would save where it went.
            state.animating_until = Some(Instant::now() + Duration::from_secs_f64(seconds + 0.3));
        }
        let mut frame = ns_window.frame();
        frame.origin = NSPoint::new(origin.0, origin.1);
        animate(ns_window, frame, seconds);
    }

    fn animate(ns_window: &NSWindow, frame: NSRect, seconds: f64) {
        NSAnimationContext::beginGrouping();
        let context = NSAnimationContext::currentContext();
        context.setDuration(seconds);
        // SAFETY: reading an immutable framework constant.
        let ease_out =
            CAMediaTimingFunction::functionWithName(unsafe { kCAMediaTimingFunctionEaseOut });
        context.setTimingFunction(Some(&ease_out));
        ns_window.animator().setFrame_display(frame, true);
        NSAnimationContext::endGrouping();
    }

    /// Every screen's frame, for the logs.
    fn screen_frames() -> Vec<NSRect> {
        objc2::MainThreadMarker::new()
            .map(|mtm| NSScreen::screens(mtm).iter().map(|s| s.frame()).collect())
            .unwrap_or_default()
    }

    fn contains(rect: NSRect, point: NSPoint, slop: f64) -> bool {
        point.x >= rect.origin.x - slop
            && point.x <= rect.origin.x + rect.size.width + slop
            && point.y >= rect.origin.y - slop
            && point.y <= rect.origin.y + rect.size.height + slop
    }

    /// The collapsed window: just the tab strip, flush with `side` of
    /// `screen`, vertically where the bar was.
    fn strip_frame(screen: NSRect, side: Side, y: f64, height: f64) -> NSRect {
        let x = match side {
            Side::Right => screen.origin.x + screen.size.width - TAB_STRIP,
            Side::Left => screen.origin.x,
        };
        NSRect::new(NSPoint::new(x, y), NSSize::new(TAB_STRIP, height))
    }

    /// Puts the window back where the user left it, if that spot is still
    /// on a connected screen.
    pub(super) fn restore_origin(ns_window: &NSWindow, saved: Option<(f64, f64)>) {
        let mut frame = ns_window.frame();
        if let Some((x, y)) = saved {
            let Some(mtm) = objc2::MainThreadMarker::new() else {
                return;
            };
            let center = NSPoint::new(x + frame.size.width / 2.0, y + frame.size.height / 2.0);
            let on_screen = NSScreen::screens(mtm)
                .iter()
                .any(|screen| contains(screen.visibleFrame(), center, 0.0));
            if on_screen {
                frame.origin = NSPoint::new(x, y);
                ns_window.setFrame_display(frame, true);
            }
        }
        if let Ok(mut state) = STATE.lock() {
            state.saved_origin = Some((frame.origin.x, frame.origin.y));
        }
    }

    pub(super) fn slide(app: &AppHandle, ns_window: &NSWindow, collapse: bool) {
        let Ok(mut state) = STATE.lock() else {
            return;
        };
        if state.collapsed == collapse {
            return;
        }
        let mut frame = ns_window.frame();
        if collapse {
            let Some(screen) = ns_window.screen() else {
                return;
            };
            let screen = screen.frame();
            let window_mid = frame.origin.x + frame.size.width / 2.0;
            let screen_mid = screen.origin.x + screen.size.width / 2.0;
            state.side = if window_mid >= screen_mid {
                Side::Right
            } else {
                Side::Left
            };
            state.expanded_origin = Some((frame.origin.x, frame.origin.y));
            frame = strip_frame(screen, state.side, frame.origin.y, frame.size.height);
        } else {
            if let Some((x, y)) = state.expanded_origin {
                frame.origin = NSPoint::new(x, y);
            }
            if let Some(layout) = state.layout {
                frame.size = NSSize::new(layout.width, layout.height);
            }
        }
        state.collapsed = collapse;
        state.tab_near = false;
        state.animating_until =
            Some(Instant::now() + Duration::from_secs_f64(SLIDE_SECONDS + 0.05));
        let layout = state.layout;
        drop(state);

        // Tell the webview first so the tab (or the bar) is drawn while sliding.
        emit_state(app);
        if let Some(layout) = layout {
            update_glass(ns_window, layout, collapse);
        }
        animate(ns_window, frame, SLIDE_SECONDS);
    }

    /// Keeps the window wrapped around the bar after the webview re-measures
    /// it: centered on the same point, or on the tab when collapsed.
    pub(super) fn apply_layout(ns_window: &NSWindow, layout: BarLayout) {
        let Ok(mut state) = STATE.lock() else {
            return;
        };
        let previous = state.layout;
        state.layout = Some(layout);
        let mut frame = ns_window.frame();
        // Diagnostics for "the bar gets eaten from the right" (TODO): the bar
        // only narrows this much on its own when something squeezes it.
        if let Some(previous) = previous {
            if !state.collapsed && !layout.anchor_left && layout.width < previous.width * 0.7 {
                warn!(
                    "Popsicle bar: narrowed from {} to {} at {:?} (screens: {:?})",
                    previous.width,
                    layout.width,
                    frame,
                    screen_frames()
                );
            }
        }
        let dy = (frame.size.height - layout.height) / 2.0;
        if state.collapsed {
            // Stay a strip; re-center the bar we will expand back to.
            if let Some(previous) = previous {
                let dx = if layout.anchor_left {
                    0.0
                } else {
                    (previous.width - layout.width) / 2.0
                };
                state.expanded_origin = state.expanded_origin.map(|(x, y)| (x + dx, y + dy));
            }
            if let Some(screen) = ns_window.screen() {
                frame = strip_frame(
                    screen.frame(),
                    state.side,
                    frame.origin.y + dy,
                    layout.height,
                );
            }
        } else if state
            .animating_until
            .is_some_and(|until| Instant::now() < until)
        {
            // Sliding out or moving home: the slide would put the old size
            // back when it ends ("Ehi Orpheus" brings the bar out as the
            // dictation widens it, and the bar came out cut). The window
            // takes the new size once it has arrived (`tick_window`).
            drop(state);
            update_glass(ns_window, layout, false);
            return;
        } else {
            if !layout.anchor_left {
                frame.origin.x += (frame.size.width - layout.width) / 2.0;
            }
            frame.origin.y += dy;
            frame.size = NSSize::new(layout.width, layout.height);
        }
        let collapsed = state.collapsed;
        drop(state);
        ns_window.setFrame_display(frame, true);
        update_glass(ns_window, layout, collapsed);
    }

    /// Runs every POLL_INTERVAL, on the main thread.
    pub(super) fn tick(app: &AppHandle) {
        note_stillness();
        // A lifted bar is put down when the mouse goes up.
        if super::LIFTED.load(std::sync::atomic::Ordering::Relaxed)
            && NSEvent::pressedMouseButtons() == 0
        {
            super::LIFTED.store(false, std::sync::atomic::Ordering::Relaxed);
            let _ = app.emit_to(BAR_LABEL, super::DROPPED_EVENT, ());
        }
        with_bar_window(app, |ns_window| tick_window(app, ns_window));
        // The Freezer gets the pointer the same way (freezer.rs).
        super::freezer::tick(app);
        super::buddy::tick(app);
    }

    /// Counts the ticks with nothing going on: the pointer where it was, no
    /// button down, nothing lifted, carried or sliding, the Freezer closed.
    fn note_stillness() {
        use std::sync::atomic::Ordering::Relaxed;
        thread_local! {
            static LAST_MOUSE: std::cell::Cell<(f64, f64)> =
                const { std::cell::Cell::new((f64::NAN, f64::NAN)) };
        }
        let mouse = NSEvent::mouseLocation();
        let moved = LAST_MOUSE.with(|l| l.replace((mouse.x, mouse.y))) != (mouse.x, mouse.y);
        let sliding = STATE.lock().ok().and_then(|s| s.animating_until).is_some();
        let busy = moved
            || sliding
            || NSEvent::pressedMouseButtons() != 0
            || super::LIFTED.load(Relaxed)
            || super::freezer::is_open()
            || super::buddy::is_moving()
            || super::carry::is_carrying()
            || super::resize::is_resizing();
        if busy {
            STILL_TICKS.store(0, Relaxed);
        } else {
            STILL_TICKS.store(STILL_TICKS.load(Relaxed).saturating_add(1), Relaxed);
        }
    }

    fn tick_window(app: &AppHandle, ns_window: &NSWindow) {
        let Ok(mut state) = STATE.lock() else {
            return;
        };
        let Some(layout) = state.layout else {
            return;
        };
        let now = Instant::now();
        if let Some(until) = state.animating_until {
            if now < until {
                return;
            }
            state.animating_until = None;
            // Arrived: if the bar changed size on the way, the window takes it
            // now (`apply_layout` waits for the slide).
            let size = ns_window.frame().size;
            if !state.collapsed
                && ((size.width - layout.width).abs() > 0.5
                    || (size.height - layout.height).abs() > 0.5)
            {
                drop(state);
                apply_layout(ns_window, layout);
                return;
            }
        }

        let mouse = NSEvent::mouseLocation();
        let mouse_down = NSEvent::pressedMouseButtons() != 0;
        let frame = ns_window.frame();
        // The pill inside the window, in screen coordinates (bottom-left origin).
        let pill = NSRect::new(
            NSPoint::new(
                frame.origin.x + layout.inset_left,
                frame.origin.y + layout.inset_bottom,
            ),
            NSSize::new(
                frame.size.width - layout.inset_left - layout.inset_right,
                frame.size.height - layout.inset_top - layout.inset_bottom,
            ),
        );

        let interactive = if state.collapsed {
            // The window is the strip; the tab hugs its screen-edge side.
            let side = state.side;
            let tab_rect = |width: f64| {
                let x = match side {
                    Side::Right => frame.origin.x + frame.size.width - width,
                    Side::Left => frame.origin.x,
                };
                let mid_y = pill.origin.y + pill.size.height / 2.0;
                NSRect::new(
                    NSPoint::new(x, mid_y - layout.tab_height / 2.0),
                    NSSize::new(width, layout.tab_height),
                )
            };
            // Sticks out under the pointer; stays out while the button is
            // held, so a click can't miss as it shrinks.
            let hover = if state.tab_near {
                contains(tab_rect(TAB_WIDTH_HOVER), mouse, HIT_SLOP) || mouse_down
            } else {
                !mouse_down && contains(tab_rect(TAB_WIDTH), mouse, HOVER_SLOP)
            };
            if hover != state.tab_near {
                state.tab_near = hover;
                if let Err(e) = app.emit_to(BAR_LABEL, TAB_NEAR_EVENT, hover) {
                    warn!("Popsicle bar: failed to emit tab-hover: {e}");
                }
            }
            let width = if hover { TAB_WIDTH_HOVER } else { TAB_WIDTH };
            contains(tab_rect(width), mouse, 2.0)
        } else {
            // Save the position once a drag (or anything else) has moved it.
            let origin = (frame.origin.x, frame.origin.y);
            // Not while Settings hold it: they may have pushed it down to
            // make room, and put it back as they close.
            if !mouse_down && state.saved_origin != Some(origin) && !settings_window::holds_bar() {
                // Left with part of the bar past its screen's edge (onto the
                // next display, or off it): macOS doesn't draw that part, and
                // the bar looked eaten from the side. It slides back in whole
                // (onto the screen with most of it); saved once it's there.
                if let Some(screen) = ns_window.screen().map(|s| s.frame()) {
                    let top = pill.origin.y + pill.size.height + layout.hit_top.clamp(0.0, 40.0);
                    let dx = shift_into(
                        pill.origin.x,
                        pill.size.width,
                        screen.origin.x,
                        screen.origin.x + screen.size.width,
                    );
                    let dy = shift_into(
                        pill.origin.y,
                        top - pill.origin.y,
                        screen.origin.y,
                        screen.origin.y + screen.size.height,
                    );
                    if dx != 0.0 || dy != 0.0 {
                        let mut to = frame;
                        to.origin.x += dx;
                        to.origin.y += dy;
                        state.animating_until =
                            Some(now + Duration::from_secs_f64(SLIDE_SECONDS + 0.05));
                        drop(state);
                        info!("Popsicle bar: past its screen's edge, back in by ({dx}, {dy})");
                        animate(ns_window, to, SLIDE_SECONDS);
                        return;
                    }
                }
                state.saved_origin = Some(origin);
                save_origin(app, origin);
                info!(
                    "Popsicle bar: moved to {:?}, pill {:?}, on {:?} (screens: {:?})",
                    frame,
                    pill,
                    ns_window.screen().map(|s| s.frame()),
                    screen_frames()
                );
            }
            // Keep receiving events while a drag that started on the bar goes on.
            let dragging = mouse_down && state.ignoring_mouse == Some(false);
            let hit_bottom = layout.hit_bottom.clamp(0.0, 40.0);
            let hit_top = layout.hit_top.clamp(0.0, 40.0);
            let reach = NSRect::new(
                NSPoint::new(pill.origin.x, pill.origin.y - hit_bottom),
                NSSize::new(pill.size.width, pill.size.height + hit_bottom + hit_top),
            );
            let extra = NSRect::new(
                NSPoint::new(
                    frame.origin.x + layout.extra_x,
                    frame.origin.y + frame.size.height - layout.extra_y - layout.extra_h,
                ),
                NSSize::new(layout.extra_w, layout.extra_h),
            );
            let on_extra = layout.extra_w > 0.0 && contains(extra, mouse, 2.0);
            // With the notepad resting on the bar, the points over the pill
            // are the page's (its bottom keys): the edge that grabs the bar
            // stays on the sides and under it.
            let on_reach = if notepad::is_docked() {
                contains(
                    NSRect::new(
                        NSPoint::new(reach.origin.x - EDGE_GRAB, reach.origin.y - EDGE_GRAB),
                        NSSize::new(
                            reach.size.width + 2.0 * EDGE_GRAB,
                            reach.size.height + EDGE_GRAB,
                        ),
                    ),
                    mouse,
                    0.0,
                )
            } else {
                contains(reach, mouse, EDGE_GRAB)
            };
            dragging || on_extra || on_reach
        };

        // The hand cursor over the grip. WebKit only draws CSS cursors while
        // Popsicle is the active app, and it almost never is.
        let grip = NSRect::new(
            NSPoint::new(
                frame.origin.x + layout.grip_x,
                frame.origin.y + frame.size.height - layout.grip_y - layout.grip_h,
            ),
            NSSize::new(layout.grip_w, layout.grip_h),
        );
        let on_grip = !state.collapsed
            && layout.grip_w > 0.0
            && (contains(grip, mouse, 2.0) || (state.grip_cursor && mouse_down));
        if on_grip {
            static BACKGROUND_CURSOR: std::sync::Once = std::sync::Once::new();
            BACKGROUND_CURSOR.call_once(allow_background_cursor);
            // Set on every tick: the app in front may set its own.
            if mouse_down {
                NSCursor::closedHandCursor().set();
            } else {
                NSCursor::openHandCursor().set();
            }
        }
        // The pointing hand over a key (the page says which, from the
        // pointer this poller sends it), not while dragging the bar.
        let on_key = !on_grip
            && interactive
            && !state.collapsed
            && !super::LIFTED.load(std::sync::atomic::Ordering::Relaxed)
            && super::KEY_HAND.load(std::sync::atomic::Ordering::Relaxed);
        if on_key {
            static BACKGROUND_CURSOR: std::sync::Once = std::sync::Once::new();
            BACKGROUND_CURSOR.call_once(allow_background_cursor);
            NSCursor::pointingHandCursor().set();
        } else if !on_grip && (state.grip_cursor || state.key_cursor) {
            // Off the grip and the keys it's the bar (an arrow); another
            // app's window sets its own as the pointer enters it.
            NSCursor::arrowCursor().set();
        }
        state.grip_cursor = on_grip;
        state.key_cursor = on_key;

        // The mascot looks at the pointer while it is near the bar.
        let gaze = if state.collapsed {
            None
        } else {
            let dx = (frame.origin.x - mouse.x)
                .max(mouse.x - (frame.origin.x + frame.size.width))
                .max(0.0);
            let dy = (frame.origin.y - mouse.y)
                .max(mouse.y - (frame.origin.y + frame.size.height))
                .max(0.0);
            (dx.hypot(dy) < GAZE_RADIUS).then(|| {
                (
                    (mouse.x - frame.origin.x).round() as i32,
                    (frame.origin.y + frame.size.height - mouse.y).round() as i32,
                )
            })
        };
        if state.last_gaze != gaze {
            state.last_gaze = gaze;
            let payload = gaze.map(|(x, y)| json!({ "x": x, "y": y }));
            if let Err(e) = app.emit_to(BAR_LABEL, GAZE_EVENT, payload) {
                warn!("Popsicle bar: failed to emit gaze: {e}");
            }
        }

        // Tell the webview where the pointer is on the bar, when it moves.
        if interactive && !state.collapsed {
            let at = (
                (mouse.x - frame.origin.x).round() as i32,
                (frame.origin.y + frame.size.height - mouse.y).round() as i32,
            );
            if state.last_pointer != Some(at) {
                state.last_pointer = Some(at);
                let payload = json!({ "x": at.0, "y": at.1 });
                if let Err(e) = app.emit_to(BAR_LABEL, POINTER_AT_EVENT, payload) {
                    warn!("Popsicle bar: failed to emit pointer position: {e}");
                }
            }
        } else {
            state.last_pointer = None;
        }

        let ignore = !interactive;
        if state.ignoring_mouse != Some(ignore) {
            state.ignoring_mouse = Some(ignore);
            ns_window.setIgnoresMouseEvents(ignore);
            // The webview may not see the pointer leave once events stop
            // reaching it; tell it so no button stays popped out.
            let event = if ignore {
                POINTER_OUT_EVENT
            } else {
                POINTER_IN_EVENT
            };
            if let Err(e) = app.emit_to(BAR_LABEL, event, ()) {
                warn!("Popsicle bar: failed to emit {event}: {e}");
            }
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    use super::*;

    pub(super) struct NoWindow;

    pub(super) fn on_bar_window<F>(_app: &AppHandle, _f: F)
    where
        F: FnOnce(&NoWindow) + Send + 'static,
    {
    }

    pub(super) fn slide(_app: &AppHandle, _w: &NoWindow, _collapse: bool) {}
    pub(super) fn apply_layout(_w: &NoWindow, _layout: BarLayout) {}
    pub(super) fn refresh_glass(_w: &NoWindow) {}
    pub(super) fn move_home(_app: &AppHandle, _w: &NoWindow) {}
    pub(super) fn tint_glass(_rgb: Option<(f64, f64, f64)>, _alpha: f64) {}
    pub(super) fn haptic() {}
    pub(super) fn tick(_app: &AppHandle) {}
}

/// Starts or stops a dictation, exactly like the transcribe shortcut.
/// The page: the pointer is (or isn't) on one of the bar's keys.
#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_hand(hand: bool) {
    KEY_HAND.store(hand, std::sync::atomic::Ordering::Relaxed);
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_toggle_recording(app: AppHandle) {
    crate::signal_handle::send_transcription_input(&app, "transcribe", "popsicle_bar");
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_set_collapsed(app: AppHandle, collapsed: bool) {
    set_collapsed_by_hand(&app, collapsed);
}

/// Current state, for a webview that (re)loads: `{ collapsed, side }`.
#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_state() -> BarStatus {
    current_status()
}

/// Tints the native glass with the bar color (`#rrggbb`); anything else
/// Shows or hides the native glass for the current style.
#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_set_glass(app: AppHandle, enabled: bool) {
    GLASS_WANTED.store(enabled, std::sync::atomic::Ordering::Relaxed);
    mac::on_bar_window(&app, mac::refresh_glass);
}

/// clears the tint. `alpha` (0–1, default 0.35) is how strongly the glass
/// takes the color: the adaptive flavor uses more, for contrast.
#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_glass_tint(app: AppHandle, color: String, alpha: Option<f64>) {
    let alpha = alpha
        .filter(|a| a.is_finite())
        .unwrap_or(0.35)
        .clamp(0.0, 1.0);
    let hex = color.trim().trim_start_matches('#');
    let rgb = (hex.len() == 6)
        .then(|| u32::from_str_radix(hex, 16).ok())
        .flatten()
        .map(|v| {
            (
                ((v >> 16) & 0xff) as f64 / 255.0,
                ((v >> 8) & 0xff) as f64 / 255.0,
                (v & 0xff) as f64 / 255.0,
            )
        });
    mac::on_bar_window(&app, move |_| mac::tint_glass(rgb, alpha));
}

/// Trackpad feedback when a button on the bar is picked up to be moved.
#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_haptic(app: AppHandle) {
    mac::on_bar_window(&app, |_| mac::haptic());
}

/// The webview reports its size and where the pill sits inside it.
#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_layout(app: AppHandle, layout: BarLayout) {
    let values = [
        layout.width,
        layout.height,
        layout.inset_top,
        layout.inset_right,
        layout.inset_bottom,
        layout.inset_left,
        layout.tab_height,
    ];
    let (max_w, max_h) = (1600.0, 600.0);
    if values.iter().any(|v| !v.is_finite() || *v < 0.0)
        || layout.width < 40.0
        || layout.height < 40.0
        || layout.width > max_w
        || layout.height > max_h
    {
        return;
    }
    mac::on_bar_window(&app, move |ns_window| mac::apply_layout(ns_window, layout));
    notepad::follow_bar(&app);
    freezer::follow_bar(&app);
    settings_window::follow_bar(&app);
}

/// Moves the bar with the pointer; called on mouse-down on the bar's background.
#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_start_drag(app: AppHandle) {
    // Even when it can't move, the page waits for the mouse to go up.
    LIFTED.store(true, std::sync::atomic::Ordering::Relaxed);
    if is_collapsed() || settings_window::holds_bar() {
        return;
    }
    if let Some(window) = app.get_webview_window(BAR_LABEL) {
        if let Err(e) = window.start_dragging() {
            warn!("Popsicle bar: failed to start drag: {e}");
        }
    }
}

/// Opens the settings window on the given section (e.g. "archive/history").
/// A page reports an error the app's log should keep (its console isn't in it).
#[tauri::command]
#[specta::specta]
pub fn popsicle_log_error(message: String) {
    error!("Popsicle UI: {message}");
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_open_section(app: AppHandle, section: String) {
    // Out of the bar, on the Space you're on.
    settings_window::open_from_bar(&app, Some(section));
}

/// Brings the bar back home: bottom center of the main screen, shown.
pub fn reset_position(app: &AppHandle) {
    if settings_window::holds_bar() {
        return;
    }
    buddy::hide(app);
    if is_collapsed() {
        set_collapsed(app, false);
    }
    let handle = app.clone();
    mac::on_bar_window(app, move |ns_window| mac::move_home(&handle, ns_window));
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_bar_reset_position(app: AppHandle) {
    reset_position(&app);
}

/// Global shortcut: bring the bar back to the bottom center.
pub struct ResetBarAction;

impl ShortcutAction for ResetBarAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        reset_position(app);
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {}
}

/// The bar keys' own shortcuts: `(binding id, name, description, default)`.
/// Each is shown in its key's bubble and can be changed in Settings.
pub const KEY_SHORTCUTS: [(&str, &str, &str, &str); 6] = [
    (
        "popsicle_mode_bullets",
        "Bullet Points",
        "Turns bullet points on or off for the next dictation.",
        "ctrl+option+1",
    ),
    (
        "popsicle_mode_map",
        "Concept Map",
        "Turns the concept map on or off for the next dictation.",
        "ctrl+option+2",
    ),
    (
        "popsicle_mode_clean",
        "Clean Up",
        "Turns clean-up on or off for the next dictation.",
        "ctrl+option+3",
    ),
    (
        "popsicle_mode_summary",
        "Summary",
        "Turns the summary on or off for the next dictation.",
        "ctrl+option+4",
    ),
    (
        "popsicle_mode_translate",
        "Translate",
        "Turns translation on or off for the next dictation.",
        "ctrl+option+5",
    ),
    (
        "popsicle_toggle_notepad",
        "Notepad",
        "Opens or closes the notepad under the bar.",
        "ctrl+option+n",
    ),
];

/// A note-mode key's shortcut: turns that mode on, or off if it's on.
pub struct NoteModeAction(pub notes::NoteMode);

impl ShortcutAction for NoteModeAction {
    fn start(&self, app: &AppHandle, binding_id: &str, _shortcut_str: &str) {
        // "popsicle_mode_bullets" is the bar's "bullets" key.
        let key = binding_id.trim_start_matches("popsicle_mode_");
        if guide::holds(app, key) {
            return;
        }
        notes::toggle_mode(app, self.0);
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {}
}

/// The notepad key's shortcut: opens or closes it.
pub struct NotepadAction;

impl ShortcutAction for NotepadAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        if guide::holds(app, "note") {
            return;
        }
        notepad::set_open(app, !notepad::is_open());
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {}
}

/// Global shortcut: show or hide the bar.
pub struct ToggleBarAction;

impl ShortcutAction for ToggleBarAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        // The guide waiting for something else: not now.
        if guide::holds(app, if is_collapsed() { "tab" } else { "hide" }) {
            return;
        }
        // Popsicle out on the screen's edge: the bar comes back instead.
        if buddy::is_shown() {
            buddy::hide(app);
            return;
        }
        set_collapsed_by_hand(app, !is_collapsed());
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {}
}

#[cfg(test)]
mod tests {
    use super::{shift_into, EDGE_GAP};

    #[test]
    fn a_bar_past_the_edge_comes_back_in() {
        // The pill 39 pt past the right edge of a 1470 pt screen.
        assert_eq!(shift_into(1008.0, 501.0, 0.0, 1470.0), -(39.0 + EDGE_GAP));
        // Past the left edge.
        assert_eq!(shift_into(-20.0, 501.0, 0.0, 1470.0), 20.0 + EDGE_GAP);
        // Inside: stays.
        assert_eq!(shift_into(500.0, 501.0, 0.0, 1470.0), 0.0);
        // On a screen to the right (from 1470): measured on that one.
        assert_eq!(shift_into(1460.0, 501.0, 1470.0, 3390.0), 10.0 + EDGE_GAP);
        // Wider than the screen: left alone.
        assert_eq!(shift_into(-100.0, 2000.0, 0.0, 1470.0), 0.0);
    }
}
