//! Pausing a dictation from the bar: while paused the microphone keeps
//! running but its audio is thrown away, so resuming carries on the same
//! recording and it all comes out as one text. Stopping is the mic's own
//! toggle (the transcribe shortcut), cancelling is Handy's.
//!
//! Also "paste the last text again", for when it landed in the wrong place.

use std::sync::atomic::Ordering;
use std::sync::Arc;

use log::{info, warn};
use tauri::{AppHandle, Emitter, Manager};

use crate::actions::ShortcutAction;
use crate::audio_toolkit::CAPTURE_PAUSED;
use crate::managers::audio::AudioRecordingManager;

use super::BAR_LABEL;

/// Global shortcut: pause or resume the dictation (ignored when idle).
pub const PAUSE_BINDING: &str = "popsicle_pause_recording";
/// Global shortcut: paste the last dictation again.
pub const PASTE_LAST_BINDING: &str = "popsicle_paste_last";
/// `bool`, to the bar: whether the dictation is paused.
const PAUSED_EVENT: &str = "popsicle-recording-paused";

fn is_recording(app: &AppHandle) -> bool {
    app.try_state::<Arc<AudioRecordingManager>>()
        .is_some_and(|audio| audio.is_recording())
}

/// Whether a dictation is going on and paused.
pub fn is_paused(app: &AppHandle) -> bool {
    CAPTURE_PAUSED.load(Ordering::SeqCst) && is_recording(app)
}

/// Pauses a dictation that's going on, or resumes a paused one. Does
/// nothing when nothing is being recorded.
pub fn toggle_pause(app: &AppHandle) {
    if !is_recording(app) {
        return;
    }
    let paused = !CAPTURE_PAUSED.load(Ordering::SeqCst);
    CAPTURE_PAUSED.store(paused, Ordering::SeqCst);
    if paused {
        super::rewards::first_time(app, "pause");
    }
    info!(
        "Popsicle: dictation {}",
        if paused { "paused" } else { "resumed" }
    );
    if let Err(e) = app.emit_to(BAR_LABEL, PAUSED_EVENT, paused) {
        warn!("Popsicle: failed to tell the bar about the pause: {e}");
    }
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_recording_toggle_pause(app: AppHandle) {
    toggle_pause(&app);
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_recording_paused(app: AppHandle) -> bool {
    is_paused(&app)
}

pub struct PauseRecordingAction;

impl ShortcutAction for PauseRecordingAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        toggle_pause(app);
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {}
}

/// Pastes the last dictation again where the cursor is (or into the
/// notepad when it's open), once the shortcut's keys are let go: held
/// ctrl / option would turn the paste into another shortcut.
pub fn paste_last(app: &AppHandle) {
    let history = app.state::<Arc<crate::managers::history::HistoryManager>>();
    let text = match history.get_latest_completed_entry() {
        Ok(Some(entry)) => entry
            .post_processed_text
            .unwrap_or(entry.transcription_text),
        Ok(None) => return,
        Err(e) => {
            warn!("Popsicle: can't read the last dictation: {e}");
            return;
        }
    };
    if text.trim().is_empty() {
        return;
    }
    let handle = app.clone();
    // On its own thread, never the main one: pasting sleeps between steps
    // and hops to the main thread for the keystroke (as a dictation does).
    let spawned = std::thread::Builder::new()
        .name("paste-last".into())
        .spawn(move || {
            super::rewards::first_time(&handle, "paste_again");
            if super::notepad::deliver(&handle, &text) {
                clear_no_field(&handle);
                return;
            }
            wait_for_keys_up();
            info!(
                "Popsicle: pasting the last dictation again ({} chars)",
                text.chars().count()
            );
            match crate::utils::paste_waiting_at_least(text, handle.clone(), REPASTE_HOLD_MS) {
                Ok(crate::utils::PasteOutcome::Pasted) => {
                    // Asked after the paste: asking first can wake an app's
                    // accessibility and slow it down just as it pastes.
                    let field = super::focus::field();
                    if field == super::focus::Field::NotText {
                        // Still nowhere to go: the notice stays.
                        hint_no_field(&handle);
                    } else {
                        // In a text field (or nothing says it isn't).
                        clear_no_field(&handle);
                        super::wake::remember_paste();
                    }
                }
                // Windows: the window in front runs as administrator.
                Ok(crate::utils::PasteOutcome::Blocked) => {
                    warn!("Popsicle: the window in front takes no input; not pasted again")
                }
                Err(e) => warn!("Popsicle: couldn't paste the last dictation again: {e}"),
            }
        });
    if let Err(e) = spawned {
        warn!("Popsicle: couldn't start pasting the last dictation: {e}");
    }
}

/// "Paste last again" keeps the text on the clipboard this long before the
/// old content comes back (see `paste_waiting_at_least`).
const REPASTE_HOLD_MS: u64 = 500;

/// Waits (at most a second) until shift, ctrl, option and cmd are up, then
/// a moment more for the shortcut's last key: held ctrl / option would turn
/// the paste into another shortcut, and the app should be done with the
/// keys before cmd+V arrives.
fn wait_for_keys_up() {
    #[cfg(target_os = "macos")]
    {
        #[link(name = "CoreGraphics", kind = "framework")]
        extern "C" {
            fn CGEventSourceFlagsState(state: i32) -> u64;
        }
        /// kCGEventSourceStateHIDSystemState: the keys as they physically are.
        const HID_STATE: i32 = 1;
        /// Shift, control, option, command.
        const MODIFIERS: u64 = 0x2_0000 | 0x4_0000 | 0x8_0000 | 0x10_0000;
        let start = std::time::Instant::now();
        // SAFETY: a plain query of the keyboard state.
        while unsafe { CGEventSourceFlagsState(HID_STATE) } & MODIFIERS != 0
            && start.elapsed() < std::time::Duration::from_secs(1)
        {
            std::thread::sleep(std::time::Duration::from_millis(15));
        }
    }
    std::thread::sleep(std::time::Duration::from_millis(80));
}

/// `()`, to the bar: a dictation was pasted with no text field active, so
/// it probably went nowhere. The bar says so and shows "paste last again".
const NO_FIELD_EVENT: &str = "popsicle-no-field";

/// `()`, to the bar: the text went where it belongs after all.
const NO_FIELD_CLEARED_EVENT: &str = "popsicle-no-field-cleared";

fn clear_no_field(app: &AppHandle) {
    let _ = app.emit_to(BAR_LABEL, NO_FIELD_CLEARED_EVENT, ());
    crate::notices::clear_matching(
        app,
        crate::notices::NoticeSource::Dictation,
        Some(crate::notices::NoticeCode::NotPasted),
    );
    // The capsule saying so goes too (it stays until now).
    crate::overlay::dismiss_overlay_notice(app);
}

/// Tells the bar the last paste likely went nowhere (no text field). The
/// banner in the capsule goes with the dictation's own notice (actions.rs).
pub fn tell_bar_no_field(app: &AppHandle) {
    info!("Popsicle: pasted with no text field active");
    if let Err(e) = app.emit_to(BAR_LABEL, NO_FIELD_EVENT, ()) {
        warn!("Popsicle: failed to tell the bar about the missing field: {e}");
    }
}

/// The last paste likely went nowhere: the bar knows, and the capsule at the
/// top of the screen says so (for "paste last again", which has no
/// dictation notice of its own).
pub fn hint_no_field(app: &AppHandle) {
    info!("Popsicle: pasted with no text field active");
    // A banner in the recording capsule at the top of the screen, like its
    // other notices (the bar no longer has bubbles).
    crate::notices::raise(
        app,
        crate::notices::Notice::new(
            crate::notices::NoticeCode::NotPasted,
            crate::notices::NoticeSource::Dictation,
        ),
    );
    if let Err(e) = app.emit_to(BAR_LABEL, NO_FIELD_EVENT, ()) {
        warn!("Popsicle: failed to tell the bar about the missing field: {e}");
    }
}

pub struct PasteLastAction;

impl ShortcutAction for PasteLastAction {
    fn start(&self, app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {
        paste_last(app);
    }

    fn stop(&self, _app: &AppHandle, _binding_id: &str, _shortcut_str: &str) {}
}

/// The bar's mic pressed or let go, like the transcribe shortcut in
/// hold-or-toggle mode whatever the setting: a tap starts (or stops) a
/// dictation, holding it talks until it's let go.
#[tauri::command]
#[specta::specta]
pub fn popsicle_mic_input(app: AppHandle, pressed: bool) {
    let settings = crate::settings::get_settings(&app);
    let Some(coordinator) = app.try_state::<crate::TranscriptionCoordinator>() else {
        warn!("Popsicle: the transcription coordinator isn't ready");
        return;
    };
    coordinator.send_input(
        "transcribe",
        "popsicle_bar_mic",
        pressed,
        crate::settings::ShortcutActivation::HoldOrToggle,
        std::time::Duration::from_millis(settings.hold_threshold_ms.max(250)),
    );
}
