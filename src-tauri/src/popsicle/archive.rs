//! Every saved note is also a Markdown file in
//! `~/Documents/PopsicleOrpheus/Notes` (`Note` in Italian), so notes are
//! ordinary files the user can open, search and back up without the app.
//! The app's own copy (`popsicle-notes.json`) stays the source.

use std::path::{Path, PathBuf};

use chrono::{Local, TimeZone};
use tauri::{AppHandle, Manager};

const FOLDER: &str = "PopsicleOrpheus";
/// The folder's name until 17 Dec 2026: moved to `FOLDER` the first time
/// one is needed (`move_old_folder`).
const OLD_FOLDER: &str = "Popsicle";
/// The notes' folder, in Italian and in English.
const NOTES_FOLDER: (&str, &str) = ("Note", "Notes");
/// Longest title kept in a file name, in characters.
const NAME_CHARS: usize = 60;

fn notes_dir(app: &AppHandle) -> Result<PathBuf, String> {
    documents_folder(app, NOTES_FOLDER)
}

/// A folder in `~/Documents/PopsicleOrpheus`, named in the app's language
/// (`names` is Italian, English). One already there under the other name
/// stays in use, so switching language doesn't split the archive in two.
pub fn documents_folder(app: &AppHandle, names: (&str, &str)) -> Result<PathBuf, String> {
    let documents = app
        .path()
        .document_dir()
        .map_err(|e| format!("no Documents folder: {e}"))?;
    move_old_folder(&documents);
    let base = documents.join(FOLDER);
    let language = crate::settings::get_settings(app).app_language;
    let (wanted, other) = if super::language::ui_language(&language) == "it" {
        names
    } else {
        (names.1, names.0)
    };
    if !base.join(wanted).exists() && base.join(other).exists() {
        return Ok(base.join(other));
    }
    Ok(base.join(wanted))
}

/// `~/Documents/Popsicle` becomes `~/Documents/PopsicleOrpheus`, notes and
/// calls inside, once: only when the new one isn't there yet. A rename in
/// the same folder, so nothing is copied and nothing can be half moved.
fn move_old_folder(documents: &Path) {
    let old = documents.join(OLD_FOLDER);
    let new = documents.join(FOLDER);
    if !old.is_dir() || new.exists() {
        return;
    }
    match std::fs::rename(&old, &new) {
        Ok(()) => log::info!(
            "Popsicle archive: {} moved to {}",
            old.display(),
            new.display()
        ),
        Err(e) => log::warn!("Popsicle archive: couldn't move {}: {e}", old.display()),
    }
}

/// "2026-11-11 14.30 Shopping list.md": when the note was started, then its
/// title (or its first words). The same note keeps the same name while its
/// title doesn't change.
fn file_name(title: &str, text: &str, created_at_ms: f64) -> String {
    let date = Local
        .timestamp_millis_opt(created_at_ms as i64)
        .single()
        .unwrap_or_else(Local::now);
    let stamp = date.format("%Y-%m-%d %H.%M");
    let source = if title.trim().is_empty() {
        text.split_whitespace()
            .take(6)
            .collect::<Vec<_>>()
            .join(" ")
    } else {
        title.to_string()
    };
    // Characters macOS (or a sync service) won't take in a name.
    let safe: String = source
        .chars()
        .map(|c| match c {
            '/' | '\\' | ':' => '-',
            c if c.is_control() => ' ',
            c => c,
        })
        .collect();
    let words = safe.split_whitespace().collect::<Vec<_>>().join(" ");
    let short: String = words.chars().take(NAME_CHARS).collect();
    let short = short.trim_matches(|c: char| c == '.' || c.is_whitespace());
    if short.is_empty() {
        format!("{stamp}.md")
    } else {
        format!("{stamp} {short}.md")
    }
}

/// A bare file name we wrote ourselves: nothing that points elsewhere.
fn is_plain_name(name: &str) -> bool {
    !name.is_empty()
        && !name.starts_with('.')
        && name.ends_with(".md")
        && !name.contains(['/', '\\'])
        && Path::new(name).file_name().is_some_and(|n| n == name)
}

/// Whether `previous` is `name`, or `name` with a number added because
/// another note already had it ("… Shopping list 2.md").
fn same_name(previous: &str, name: &str) -> bool {
    let stem = name.trim_end_matches(".md");
    previous == name
        || previous
            .strip_prefix(stem)
            .and_then(|rest| rest.strip_suffix(".md"))
            .is_some_and(|n| n.trim().parse::<u32>().is_ok())
}

/// Writes (or rewrites) the note's Markdown copy and returns its file name,
/// which the app keeps with the note. `previous` is the name it had: when
/// the title changes the file is renamed, not duplicated.
#[tauri::command]
#[specta::specta]
pub fn popsicle_note_write_md(
    app: AppHandle,
    title: String,
    text: String,
    created_at: f64,
    previous: Option<String>,
) -> Result<String, String> {
    let dir = notes_dir(&app)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("can't create {}: {e}", dir.display()))?;
    let previous = previous.filter(|p| is_plain_name(p));
    let name = file_name(&title, &text, created_at);

    let chosen = match previous.as_deref() {
        Some(p) if same_name(p, &name) => p.to_string(),
        _ => {
            // A new name: don't take another note's file.
            let stem = name.trim_end_matches(".md").to_string();
            let mut candidate = name.clone();
            let mut n = 2;
            while dir.join(&candidate).exists() {
                candidate = format!("{stem} {n}.md");
                n += 1;
            }
            if let Some(p) = previous.as_deref() {
                let old = dir.join(p);
                if old.is_file() {
                    std::fs::rename(&old, dir.join(&candidate))
                        .map_err(|e| format!("can't rename {}: {e}", old.display()))?;
                }
            }
            candidate
        }
    };

    let body = if title.trim().is_empty() {
        format!("{}\n", text.trim_end())
    } else {
        format!("# {}\n\n{}\n", title.trim(), text.trim_end())
    };
    let path = dir.join(&chosen);
    std::fs::write(&path, body).map_err(|e| format!("can't write {}: {e}", path.display()))?;
    Ok(chosen)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_old_folder_moves_once() {
        let documents =
            std::env::temp_dir().join(format!("popsicle-archive-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&documents);
        std::fs::create_dir_all(documents.join("Popsicle/Note")).unwrap();
        std::fs::write(documents.join("Popsicle/Note/a.md"), "a").unwrap();
        move_old_folder(&documents);
        assert!(documents.join("PopsicleOrpheus/Note/a.md").is_file());
        assert!(!documents.join("Popsicle").exists());
        // Both there (an old copy put back): the new one is left alone.
        std::fs::create_dir_all(documents.join("Popsicle/Note")).unwrap();
        move_old_folder(&documents);
        assert!(documents.join("Popsicle/Note").is_dir());
        assert!(documents.join("PopsicleOrpheus/Note/a.md").is_file());
        let _ = std::fs::remove_dir_all(&documents);
    }

    #[test]
    fn names_from_title_or_first_words() {
        // 2026-01-15 at noon, local time: only the shape is checked.
        let ms = Local
            .with_ymd_and_hms(2026, 1, 15, 12, 30, 0)
            .unwrap()
            .timestamp_millis() as f64;
        assert_eq!(file_name("Spesa", "", ms), "2026-01-15 12.30 Spesa.md");
        assert_eq!(
            file_name("  ", "uno due tre quattro cinque sei sette", ms),
            "2026-01-15 12.30 uno due tre quattro cinque sei.md"
        );
        assert_eq!(file_name("a/b: c", "", ms), "2026-01-15 12.30 a-b- c.md");
        assert_eq!(file_name("", "", ms), "2026-01-15 12.30.md");
    }

    #[test]
    fn keeps_numbered_names() {
        assert!(same_name("x.md", "x.md"));
        assert!(same_name("x 2.md", "x.md"));
        assert!(!same_name("x y.md", "x.md"));
        assert!(!is_plain_name("../x.md"));
        assert!(!is_plain_name(".x.md"));
        assert!(is_plain_name("2026 x.md"));
    }
}
