//! The notepad: a blank page that drops down from the bar. While it is open,
//! dictations are written into it instead of being pasted into another app,
//! and its buttons reorganize the text (see `notes.rs`).
//!
//! Unlike the bar, the notepad takes the keyboard (the user edits the text),
//! but it is still a non-activating panel: the app the user was in stays
//! active behind it. It is a child window of the bar, so it moves with it.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};

use log::{debug, error, info, warn};
use tauri::{AppHandle, Emitter, Manager};

use super::BAR_LABEL;

pub const NOTE_LABEL: &str = "popsicle_note";
/// `bool`, to the bar and the notepad: whether the notepad is open.
const OPEN_EVENT: &str = "popsicle-note-open";
/// `String`, to the notepad: a finished dictation to write in.
const DICTATION_EVENT: &str = "popsicle-note-dictation";

const WIDTH: f64 = 460.0;
const HEIGHT: f64 = 440.0;
/// Enlarged with the page's expand key (smaller if the screen is).
const EXPANDED_WIDTH: f64 = 780.0;
const EXPANDED_HEIGHT: f64 = 680.0;
/// Never squeezed shorter than this to fit next to the bar.
const MIN_HEIGHT: f64 = 260.0;
/// Space between the bar's pill and the page.
const GAP: f64 = 2.0;
/// The window's clear margin under the page, for its shadow (`.pn-root` in
/// note.css; the words tab under the page is now a key in the tabs' row).
const PAGE_PAD_BOTTOM: f64 = 20.0;
/// Room between the bar's pill and the page above it. The hover bubbles
/// that used to sit there are gone, so the page comes right down to the
/// bar (18 nov: the gap looked like a hole); the bar is drawn over it.
const ABOVE_GAP: f64 = 8.0;
/// Space kept from the edges of the screen when enlarged.
const MARGIN: f64 = 16.0;

/// Attached to the bar: the window's clear sides (the page's shadow,
/// `.pn-root` padding in note.css), how far the page tucks under the pill so
/// no hairline shows between them, and the narrowest bar it attaches to.
const ATTACH_SIDE: f64 = 24.0;
const ATTACH_OVERLAP: f64 = 1.0;
const MIN_ATTACHED_WIDTH: f64 = 300.0;

/// `NoteDock`, to the bar and the notepad.
const DOCK_EVENT: &str = "popsicle-note-dock";

/// Whether the page sits attached on the bar, and how tall the bar's pill
/// is.
#[derive(Clone, Copy, PartialEq, serde::Serialize, specta::Type)]
pub struct NoteDock {
    pub docked: bool,
    pub slot: f64,
}

static DOCK: std::sync::Mutex<NoteDock> = std::sync::Mutex::new(NoteDock {
    docked: false,
    slot: 0.0,
});

/// The page sits attached on the bar (the bar squares its top corners).
pub fn is_docked() -> bool {
    is_open() && DOCK.lock().map(|d| d.docked).unwrap_or(false)
}

fn set_dock(app: &AppHandle, dock: NoteDock) {
    let Ok(mut current) = DOCK.lock() else {
        return;
    };
    if *current == dock {
        return;
    }
    *current = dock;
    drop(current);
    for label in [BAR_LABEL, NOTE_LABEL] {
        let _ = app.emit_to(label, DOCK_EVENT, dock);
    }
    super::refresh_bar_glass(app);
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_note_dock() -> NoteDock {
    let dock = DOCK.lock().map(|d| *d).unwrap_or(NoteDock {
        docked: false,
        slot: 0.0,
    });
    NoteDock {
        docked: dock.docked && is_open(),
        ..dock
    }
}

/// How tall the window is on the bar (the page itself is 22 points less,
/// the shadow's room above it). Shorter than the floating sheet (18 nov).
/// Settings → Bar → Notepad changes it ("noteHeight" in popsicle.json).
const ON_BAR_HEIGHT: f64 = 330.0;
const ON_BAR_MIN: f64 = 260.0;
const ON_BAR_MAX: f64 = 720.0;
const HEIGHT_KEY: &str = "noteHeight";
/// The height chosen in Settings, as f64 bits; 0 until read.
static ON_BAR_TALL: AtomicU64 = AtomicU64::new(0);

/// The page's height on the bar: chosen in Settings, or the default.
fn on_bar_height(app: &AppHandle) -> f64 {
    let bits = ON_BAR_TALL.load(Ordering::Relaxed);
    if bits != 0 {
        return f64::from_bits(bits);
    }
    use tauri_plugin_store::StoreExt;
    let tall = app
        .store("popsicle.json")
        .ok()
        .and_then(|store| store.get(HEIGHT_KEY))
        .and_then(|v| v.as_f64())
        .unwrap_or(ON_BAR_HEIGHT)
        .clamp(ON_BAR_MIN, ON_BAR_MAX);
    ON_BAR_TALL.store(tall.to_bits(), Ordering::Relaxed);
    tall
}

/// Settings → Bar → Notepad: how tall the page is on the bar. Kept, and
/// the open page takes it at once.
#[tauri::command]
#[specta::specta]
pub fn popsicle_note_set_height(app: AppHandle, height: f64) {
    let tall = height.clamp(ON_BAR_MIN, ON_BAR_MAX).round();
    ON_BAR_TALL.store(tall.to_bits(), Ordering::Relaxed);
    use tauri_plugin_store::StoreExt;
    match app.store("popsicle.json") {
        Ok(store) => {
            store.set(HEIGHT_KEY, serde_json::json!(tall));
            if let Err(e) = store.save() {
                warn!("Popsicle notepad: failed to save its height: {e}");
            }
        }
        Err(e) => warn!("Popsicle notepad: can't open popsicle.json: {e}"),
    }
    if is_open() {
        mac::replace(&app);
    }
}

static OPEN: AtomicBool = AtomicBool::new(false);
/// The page is enlarged; kept until the user shrinks it again.
static EXPANDED: AtomicBool = AtomicBool::new(false);

pub fn is_open() -> bool {
    OPEN.load(Ordering::SeqCst)
}

/// The bar changed size (keys came or went, recording keys, mini bar):
/// the open page stays centered on it.
pub fn follow_bar(app: &AppHandle) {
    if is_open() {
        mac::replace(app);
    }
}

/// Sends a finished dictation to the notepad when it is open. Returns false
/// when it isn't, and the text should be pasted as usual.
pub fn deliver(app: &AppHandle, text: &str) -> bool {
    if !is_open() {
        return false;
    }
    match app.emit_to(NOTE_LABEL, DICTATION_EVENT, text) {
        Ok(()) => true,
        Err(e) => {
            warn!("Popsicle notepad: failed to send the dictation: {e}");
            false
        }
    }
}

fn emit_open(app: &AppHandle, open: bool) {
    for label in [BAR_LABEL, NOTE_LABEL, super::guide::GUIDE_LABEL] {
        let _ = app.emit_to(label, OPEN_EVENT, open);
    }
}

pub fn set_open(app: &AppHandle, open: bool) {
    if is_open() == open {
        return;
    }
    // It hangs from the bar: with Popsicle out instead, the bar first.
    if open {
        if let Some(wait) = super::buddy::bring_bar_back(app) {
            let handle = app.clone();
            std::thread::spawn(move || {
                std::thread::sleep(wait);
                set_open(&handle, true);
            });
            return;
        }
    }
    // It hangs from the bar, and so do Settings: one thing at a time.
    // Settings go back into the bar first, then the notepad opens.
    if open && super::settings_window::holds_bar() {
        // The bar already shows (and sounds) the notepad open: it isn't
        // told otherwise meanwhile, or it would sound closing and opening.
        info!("Popsicle notepad: closing Settings first");
        if let Some(window) = app.get_webview_window("main") {
            let _ = window.close();
        }
        let handle = app.clone();
        std::thread::spawn(move || {
            let waited = std::time::Instant::now();
            while super::settings_window::holds_bar()
                && waited.elapsed() < std::time::Duration::from_secs(3)
            {
                std::thread::sleep(std::time::Duration::from_millis(50));
            }
            std::thread::sleep(std::time::Duration::from_millis(60));
            if super::settings_window::holds_bar() {
                emit_open(&handle, false);
            } else {
                set_open(&handle, true);
            }
        });
        return;
    }
    info!("Popsicle notepad: {}", if open { "open" } else { "closed" });
    // One thing hangs from the bar at a time.
    if open {
        super::freezer::set_open(app, false, None);
    }
    OPEN.store(open, Ordering::SeqCst);
    emit_open(app, open);
    if !open {
        mac::hide(app);
        set_dock(
            app,
            NoteDock {
                docked: false,
                slot: 0.0,
            },
        );
    } else if super::is_collapsed() {
        // It hangs from the bar: bring the bar back first, and place the page
        // once the bar has slid into place.
        super::set_collapsed(app, false);
        let handle = app.clone();
        std::thread::spawn(move || {
            std::thread::sleep(std::time::Duration::from_millis(260));
            if is_open() {
                mac::show(&handle);
            }
        });
    } else {
        mac::show(app);
    }
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_note_is_open() -> bool {
    is_open()
}

/// A note made elsewhere (a call's transcript) waiting for the notepad.
#[derive(Clone, serde::Serialize, specta::Type)]
pub struct NewNote {
    pub title: String,
    pub text: String,
    /// A call's transcript with times, kept apart from the text (the
    /// notepad's Transcript key shows it).
    pub transcript: Option<String>,
}

/// New notes waiting for the page, in the order they came: a call's note
/// and a "Note: …" said meanwhile each get their tab.
static PENDING: std::sync::Mutex<std::collections::VecDeque<NewNote>> =
    std::sync::Mutex::new(std::collections::VecDeque::new());

/// `()`, to the notepad: a new note is waiting (`popsicle_note_take_new`).
const NEW_NOTE_EVENT: &str = "popsicle-note-new";

/// Opens the notepad on a new note with this text; the one on the page is
/// kept in Saved notes, as with "New note". The page takes it when it's
/// ready (it may not have loaded yet).
pub fn open_new_note(app: &AppHandle, title: String, text: String) {
    open_call_note(app, title, text, None);
}

/// A new note with a call's transcript kept apart from its text.
pub fn open_call_note(app: &AppHandle, title: String, text: String, transcript: Option<String>) {
    if let Ok(mut pending) = PENDING.lock() {
        pending.push_back(NewNote {
            title,
            text,
            transcript,
        });
    }
    set_open(app, true);
    let _ = app.emit_to(NOTE_LABEL, NEW_NOTE_EVENT, ());
}

/// The next note waiting for the page, once (the page asks until None).
#[tauri::command]
#[specta::specta]
pub fn popsicle_note_take_new() -> Option<NewNote> {
    PENDING.lock().ok().and_then(|mut p| p.pop_front())
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_note_set_open(app: AppHandle, open: bool) {
    // The guide keeps it as its step needs it (its ✕, esc, the bar's key).
    if open != is_open() && super::guide::holds(&app, "note") {
        // The bar may have drawn it already: it's put back.
        emit_open(&app, is_open());
        return;
    }
    set_open(&app, open);
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_note_is_expanded() -> bool {
    EXPANDED.load(Ordering::SeqCst)
}

/// The page's expand key: a bigger page for longer notes, or back.
#[tauri::command]
#[specta::specta]
pub fn popsicle_note_set_expanded(app: AppHandle, expanded: bool) {
    EXPANDED.store(expanded, Ordering::SeqCst);
    if is_open() {
        mac::replace(&app);
    }
}

/// The user clicked into the notepad to type: bring Popsicle forward so the
/// app they were in really lets go of the keyboard (its cursor stops
/// blinking, keys can't land there by mistake). Dictating never calls this,
/// so dictation keeps the other app's focus.
#[tauri::command]
#[specta::specta]
pub fn popsicle_note_take_keyboard(app: AppHandle) {
    mac::take_keyboard(&app);
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;
    use objc2_app_kit::{NSWindow, NSWindowOrderingMode};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use tauri_nspanel::ManagerExt;

    use crate::popsicle::nswindow::{self, ns_window_of};
    use panel::PopsicleNotePanel;

    /// Its own module: the macro brings AppKit names into scope.
    mod panel {
        #[allow(unused_imports)]
        use tauri::Manager;

        tauri_nspanel::tauri_panel! {
            panel!(PopsicleNotePanel {
                config: {
                    can_become_key_window: true,
                    can_become_main_window: false,
                    is_floating_panel: true
                }
            })
        }
    }

    fn create(app: &AppHandle) -> bool {
        // Focusable: a click to write takes the keyboard.
        let result = nswindow::panel::<PopsicleNotePanel>(
            app,
            NOTE_LABEL,
            "src/popsicle/note/index.html",
            (WIDTH, HEIGHT),
            true,
        )
        .build();
        if let Err(e) = result {
            error!("Popsicle notepad: failed to create panel: {e}");
            return false;
        }
        true
    }

    /// Below the bar when there is room on screen, otherwise above it,
    /// centered on the pill.
    fn place(app: &AppHandle, bar: &NSWindow, note: &NSWindow) {
        let bar_frame = bar.frame();
        let layout = crate::popsicle::current_layout();
        let (inset_top, inset_bottom, inset_left, inset_right, tab) = layout
            .map(|l| {
                (
                    l.inset_top,
                    l.inset_bottom,
                    l.inset_left,
                    l.inset_right,
                    l.hit_bottom,
                )
            })
            .unwrap_or((0.0, 0.0, 0.0, 0.0, 0.0));
        let pill_left = bar_frame.origin.x + inset_left;
        let pill_width = bar_frame.size.width - inset_left - inset_right;
        let pill_bottom = bar_frame.origin.y + inset_bottom;
        let pill_top = bar_frame.origin.y + bar_frame.size.height - inset_top;

        let (mut width, mut height) = if EXPANDED.load(Ordering::SeqCst) {
            (EXPANDED_WIDTH, EXPANDED_HEIGHT)
        } else {
            (WIDTH, HEIGHT)
        };

        let pill_height = (pill_top - pill_bottom).max(0.0);
        // Attached (A in docs/mockups/note-larghe.html): over the bar, as
        // wide as the pill, its flat bottom resting right on it; the pill's
        // top corners square off (bar.css, data-note-attached), so the two
        // are one block. The window's sides are the page's shadow room. Not
        // with a bar too narrow to hold a page (the mini bar), nor when
        // there's no room over it.
        if pill_height > 0.0 && pill_width >= MIN_ATTACHED_WIDTH {
            let bottom = pill_top - ATTACH_OVERLAP;
            let mut tall = super::on_bar_height(app);
            let mut fits = true;
            if let Some(visible) = bar.screen().map(|s| s.visibleFrame()) {
                let room = visible.origin.y + visible.size.height - bottom;
                tall = tall.min(room);
                fits = tall >= MIN_HEIGHT;
            }
            if fits {
                let w = pill_width + 2.0 * ATTACH_SIDE;
                let frame = NSRect::new(
                    NSPoint::new(pill_left - ATTACH_SIDE, bottom),
                    NSSize::new(w, tall),
                );
                set_dock(
                    app,
                    NoteDock {
                        docked: true,
                        slot: pill_height,
                    },
                );
                if note.frame() != frame {
                    debug!("Popsicle notepad: on the bar at {frame:?}");
                    note.setFrame_display(frame, true);
                }
                return;
            }
        }
        set_dock(
            app,
            NoteDock {
                docked: false,
                slot: 0.0,
            },
        );
        // The paper tab under the pill stays visible and clickable. Above,
        // the page starts just over the hover bubbles (two stacked over
        // Pulisci, about 2 cm), which fill the bar window's top margin. The
        // bar is drawn over the page anyway, so a bubble never hides.
        let below_top = pill_bottom - tab.clamp(0.0, 40.0) - GAP;
        let above_bottom = pill_top + ABOVE_GAP - PAGE_PAD_BOTTOM;
        let mut y = below_top - height;
        let mut x = pill_left + pill_width / 2.0 - width / 2.0;
        if let Some(screen) = bar.screen() {
            let visible = screen.visibleFrame();
            width = width.min(visible.size.width - 2.0 * MARGIN);
            x = pill_left + pill_width / 2.0 - width / 2.0;
            let room_below = below_top - visible.origin.y;
            let room_above = visible.origin.y + visible.size.height - above_bottom;
            // Under the bar if it fits, else over it; else the roomier side,
            // made shorter.
            if room_below >= height {
                y = below_top - height;
            } else if room_above >= height {
                y = above_bottom;
            } else if room_below >= room_above {
                height = room_below.max(MIN_HEIGHT);
                y = below_top - height;
            } else {
                height = room_above.max(MIN_HEIGHT);
                y = above_bottom;
            }
            let max_x = visible.origin.x + visible.size.width - width;
            x = x.clamp(visible.origin.x, max_x.max(visible.origin.x));
        }
        let frame = NSRect::new(NSPoint::new(x, y), NSSize::new(width, height));
        if note.frame() != frame {
            debug!(
                "Popsicle notepad: at {frame:?}, pill x {pill_left}..{}",
                pill_left + pill_width
            );
            note.setFrame_display(frame, true);
        }
    }

    pub(super) fn show(app: &AppHandle) {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || {
            if handle.get_webview_window(NOTE_LABEL).is_none() && !create(&handle) {
                OPEN.store(false, Ordering::SeqCst);
                emit_open(&handle, false);
                return;
            }
            let (Some(bar), Some(note)) = (
                handle.get_webview_window(BAR_LABEL),
                handle.get_webview_window(NOTE_LABEL),
            ) else {
                warn!("Popsicle notepad: bar or notepad window missing");
                return;
            };
            let (Some(bar_ns), Some(note_ns)) = (ns_window_of(&bar), ns_window_of(&note)) else {
                warn!("Popsicle notepad: no native window");
                return;
            };
            place(&handle, bar_ns, note_ns);
            match handle.get_webview_panel(NOTE_LABEL) {
                Ok(panel) => panel.show_and_make_key(),
                Err(e) => {
                    warn!("Popsicle notepad: not a panel ({e:?}), showing as a window");
                    let _ = note.show();
                    let _ = note.set_focus();
                }
            }
            // Moves with the bar from now on, drawn under it: the bar's hover
            // bubbles stay visible over the page.
            // SAFETY: both are live windows of this app, on the main thread;
            // the child is removed again in `hide`.
            unsafe { bar_ns.addChildWindow_ordered(note_ns, NSWindowOrderingMode::Below) };
            // With the bar in its own Space, so it doesn't slide with Spaces.
            super::super::space::join(note_ns);
        });
        if let Err(e) = result {
            error!("Popsicle notepad: failed to reach the main thread: {e}");
        }
    }

    /// Places the open page again (after the expand key).
    pub(super) fn replace(app: &AppHandle) {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || {
            let (Some(bar), Some(note)) = (
                handle.get_webview_window(BAR_LABEL),
                handle.get_webview_window(NOTE_LABEL),
            ) else {
                return;
            };
            if let (Some(bar_ns), Some(note_ns)) = (ns_window_of(&bar), ns_window_of(&note)) {
                place(&handle, bar_ns, note_ns);
            }
        });
        if let Err(e) = result {
            error!("Popsicle notepad: failed to reach the main thread: {e}");
        }
    }

    pub(super) fn hide(app: &AppHandle) {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || {
            let Some(note) = handle.get_webview_window(NOTE_LABEL) else {
                return;
            };
            if let (Some(bar), Some(note_ns)) =
                (handle.get_webview_window(BAR_LABEL), ns_window_of(&note))
            {
                if let Some(bar_ns) = ns_window_of(&bar) {
                    bar_ns.removeChildWindow(note_ns);
                }
            }
            if let Ok(panel) = handle.get_webview_panel(NOTE_LABEL) {
                panel.hide();
            }
        });
        if let Err(e) = result {
            error!("Popsicle notepad: failed to reach the main thread: {e}");
        }
    }

    pub(super) fn take_keyboard(app: &AppHandle) {
        let handle = app.clone();
        let result = app.run_on_main_thread(move || {
            let Some(mtm) = objc2::MainThreadMarker::new() else {
                return;
            };
            objc2_app_kit::NSApplication::sharedApplication(mtm).activate();
            if let Some(note) = handle.get_webview_window(NOTE_LABEL) {
                if let Some(note_ns) = ns_window_of(&note) {
                    // Already on screen: just the keyboard, so it stays
                    // under the bar.
                    note_ns.makeKeyWindow();
                }
            }
        });
        if let Err(e) = result {
            error!("Popsicle notepad: failed to reach the main thread: {e}");
        }
    }
}

#[cfg(not(target_os = "macos"))]
mod mac {
    use super::*;
    pub(super) fn show(_app: &AppHandle) {}
    pub(super) fn replace(_app: &AppHandle) {}
    pub(super) fn hide(_app: &AppHandle) {}
    pub(super) fn take_keyboard(_app: &AppHandle) {}
}
