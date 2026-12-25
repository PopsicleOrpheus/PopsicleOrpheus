//! The guide on the bar, the first time (TODO.md «Il primo minuto», fase 2;
//! `src/popsicle/guide/` draws it): once the opening has turned Popsicle into
//! the bar, Popsicle teaches it from a bubble beside the mic. A quick look at
//! the bar, the first dictation in the notepad (holding the shortcut, or
//! tapping it once), a mode key, a voice command and «Ehi Orpheus», a
//! dictation in an app of yours, and goodbye. Nothing moves on by itself: the
//! bubble waits for what you do, or for "Next" and "Skip".
//!
//! Its window is transparent over the screen the bar is on: clicks go
//! through everywhere but on the bubble (the page says where,
//! `popsicle_guide_hot`). It's never in front, so the pointer and the hand
//! come from here (`mac::watch`), as for the opening and the Freezer.
//!
//! It starts after the opening when the welcome asked for it (`PENDING_KEY`,
//! set by the opening's sheet unless "I already know Popsicle").

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::Duration;

use log::{info, warn};
use serde::{Deserialize, Serialize};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

pub const GUIDE_LABEL: &str = "popsicle_guide";
/// `bool` in popsicle.json: the guide plays after the next opening.
const PENDING_KEY: &str = "guidePending";
/// To the bar: `{ targets, pulse }`, the keys to ring (empty: none).
const RING_EVENT: &str = "popsicle-guide-ring";
/// To the bar: the parts it may press now (`null`: all of them).
const LOCK_EVENT: &str = "popsicle-guide-lock";
/// To the page: something the step isn't about was pressed.
const NUDGE_EVENT: &str = "popsicle-guide-nudge";
/// To the page: `{ x, y }` (page points) or `null`, the pointer over the
/// bubble.
const POINTER_EVENT: &str = "popsicle-guide-pointer";
/// How often the pointer is looked at while it's on.
const WATCH_EVERY: Duration = Duration::from_millis(40);
/// After the opening's bar has come out of the puddle.
const AFTER_OPENING: Duration = Duration::from_millis(900);
/// At most this long for the speech model's warm-up before the guide.
const SETTLE_WAIT: Duration = Duration::from_secs(8);

static RUNNING: AtomicBool = AtomicBool::new(false);
/// What it's on: the whole guide ("tour"), or one errand ("lost": the first
/// «Not pasted», tips.rs). The page asks (`popsicle_guide_mode`).
static MODE: Mutex<&'static str> = Mutex::new("tour");
static RUN: AtomicU64 = AtomicU64::new(0);
/// The bubble and the pretend call's keys (page points): the only places
/// the window takes clicks.
static HOT: Mutex<Vec<GuideRect>> = Mutex::new(Vec::new());
/// The page says the pointer is on a key of the bubble.
static HAND: AtomicBool = AtomicBool::new(false);
/// The last pointer told to the page, and whether the hand is showing.
static POINTER: Mutex<(Option<(i32, i32)>, bool)> = Mutex::new((None, false));
/// While a step waits for one thing, the bar's parts that may be pressed
/// (`mic`, `note`, `out`, `hide`, `tab`, `settings`, a key's id): the rest
/// would take the bar, or the guide, somewhere the step can't follow
/// (Paolo, 11 Dec: off the path it turned into a mess). None: all.
static LOCK: Mutex<Option<Vec<String>>> = Mutex::new(None);

/// Whether the bar's `part` may be pressed now (its key or its shortcut).
pub fn allows(part: &str) -> bool {
    // A hidden bar always comes back.
    if part == "tab" || !RUNNING.load(Ordering::SeqCst) {
        return true;
    }
    LOCK.lock()
        .ok()
        .and_then(|l| l.as_ref().map(|parts| parts.iter().any(|p| p == part)))
        .unwrap_or(true)
}

/// A part that isn't allowed was pressed: the bubble says one step at a
/// time. True when it was stopped.
pub fn holds(app: &AppHandle, part: &str) -> bool {
    if allows(part) {
        return false;
    }
    info!("Popsicle guide: {part} pressed off the path, held");
    let _ = app.emit_to(GUIDE_LABEL, NUDGE_EVENT, part);
    true
}

fn set_lock(app: &AppHandle, parts: Option<Vec<String>>) {
    if let Ok(mut l) = LOCK.lock() {
        *l = parts.clone();
    }
    let _ = app.emit_to(super::BAR_LABEL, LOCK_EVENT, parts);
}

fn pending(app: &AppHandle) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(PENDING_KEY))
        .and_then(|v| v.as_bool())
        .unwrap_or(false)
}

fn set_pending(app: &AppHandle, on: bool) {
    if let Ok(store) = app.store(super::STORE_FILE) {
        store.set(PENDING_KEY, serde_json::json!(on));
        let _ = store.save();
    }
}

/// The opening is over and the bar is out: the guide starts, if it's due.
pub fn after_opening(app: &AppHandle) {
    if !pending(app) || RUNNING.load(Ordering::SeqCst) {
        return;
    }
    let handle = app.clone();
    std::thread::spawn(move || {
        // The speech model's warm-up done first (intro.rs): the guide's
        // first steps ran in fits beside it.
        let waited = std::time::Instant::now();
        while !super::intro::settled() && waited.elapsed() < SETTLE_WAIT {
            std::thread::sleep(Duration::from_millis(150));
        }
        std::thread::sleep(AFTER_OPENING);
        let h = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            set_mode("tour");
            start(&h);
        });
    });
}

pub fn is_running() -> bool {
    RUNNING.load(Ordering::SeqCst)
}

/// One errand of the guide's bubble, not the whole guide (main thread).
pub fn errand(app: &AppHandle, mode: &'static str) {
    if RUNNING.load(Ordering::SeqCst) {
        return;
    }
    info!("Popsicle guide: errand {mode}");
    set_mode(mode);
    if !start(app) {
        set_mode("tour");
    }
}

fn set_mode(mode: &'static str) {
    if let Ok(mut m) = MODE.lock() {
        *m = mode;
    }
}

fn mode() -> &'static str {
    MODE.lock().map(|m| *m).unwrap_or("tour")
}

/// The page: the whole guide, or an errand.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_mode() -> String {
    mode().to_string()
}

fn start(app: &AppHandle) -> bool {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return false;
    }
    #[cfg(target_os = "macos")]
    if !mac::show(app) {
        RUNNING.store(false, Ordering::SeqCst);
        return false;
    }
    let run = RUN.fetch_add(1, Ordering::SeqCst) + 1;
    info!("Popsicle guide: on");
    if let Ok(mut hot) = HOT.lock() {
        hot.clear();
    }
    let this_run = move || RUNNING.load(Ordering::SeqCst) && RUN.load(Ordering::SeqCst) == run;
    let handle = app.clone();
    std::thread::spawn(move || {
        while this_run() {
            #[cfg(target_os = "macos")]
            {
                let h = handle.clone();
                let _ = handle.run_on_main_thread(move || mac::watch(&h));
            }
            std::thread::sleep(WATCH_EVERY);
        }
    });
    true
}

fn ring(app: &AppHandle, targets: &[String], pulse: bool) {
    let _ = app.emit_to(
        super::BAR_LABEL,
        RING_EVENT,
        serde_json::json!({ "targets": targets, "pulse": pulse }),
    );
}

/// The page: "See the guide again" (the menu bar panel, Settings → About).
/// Settings close first: the guide talks about the bar, and they hold it.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_replay(app: AppHandle) {
    if RUNNING.load(Ordering::SeqCst) {
        return;
    }
    info!("Popsicle guide: again");
    let wait = if super::settings_window::holds_bar() {
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.close();
        }
        Duration::from_millis(900)
    } else {
        Duration::from_millis(150)
    };
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(wait);
        // With Popsicle out instead of the bar, the bar first.
        if let Some(back) = super::buddy::bring_bar_back(&handle) {
            std::thread::sleep(back);
        }
        let h = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            set_mode("tour");
            start(&h);
        });
    });
}

/// The bar's pill, in the guide's page points: the bubble sits beside it.
#[derive(Clone, Debug, Serialize, specta::Type)]
pub struct GuideBar {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
    /// The notepad resting on the bar is open (it's above the pill).
    pub note: bool,
    /// What's open out of the bar (notepad, Freezer), their windows: the
    /// bubble goes beside them, never under them (Giacomo, 17 Dec).
    pub panels: Vec<GuideRect>,
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_bar(app: AppHandle) -> Option<GuideBar> {
    #[cfg(target_os = "macos")]
    return mac::bar(&app);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        None
    }
}

/// A place on the guide's page (page points).
#[derive(Clone, Copy, Debug, Deserialize, Serialize, specta::Type)]
pub struct GuideRect {
    pub x: f64,
    pub y: f64,
    pub width: f64,
    pub height: f64,
}

impl GuideRect {
    fn holds(&self, x: f64, y: f64) -> bool {
        x >= self.x && x <= self.x + self.width && y >= self.y && y <= self.y + self.height
    }
}

/// Popsicle out of the bar, its window (a box around it), in the guide's
/// page points: the bubble talks from beside it. `None` while it's in the
/// bar.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_buddy(app: AppHandle) -> Option<GuideRect> {
    if !super::buddy::is_shown() {
        return None;
    }
    #[cfg(target_os = "macos")]
    return mac::buddy(&app);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        None
    }
}

/// The page: where the bubble is now, and the pretend call's banner and
/// note while they're up (page points).
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_hot(rects: Vec<GuideRect>) {
    if let Ok(mut hot) = HOT.lock() {
        *hot = rects;
    }
}

/// The page: how far from the top of its window the screen is free (below
/// the menu bar and the camera's notch), for the pretend call's banner.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_top(app: AppHandle) -> f64 {
    #[cfg(target_os = "macos")]
    return mac::top_inset(&app);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        0.0
    }
}

/// The page: the pointer is (or isn't) on a key of the bubble.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_hand(hand: bool) {
    HAND.store(hand, Ordering::SeqCst);
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_log(message: String) {
    info!("Popsicle guide (page): {message}");
}

/// The page: these keys of the bar get a ring (`mic`, `note`, `out`,
/// `hide`, or a key's id), pulsing to be pressed; none to take it away.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_ring(app: AppHandle, targets: Vec<String>, pulse: bool) {
    ring(&app, &targets, pulse);
}

/// The page: only these parts of the bar now (`null`: all).
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_lock(app: AppHandle, parts: Option<Vec<String>>) {
    set_lock(&app, parts);
}

/// The bar's page, when it (re)loads: the parts it may press now.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_locked() -> Option<Vec<String>> {
    if !RUNNING.load(Ordering::SeqCst) {
        return None;
    }
    LOCK.lock().ok().and_then(|l| l.clone())
}

/// The bar's page: one of its parts the step isn't about was pressed.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_nudge(app: AppHandle, part: String) {
    info!("Popsicle guide: {part} pressed off the path, held");
    let _ = app.emit_to(GUIDE_LABEL, NUDGE_EVENT, part);
}

/// The page: the notepad open (the first dictations go there) or closed.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_note(app: AppHandle, open: bool) {
    super::notepad::set_open(&app, open);
}

/// Whether the guide is on now (the notepad and the Freezer don't explain
/// themselves over it).
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_running() -> bool {
    RUNNING.load(Ordering::SeqCst) && mode() == "tour"
}

/// The page, at «your words»: the notepad open on the panel that adds them.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_note_words(app: AppHandle) {
    super::notepad::set_open(&app, true);
    let handle = app.clone();
    std::thread::spawn(move || {
        // Once its page has had the opening.
        std::thread::sleep(Duration::from_millis(450));
        let _ = handle.emit_to(super::notepad::NOTE_LABEL, "popsicle-note-words", ());
    });
}

/// The page: the guide is over (finished, or left). Not again by itself.
#[tauri::command]
#[specta::specta]
pub fn popsicle_guide_done(app: AppHandle) {
    // An errand leaves the guide as it was.
    if mode() == "tour" {
        set_pending(&app, false);
    }
    if !RUNNING.swap(false, Ordering::SeqCst) {
        return;
    }
    set_mode("tour");
    info!("Popsicle guide: over");
    ring(&app, &[], false);
    set_lock(&app, None);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::hide(&handle);
        #[cfg(not(target_os = "macos"))]
        if let Some(window) = handle.get_webview_window(GUIDE_LABEL) {
            let _ = window.hide();
        }
    });
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;

    use objc2_app_kit::{NSCursor, NSEvent, NSScreen};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use tauri_nspanel::ManagerExt;

    use super::super::BAR_LABEL;
    use crate::popsicle::nswindow::{self, ns_window};

    mod panel {
        #[allow(unused_imports)]
        use tauri::Manager;

        tauri_nspanel::tauri_panel! {
            panel!(PopsicleGuidePanel {
                config: {
                    can_become_key_window: false,
                    can_become_main_window: false,
                    is_floating_panel: true
                }
            })
        }
    }
    use panel::PopsicleGuidePanel;

    fn bar_screen(app: &AppHandle) -> Option<NSRect> {
        if let Some(screen) = ns_window(app, BAR_LABEL).and_then(|b| b.screen()) {
            return Some(screen.frame());
        }
        let mtm = objc2::MainThreadMarker::new()?;
        NSScreen::mainScreen(mtm).map(|s| s.frame())
    }

    /// Its window over the whole screen the bar is on (made the first time,
    /// its page loaded again after that).
    pub(super) fn show(app: &AppHandle) -> bool {
        let Some(screen) = bar_screen(app) else {
            return false;
        };
        match app.get_webview_window(GUIDE_LABEL) {
            // Kept from a past guide (`Rivedi la guida`): from the start.
            Some(window) => {
                let _ = window.eval("location.reload()");
            }
            None => {
                let built = nswindow::panel::<PopsicleGuidePanel>(
                    app,
                    GUIDE_LABEL,
                    "src/popsicle/guide/index.html",
                    (screen.size.width, screen.size.height),
                    false,
                )
                .build();
                if let Err(e) = built {
                    warn!("Popsicle guide: failed to create its window: {e}");
                    return false;
                }
            }
        }
        let Some(ns) = ns_window(app, GUIDE_LABEL) else {
            return false;
        };
        ns.setFrame_display(
            NSRect::new(
                NSPoint::new(screen.origin.x, screen.origin.y),
                NSSize::new(screen.size.width, screen.size.height),
            ),
            false,
        );
        match app.get_webview_panel(GUIDE_LABEL) {
            Ok(panel) => panel.show(),
            Err(_) => {
                if let Some(w) = app.get_webview_window(GUIDE_LABEL) {
                    let _ = w.show();
                }
            }
        }
        crate::popsicle::space::join(ns);
        // One above the bar's level: the notepad and the Freezer open as the
        // bar's children at its level, ordered over the guide, and covered
        // its bubble (Giacomo's video, 17 Dec). Clicks pass through all but
        // the bubble, so nothing under it is lost.
        ns.setLevel(1001);
        ns.setIgnoresMouseEvents(true);
        true
    }

    pub(super) fn hide(app: &AppHandle) {
        match app.get_webview_panel(GUIDE_LABEL) {
            Ok(panel) => panel.hide(),
            Err(_) => {
                if let Some(w) = app.get_webview_window(GUIDE_LABEL) {
                    let _ = w.hide();
                }
            }
        }
        if let Some(ns) = ns_window(app, GUIDE_LABEL) {
            ns.setIgnoresMouseEvents(true);
        }
        NSCursor::arrowCursor().set();
    }

    /// Clicks on the bubble only; the pointer to the page, the hand on its
    /// keys.
    pub(super) fn watch(app: &AppHandle) {
        let Some(ns) = ns_window(app, GUIDE_LABEL) else {
            return;
        };
        let frame = ns.frame();
        let mouse = NSEvent::mouseLocation();
        let x = mouse.x - frame.origin.x;
        let y = frame.origin.y + frame.size.height - mouse.y;
        let on = HOT
            .lock()
            .map(|hot| hot.iter().any(|r| r.holds(x, y)))
            .unwrap_or(false);
        if ns.ignoresMouseEvents() == on {
            ns.setIgnoresMouseEvents(!on);
        }
        let at = on.then(|| (x.round() as i32, y.round() as i32));
        let Ok(mut last) = POINTER.lock() else {
            return;
        };
        if last.0 != at {
            last.0 = at;
            let payload = at.map(|(x, y)| serde_json::json!({ "x": x, "y": y }));
            let _ = app.emit_to(GUIDE_LABEL, POINTER_EVENT, payload);
        }
        let hand = on && HAND.load(Ordering::SeqCst);
        if hand {
            crate::popsicle::allow_background_cursor();
            NSCursor::pointingHandCursor().set();
        } else if last.1 {
            NSCursor::arrowCursor().set();
        }
        last.1 = hand;
    }

    /// The menu bar's height, or the notch's when the menu bar hides by
    /// itself: whatever is bigger.
    pub(super) fn top_inset(app: &AppHandle) -> f64 {
        let screen = ns_window(app, GUIDE_LABEL)
            .and_then(|w| w.screen())
            .or_else(|| ns_window(app, BAR_LABEL).and_then(|w| w.screen()));
        let Some(screen) = screen else {
            return 0.0;
        };
        let frame = screen.frame();
        let visible = screen.visibleFrame();
        let menu = (frame.origin.y + frame.size.height) - (visible.origin.y + visible.size.height);
        let notch = screen.safeAreaInsets().top;
        menu.max(notch).max(0.0)
    }

    /// A window of ours, if it's on screen, in the guide's page points.
    fn on_page(app: &AppHandle, guide: NSRect, label: &str) -> Option<GuideRect> {
        let window = ns_window(app, label)?;
        if !window.isVisible() {
            return None;
        }
        let f = window.frame();
        Some(GuideRect {
            x: f.origin.x - guide.origin.x,
            y: guide.origin.y + guide.size.height - (f.origin.y + f.size.height),
            width: f.size.width,
            height: f.size.height,
        })
    }

    pub(super) fn buddy(app: &AppHandle) -> Option<GuideRect> {
        let guide = ns_window(app, GUIDE_LABEL)?.frame();
        on_page(app, guide, crate::popsicle::buddy::BUDDY_LABEL)
    }

    pub(super) fn bar(app: &AppHandle) -> Option<GuideBar> {
        let guide = ns_window(app, GUIDE_LABEL)?.frame();
        let bar = ns_window(app, BAR_LABEL)?;
        if !bar.isVisible() {
            return None;
        }
        let bar = bar.frame();
        let layout = crate::popsicle::current_layout();
        let (left, right, bottom, top) = layout
            .map(|l| (l.inset_left, l.inset_right, l.inset_bottom, l.inset_top))
            .unwrap_or((0.0, 0.0, 0.0, 0.0));
        let width = (bar.size.width - left - right).max(40.0);
        let height = (bar.size.height - top - bottom).max(24.0);
        let pill_bottom = bar.origin.y + bottom;
        Some(GuideBar {
            x: bar.origin.x + left - guide.origin.x,
            y: guide.origin.y + guide.size.height - (pill_bottom + height),
            width,
            height,
            note: crate::popsicle::notepad::is_open(),
            panels: [
                crate::popsicle::notepad::NOTE_LABEL,
                crate::popsicle::freezer::FREEZER_LABEL,
            ]
            .iter()
            .filter_map(|label| on_page(app, guide, label))
            .collect(),
        })
    }
}
