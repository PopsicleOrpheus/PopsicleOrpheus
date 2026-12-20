//! Auto language picks only among the languages the person speaks.
//!
//! Left alone, Whisper guesses among about a hundred languages, and a short
//! "ehm" comes out as Chinese ("呃。"). Handy's own detector can limit Auto
//! to the person's languages ("Always" detection); Popsicle turns it on by
//! default and fetches the detector it needs, so nobody has to find the
//! switch.

use std::sync::Arc;

use log::{info, warn};
use tauri::{AppHandle, Manager};
use tauri_plugin_store::StoreExt;

use crate::managers::model::ModelManager;
use crate::settings::{self, LanguageDetectionMode};

const STORE_FILE: &str = "popsicle.json";
/// Set once the switch to "Always" has been made for this install, so a
/// person who turns it off later keeps it off.
const SWITCHED_KEY: &str = "languageDetectionAlways";

/// At startup: switch existing installs to "Always" once, then fetch the
/// detector in the background if a model is installed and it's missing.
pub fn ensure(app: &AppHandle) {
    switch_once(app);

    let settings = settings::get_settings(app);
    if settings.language_detection != LanguageDetectionMode::Always
        || settings.selected_model.is_empty()
    {
        return;
    }
    let Some(manager) = app.try_state::<Arc<ModelManager>>() else {
        return;
    };
    let manager = manager.inner().clone();
    if manager.language_detector_path().is_some() {
        return;
    }
    tauri::async_runtime::spawn(async move {
        info!("Popsicle: fetching the language detector");
        if let Err(e) = manager.download_language_detector().await {
            warn!("Popsicle: couldn't fetch the language detector: {e:#}");
        }
    });
}

fn switch_once(app: &AppHandle) {
    let store = match app.store(STORE_FILE) {
        Ok(store) => store,
        Err(e) => {
            warn!("Popsicle: can't open {STORE_FILE}: {e}");
            return;
        }
    };
    if store.get(SWITCHED_KEY).and_then(|v| v.as_bool()) == Some(true) {
        return;
    }
    let mut settings = settings::get_settings(app);
    if settings.language_detection != LanguageDetectionMode::Always {
        settings.language_detection = LanguageDetectionMode::Always;
        settings::write_settings(app, settings);
        info!("Popsicle: language detection set to Always");
    }
    store.set(SWITCHED_KEY, true);
    if let Err(e) = store.save() {
        warn!("Popsicle: failed to save {STORE_FILE}: {e}");
    }
}

/// The language Popsicle's own words are in, from the app language setting:
/// Italian or English, the two it speaks for now (anything else is English).
pub fn ui_language(app_language: &str) -> &'static str {
    if app_language.trim().to_lowercase().starts_with("it") {
        "it"
    } else {
        "en"
    }
}
