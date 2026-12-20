//! Tips, one at a time and only when they help (TODO.md «Il primo minuto»,
//! fase 3). After a dictation, at most one: tapping the shortcut once
//! instead of holding it (after three held ones), «Orpheus, stop» (after a
//! long tapped one), a voice command, the notepad, the favourites in the
//! History. Each is said once, in the capsule at the top of the screen
//! (overlay.rs, the "tip" banner; `src/popsicle/overlay/Banners.tsx`), with
//! "OK" and "Don't show again", which turns them all off (Settings → Bar and
//! look → Mascot turns them back on).
//!
//! And the first time a dictation finds no text field («Not pasted»), the
//! guide's bubble beside the bar says nothing is lost: ⌃⌥V, and the History
//! (guide.rs, its "lost" errand).

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::Mutex;
use std::time::{Duration, SystemTime, UNIX_EPOCH};

use log::info;
use serde::Serialize;
use specta::Type;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use super::rewards::Dictation;
use crate::transcription_coordinator::RecordingPhase;

/// `bool` in popsicle.json: tips on (the default) or off.
const ON_KEY: &str = "tipsOn";
/// The tips already said, by id.
const SEEN_KEY: &str = "tipsSeen";
/// Dictations held (not tapped), and whether one was ever tapped.
const HELD_KEY: &str = "tipsHeld";
const TAPPED_KEY: &str = "tipsTapped";
/// When the last tip was said (seconds since 1970).
const LAST_KEY: &str = "tipsLast";
/// `true` once «Not pasted» was explained.
const LOST_KEY: &str = "notPastedExplained";

/// No two tips closer than this.
const GAP_SECONDS: u64 = 3 * 60 * 60;
/// After the dictation, once its capsule has gone.
const AFTER: Duration = Duration::from_millis(1600);

/// This recording was tapped on (it stayed on after the key came up).
static LOCKED: AtomicBool = AtomicBool::new(false);
/// When «Not pasted» last showed (ms since 1970): no tip over it.
static NOT_PASTED_AT: AtomicU64 = AtomicU64::new(0);
/// The tip showing in the capsule.
static CURRENT: Mutex<Option<TipView>> = Mutex::new(None);

/// A tip, for the capsule's page: its id (the text is
/// `popsicle.tips.<id>` in translation.json) and a shortcut it names.
#[derive(Clone, Debug, Serialize, Type)]
pub struct TipView {
    pub id: String,
    pub keys: Option<String>,
}

fn now_ms() -> u64 {
    SystemTime::now()
        .duration_since(UNIX_EPOCH)
        .map(|d| d.as_millis() as u64)
        .unwrap_or(0)
}

/// From the recording's phases (transcription_coordinator.rs).
pub fn phase(phase: RecordingPhase) {
    match phase {
        RecordingPhase::Started => LOCKED.store(false, Ordering::SeqCst),
        RecordingPhase::Locked => LOCKED.store(true, Ordering::SeqCst),
        _ => {}
    }
}

fn store_bool(app: &AppHandle, key: &str, default: bool) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(key))
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}

fn store_u64(app: &AppHandle, key: &str) -> u64 {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(key))
        .and_then(|v| v.as_u64())
        .unwrap_or(0)
}

fn set(app: &AppHandle, key: &str, value: serde_json::Value) {
    if let Ok(store) = app.store(super::STORE_FILE) {
        store.set(key, value);
        let _ = store.save();
    }
}

fn seen(app: &AppHandle) -> Vec<String> {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(SEEN_KEY))
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

pub fn enabled(app: &AppHandle) -> bool {
    store_bool(app, ON_KEY, true)
}

/// What there is to know so far, for picking a tip.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Facts {
    /// Dictations held (the key down all along), and whether one was ever
    /// tapped.
    held: u64,
    tapped: bool,
    /// This one: tapped, and how long.
    locked: bool,
    seconds: f64,
    dictations: u64,
    command_used: bool,
    stop_used: bool,
    notepad_used: bool,
}

/// The tip that helps now, if any (the ones already said left out).
fn pick(facts: Facts, said: &[String]) -> Option<&'static str> {
    let candidates: [(&str, bool); 5] = [
        ("tap", !facts.tapped && facts.held >= 3),
        (
            "stop",
            facts.locked && facts.seconds >= 30.0 && !facts.stop_used,
        ),
        ("commands", facts.dictations >= 6 && !facts.command_used),
        ("notepad", facts.dictations >= 10 && !facts.notepad_used),
        ("favorites", facts.dictations >= 15),
    ];
    candidates
        .into_iter()
        .find(|(id, due)| *due && !said.iter().any(|s| s == id))
        .map(|(id, _)| id)
}

/// A dictation was pasted (rewards.rs): the counts, and maybe a tip.
pub fn dictated(app: &AppHandle, dictation: &Dictation) {
    let locked = LOCKED.load(Ordering::SeqCst);
    let held = store_u64(app, HELD_KEY) + u64::from(!locked);
    let tapped = store_bool(app, TAPPED_KEY, false) || locked;
    set(app, HELD_KEY, serde_json::json!(held));
    set(app, TAPPED_KEY, serde_json::json!(tapped));

    if !enabled(app) || super::guide::is_running() {
        return;
    }
    // «Not pasted» is in the capsule: it stays.
    if now_ms().saturating_sub(NOT_PASTED_AT.load(Ordering::SeqCst)) < 10_000 {
        return;
    }
    let last = store_u64(app, LAST_KEY);
    let now = now_ms() / 1000;
    if last > 0 && now.saturating_sub(last) < GAP_SECONDS {
        return;
    }
    let facts = Facts {
        held,
        tapped,
        locked,
        seconds: dictation.seconds,
        dictations: super::rewards::dictation_count(app),
        command_used: dictation.command || super::rewards::won(app, "command"),
        stop_used: super::rewards::won(app, "stop"),
        notepad_used: dictation.notepad || super::rewards::won(app, "notepad"),
    };
    let said = seen(app);
    let Some(id) = pick(facts, &said) else {
        return;
    };
    let mut said = said;
    said.push(id.to_string());
    set(app, SEEN_KEY, serde_json::json!(said));
    set(app, LAST_KEY, serde_json::json!(now));
    let keys = (id == "tap").then(|| dictate_keys(app)).flatten();
    let tip = TipView {
        id: id.to_string(),
        keys,
    };
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(AFTER);
        if !crate::overlay::banner_free() {
            return;
        }
        info!("Popsicle tip: {}", tip.id);
        if let Ok(mut current) = CURRENT.lock() {
            *current = Some(tip);
        }
        crate::overlay::show_banner(&handle, "tip");
    });
}

fn dictate_keys(app: &AppHandle) -> Option<String> {
    crate::settings::get_settings(app)
        .bindings
        .get("transcribe")
        .map(|b| b.current_binding.clone())
        .filter(|b| !b.is_empty())
}

/// «Not pasted» showed (overlay.rs): the first time, the guide says
/// nothing is lost.
pub fn not_pasted(app: &AppHandle) {
    NOT_PASTED_AT.store(now_ms(), Ordering::SeqCst);
    if store_bool(app, LOST_KEY, false) || !enabled(app) || super::guide::is_running() {
        return;
    }
    set(app, LOST_KEY, serde_json::json!(true));
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(700));
        let h = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            super::guide::errand(&h, "lost");
        });
    });
}

/// The capsule's page: the tip to show.
#[tauri::command]
#[specta::specta]
pub fn popsicle_tip_current() -> Option<TipView> {
    CURRENT.lock().ok().and_then(|c| c.clone())
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_tips_enabled(app: AppHandle) -> bool {
    enabled(&app)
}

/// "Don't show again" (all of them), or the switch in Settings.
#[tauri::command]
#[specta::specta]
pub fn popsicle_set_tips(app: AppHandle, enabled: bool) {
    info!("Popsicle tips: {}", if enabled { "on" } else { "off" });
    set(&app, ON_KEY, serde_json::json!(enabled));
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn three_held_dictations_teach_the_tap() {
        let facts = Facts {
            held: 3,
            dictations: 3,
            ..Facts::default()
        };
        assert_eq!(pick(facts, &[]), Some("tap"));
        assert_eq!(pick(Facts { held: 2, ..facts }, &[]), None);
        // Tapped once already: nothing to teach.
        assert_eq!(
            pick(
                Facts {
                    tapped: true,
                    ..facts
                },
                &[]
            ),
            None
        );
    }

    #[test]
    fn a_long_tapped_dictation_teaches_the_spoken_stop() {
        let facts = Facts {
            tapped: true,
            locked: true,
            seconds: 42.0,
            dictations: 2,
            ..Facts::default()
        };
        assert_eq!(pick(facts, &[]), Some("stop"));
        assert_eq!(
            pick(
                Facts {
                    stop_used: true,
                    ..facts
                },
                &[]
            ),
            None
        );
    }

    #[test]
    fn a_tip_is_said_once() {
        let facts = Facts {
            tapped: true,
            dictations: 20,
            command_used: true,
            notepad_used: true,
            stop_used: true,
            ..Facts::default()
        };
        assert_eq!(pick(facts, &[]), Some("favorites"));
        assert_eq!(pick(facts, &["favorites".to_string()]), None);
    }

    #[test]
    fn one_at_a_time_in_order() {
        let facts = Facts {
            held: 5,
            dictations: 12,
            ..Facts::default()
        };
        assert_eq!(pick(facts, &[]), Some("tap"));
        assert_eq!(pick(facts, &["tap".to_string()]), Some("commands"));
        assert_eq!(
            pick(facts, &["tap".to_string(), "commands".to_string()]),
            Some("notepad")
        );
    }
}
