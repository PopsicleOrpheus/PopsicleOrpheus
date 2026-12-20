//! The speech model kept loaded while you work. Unloaded after 5 minutes
//! unused (Handy's default), the first dictation after a short break
//! waited ~3 s for it to load again, more than the transcription itself;
//! a command going to the local model then waited for both. Popsicle's
//! default is 15 minutes (the local model stops after as long, llm.rs);
//! installs left on 5 move to 15 once, at startup. Any other choice
//! (Settings → System → technical options) stays.

use log::{info, warn};
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use crate::settings::{self, ModelUnloadTimeout};

/// Set once this install has been moved off 5 minutes.
const MOVED_KEY: &str = "speechModelFifteenMinutes";
/// Set once this install's paste waits for the app to read the text.
const PASTE_KEY: &str = "pasteWaitsForTheRead";

/// At startup: the paste waits until the app has read the text before the
/// old clipboard comes back (Handy's "reliable paste", `paste_tx`), on for
/// installs made before it was the default. A text a command made (seconds
/// of the local model, the Mac busy) was pasted into an app that read the
/// clipboard late, and got what had been copied before (Giacomo, 30 Nov).
/// If it can't, the paste goes as before.
pub fn reliable_paste_once(app: &AppHandle) {
    let Ok(store) = app.store(super::STORE_FILE) else {
        return;
    };
    if store.get(PASTE_KEY).and_then(|v| v.as_bool()) == Some(true) {
        return;
    }
    let mut current = settings::get_settings(app);
    if !current.reliable_paste {
        current.reliable_paste = true;
        settings::write_settings(app, current);
        info!("Popsicle: the paste now waits for the app to read the text");
    }
    store.set(PASTE_KEY, true);
    if let Err(e) = store.save() {
        warn!("Popsicle: failed to save {}: {e}", super::STORE_FILE);
    }
}

/// At startup.
pub fn speech_model_longer_once(app: &AppHandle) {
    let store = match app.store(super::STORE_FILE) {
        Ok(store) => store,
        Err(e) => {
            warn!("Popsicle: can't open {}: {e}", super::STORE_FILE);
            return;
        }
    };
    if store.get(MOVED_KEY).and_then(|v| v.as_bool()) == Some(true) {
        return;
    }
    let mut current = settings::get_settings(app);
    if current.model_unload_timeout == ModelUnloadTimeout::Min5 {
        current.model_unload_timeout = ModelUnloadTimeout::Min15;
        settings::write_settings(app, current);
        info!("Popsicle: the speech model now stays loaded 15 minutes");
    }
    store.set(MOVED_KEY, true);
    if let Err(e) = store.save() {
        warn!("Popsicle: failed to save {}: {e}", super::STORE_FILE);
    }
}
