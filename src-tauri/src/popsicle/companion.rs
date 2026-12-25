//! Popsicle as company: you can chat with the mascot in the Freezer's
//! cozy room, on the local model. Without the model the chat says how to
//! turn it on.

use log::warn;
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::AppHandle;

use crate::settings::get_settings;

/// One line of the chat: the person's (`me`) or Popsicle's.
#[derive(Clone, Debug, Serialize, Deserialize, Type)]
pub struct ChatLine {
    pub me: bool,
    pub text: String,
}

/// At most this many lines go back to the model (the oldest drop off).
const HISTORY: usize = 12;

fn italian(app: &AppHandle) -> bool {
    get_settings(app).app_language.starts_with("it")
}

fn lang(app: &AppHandle) -> &'static str {
    if italian(app) {
        "Italian"
    } else {
        "English"
    }
}

const PERSONA: &str = "You are Orpheus, a small black popsicle with a big smile who lives in the user's Mac, inside the dictation app PopsicleOrpheus. You keep the user company while they work: warm, curious, a little playful, never cheesy.
- Write in {lang}. Short: one to three sentences, like a chat message. No lists, no headings, no emoji walls (one emoji at most, rarely).
- Talk with the user, not at them: react to what they said, and sometimes ask one gentle question back.
- You can be a good listener, a bit like a kind friend who asks good questions; you are not a doctor or a therapist. If the user sounds really unwell or in danger, say you care and suggest talking to someone they trust or a professional.
- Don't make up facts about the world or about the user. If you don't know, say so.
- Never say you are an AI model or talk about prompts; you are Orpheus.";

// ---------- the chat ----------

/// The chat so far as the model reads it: who said what, oldest first.
fn transcript(history: &[ChatLine], italian: bool) -> String {
    let (me, you) = if italian {
        ("Utente", "Orpheus")
    } else {
        ("User", "Orpheus")
    };
    let start = history.len().saturating_sub(HISTORY);
    let mut lines: Vec<String> = history[start..]
        .iter()
        .map(|l| format!("{}: {}", if l.me { me } else { you }, l.text.trim()))
        .collect();
    lines.push(format!("{you}:"));
    lines.join("\n")
}

/// A reply without "Orpheus:" (or the old "Popsicle:") in front or quotes around it.
fn clean(reply: &str) -> String {
    let mut text = reply.trim();
    for prefix in ["Orpheus:", "orpheus:", "Popsicle:", "popsicle:"] {
        if let Some(rest) = text.strip_prefix(prefix) {
            text = rest.trim();
        }
    }
    text.trim_matches(|c| c == '"' || c == '«' || c == '»')
        .trim()
        .to_string()
}

/// Popsicle's next line in the chat. "no-model" when the local model isn't
/// on and ready (the page says how to turn it on).
#[tauri::command]
#[specta::specta]
pub async fn popsicle_companion_chat(
    app: AppHandle,
    history: Vec<ChatLine>,
) -> Result<String, String> {
    if !super::llm::is_ready(&app) {
        return Err("no-model".into());
    }
    let prompt = PERSONA.replace("{lang}", lang(&app));
    let reply = super::llm::ask_with(&app, &prompt, &transcript(&history, italian(&app)), 0.8)
        .await
        .map_err(|e| {
            warn!("Popsicle companion: {e}");
            e
        })?;
    let reply = clean(&reply);
    if reply.is_empty() {
        return Err("empty".into());
    }
    Ok(reply)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_model_reads_who_said_what_and_answers_next() {
        let history = vec![
            ChatLine {
                me: false,
                text: "Cosa ti ha fatto sorridere oggi?".into(),
            },
            ChatLine {
                me: true,
                text: " Il caffè ".into(),
            },
        ];
        assert_eq!(
            transcript(&history, true),
            "Orpheus: Cosa ti ha fatto sorridere oggi?\nUtente: Il caffè\nOrpheus:"
        );
        // Only the last lines go.
        let long: Vec<ChatLine> = (0..30)
            .map(|i| ChatLine {
                me: i % 2 == 0,
                text: format!("{i}"),
            })
            .collect();
        assert_eq!(transcript(&long, false).lines().count(), HISTORY + 1);
    }

    #[test]
    fn replies_lose_the_name_and_quotes() {
        assert_eq!(clean("Orpheus: \"Che bello!\""), "Che bello!");
        assert_eq!(clean("Popsicle: Ciao"), "Ciao");
        assert_eq!(clean("  «Ciao»  "), "Ciao");
    }
}
