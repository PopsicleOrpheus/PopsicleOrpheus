//! Days of use, for the mascot's hats (Settings → Bar). A day counts once
//! something was dictated (pasted, or into the notepad). Kept here, not in
//! the bar's page: the bar only heard about it while its window was alive,
//! so days went missing. The bar watches the list: when a new day unlocks a
//! hat, it puts it on and cheers.

use log::{info, warn};
use tauri::{AppHandle, Emitter};
use tauri_plugin_store::StoreExt;

/// `string[]` in popsicle.json: each day as JavaScript's `toDateString()`
/// writes it ("Wed Nov 11 2026"), the format the page reads.
const KEY: &str = "usageDays";
/// Enough for every hat, with room.
const KEEP: usize = 400;

/// Today counts as a day of use (no-op if it already does).
pub fn record_day(app: &AppHandle) {
    let today = chrono::Local::now().format("%a %b %d %Y").to_string();
    let Ok(store) = app.store(super::STORE_FILE) else {
        return;
    };
    let mut days: Vec<String> = store
        .get(KEY)
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    if days.contains(&today) {
        return;
    }
    days.push(today.clone());
    if days.len() > KEEP {
        days.drain(..days.len() - KEEP);
    }
    let count = days.len();
    store.set(KEY, serde_json::json!(days));
    if let Err(e) = store.save() {
        warn!("Popsicle: failed to save the day of use: {e}");
    }
    info!("Popsicle: day of use {count} ({today})");
    // The pages showing the days (Freezer, Settings) read them again: the
    // dictation's rewards were saved a moment before this day counted.
    let _ = app.emit(super::rewards::CHANGED_EVENT, ());
}
