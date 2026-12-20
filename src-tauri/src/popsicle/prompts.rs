//! The prompts: what Popsicle tells the language model for each key
//! (Pulisci, Bullet point, Schema, Riassunto, Traduci) and for a call's
//! note. In Settings → Prompts each one can be rewritten, and put back as
//! it was. Only the rewritten ones are kept (popsicle.json, "prompts"); the
//! others stay Popsicle's, so they get better with updates.

use std::collections::BTreeMap;

use log::warn;
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::AppHandle;
use tauri_plugin_store::StoreExt;

use super::notes::{default_prompt, NoteMode};

const STORE_FILE: &str = "popsicle.json";
const PROMPTS_KEY: &str = "prompts";

#[derive(Clone, Copy, PartialEq, Eq, Debug, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum PromptId {
    Clean,
    Bullets,
    Map,
    Summary,
    Translate,
    /// A call's summary, what was discussed and what to do.
    Call,
}

impl PromptId {
    /// In the order Settings shows them.
    pub const ALL: [PromptId; 6] = [
        PromptId::Clean,
        PromptId::Bullets,
        PromptId::Map,
        PromptId::Summary,
        PromptId::Translate,
        PromptId::Call,
    ];

    /// The prompt a key's mode uses (plain text is cleaned up too).
    pub fn of(mode: NoteMode) -> Self {
        match mode {
            NoteMode::Plain | NoteMode::Clean => PromptId::Clean,
            NoteMode::Bullets => PromptId::Bullets,
            NoteMode::Map => PromptId::Map,
            NoteMode::Summary => PromptId::Summary,
            NoteMode::Translate => PromptId::Translate,
        }
    }

    fn key(self) -> &'static str {
        match self {
            PromptId::Clean => "clean",
            PromptId::Bullets => "bullets",
            PromptId::Map => "map",
            PromptId::Summary => "summary",
            PromptId::Translate => "translate",
            PromptId::Call => "call",
        }
    }
}

/// The rewritten ones, by key.
fn saved(app: &AppHandle) -> BTreeMap<String, String> {
    app.store(STORE_FILE)
        .ok()
        .and_then(|store| store.get(PROMPTS_KEY))
        .and_then(|value| serde_json::from_value(value).ok())
        .unwrap_or_default()
}

/// The person's own text for `id`, if they rewrote it.
pub fn custom(app: &AppHandle, id: PromptId) -> Option<String> {
    saved(app)
        .remove(id.key())
        .filter(|text| !text.trim().is_empty())
}

/// What's kept for a new text: nothing when it's empty or Popsicle's own.
fn kept(text: Option<String>, original: &str) -> Option<String> {
    text.map(|t| t.trim().to_string())
        .filter(|t| !t.is_empty() && t != original.trim())
}

/// For Settings: each prompt, Popsicle's text and the person's, if any.
#[derive(Serialize, Type)]
pub struct PromptText {
    pub id: PromptId,
    pub original: String,
    pub custom: Option<String>,
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_prompts(app: AppHandle) -> Vec<PromptText> {
    let mut saved = saved(&app);
    PromptId::ALL
        .iter()
        .map(|&id| PromptText {
            id,
            original: default_prompt(id),
            custom: saved.remove(id.key()).filter(|t| !t.trim().is_empty()),
        })
        .collect()
}

/// Rewrites a prompt; `None`, empty or Popsicle's own text puts it back.
#[tauri::command]
#[specta::specta]
pub fn popsicle_set_prompt(app: AppHandle, id: PromptId, text: Option<String>) {
    let mut all = saved(&app);
    match kept(text, &default_prompt(id)) {
        Some(text) => {
            all.insert(id.key().to_string(), text);
        }
        None => {
            all.remove(id.key());
        }
    }
    match app.store(STORE_FILE) {
        Ok(store) => {
            store.set(PROMPTS_KEY, serde_json::json!(all));
            if let Err(e) = store.save() {
                warn!("Popsicle: failed to save the prompts: {e}");
            }
        }
        Err(e) => warn!("Popsicle: can't open {STORE_FILE}: {e}"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_a_real_change_is_kept() {
        assert_eq!(kept(None, "Do it."), None);
        assert_eq!(kept(Some("  ".into()), "Do it."), None);
        assert_eq!(kept(Some(" Do it.\n".into()), "Do it."), None);
        assert_eq!(
            kept(Some("Do it better.\n".into()), "Do it."),
            Some("Do it better.".into())
        );
    }

    #[test]
    fn every_mode_has_its_prompt() {
        assert_eq!(PromptId::of(NoteMode::Plain), PromptId::Clean);
        assert_eq!(PromptId::of(NoteMode::Translate), PromptId::Translate);
        let keys: Vec<_> = PromptId::ALL.iter().map(|id| id.key()).collect();
        assert_eq!(
            keys,
            ["clean", "bullets", "map", "summary", "translate", "call"]
        );
    }
}
