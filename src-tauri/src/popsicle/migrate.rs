//! The app's id changed on 1 Dec 2026, from `com.popsicle.app` to
//! `com.popsicleorpheus.app`, with its name (PopsicleOrpheus: "Popsicle" is
//! someone else's trademark). macOS keeps an app's data in folders named
//! after its id, so at the first start under the new one the old folders
//! move over, once: settings, notes, history, recordings, the downloaded
//! models and the logs come along. Permissions can't: macOS asks for the
//! microphone and Accessibility again.
//!
//! Not while the old app is still open: it would keep writing into the
//! moved files and make its folders again. Then nothing moves, and the
//! next start tries again. A new folder that only holds a fresh start
//! (made by a launch before the move could happen: onboarding not done)
//! doesn't keep the old data out: it's set aside, and the old one moves in.

use std::path::{Path, PathBuf};
use std::sync::Mutex;

/// The id before 1 Dec 2026.
pub const OLD_ID: &str = "com.popsicle.app";
/// The id now (`identifier` in tauri.conf.json; a test checks they match).
pub const NEW_ID: &str = "com.popsicleorpheus.app";

/// Where macOS keeps an app's folders, under the home folder.
const PLACES: [&str; 4] = [
    "Library/Application Support",
    "Library/Logs",
    "Library/WebKit",
    "Library/Caches",
];

/// What happened, for the log (which starts after the move).
static DONE: Mutex<Vec<String>> = Mutex::new(Vec::new());

#[derive(Debug, PartialEq)]
enum Step {
    /// Only the old folder: it moves.
    Move,
    /// Both there, the new one only a fresh start: it's set aside and the
    /// old one moves in.
    Replace,
    /// Both there: left alone (the new one is in use already).
    Both,
    Nothing,
}

fn step(old: bool, new: bool, new_is_fresh: bool) -> Step {
    match (old, new) {
        (true, false) => Step::Move,
        (true, true) if new_is_fresh => Step::Replace,
        (true, true) => Step::Both,
        _ => Step::Nothing,
    }
}

/// Whether the new app's data is only a fresh start: no settings yet, or
/// settings from a welcome that never finished.
fn is_fresh(app_support: &Path) -> bool {
    let Ok(text) = std::fs::read_to_string(app_support.join(crate::settings::SETTINGS_STORE_PATH))
    else {
        return true;
    };
    let done = serde_json::from_str::<serde_json::Value>(&text)
        .ok()
        .and_then(|v| v.get("settings")?.get("onboarding_completed")?.as_bool());
    done != Some(true)
}

/// Whether the app under the old id is open now.
#[cfg(target_os = "macos")]
fn old_app_running() -> bool {
    use objc2_app_kit::NSRunningApplication;
    use objc2_foundation::NSString;
    let id = NSString::from_str(OLD_ID);
    !NSRunningApplication::runningApplicationsWithBundleIdentifier(&id).is_empty()
}

#[cfg(not(target_os = "macos"))]
fn old_app_running() -> bool {
    false
}

/// Before anything opens its files (stores, history, logs).
pub fn move_old_data() {
    let Some(home) = std::env::var_os("HOME").map(PathBuf::from) else {
        return;
    };
    let note = |line: String| {
        if let Ok(mut done) = DONE.lock() {
            done.push(line);
        }
    };
    let anything_old = PLACES
        .iter()
        .any(|place| home.join(place).join(OLD_ID).exists());
    if !anything_old {
        return;
    }
    if old_app_running() {
        note(format!(
            "{OLD_ID} is still open: its data moves at the next start, once it's closed"
        ));
        return;
    }
    // Decided once, from the settings: all the places go the same way.
    let fresh = is_fresh(&home.join(PLACES[0]).join(NEW_ID));
    for place in PLACES {
        let base = home.join(place);
        if let Some(line) = move_one(&base.join(OLD_ID), &base.join(NEW_ID), fresh) {
            note(line);
        }
    }
}

fn move_one(old: &Path, new: &Path, new_is_fresh: bool) -> Option<String> {
    match step(old.exists(), new.exists(), new_is_fresh) {
        Step::Nothing => None,
        Step::Replace => {
            let stamp = std::time::SystemTime::now()
                .duration_since(std::time::UNIX_EPOCH)
                .map(|d| d.as_secs())
                .unwrap_or(0);
            let aside = new.with_file_name(format!("{NEW_ID}.fresh-{stamp}"));
            if let Err(e) = std::fs::rename(new, &aside) {
                return Some(format!("couldn't set {} aside: {e}", new.display()));
            }
            Some(match std::fs::rename(old, new) {
                Ok(()) => format!(
                    "moved {} to {} (the fresh start there kept as {})",
                    old.display(),
                    new.display(),
                    aside.display()
                ),
                Err(e) => {
                    // Put the fresh start back: better than nothing there.
                    let _ = std::fs::rename(&aside, new);
                    format!("couldn't move {}: {e}", old.display())
                }
            })
        }
        Step::Both => Some(format!(
            "{} is still there next to {}, left as it is",
            old.display(),
            new.display()
        )),
        Step::Move => Some(match std::fs::rename(old, new) {
            Ok(()) => format!("moved {} to {}", old.display(), new.display()),
            Err(e) => format!("couldn't move {}: {e}", old.display()),
        }),
    }
}

/// Into the log, once it has started.
pub fn report() {
    let lines = DONE
        .lock()
        .map(|mut d| std::mem::take(&mut *d))
        .unwrap_or_default();
    for line in lines {
        log::info!("Popsicle: the app's id changed: {line}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_the_old_folder_moves() {
        assert_eq!(step(true, false, false), Step::Move);
        assert_eq!(step(true, true, false), Step::Both);
        assert_eq!(step(true, true, true), Step::Replace);
        assert_eq!(step(false, true, true), Step::Nothing);
        assert_eq!(step(false, false, true), Step::Nothing);
    }

    #[test]
    fn the_new_id_is_the_apps() {
        let conf = include_str!("../../tauri.conf.json");
        assert!(conf.contains(&format!("\"identifier\": \"{NEW_ID}\"")));
    }

    #[test]
    fn a_folder_moves_with_what_it_holds_and_never_over_another() {
        let root = std::env::temp_dir().join(format!("popsicle-migrate-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        let old = root.join(OLD_ID);
        let new = root.join(NEW_ID);
        std::fs::create_dir_all(&old).unwrap();
        std::fs::write(old.join("popsicle.json"), "{}").unwrap();
        assert!(move_one(&old, &new, true).unwrap().starts_with("moved"));
        assert!(new.join("popsicle.json").exists() && !old.exists());
        // Both there, the new one in use: nothing is touched.
        std::fs::create_dir_all(&old).unwrap();
        assert!(move_one(&old, &new, false)
            .unwrap()
            .contains("left as it is"));
        assert!(old.exists() && new.join("popsicle.json").exists());
        // Both there, the new one a fresh start: set aside, the old moves in.
        std::fs::write(old.join("history.db"), "old").unwrap();
        assert!(move_one(&old, &new, true).unwrap().contains("kept as"));
        assert!(new.join("history.db").exists() && !old.exists());
        let aside = std::fs::read_dir(&root)
            .unwrap()
            .filter_map(|e| e.ok())
            .any(|e| e.file_name().to_string_lossy().contains(".fresh-"));
        assert!(aside);
        let _ = std::fs::remove_dir_all(&root);
    }

    #[test]
    fn a_welcome_never_finished_is_a_fresh_start() {
        let root = std::env::temp_dir().join(format!("popsicle-fresh-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&root);
        std::fs::create_dir_all(&root).unwrap();
        assert!(is_fresh(&root));
        let store = root.join(crate::settings::SETTINGS_STORE_PATH);
        std::fs::write(&store, r#"{"settings":{"onboarding_completed":false}}"#).unwrap();
        assert!(is_fresh(&root));
        std::fs::write(&store, r#"{"settings":{"onboarding_completed":true}}"#).unwrap();
        assert!(!is_fresh(&root));
        let _ = std::fs::remove_dir_all(&root);
    }
}
