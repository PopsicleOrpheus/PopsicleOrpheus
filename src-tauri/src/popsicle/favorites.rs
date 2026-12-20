//! The favourites in the History (TODO.md «Il primo minuto», fase 4): the ☆
//! (Handy's `saved`) makes a dictation a favourite, never deleted, and the
//! «Favourites» tab gathers them all, in the order you give them (dragged in
//! Settings → Archive → History). The order is a list of ids in
//! popsicle.json; a favourite not in it yet goes on top.

use std::sync::Arc;

use tauri::{AppHandle, State};
use tauri_plugin_store::StoreExt;

use crate::managers::history::{HistoryEntry, HistoryManager};

/// `[id, …]` in popsicle.json: the favourites' order.
const ORDER_KEY: &str = "favoriteOrder";

fn order(app: &AppHandle) -> Vec<i64> {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(ORDER_KEY))
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

/// `entries` (newest first) in the order kept: the new ones on top, as
/// they came, then the others as arranged.
fn arrange(entries: Vec<HistoryEntry>, order: &[i64]) -> Vec<HistoryEntry> {
    let (mut kept, new): (Vec<_>, Vec<_>) =
        entries.into_iter().partition(|e| order.contains(&e.id));
    kept.sort_by_key(|e| order.iter().position(|id| *id == e.id));
    new.into_iter().chain(kept).collect()
}

#[tauri::command]
#[specta::specta]
pub async fn popsicle_history_favorites(
    app: AppHandle,
    history_manager: State<'_, Arc<HistoryManager>>,
) -> Result<Vec<HistoryEntry>, String> {
    let entries = history_manager
        .get_saved_entries()
        .await
        .map_err(|e| e.to_string())?;
    Ok(arrange(entries, &order(&app)))
}

/// The page: the favourites in this order now.
#[tauri::command]
#[specta::specta]
pub fn popsicle_history_favorites_order(app: AppHandle, ids: Vec<i64>) {
    if let Ok(store) = app.store(super::STORE_FILE) {
        store.set(ORDER_KEY, serde_json::json!(ids));
        let _ = store.save();
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn entry(id: i64) -> HistoryEntry {
        HistoryEntry {
            id,
            file_name: String::new(),
            timestamp: 0,
            saved: true,
            title: String::new(),
            transcription_text: String::new(),
            post_processed_text: None,
            post_process_prompt: None,
            post_process_requested: false,
            source_name: None,
            language: None,
            language_source: None,
        }
    }

    #[test]
    fn new_favourites_on_top_then_the_order_kept() {
        let entries = vec![entry(9), entry(7), entry(5), entry(3)];
        let ids: Vec<i64> = arrange(entries, &[3, 7, 5])
            .into_iter()
            .map(|e| e.id)
            .collect();
        assert_eq!(ids, vec![9, 3, 7, 5]);
    }
}
