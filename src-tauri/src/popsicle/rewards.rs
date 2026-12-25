//! Rewards (docs/PREMI.md): what Popsicle counts and the trophies it gives.
//!
//! Four tracks: days of use (`usage.rs`, the hats and looks), words
//! dictated, time saved (estimated from the words), and first times (each
//! feature the first time it's used; a few secret ones too). Only numbers
//! and dates are kept, never what was said, in popsicle.json ("rewards").
//!
//! A new trophy waits in a queue for a quiet moment (not while dictating or
//! recording a call) and gets one party a day: the mascot cheers and a
//! bubble over the bar says what it is. The others of the day wait as "new"
//! in Settings → Rewards. Nothing is ever taken away.

use std::collections::{BTreeMap, BTreeSet};
use std::sync::{Arc, Mutex};

use chrono::{Datelike, Local, NaiveDate, NaiveDateTime, TimeZone, Timelike};
use log::{info, warn};
use serde::{Deserialize, Serialize};
use serde_json::json;
use specta::Type;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

use super::notes::NoteMode;

const KEY: &str = "rewards";
/// `bool` in popsicle.json: the mascot's parties for new trophies.
const CELEBRATE_KEY: &str = "rewardsCelebrate";
/// To the bar: `{ id, count }`, a trophy to celebrate ("welcome": the
/// trophies found in History, `count` of them).
const REWARD_EVENT: &str = "popsicle-reward";
/// To every window: the counts or the trophies changed.
pub(crate) const CHANGED_EVENT: &str = "popsicle-rewards-changed";
/// Days of use (`usage.rs`).
const DAYS_KEY: &str = "usageDays";
/// Days kept in the daily counts: a year, with room.
const KEEP_DAYS: usize = 400;

/// What a trophy is given for.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum Track {
    /// A feature used for the first time.
    First,
    /// `at` words dictated in all.
    Words,
    /// `at` seconds saved in all.
    Saved,
    /// Found by chance: no hint until won.
    Secret,
}

pub struct Trophy {
    pub id: &'static str,
    pub track: Track,
    pub at: u64,
}

const fn first(id: &'static str) -> Trophy {
    Trophy {
        id,
        track: Track::First,
        at: 0,
    }
}

const fn secret(id: &'static str) -> Trophy {
    Trophy {
        id,
        track: Track::Secret,
        at: 0,
    }
}

const fn words(id: &'static str, at: u64) -> Trophy {
    Trophy {
        id,
        track: Track::Words,
        at,
    }
}

const fn saved(id: &'static str, minutes: u64) -> Trophy {
    Trophy {
        id,
        track: Track::Saved,
        at: minutes * 60,
    }
}

/// Every trophy, in the order Settings shows them. Names and hints are in
/// translation.json, `popsicle.rewards.trophies.<id>`.
pub const TROPHIES: &[Trophy] = &[
    first("first_words"),
    first("bullets"),
    first("map"),
    first("clean"),
    first("summary"),
    first("translate"),
    first("command"),
    first("stop"),
    first("wake"),
    first("notepad"),
    first("call"),
    first("paste_again"),
    first("pause"),
    first("redo"),
    first("word_added"),
    first("keys"),
    first("bilingual"),
    first("long"),
    first("local_model"),
    words("words_100", 100),
    words("words_1k", 1_000),
    words("words_5k", 5_000),
    words("words_15k", 15_000),
    words("words_50k", 50_000),
    words("words_100k", 100_000),
    words("words_250k", 250_000),
    saved("saved_15m", 15),
    saved("saved_1h", 60),
    saved("saved_5h", 5 * 60),
    saved("saved_1d", 24 * 60),
    secret("night_owl"),
    secret("early_bird"),
    secret("brrr"),
    secret("chatterbox"),
    secret("faithful"),
];

fn is_trophy(id: &str) -> bool {
    TROPHIES.iter().any(|t| t.id == id)
}

/// Typing goes at about 40 words a minute, speaking at about 130: each
/// word dictated saves about a second.
pub fn saved_seconds(words: u64) -> u64 {
    (words as f64 * 60.0 * (1.0 / 40.0 - 1.0 / 130.0)).round() as u64
}

/// Words in a text, as a person would count them.
pub fn count_words(text: &str) -> u64 {
    text.split_whitespace()
        .filter(|w| w.chars().any(char::is_alphanumeric))
        .count() as u64
}

/// "Brrr": the mascot hears its own name in Italian.
pub fn says_ghiacciolo(text: &str) -> bool {
    let lower = text.to_lowercase();
    lower.contains("ghiacciol")
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
struct Day {
    words: u64,
    dictations: u64,
    /// Dictations per key mode ("bullets", "translate"…), for the diary.
    modes: BTreeMap<String, u64>,
}

#[derive(Clone, Debug, Default, Serialize, Deserialize, PartialEq)]
#[serde(default, rename_all = "camelCase")]
struct State {
    /// The first day Popsicle was used ("2026-11-16"): the anniversary.
    first_launch: Option<String>,
    words: u64,
    dictations: u64,
    /// By day ("2026-11-16"), the last `KEEP_DAYS`.
    days: BTreeMap<String, Day>,
    /// Languages dictated in (codes), for "bilingual".
    languages: Vec<String>,
    /// Trophy → the day it was won.
    unlocked: BTreeMap<String, String>,
    /// Looked at in Settings: the others show as new.
    seen: BTreeSet<String>,
    /// Waiting for a party.
    queue: Vec<String>,
    /// The day of the last party (one a day).
    last_party: Option<String>,
    /// History was read once for what was done before rewards existed.
    backfilled: bool,
    /// The week (its Monday, "2026-11-16") the diary was last announced.
    diary_week: Option<String>,
    /// Last week's diary is ready and not opened yet.
    diary_unread: bool,
    /// The year whose review was announced.
    year_announced: Option<i32>,
    /// The year's review is ready and not opened yet.
    year_unread: bool,
}

/// To the guide: a dictation landed, `{ notepad, mode, command, words }`.
const DICTATED_EVENT: &str = "popsicle-dictated";

/// A finished dictation, as far as rewards care.
#[derive(Clone, Debug, Default)]
pub struct Dictation {
    pub words: u64,
    pub mode: NoteMode,
    /// How long it was spoken for.
    pub seconds: f64,
    /// It went into the notepad.
    pub notepad: bool,
    /// It started with a voice command ("Traduci in inglese: …").
    pub command: bool,
    /// The language it was transcribed in (a code), when known.
    pub language: Option<String>,
    /// "Ghiacciolo" was said.
    pub brrr: bool,
    /// A mode was on, but no text model answered: pasted as it was said
    /// ("Pasted Without Notes"). The guide says so instead of cheering.
    pub notes_failed: bool,
}

fn mode_key(mode: NoteMode) -> Option<&'static str> {
    match mode {
        NoteMode::Plain => None,
        NoteMode::Bullets => Some("bullets"),
        NoteMode::Map => Some("map"),
        NoteMode::Clean => Some("clean"),
        NoteMode::Summary => Some("summary"),
        NoteMode::Translate => Some("translate"),
    }
}

fn day_key(date: NaiveDate) -> String {
    date.format("%Y-%m-%d").to_string()
}

impl State {
    /// Counts a dictation made at `when`; returns the trophies it won.
    fn record(&mut self, d: &Dictation, when: NaiveDateTime) -> Vec<&'static str> {
        let today = day_key(when.date());
        if self.first_launch.as_ref().is_none_or(|f| *f > today) {
            self.first_launch = Some(today.clone());
        }
        self.words += d.words;
        self.dictations += 1;
        let day = self.days.entry(today.clone()).or_default();
        day.words += d.words;
        day.dictations += 1;
        let dictations_today = day.dictations;
        if let Some(mode) = mode_key(d.mode) {
            *day.modes.entry(mode.to_string()).or_default() += 1;
        }
        while self.days.len() > KEEP_DAYS {
            let Some(oldest) = self.days.keys().next().cloned() else {
                break;
            };
            self.days.remove(&oldest);
        }
        if let Some(language) = d.language.as_ref().filter(|l| !l.is_empty()) {
            if !self.languages.contains(language) {
                self.languages.push(language.clone());
            }
        }

        let mut won: Vec<&'static str> = vec!["first_words"];
        if let Some(mode) = mode_key(d.mode) {
            won.push(mode);
        }
        if d.command {
            won.push("command");
        }
        if d.notepad {
            won.push("notepad");
        }
        if self.languages.len() >= 2 {
            won.push("bilingual");
        }
        if d.seconds >= 120.0 {
            won.push("long");
        }
        match when.hour() {
            0..=3 => won.push("night_owl"),
            4..=5 => won.push("early_bird"),
            _ => {}
        }
        if d.brrr {
            won.push("brrr");
        }
        if dictations_today >= 50 {
            won.push("chatterbox");
        }
        let week = (0..7).all(|back| {
            self.days
                .contains_key(&day_key(when.date() - chrono::Duration::days(back)))
        });
        if week {
            won.push("faithful");
        }
        let saved = saved_seconds(self.words);
        for trophy in TROPHIES {
            let reached = match trophy.track {
                Track::Words => self.words >= trophy.at,
                Track::Saved => saved >= trophy.at,
                _ => false,
            };
            if reached {
                won.push(trophy.id);
            }
        }
        self.unlock(&won, &today)
    }

    /// A new week has started at `today`: true when last week had
    /// dictations, so its diary is ready (once a week).
    fn new_week_diary(&mut self, today: NaiveDate) -> bool {
        let monday = monday_of(today);
        let week = day_key(monday);
        if self.diary_week.as_deref() == Some(week.as_str()) {
            return false;
        }
        let first_week = self.diary_week.is_none();
        self.diary_week = Some(week);
        let last_week = (1..=7).any(|back| {
            self.days
                .get(&day_key(monday - chrono::Duration::days(back)))
                .is_some_and(|d| d.dictations > 0)
        });
        // Not on the very first launch with rewards: nothing to announce.
        if first_week || !last_week {
            return false;
        }
        self.diary_unread = true;
        true
    }

    /// The year's review just became available: true once a year, when
    /// that year had dictations.
    fn new_year_review(&mut self, today: NaiveDate) -> bool {
        let Some(year) = year_window(today) else {
            return false;
        };
        if self.year_announced == Some(year) {
            return false;
        }
        let prefix = format!("{year}-");
        let any = self
            .days
            .iter()
            .any(|(key, day)| key.starts_with(&prefix) && day.dictations > 0);
        if !any {
            return false;
        }
        self.year_announced = Some(year);
        self.year_unread = true;
        true
    }

    /// Marks these as won today; returns the ones that weren't yet.
    fn unlock(&mut self, ids: &[&'static str], today: &str) -> Vec<&'static str> {
        let mut new = Vec::new();
        for &id in ids {
            if is_trophy(id) && !self.unlocked.contains_key(id) {
                self.unlocked.insert(id.to_string(), today.to_string());
                new.push(id);
            }
        }
        new
    }
}

/// One read-modify-write at a time.
static LOCK: Mutex<()> = Mutex::new(());

fn load(app: &AppHandle) -> State {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY))
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

fn save(app: &AppHandle, state: &State) {
    let Ok(store) = app.store(super::STORE_FILE) else {
        return;
    };
    store.set(KEY, json!(state));
    if let Err(e) = store.save() {
        warn!("Popsicle rewards: failed to save: {e}");
    }
}

/// Changes the state; new trophies go in the queue, and every window hears.
fn update(app: &AppHandle, change: impl FnOnce(&mut State) -> Vec<&'static str>) {
    let won = {
        let Ok(_guard) = LOCK.lock() else {
            return;
        };
        let mut state = load(app);
        let before = json!(state);
        let won = change(&mut state);
        for id in &won {
            state.queue.push((*id).to_string());
        }
        // Nothing new (a first time already won): no write, no windows
        // told. Each one rewrote popsicle.json and woke every page (C, 1 Dec).
        if json!(state) == before {
            return;
        }
        save(app, &state);
        won
    };
    if !won.is_empty() {
        info!("Popsicle rewards: won {won:?}");
    }
    let _ = app.emit(CHANGED_EVENT, ());
    celebrate(app);
}

/// A dictation was pasted (or went into the notepad).
pub fn dictated(app: &AppHandle, dictation: Dictation) {
    // The guide on the bar follows what you do (guide.rs).
    let _ = app.emit_to(
        super::guide::GUIDE_LABEL,
        DICTATED_EVENT,
        serde_json::json!({
            "notepad": dictation.notepad,
            "mode": dictation.mode,
            "command": dictation.command,
            "words": dictation.words,
            "notesFailed": dictation.notes_failed,
        }),
    );
    let now = Local::now().naive_local();
    update(app, |state| {
        let won = state.record(&dictation, now);
        // The first dictation of a new week: last week's diary is ready.
        if state.new_week_diary(now.date()) {
            state.queue.push(DIARY.to_string());
        }
        // From 20 December: the year's review.
        if state.new_year_review(now.date()) {
            state.queue.push(YEAR.to_string());
        }
        won
    });
    // A tip, if one helps now (tips.rs).
    super::tips::dictated(app, &dictation);
}

/// The party for last week's diary (not a trophy).
const DIARY: &str = "diary";
/// The party for the year's review.
const YEAR: &str = "year";

/// The year the review shows on `today`: from 20 December the year ending,
/// until 15 January the year just ended; none the rest of the year.
fn year_window(today: NaiveDate) -> Option<i32> {
    match (today.month(), today.day()) {
        (12, d) if d >= 20 => Some(today.year()),
        (1, d) if d <= 15 => Some(today.year() - 1),
        _ => None,
    }
}

/// The Monday of `date`'s week.
fn monday_of(date: NaiveDate) -> NaiveDate {
    date - chrono::Duration::days(date.weekday().num_days_from_monday() as i64)
}

/// Whether this trophy is really won (not as our builds show everything).
pub fn won(app: &AppHandle, id: &str) -> bool {
    load(app).unlocked.contains_key(id)
}

/// Dictations so far, all of them.
pub fn dictation_count(app: &AppHandle) -> u64 {
    load(app).dictations
}

/// A feature was used: its "first time" trophy, if it's not won yet.
pub fn first_time(app: &AppHandle, id: &'static str) {
    let today = day_key(Local::now().date_naive());
    update(app, |state| state.unlock(&[id], &today));
}

fn celebrations_on(app: &AppHandle) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(CELEBRATE_KEY))
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

/// Dictating or recording a call: the party waits.
fn busy(app: &AppHandle) -> bool {
    let dictating = app
        .try_state::<Arc<crate::managers::audio::AudioRecordingManager>>()
        .is_some_and(|audio| audio.is_recording());
    dictating || super::calls::is_recording()
}

/// Throws the day's party for the first trophy waiting, if it's a quiet
/// moment; the rest of the day's wait as new in Settings.
fn celebrate(app: &AppHandle) {
    if busy(app) {
        return;
    }
    let party = {
        let Ok(_guard) = LOCK.lock() else {
            return;
        };
        let mut state = load(app);
        if state.queue.is_empty() {
            return;
        }
        let today = day_key(Local::now().date_naive());
        let party = if !celebrations_on(app) || state.last_party.as_deref() == Some(&today) {
            None
        } else {
            let id = state.queue[0].clone();
            let count = if id == "welcome" {
                state.unlocked.len()
            } else {
                state.queue.len()
            };
            state.last_party = Some(today);
            Some((id, count))
        };
        state.queue.clear();
        save(app, &state);
        party
    };
    if let Some((id, count)) = party {
        info!("Popsicle rewards: party for {id}");
        let payload = json!({ "id": id, "count": count });
        if let Err(e) = app.emit_to(super::BAR_LABEL, REWARD_EVENT, payload.clone()) {
            warn!("Popsicle rewards: failed to tell the bar: {e}");
        }
        // Popsicle on the screen, with the bar away, has the party.
        if super::buddy::is_shown() {
            let _ = app.emit_to(super::buddy::BUDDY_LABEL, REWARD_EVENT, payload);
        }
    }
}

/// At launch: once, what History still holds is counted (for whoever used
/// Popsicle before rewards existed), quietly, with one "welcome back".
pub fn start(app: &AppHandle) {
    let app = app.clone();
    std::thread::spawn(move || {
        if load(&app).backfilled {
            return;
        }
        let Some(history) = app.try_state::<Arc<crate::managers::history::HistoryManager>>() else {
            return;
        };
        let entries = match tauri::async_runtime::block_on(history.get_history_entries(None, None))
        {
            Ok(page) => page.entries,
            Err(e) => {
                warn!("Popsicle rewards: can't read History: {e}");
                Vec::new()
            }
        };
        let days: Vec<String> = app
            .store(super::STORE_FILE)
            .ok()
            .and_then(|s| s.get(DAYS_KEY))
            .and_then(|v| serde_json::from_value(v).ok())
            .unwrap_or_default();
        let Ok(_guard) = LOCK.lock() else {
            return;
        };
        let mut state = load(&app);
        if state.backfilled {
            return;
        }
        let mut found = 0;
        // Oldest first, as they happened.
        for entry in entries.iter().rev() {
            if entry.source_name.is_some() {
                continue; // a file, not a dictation
            }
            let Some(when) = Local.timestamp_opt(entry.timestamp, 0).single() else {
                continue;
            };
            let mode = match entry.post_process_prompt.as_deref() {
                Some("Popsicle: bullet points") => NoteMode::Bullets,
                Some("Popsicle: concept map") => NoteMode::Map,
                Some("Popsicle: clean up") => NoteMode::Clean,
                Some("Popsicle: summary") => NoteMode::Summary,
                Some("Popsicle: translation") => NoteMode::Translate,
                _ => NoteMode::Plain,
            };
            let dictation = Dictation {
                words: count_words(&entry.transcription_text),
                mode,
                language: entry.language.clone(),
                brrr: says_ghiacciolo(&entry.transcription_text),
                ..Default::default()
            };
            found += state.record(&dictation, when.naive_local()).len();
        }
        // Days of use from before History kept them: the anniversary.
        for day in &days {
            if let Ok(date) = NaiveDate::parse_from_str(day, "%a %b %d %Y") {
                let key = day_key(date);
                if state.first_launch.as_ref().is_none_or(|f| *f > key) {
                    state.first_launch = Some(key);
                }
            }
        }
        if state.first_launch.is_none() {
            state.first_launch = Some(day_key(Local::now().date_naive()));
        }
        state.backfilled = true;
        if found > 0 {
            state.queue.push("welcome".to_string());
        }
        info!(
            "Popsicle rewards: History read, {} dictations, {found} trophies",
            entries.len()
        );
        save(&app, &state);
        drop(_guard);
        let _ = app.emit(CHANGED_EVENT, ());
    });
}

/// Everything shows as won (trophies, words, days, so hats, looks,
/// costumes and sound packs too) in the builds Paolo and Giacomo run
/// (`./popsicle dev` and `run` build in debug), to see and try it all;
/// what's really been won is untouched and parties stay real. Never in a
/// release build. `POPSICLE_REAL_REWARDS=1` shows the real ones.
pub fn all_unlocked() -> bool {
    cfg!(debug_assertions) && std::env::var_os("POPSICLE_REAL_REWARDS").is_none()
}

/// For the pages: whether everything shows as won (`all_unlocked`).
#[tauri::command]
#[specta::specta]
pub fn popsicle_all_unlocked() -> bool {
    all_unlocked()
}

/// Shown days of use, words and seconds saved, when everything is won.
const ALL_DAYS: u32 = 400;
const ALL_WORDS: u64 = 250_000;

/// For Settings → Rewards.
#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct RewardsView {
    /// Last week's diary is ready and not opened yet (a dot on the
    /// Freezer's key).
    pub diary_unread: bool,
    /// The year's review can be opened (20 December to 15 January).
    pub year_ready: bool,
    /// …and hasn't been yet.
    pub year_unread: bool,
    pub days_of_use: u32,
    pub words: u32,
    pub dictations: u32,
    pub saved_seconds: u32,
    pub first_launch: Option<String>,
    pub celebrate: bool,
    pub trophies: Vec<TrophyView>,
}

#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct TrophyView {
    pub id: String,
    pub track: Track,
    /// Words, or seconds saved, it takes (0 for the others).
    pub at: u32,
    /// The day it was won.
    pub unlocked: Option<String>,
    /// Won and not looked at yet.
    pub new: bool,
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_rewards(app: AppHandle) -> RewardsView {
    let state = load(&app);
    let days: Vec<serde_json::Value> = app
        .store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(DAYS_KEY))
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default();
    let clip = |n: u64| n.min(u32::MAX as u64) as u32;
    let all = all_unlocked();
    let today = day_key(Local::now().date_naive());
    let words = if all {
        state.words.max(ALL_WORDS)
    } else {
        state.words
    };
    RewardsView {
        diary_unread: state.diary_unread,
        year_ready: year_window(Local::now().date_naive()).is_some(),
        year_unread: state.year_unread && year_window(Local::now().date_naive()).is_some(),
        days_of_use: if all {
            (days.len() as u32).max(ALL_DAYS)
        } else {
            days.len() as u32
        },
        words: clip(words),
        dictations: clip(state.dictations),
        saved_seconds: clip(saved_seconds(words)),
        first_launch: state.first_launch.clone(),
        celebrate: celebrations_on(&app),
        trophies: TROPHIES
            .iter()
            .map(|t| {
                let unlocked = state
                    .unlocked
                    .get(t.id)
                    .cloned()
                    .or_else(|| all.then(|| today.clone()));
                TrophyView {
                    id: t.id.to_string(),
                    track: t.track,
                    at: clip(t.at),
                    new: unlocked.is_some() && !state.seen.contains(t.id),
                    unlocked,
                }
            })
            .collect(),
    }
}

/// Settings → Rewards was looked at: nothing is new any more.
#[tauri::command]
#[specta::specta]
pub fn popsicle_rewards_seen(app: AppHandle) {
    let Ok(_guard) = LOCK.lock() else {
        return;
    };
    let mut state = load(&app);
    let before = state.seen.len();
    state.seen.extend(state.unlocked.keys().cloned());
    if state.seen.len() != before {
        save(&app, &state);
        drop(_guard);
        let _ = app.emit(CHANGED_EVENT, ());
    }
}

/// A day in the diary.
#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DiaryDay {
    /// "2026-11-16".
    pub date: String,
    pub words: u32,
    pub dictations: u32,
}

/// A week in the diary (the Freezer's nightstand).
#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct DiaryWeek {
    /// Its Monday, "2026-11-16".
    pub monday: String,
    /// Monday to Sunday.
    pub days: Vec<DiaryDay>,
    pub words: u32,
    pub dictations: u32,
    pub saved_seconds: u32,
    /// The key mode used most ("bullets"…), if any.
    pub top_mode: Option<String>,
    /// The day with the most words, if any.
    pub best_day: Option<String>,
    /// Trophies won that week.
    pub trophies: Vec<String>,
    /// A first time not won yet, to suggest ("Have you ever tried…?").
    pub suggestion: Option<String>,
    /// There are older weeks with dictations.
    pub has_earlier: bool,
}

impl State {
    fn diary(&self, monday: NaiveDate) -> DiaryWeek {
        let clip = |n: u64| n.min(u32::MAX as u64) as u32;
        let days: Vec<(String, Day)> = (0..7)
            .map(|i| {
                let key = day_key(monday + chrono::Duration::days(i));
                let day = self.days.get(&key).cloned().unwrap_or_default();
                (key, day)
            })
            .collect();
        let words: u64 = days.iter().map(|(_, d)| d.words).sum();
        let dictations: u64 = days.iter().map(|(_, d)| d.dictations).sum();
        let mut modes: BTreeMap<String, u64> = BTreeMap::new();
        for (_, day) in &days {
            for (mode, n) in &day.modes {
                *modes.entry(mode.clone()).or_default() += n;
            }
        }
        let top_mode = modes
            .into_iter()
            .max_by_key(|(_, n)| *n)
            .map(|(mode, _)| mode);
        let best_day = days
            .iter()
            .filter(|(_, d)| d.words > 0)
            .max_by_key(|(_, d)| d.words)
            .map(|(key, _)| key.clone());
        let first = day_key(monday);
        let last = day_key(monday + chrono::Duration::days(6));
        let trophies = self
            .unlocked
            .iter()
            .filter(|(_, date)| **date >= first && **date <= last)
            .map(|(id, _)| id.clone())
            .collect();
        // A first time not won yet, a different one each week.
        let missing: Vec<&str> = TROPHIES
            .iter()
            .filter(|t| t.track == Track::First && !self.unlocked.contains_key(t.id))
            .map(|t| t.id)
            .collect();
        let suggestion = (!missing.is_empty()).then(|| {
            let week = (monday.num_days_from_ce() / 7) as usize;
            missing[week % missing.len()].to_string()
        });
        let has_earlier = self
            .days
            .iter()
            .any(|(key, day)| *key < first && day.dictations > 0);
        DiaryWeek {
            monday: first,
            days: days
                .into_iter()
                .map(|(date, d)| DiaryDay {
                    date,
                    words: clip(d.words),
                    dictations: clip(d.dictations),
                })
                .collect(),
            words: clip(words),
            dictations: clip(dictations),
            saved_seconds: clip(saved_seconds(words)),
            top_mode,
            best_day,
            trophies,
            suggestion,
            has_earlier,
        }
    }
}

/// The year in review (the diary, from 20 December).
#[derive(Serialize, Type)]
#[serde(rename_all = "camelCase")]
pub struct YearReview {
    pub year: i32,
    pub words: u32,
    pub dictations: u32,
    pub saved_seconds: u32,
    pub days_used: u32,
    /// Words, January to December.
    pub months: Vec<u32>,
    /// The month with the most words, 1–12.
    pub best_month: Option<u32>,
    /// The key mode used most.
    pub top_mode: Option<String>,
    /// Trophies won that year.
    pub trophies: Vec<String>,
    /// The rarest of them: a secret, else the biggest milestone.
    pub rarest: Option<String>,
    /// The first day with a dictation ("2026-01-07").
    pub first_day: Option<String>,
}

impl State {
    fn year_review(&self, year: i32) -> YearReview {
        let clip = |n: u64| n.min(u32::MAX as u64) as u32;
        let prefix = format!("{year}-");
        let days: Vec<(&String, &Day)> = self
            .days
            .iter()
            .filter(|(key, day)| key.starts_with(&prefix) && day.dictations > 0)
            .collect();
        let mut months = vec![0u64; 12];
        let mut modes: BTreeMap<&str, u64> = BTreeMap::new();
        for (key, day) in &days {
            if let Some(m) = key.get(5..7).and_then(|m| m.parse::<usize>().ok()) {
                if (1..=12).contains(&m) {
                    months[m - 1] += day.words;
                }
            }
            for (mode, n) in &day.modes {
                *modes.entry(mode.as_str()).or_default() += n;
            }
        }
        let words: u64 = days.iter().map(|(_, d)| d.words).sum();
        let dictations: u64 = days.iter().map(|(_, d)| d.dictations).sum();
        let best_month = months
            .iter()
            .enumerate()
            .filter(|(_, w)| **w > 0)
            .max_by_key(|(_, w)| **w)
            .map(|(i, _)| i as u32 + 1);
        let top_mode = modes
            .into_iter()
            .max_by_key(|(_, n)| *n)
            .map(|(m, _)| m.to_string());
        // Trophies won that year, in the catalog's order.
        let trophies: Vec<&Trophy> = TROPHIES
            .iter()
            .filter(|t| {
                self.unlocked
                    .get(t.id)
                    .is_some_and(|date| date.starts_with(&prefix))
            })
            .collect();
        let rarest = trophies
            .iter()
            .find(|t| t.track == Track::Secret)
            .or_else(|| {
                trophies
                    .iter()
                    .rev()
                    .find(|t| matches!(t.track, Track::Words | Track::Saved))
            })
            .or_else(|| trophies.last())
            .map(|t| t.id.to_string());
        YearReview {
            year,
            words: clip(words),
            dictations: clip(dictations),
            saved_seconds: clip(saved_seconds(words)),
            days_used: days.len() as u32,
            months: months.into_iter().map(clip).collect(),
            best_month,
            top_mode,
            trophies: trophies.iter().map(|t| t.id.to_string()).collect(),
            rarest,
            first_day: days.first().map(|(key, _)| (*key).clone()),
        }
    }
}

/// The year in review, while it can be opened (20 December to 15 January).
#[tauri::command]
#[specta::specta]
pub fn popsicle_year(app: AppHandle) -> Option<YearReview> {
    let year = year_window(Local::now().date_naive())?;
    Some(load(&app).year_review(year))
}

/// The year's review was opened: its dot goes.
#[tauri::command]
#[specta::specta]
pub fn popsicle_year_seen(app: AppHandle) {
    let Ok(_guard) = LOCK.lock() else {
        return;
    };
    let mut state = load(&app);
    if state.year_unread {
        state.year_unread = false;
        save(&app, &state);
        drop(_guard);
        let _ = app.emit(CHANGED_EVENT, ());
    }
}

/// The diary, `weeks_back` weeks before this one (0: this week so far).
#[tauri::command]
#[specta::specta]
pub fn popsicle_diary(app: AppHandle, weeks_back: u32) -> DiaryWeek {
    let today = Local::now().date_naive();
    let monday = monday_of(today) - chrono::Duration::weeks(weeks_back.min(60) as i64);
    load(&app).diary(monday)
}

/// The diary was opened: its dot goes.
#[tauri::command]
#[specta::specta]
pub fn popsicle_diary_seen(app: AppHandle) {
    let Ok(_guard) = LOCK.lock() else {
        return;
    };
    let mut state = load(&app);
    if state.diary_unread {
        state.diary_unread = false;
        save(&app, &state);
        drop(_guard);
        let _ = app.emit(CHANGED_EVENT, ());
    }
}

/// The parties for new trophies, on or off (Settings → Rewards).
#[tauri::command]
#[specta::specta]
pub fn popsicle_set_rewards_celebrate(app: AppHandle, enabled: bool) {
    if let Ok(store) = app.store(super::STORE_FILE) {
        store.set(CELEBRATE_KEY, json!(enabled));
        if let Err(e) = store.save() {
            warn!("Popsicle rewards: failed to save: {e}");
        }
    }
    let _ = app.emit(CHANGED_EVENT, ());
}

/// A first time that happens in a page: a word added to recognize, a key
/// moved, added or removed on the bar.
#[tauri::command]
#[specta::specta]
pub fn popsicle_reward_first(app: AppHandle, id: String) {
    match id.as_str() {
        "word_added" => first_time(&app, "word_added"),
        "keys" => first_time(&app, "keys"),
        other => warn!("Popsicle rewards: {other} isn't won from a page"),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn at(date: &str, hour: u32) -> NaiveDateTime {
        NaiveDate::parse_from_str(date, "%Y-%m-%d")
            .unwrap()
            .and_hms_opt(hour, 0, 0)
            .unwrap()
    }

    fn said(words: u64) -> Dictation {
        Dictation {
            words,
            ..Default::default()
        }
    }

    #[test]
    fn the_first_dictation_wins_once() {
        let mut state = State::default();
        let won = state.record(&said(12), at("2026-11-16", 10));
        assert_eq!(won, vec!["first_words"]);
        assert!(state.record(&said(12), at("2026-11-16", 11)).is_empty());
        assert_eq!(state.first_launch.as_deref(), Some("2026-11-16"));
        assert_eq!(state.words, 24);
        assert_eq!(state.days["2026-11-16"].dictations, 2);
    }

    #[test]
    fn modes_commands_and_the_notepad() {
        let mut state = State::default();
        let d = Dictation {
            words: 5,
            mode: NoteMode::Translate,
            command: true,
            notepad: true,
            ..Default::default()
        };
        let won = state.record(&d, at("2026-11-16", 10));
        for id in ["translate", "command", "notepad"] {
            assert!(won.contains(&id), "{id} in {won:?}");
        }
        assert_eq!(state.days["2026-11-16"].modes["translate"], 1);
    }

    #[test]
    fn words_and_time_saved_add_up() {
        let mut state = State::default();
        let won = state.record(&said(1_200), at("2026-11-16", 10));
        assert!(won.contains(&"words_100") && won.contains(&"words_1k"));
        // 1.200 words ≈ 21 minutes saved.
        assert!(won.contains(&"saved_15m"));
        assert!(!won.contains(&"saved_1h"));
        assert_eq!(saved_seconds(1_000), 1_038);
    }

    #[test]
    fn secrets_by_the_clock_and_a_week() {
        let mut state = State::default();
        assert!(state
            .record(&said(3), at("2026-11-10", 2))
            .contains(&"night_owl"));
        assert!(state
            .record(&said(3), at("2026-11-11", 5))
            .contains(&"early_bird"));
        for day in 12..=15 {
            let won = state.record(&said(3), at(&format!("2026-11-{day}"), 10));
            assert!(!won.contains(&"faithful"));
        }
        assert!(state
            .record(&said(3), at("2026-11-16", 10))
            .contains(&"faithful"));
    }

    #[test]
    fn two_languages_make_bilingual() {
        let mut state = State::default();
        let it = Dictation {
            words: 3,
            language: Some("it".into()),
            ..Default::default()
        };
        assert!(!state
            .record(&it, at("2026-11-16", 10))
            .contains(&"bilingual"));
        let en = Dictation {
            language: Some("en".into()),
            ..it
        };
        assert!(state
            .record(&en, at("2026-11-16", 11))
            .contains(&"bilingual"));
    }

    #[test]
    fn words_are_counted_like_a_person_would() {
        assert_eq!(count_words("Ciao, come va? — bene!"), 4);
        assert!(says_ghiacciolo("Voglio un Ghiacciolo alla menta"));
        assert!(!says_ghiacciolo("Orpheus, stop"));
    }

    #[test]
    fn the_diary_comes_on_a_new_week() {
        let mut state = State::default();
        let monday = NaiveDate::parse_from_str("2026-11-09", "%Y-%m-%d").unwrap();
        // The first week with rewards: nothing to announce yet.
        state.record(&said(40), at("2026-11-11", 10));
        assert!(!state.new_week_diary(monday + chrono::Duration::days(2)));
        // Next Monday: last week had dictations, its diary is ready, once.
        let next = monday + chrono::Duration::days(7);
        assert!(state.new_week_diary(next));
        assert!(state.diary_unread);
        assert!(!state.new_week_diary(next + chrono::Duration::days(1)));
    }

    #[test]
    fn a_week_in_the_diary() {
        let mut state = State::default();
        let bullets = Dictation {
            words: 30,
            mode: NoteMode::Bullets,
            ..Default::default()
        };
        state.record(&bullets, at("2026-11-10", 10));
        state.record(&bullets, at("2026-11-10", 11));
        state.record(&said(100), at("2026-11-12", 10));
        let monday = NaiveDate::parse_from_str("2026-11-09", "%Y-%m-%d").unwrap();
        let week = state.diary(monday);
        assert_eq!(week.days.len(), 7);
        assert_eq!(week.days[1].words, 60);
        assert_eq!(week.words, 160);
        assert_eq!(week.dictations, 3);
        assert_eq!(week.best_day.as_deref(), Some("2026-11-12"));
        assert_eq!(week.top_mode.as_deref(), Some("bullets"));
        assert!(week.trophies.contains(&"bullets".to_string()));
        // Something not tried yet, never one already won.
        let tip = week.suggestion.unwrap();
        assert!(!state.unlocked.contains_key(&tip));
        assert!(!week.has_earlier);
    }

    #[test]
    fn the_year_opens_from_the_20th_of_december() {
        let day = |s: &str| NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap();
        assert_eq!(year_window(day("2026-12-19")), None);
        assert_eq!(year_window(day("2026-12-20")), Some(2026));
        assert_eq!(year_window(day("2027-01-15")), Some(2026));
        assert_eq!(year_window(day("2027-01-16")), None);
        assert_eq!(year_window(day("2026-07-01")), None);
    }

    #[test]
    fn a_year_in_review() {
        let mut state = State::default();
        let bullets = Dictation {
            words: 300,
            mode: NoteMode::Bullets,
            ..Default::default()
        };
        state.record(&bullets, at("2026-03-04", 10));
        state.record(&said(900), at("2026-07-10", 2));
        state.record(&said(50), at("2025-12-30", 10));
        let year = state.year_review(2026);
        assert_eq!(year.words, 1_200);
        assert_eq!(year.dictations, 2);
        assert_eq!(year.days_used, 2);
        assert_eq!(year.months[2], 300);
        assert_eq!(year.best_month, Some(7));
        assert_eq!(year.top_mode.as_deref(), Some("bullets"));
        assert_eq!(year.first_day.as_deref(), Some("2026-03-04"));
        // The night owl (a secret) is the rarest.
        assert_eq!(year.rarest.as_deref(), Some("night_owl"));
        // Announced once, from the 20th, only for a year with dictations.
        assert!(!state.new_year_review(day_on("2026-12-10")));
        assert!(state.new_year_review(day_on("2026-12-21")));
        assert!(!state.new_year_review(day_on("2026-12-22")));
    }

    fn day_on(s: &str) -> NaiveDate {
        NaiveDate::parse_from_str(s, "%Y-%m-%d").unwrap()
    }

    #[test]
    fn every_trophy_is_unique() {
        let ids: BTreeSet<_> = TROPHIES.iter().map(|t| t.id).collect();
        assert_eq!(ids.len(), TROPHIES.len());
    }
}
