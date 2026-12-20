//! English words Italians use every day ("to-do", "meeting", "deadline"…).
//! Spoken in Italian, a speech model writes the ones it doesn't know the
//! Italian way ("to-do" → "tudus"). When the person speaks Italian, these go
//! to the model with their own custom words, as words to expect (models
//! with a vocabulary, such as Qwen3-ASR and Whisper). On by default; off in
//! Settings → Advanced, under Custom Words.
//!
//! "Orpheus" is first in the list, and goes anyway, in any language and
//! with the list off: without it they may write "or feus", and
//! "Orpheus, stop" or "Ehi Orpheus" go unheard.

use std::sync::atomic::{AtomicBool, Ordering};

use log::warn;
use serde::Serialize;
use specta::Type;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

const STORE_FILE: &str = "popsicle.json";
const ENABLED_KEY: &str = "anglicisms";

/// The ones a model most often gets wrong, as they are written in Italian,
/// after the commands' name (so it shows in the list in Settings).
pub const WORDS: &[&str] = &[
    NAME,
    "to-do",
    "deadline",
    "meeting",
    "call",
    "feedback",
    "brainstorming",
    "workflow",
    "task",
    "team",
    "report",
    "budget",
    "business",
    "marketing",
    "startup",
    "smart working",
    "follow-up",
    "briefing",
    "email",
    "password",
    "login",
    "account",
    "link",
    "download",
    "upload",
    "update",
    "shortcut",
    "streaming",
    "software",
    "browser",
    "laptop",
    "screenshot",
    "weekend",
    "okay",
    "bug",
    "design",
    "layout",
    "default",
    "backup",
    "cloud",
    "workshop",
];

/// The name the voice commands are said with: always a word to expect.
pub const NAME: &str = "Orpheus";

static ENABLED: AtomicBool = AtomicBool::new(true);

/// At startup: the saved choice (on unless turned off).
pub fn init(app: &AppHandle) {
    let saved = app
        .store(STORE_FILE)
        .ok()
        .and_then(|store| store.get(ENABLED_KEY))
        .and_then(|value| value.as_bool());
    ENABLED.store(saved.unwrap_or(true), Ordering::SeqCst);
}

/// Whether the list applies: switched on, and Italian is spoken.
fn applies(spoken_languages: &[String], selected_language: &str) -> bool {
    ENABLED.load(Ordering::SeqCst)
        && (selected_language == "it" || spoken_languages.iter().any(|l| l == "it"))
}

/// The person's own words first (they matter most), then "Orpheus", then
/// the list, without the ones already there.
pub fn with_custom_words(
    custom_words: &[String],
    spoken_languages: &[String],
    selected_language: &str,
) -> Vec<String> {
    let mut words = custom_words.to_vec();
    let mut add = |word: &str| {
        if !words.iter().any(|w| w.eq_ignore_ascii_case(word)) {
            words.push(word.to_string());
        }
    };
    add(NAME);
    if applies(spoken_languages, selected_language) {
        for word in WORDS {
            add(word);
        }
    }
    words
}

/// For Settings: whether it's on, and the words.
#[derive(Serialize, Type)]
pub struct Anglicisms {
    pub enabled: bool,
    pub words: Vec<String>,
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_anglicisms() -> Anglicisms {
    Anglicisms {
        enabled: ENABLED.load(Ordering::SeqCst),
        words: WORDS.iter().map(|w| (*w).to_string()).collect(),
    }
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_set_anglicisms(app: AppHandle, enabled: bool) {
    ENABLED.store(enabled, Ordering::SeqCst);
    match app.store(STORE_FILE) {
        Ok(store) => {
            store.set(ENABLED_KEY, serde_json::json!(enabled));
            if let Err(e) = store.save() {
                warn!("Popsicle: failed to save the English words choice: {e}");
            }
        }
        Err(e) => warn!("Popsicle: can't open {STORE_FILE}: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn italian_speakers_get_the_list_after_their_words() {
        ENABLED.store(true, Ordering::SeqCst);
        let mine = vec!["Orpheus".to_string(), "Meeting".to_string()];
        let words = with_custom_words(&mine, &["it".to_string()], "auto");
        assert_eq!(&words[..2], &mine[..]);
        assert!(words.iter().any(|w| w == "to-do"));
        // Already there (in another case): not twice.
        assert_eq!(
            words
                .iter()
                .filter(|w| w.eq_ignore_ascii_case("meeting"))
                .count(),
            1
        );
    }

    #[test]
    fn the_name_always_goes() {
        // Not Italian: no list, only the name.
        assert_eq!(with_custom_words(&[], &["en".to_string()], "auto"), [NAME]);
        // Already among your words (in another case): not twice.
        let mine = vec!["orpheus".to_string(), "Marco".to_string()];
        assert_eq!(with_custom_words(&mine, &[], "en"), mine);
    }

    #[test]
    fn others_only_get_their_own_words() {
        ENABLED.store(true, Ordering::SeqCst);
        let mine = vec!["Orpheus".to_string()];
        assert_eq!(
            with_custom_words(&mine, &["en".to_string(), "fr".to_string()], "auto"),
            mine
        );
        // "Orpheus" is already in the list: not twice.
        assert_eq!(with_custom_words(&mine, &[], "it").len(), WORDS.len());
    }
}
