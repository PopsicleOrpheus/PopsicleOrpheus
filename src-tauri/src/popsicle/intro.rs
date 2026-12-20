//! The opening, when you open Popsicle (`src/popsicle/intro/` draws it): a
//! small 3D fridge with the logo on its freezer door and a sticker for each
//! trophy won; the door opens in a puff of cold, Popsicle hops out, waves,
//! melts into a puddle, and the puddle slides to where the bar is: the bar
//! comes out of it, with its own opening (the mic, then the keys).
//!
//! It also hides the wait: meanwhile the speech model loads and is tried
//! once on a short phrase said by the Mac's voice, so the first dictation is
//! as quick as the others (the first transcription prepares the GPU's
//! programs). The door opens once that's done, at most `LONGEST` later.
//!
//! Only when you open the app: not when the Mac starts (the app opening at
//! login), and not when it's turned off (Settings → Bar and look → Mascot).
//! The screen stays usable meanwhile: clicks go through, except on the
//! fridge, where a click skips it, as Esc does. The bar stays hidden until it
//! ends.
//!
//! When something has to be asked, it's in two acts, and it always plays,
//! whatever the switch or the time since the Mac started (TODO.md, «Il primo
//! minuto»): the first time (the welcome: languages, models) and whenever the
//! microphone or Accessibility is missing. Popsicle stays out beside the
//! fridge while a sheet asks it (`src/popsicle/intro/sheet.ts`), and melts
//! into the bar once it's done (`popsicle_intro_onboarded`). Meanwhile no
//! skipping and no safety timer, and the window sits among the others, so
//! System Settings can come over it.

use std::sync::atomic::{AtomicBool, AtomicU64, Ordering};
use std::sync::{Arc, Mutex};
use std::time::{Duration, Instant};

use log::{info, warn};
use serde::Serialize;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

use crate::managers::transcription::TranscriptionManager;

pub const INTRO_LABEL: &str = "popsicle_intro";
/// `bool` in popsicle.json: the opening plays (on by default).
const KEY: &str = "introEnabled";
/// To the bar: an opening begins, wait for it.
const START_EVENT: &str = "popsicle-intro-start";
/// To the bar: the opening is over, out you come. `true` when the film
/// played: then the bar doesn't play its own opening too (the mic hopping
/// onto the keys), it comes out of the puddle as it is.
const DONE_EVENT: &str = "popsicle-intro-done";
/// The longest the speech model is waited for, to warm it up (the film
/// itself waits at most 3 seconds for it, intro/fridge.ts).
const LOAD_WAIT: Duration = Duration::from_secs(24);
/// Whatever happens, the bar is back after this, unless Popsicle has landed
/// and waits for the speech model (then `WARM_WAIT` more, and `MELT_TIME`).
const SAFETY: Duration = Duration::from_secs(12);
/// The longest Popsicle waits beside the fridge for the first phrase
/// (intro/fridge.ts `WARM_WAIT`, intro/main.ts `untilWarmed`).
const WARM_WAIT: Duration = Duration::from_secs(25);
/// From the first phrase done to the puddle in the bar: awake, the wave,
/// the melt, the puddle sliding (about 3 s), with room to spare.
const MELT_TIME: Duration = Duration::from_secs(6);
/// To the page: Esc was pressed, skip it.
const SKIP_EVENT: &str = "popsicle-intro-skip";
/// How often the pointer and Esc are looked at while it plays.
const WATCH_EVERY: Duration = Duration::from_millis(40);
/// The Mac started this recently: the app opened at login, no opening.
const JUST_STARTED: f64 = 300.0;

static RUNNING: AtomicBool = AtomicBool::new(false);
/// Counts the openings played: what a run left waiting (its safety timer,
/// its watch, closing its window) leaves a later run alone. Seen again from
/// Settings a few seconds apart, the first one's timer ended the second.
static RUN: AtomicU64 = AtomicU64::new(0);
static READY: AtomicBool = AtomicBool::new(false);
/// The speech model has done its first phrase since launch (the slow one:
/// its 2 GB read from disk the first time, seconds after a build, an update
/// or with the memory full): Popsicle melts into the bar only then, waiting
/// beside the fridge meanwhile («I'm waking up…», main.ts).
static WARMED: AtomicBool = AtomicBool::new(true);
/// …and its long phrase too: the guide starts after it (guide.rs).
static SETTLED: AtomicBool = AtomicBool::new(true);
/// Popsicle has landed beside the fridge (the page says so): the first
/// phrase can go, the film is calm from there.
static LANDED: AtomicBool = AtomicBool::new(false);
/// At most this long for Popsicle to land.
const LAND_WAIT: Duration = Duration::from_secs(20);
/// The opening asks something (the welcome, a permission): two acts, no
/// skipping, no safety timer.
static ASKING: AtomicBool = AtomicBool::new(false);
/// To the main window: the welcome is done (from the opening's sheet).
const ONBOARDED_EVENT: &str = "popsicle-onboarded";
/// The bar waits, hidden, for the welcome (or the permissions asked again)
/// to be over: its window shows alone (`popsicle_intro_welcome`).
static WAITING: AtomicBool = AtomicBool::new(false);
/// Where the fridge is (page points: x, y, width, height): only there the
/// opening takes clicks (the page tells, `popsicle_intro_hot`).
static HOT: Mutex<Option<(f64, f64, f64, f64)>> = Mutex::new(None);
/// The page says the pointer is on a key of its sheet: the hand shows.
static HAND: AtomicBool = AtomicBool::new(false);
/// The last pointer told to the page, and whether the hand is showing.
static POINTER: Mutex<(Option<(i32, i32)>, bool)> = Mutex::new((None, false));
/// To the page: `{ x, y }` (page points) or `null`, where the pointer is
/// over the part that takes clicks. The window is never in front, so the
/// page gets no hover of its own (the bar and the Freezer do the same).
const POINTER_EVENT: &str = "popsicle-intro-pointer";
/// When the film began: its door opens within `DOOR_BY` (intro/fridge.ts
/// waits at most 3 s for the speech model), and from then on it moves.
static FILM_STARTED: Mutex<Option<Instant>> = Mutex::new(None);
/// A warm-up transcription starts during the film only this early: done
/// before the door opens. Later, it waits for the film's end: made while
/// Popsicle jumped and melted, it made the film stutter (30 Nov).
const STILL_UNTIL: Duration = Duration::from_millis(1500);
/// The longest a warm-up waits for the film to end.
const FILM_WAIT: Duration = Duration::from_secs(20);
/// After the film, the long phrase waits this long more: the puddle fades
/// and the bar comes out meanwhile. Started at once, it took the graphics
/// card right then, a pause of 120–195 ms as the bar came out (8 Dec).
const BAR_OUT: Duration = Duration::from_millis(1500);

/// The first run: the welcome isn't done yet. `POPSICLE_WELCOME=1` acts it
/// out on a set-up Mac, to try it (`POPSICLE_WELCOME=1 ./popsicle dev`):
/// nothing is reset, the choices made in it are saved as usual.
fn first_run(app: &AppHandle) -> bool {
    std::env::var_os("POPSICLE_WELCOME").is_some()
        || !crate::settings::get_settings(app).onboarding_completed
}

fn enabled(app: &AppHandle) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(KEY))
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

/// Seconds since the Mac started.
fn uptime() -> f64 {
    objc2_foundation::NSProcessInfo::processInfo().systemUptime()
}

/// The bar is being created at launch: plays the opening if it should
/// (and then the bar stays hidden until it's over). Also warms the speech
/// model up, opening or not.
pub fn begin(app: &AppHandle) -> bool {
    warm(app);
    // The welcome, or a permission to grant again (a rebuild): the opening
    // asks it, always, in two acts.
    let first = first_run(app);
    if first || !super::permissions::all_granted() {
        info!(
            "Popsicle intro: {} first, the opening asks",
            if first { "the welcome" } else { "a permission" }
        );
        ASKING.store(true, Ordering::SeqCst);
        if start(app) {
            return true;
        }
        // No window for it: the old welcome, in the main window.
        ASKING.store(false, Ordering::SeqCst);
        WAITING.store(true, Ordering::SeqCst);
        crate::show_main_window_plain(app);
        return true;
    }
    if !enabled(app) {
        return false;
    }
    if uptime() < JUST_STARTED {
        info!("Popsicle intro: the Mac just started, no opening");
        return false;
    }
    start(app)
}

/// The bar comes out now, with its own opening (no film).
fn show_bar_now(app: &AppHandle) {
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::show_bar(&handle);
        let _ = handle.emit(DONE_EVENT, false);
    });
}

/// The main window was closed: a bar still waiting for the welcome comes
/// out (the welcome left halfway; the tray icon brings it back). Not while
/// the microphone or Accessibility is missing: without them nothing would
/// work (permissions.rs); it comes once they're granted.
pub fn window_closed(app: &AppHandle) {
    if !WAITING.load(Ordering::SeqCst) {
        return;
    }
    if !super::permissions::all_granted() {
        info!("Popsicle intro: the window closed with a permission missing, the bar waits for it");
        return;
    }
    release(app, "the window closed");
}

/// The bar waits, hidden, for the welcome or the permissions (asked by the
/// opening, or by the main window when the opening couldn't).
pub fn waiting() -> bool {
    WAITING.load(Ordering::SeqCst) || ASKING.load(Ordering::SeqCst)
}

/// A bar that waited comes out now, without the film.
pub fn release(app: &AppHandle, why: &str) {
    if WAITING.swap(false, Ordering::SeqCst) {
        info!("Popsicle intro: {why}, the bar comes out");
        show_bar_now(app);
    }
}

fn start(app: &AppHandle) -> bool {
    if RUNNING.swap(true, Ordering::SeqCst) {
        return false;
    }
    let asking = ASKING.load(Ordering::SeqCst);
    #[cfg(target_os = "macos")]
    if !mac::show(app, asking) {
        RUNNING.store(false, Ordering::SeqCst);
        return false;
    }
    let run = RUN.fetch_add(1, Ordering::SeqCst) + 1;
    info!("Popsicle intro: playing");
    if let Ok(mut hot) = HOT.lock() {
        *hot = None;
    }
    if let Ok(mut started) = FILM_STARTED.lock() {
        *started = Some(Instant::now());
    }
    let _ = app.emit(START_EVENT, ());
    let this_run = move || RUNNING.load(Ordering::SeqCst) && RUN.load(Ordering::SeqCst) == run;
    // The pointer (clicks only on the fridge) and Esc, while it plays.
    let handle = app.clone();
    std::thread::spawn(move || {
        let mut esc_was_down = true;
        while this_run() {
            #[cfg(target_os = "macos")]
            {
                let esc = mac::esc_down();
                // Asking: nothing to skip to (the bar needs the answers).
                if esc && !esc_was_down && !ASKING.load(Ordering::SeqCst) {
                    info!("Popsicle intro: Esc, skipped");
                    let _ = handle.emit_to(INTRO_LABEL, SKIP_EVENT, ());
                }
                esc_was_down = esc;
                let h = handle.clone();
                let _ = handle.run_on_main_thread(move || mac::watch(&h));
            }
            std::thread::sleep(WATCH_EVERY);
        }
    });
    let handle = app.clone();
    std::thread::spawn(move || {
        let started = Instant::now();
        std::thread::sleep(SAFETY);
        // Popsicle landed (the page is alive) and waits beside the fridge
        // for the speech model's first phrase: the timer waits with him, then
        // leaves the melt its time. Cut at 12 s, the bar came out with no
        // melt whenever the first phrase took a few seconds (5 Dec).
        if this_run() && !ASKING.load(Ordering::SeqCst) && LANDED.load(Ordering::SeqCst) {
            let waited = Instant::now();
            while this_run() && !WARMED.load(Ordering::SeqCst) && waited.elapsed() < WARM_WAIT {
                std::thread::sleep(Duration::from_millis(100));
            }
            std::thread::sleep(MELT_TIME);
        }
        // Asking takes as long as it takes.
        if this_run() && !ASKING.load(Ordering::SeqCst) {
            warn!(
                "Popsicle intro: still going after {:?}, the bar comes out",
                started.elapsed()
            );
            finish(&handle);
        }
    });
    true
}

/// The film is playing: nothing heavy on the graphics card meanwhile (the
/// local model waits, llm.rs).
pub fn film_playing() -> bool {
    RUNNING.load(Ordering::SeqCst)
}

/// The film is still before its door opens: a short job fits.
fn film_still() -> bool {
    !film_playing()
        || FILM_STARTED
            .lock()
            .ok()
            .and_then(|s| *s)
            .is_some_and(|at| at.elapsed() < STILL_UNTIL)
}

/// Until the film is over (at most `FILM_WAIT` after it stops asking).
/// While the sheet asks, however long: the warm-up then ran beside it and
/// both crawled on an 8 GB Mac (a 2 s phrase in 20 s, the fridge stuck).
fn wait_for_the_film() {
    let mut since = Instant::now();
    while film_playing() {
        if ASKING.load(Ordering::SeqCst) {
            since = Instant::now();
        } else if since.elapsed() >= FILM_WAIT {
            break;
        }
        std::thread::sleep(Duration::from_millis(150));
    }
}

/// Gets things ready so the first dictation is as quick as the others, in
/// steps that keep off the film:
/// 1. the speech model loaded, and tried on a short phrase while the
///    fridge only hums (else after the film): `READY`, the door opens;
/// 2. once the film is over and the bar out (`BAR_OUT`), a longer phrase: a real dictation's length
///    prepares more of the graphics card's programs, which the first one
///    used to prepare itself ("compiling pipeline", seconds);
/// 3. then the local model, if it's on: started now, not at the first
///    command (seconds then), and one after the other, never together
///    (loading it while the speech model worked slowed both down).
fn warm(app: &AppHandle) {
    READY.store(false, Ordering::SeqCst);
    WARMED.store(false, Ordering::SeqCst);
    SETTLED.store(false, Ordering::SeqCst);
    LANDED.store(false, Ordering::SeqCst);
    let app = app.clone();
    std::thread::spawn(move || {
        let started = Instant::now();
        let Some(tm) = app.try_state::<Arc<TranscriptionManager>>() else {
            READY.store(true, Ordering::SeqCst);
            WARMED.store(true, Ordering::SeqCst);
            SETTLED.store(true, Ordering::SeqCst);
            return;
        };
        let tm = Arc::clone(&tm);
        tm.initiate_model_load(false);
        while !tm.is_model_loaded() && started.elapsed() < LOAD_WAIT {
            std::thread::sleep(Duration::from_millis(100));
        }
        let loaded = tm.is_model_loaded();
        if !loaded {
            warn!("Popsicle intro: the speech model isn't there (yet)");
        }
        let try_on = |long: bool| match phrase(&app, long) {
            Some(samples) => match tm.transcribe(samples) {
                Ok(_) => info!(
                    "Popsicle intro: speech model warmed up on a {} phrase, {:?} since launch",
                    if long { "long" } else { "short" },
                    started.elapsed()
                ),
                Err(e) => warn!("Popsicle intro: warm-up failed: {e}"),
            },
            None => info!("Popsicle intro: no phrase to warm the speech model up"),
        };
        // The first phrase: now if the fridge is still only humming, else
        // once Popsicle has landed (then it only breathes, drawn few times
        // a second, even while the sheet asks). The melt waits for it.
        let mut short_done = false;
        if loaded && film_still() {
            try_on(false);
            short_done = true;
        }
        READY.store(true, Ordering::SeqCst);
        if loaded && !short_done {
            let waited = Instant::now();
            while film_playing() && !LANDED.load(Ordering::SeqCst) && waited.elapsed() < LAND_WAIT {
                std::thread::sleep(Duration::from_millis(100));
            }
            try_on(false);
        }
        WARMED.store(true, Ordering::SeqCst);
        wait_for_the_film();
        if loaded {
            std::thread::sleep(BAR_OUT);
            try_on(true);
        }
        SETTLED.store(true, Ordering::SeqCst);
        // With little memory (8 GB) the text model waits for the launch to
        // settle: loading it right away, on top of everything else, made
        // the Mac swap. A mode turned on or a dictation with one starts it
        // earlier by itself (llm::warm), and then this finds it running.
        if super::llm::small_memory() {
            std::thread::sleep(SMALL_MEMORY_LATER);
        }
        tauri::async_runtime::block_on(super::llm::warm_now(&app));
    });
}

/// On an 8 GB Mac, how long after the warm-up the text model starts.
const SMALL_MEMORY_LATER: Duration = Duration::from_secs(45);

/// A phrase in the Mac's own voice, 16 kHz mono, for the warm-up: short
/// (about 2 s) or long (about 9 s, a dictation's length).
fn phrase(app: &AppHandle, long: bool) -> Option<Vec<f32>> {
    let dir = app.path().app_cache_dir().ok()?;
    std::fs::create_dir_all(&dir).ok()?;
    let (file, words) = if long {
        (
            "popsicle-warm-up-long.wav",
            "Ciao Popsicle, oggi scriviamo insieme le note della riunione, poi facciamo un elenco delle cose da fare e un breve riassunto per tutti.",
        )
    } else {
        ("popsicle-warm-up.wav", "Ciao Popsicle, sono pronto.")
    };
    let wav = dir.join(file);
    if let Some(samples) = wav
        .exists()
        .then(|| crate::audio_toolkit::read_wav_samples(&wav).ok())
        .flatten()
        .filter(|s| !s.is_empty())
    {
        return Some(samples);
    }
    // Made under another name and renamed once whole: a `say` cut short
    // left half a file that was read, failing, at every launch, and the
    // warm-up never happened again (C, 1 Dec). One that can't be read is
    // made again.
    // Still ending in .wav, for `say`.
    let part = dir.join(format!("part-{file}"));
    let _ = std::fs::remove_file(&part);
    let made = std::process::Command::new("/usr/bin/say")
        .arg("-o")
        .arg(&part)
        .arg("--file-format=WAVE")
        .arg("--data-format=LEI16@16000")
        .arg(words)
        .status()
        .ok()?;
    let samples = made
        .success()
        .then(|| crate::audio_toolkit::read_wav_samples(&part).ok())
        .flatten()
        .filter(|s| !s.is_empty());
    if samples.is_some() {
        let _ = std::fs::rename(&part, &wav);
    } else {
        let _ = std::fs::remove_file(&part);
    }
    samples
}

/// The opening is over (or skipped): the bar comes out and opens; the
/// opening's window hides once its puddle has faded, kept for the next time
/// (its page starts over then, `mac::show`). Not `close`: every window's
/// close only hides it (lib.rs), and for anything but the main window it
/// also took the Dock icon away, with Settings open.
fn finish(app: &AppHandle) {
    if !RUNNING.swap(false, Ordering::SeqCst) {
        return;
    }
    ASKING.store(false, Ordering::SeqCst);
    info!("Popsicle intro: over, the bar comes out");
    // "See it again" with Popsicle out on the screen: the film ends in the
    // bar, so Popsicle goes back into it (or the bar would come out with
    // him still there, shrunk into its mic).
    let _ = super::buddy::bring_bar_back(app);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::show_bar(&handle);
        let _ = handle.emit(DONE_EVENT, true);
    });
    // The first time, the guide on the bar follows (guide.rs).
    super::guide::after_opening(app);
    let run = RUN.load(Ordering::SeqCst);
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(Duration::from_millis(500));
        // Not if it's playing again meanwhile.
        if RUNNING.load(Ordering::SeqCst) || RUN.load(Ordering::SeqCst) != run {
            return;
        }
        let h = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            #[cfg(target_os = "macos")]
            mac::hide_window(&h);
            #[cfg(not(target_os = "macos"))]
            if let Some(window) = h.get_webview_window(INTRO_LABEL) {
                let _ = window.hide();
            }
            empty_page(&h);
        });
    });
}

/// The opening's page, while its window is kept empty between two runs.
static PAGE_URL: Mutex<Option<tauri::Url>> = Mutex::new(None);

/// The window stays for the next time ("See it again"), but its page goes:
/// the fridge's 3D scene, its textures and sounds would sit in memory for
/// as long as the app runs. The next run loads it again (`page_again`).
fn empty_page(app: &AppHandle) {
    let Some(window) = app.get_webview_window(INTRO_LABEL) else {
        return;
    };
    let Ok(url) = window.url() else { return };
    if url.scheme() == "about" {
        return;
    }
    if let Ok(mut kept) = PAGE_URL.lock() {
        *kept = Some(url);
    }
    if let Ok(blank) = "about:blank".parse() {
        let _ = window.navigate(blank);
    }
}

/// A kept window's page, from the start: loaded again if it was emptied.
fn page_again(window: &tauri::WebviewWindow) {
    let kept = PAGE_URL.lock().ok().and_then(|mut k| k.take());
    match kept {
        Some(url) => {
            let _ = window.navigate(url);
        }
        None => {
            let _ = window.eval("location.reload()");
        }
    }
}

/// Where the bar's mic is, in the opening's window (page points from its
/// top-left), and the bar's height: the puddle goes there.
#[derive(Clone, Copy, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct IntroTarget {
    pub mic_x: f64,
    pub mic_y: f64,
    pub height: f64,
}

/// What the opening has to ask before the bar: the welcome (first run) and
/// the permissions still missing.
#[derive(Clone, Copy, Debug, Serialize, specta::Type)]
#[serde(rename_all = "camelCase")]
pub struct IntroNeeds {
    pub first_run: bool,
    pub microphone: bool,
    pub accessibility: bool,
    /// Asking (two acts): `first_run` or a permission missing.
    pub ask: bool,
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_needs(app: AppHandle) -> IntroNeeds {
    let granted = super::permissions::granted();
    IntroNeeds {
        first_run: first_run(&app),
        microphone: granted.microphone,
        accessibility: granted.accessibility,
        ask: ASKING.load(Ordering::SeqCst),
    }
}

/// The opening's sheet is done: the welcome is marked done (Rust checks the
/// permissions, as `complete_onboarding`) and Popsicle may melt into the bar.
/// False with a permission still missing.
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_onboarded(app: AppHandle) -> bool {
    if !super::permissions::all_granted() {
        warn!("Popsicle intro: the sheet said done with a permission missing");
        return false;
    }
    let mut settings = crate::settings::get_settings(&app);
    if !settings.onboarding_completed {
        settings.onboarding_completed = true;
        crate::settings::write_settings(&app, settings);
        info!("Popsicle intro: the welcome is done");
        let _ = app.emit(ONBOARDED_EVENT, ());
    }
    // From here it goes as any opening: Popsicle melts into the bar.
    true
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_running() -> bool {
    RUNNING.load(Ordering::SeqCst) || WAITING.load(Ordering::SeqCst)
}

/// The speech model is ready (or it was waited for long enough).
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_ready() -> bool {
    READY.load(Ordering::SeqCst)
}

/// The page: the speech model's first phrase is done (Popsicle can melt).
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_warmed() -> bool {
    WARMED.load(Ordering::SeqCst)
}

/// The page: Popsicle has landed beside the fridge.
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_landed() {
    LANDED.store(true, Ordering::SeqCst);
}

/// Both warm-up phrases are done (or there was nothing to warm).
pub fn settled() -> bool {
    SETTLED.load(Ordering::SeqCst)
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_target(app: AppHandle) -> Option<IntroTarget> {
    #[cfg(target_os = "macos")]
    return mac::target(&app);
    #[cfg(not(target_os = "macos"))]
    {
        let _ = app;
        None
    }
}

/// The page: where the fridge is now (page points), the only place the
/// opening takes clicks.
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_hot(x: f64, y: f64, width: f64, height: f64) {
    if let Ok(mut hot) = HOT.lock() {
        *hot = Some((x, y, width, height));
    }
}

/// The page: the pointer is (or isn't) on a key of its sheet.
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_hand(hand: bool) {
    HAND.store(hand, Ordering::SeqCst);
}

/// The page: how it's going (into the log).
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_log(message: String) {
    info!("Popsicle intro (page): {message}");
}

/// The page: the puddle reached the bar, or the opening was skipped.
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_done(app: AppHandle) {
    finish(&app);
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_enabled(app: AppHandle) -> bool {
    enabled(&app)
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_set_intro(app: AppHandle, enabled: bool) {
    if let Ok(store) = app.store(super::STORE_FILE) {
        store.set(KEY, serde_json::json!(enabled));
        let _ = store.save();
    }
}

/// Time for the window to go before the fridge comes.
const AFTER_WINDOW: Duration = Duration::from_millis(450);

/// The welcome is over (its last screen, or the permissions granted again
/// after a launch that asked for them): its window goes, and the opening
/// plays, ending in the bar: the first time you see it, at the right time.
/// Off in Settings, the window just goes.
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_welcome(app: AppHandle) {
    // Rust checks too, not only the page: never the bar without them.
    if !super::permissions::all_granted() {
        warn!("Popsicle intro: the welcome said done with a permission missing, the bar waits");
        return;
    }
    let waiting = WAITING.swap(false, Ordering::SeqCst);
    if let Some(window) = app.get_webview_window("main") {
        let _ = window.close();
    }
    if RUNNING.load(Ordering::SeqCst) {
        return;
    }
    if !enabled(&app) {
        if waiting {
            show_bar_now(&app);
        }
        return;
    }
    info!("Popsicle intro: the welcome is over, the opening plays");
    let handle = app.clone();
    std::thread::spawn(move || {
        std::thread::sleep(AFTER_WINDOW);
        let h = handle.clone();
        let _ = handle.run_on_main_thread(move || {
            if !start(&h) {
                show_bar_now(&h);
            }
        });
    });
}

/// Settings: see the opening again now (the bar goes away meanwhile).
#[tauri::command]
#[specta::specta]
pub fn popsicle_intro_replay(app: AppHandle) {
    if RUNNING.load(Ordering::SeqCst) {
        return;
    }
    READY.store(true, Ordering::SeqCst);
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        #[cfg(target_os = "macos")]
        mac::hide_bar(&handle);
        start(&handle);
    });
}

#[cfg(target_os = "macos")]
mod mac {
    use super::*;

    use objc2_app_kit::{NSCursor, NSEvent, NSScreen};
    use objc2_foundation::{NSPoint, NSRect, NSSize};
    use tauri_nspanel::ManagerExt;

    use super::super::BAR_LABEL;
    use crate::popsicle::nswindow::{self, ns_window};

    mod panel {
        #[allow(unused_imports)]
        use tauri::Manager;

        tauri_nspanel::tauri_panel! {
            panel!(PopsicleIntroPanel {
                config: {
                    can_become_key_window: false,
                    can_become_main_window: false,
                    is_floating_panel: true
                }
            })
        }
    }
    use panel::PopsicleIntroPanel;

    /// The screen the bar is on (or the main one): the opening plays there.
    fn bar_screen(app: &AppHandle) -> Option<NSRect> {
        if let Some(screen) = ns_window(app, BAR_LABEL).and_then(|b| b.screen()) {
            return Some(screen.frame());
        }
        let mtm = objc2::MainThreadMarker::new()?;
        NSScreen::mainScreen(mtm).map(|s| s.frame())
    }

    /// The opening's window over the whole screen the bar is on; the bar
    /// hidden until it's over.
    /// `asking`: among the other windows (System Settings must come over
    /// it while a permission is granted), not in Popsicle's own Space.
    pub(super) fn show(app: &AppHandle, asking: bool) -> bool {
        let Some(screen) = bar_screen(app) else {
            return false;
        };
        hide_bar(app);
        let reused = app.get_webview_window(INTRO_LABEL);
        if let Some(window) = &reused {
            // Kept from the last time (`finish`): its page is over and
            // would just sit on the screen; it starts over.
            info!("Popsicle intro: its window again, its page starts over");
            super::page_again(window);
        }
        if reused.is_none() {
            let built = nswindow::panel::<PopsicleIntroPanel>(
                app,
                INTRO_LABEL,
                "src/popsicle/intro/index.html",
                (screen.size.width, screen.size.height),
                false,
            )
            .build();
            if let Err(e) = built {
                warn!("Popsicle intro: failed to create its window: {e}");
                show_bar(app);
                return false;
            }
        }
        let Some(ns) = ns_window(app, INTRO_LABEL) else {
            show_bar(app);
            return false;
        };
        ns.setFrame_display(
            NSRect::new(
                NSPoint::new(screen.origin.x, screen.origin.y),
                NSSize::new(screen.size.width, screen.size.height),
            ),
            false,
        );
        // Asking: a normal window's level; else over everything.
        ns.setLevel(if asking { 0 } else { 1000 });
        match app.get_webview_panel(INTRO_LABEL) {
            Ok(panel) => panel.show(),
            Err(_) => {
                if let Some(w) = app.get_webview_window(INTRO_LABEL) {
                    let _ = w.show();
                }
            }
        }
        if asking {
            crate::popsicle::space::leave(ns);
        } else {
            crate::popsicle::space::join(ns);
        }
        // Clicks go through to what's under it (the fridge takes them,
        // `watch`).
        ns.setIgnoresMouseEvents(true);
        info!(
            "Popsicle intro: window on {:?}, visible {}",
            ns.frame(),
            ns.isVisible()
        );
        true
    }

    /// The opening's window out of sight, still there for the next time.
    pub(super) fn hide_window(app: &AppHandle) {
        match app.get_webview_panel(INTRO_LABEL) {
            Ok(panel) => panel.hide(),
            Err(_) => {
                if let Some(w) = app.get_webview_window(INTRO_LABEL) {
                    let _ = w.hide();
                }
            }
        }
    }

    pub(super) fn hide_bar(app: &AppHandle) {
        if let Some(bar) = ns_window(app, BAR_LABEL) {
            bar.orderOut(None);
        }
    }

    extern "C" {
        fn CGEventSourceKeyState(source: i32, key: u16) -> bool;
    }

    /// Esc is down (no permission needed: only whether the key is down).
    pub(super) fn esc_down() -> bool {
        // Combined session state; Esc's key code.
        unsafe { CGEventSourceKeyState(0, 53) }
    }

    /// The window takes clicks only with the pointer on the fridge.
    pub(super) fn watch(app: &AppHandle) {
        let Some(ns) = ns_window(app, INTRO_LABEL) else {
            return;
        };
        let hot = HOT.lock().ok().and_then(|h| *h);
        let frame = ns.frame();
        let mouse = NSEvent::mouseLocation();
        let x = mouse.x - frame.origin.x;
        let y = frame.origin.y + frame.size.height - mouse.y;
        let on =
            hot.is_some_and(|(hx, hy, hw, hh)| x >= hx && x <= hx + hw && y >= hy && y <= hy + hh);
        if ns.ignoresMouseEvents() == on {
            ns.setIgnoresMouseEvents(!on);
        }
        // The pointer, for the page's hover; the hand on its keys.
        let at = on.then(|| (x.round() as i32, y.round() as i32));
        let Ok(mut last) = POINTER.lock() else {
            return;
        };
        if last.0 != at {
            last.0 = at;
            let payload = at.map(|(x, y)| serde_json::json!({ "x": x, "y": y }));
            let _ = app.emit_to(INTRO_LABEL, POINTER_EVENT, payload);
        }
        let hand = on && HAND.load(Ordering::SeqCst);
        if hand {
            crate::popsicle::allow_background_cursor();
            // Every tick: the app in front may set its own.
            NSCursor::pointingHandCursor().set();
        } else if last.1 {
            NSCursor::arrowCursor().set();
        }
        last.1 = hand;
    }

    pub(super) fn show_bar(app: &AppHandle) {
        if let Some(bar) = ns_window(app, BAR_LABEL) {
            bar.orderFrontRegardless();
            crate::popsicle::space::join(bar);
        }
    }

    pub(super) fn target(app: &AppHandle) -> Option<IntroTarget> {
        let intro = ns_window(app, INTRO_LABEL)?.frame();
        let bar = ns_window(app, BAR_LABEL)?.frame();
        let layout = crate::popsicle::current_layout();
        let (left, bottom, top) = layout
            .map(|l| (l.inset_left, l.inset_bottom, l.inset_top))
            .unwrap_or((0.0, 0.0, 0.0));
        let height = (bar.size.height - top - bottom).max(24.0);
        let mic_x = bar.origin.x + left + height / 2.0;
        let mic_y = bar.origin.y + bottom + height / 2.0;
        Some(IntroTarget {
            mic_x: mic_x - intro.origin.x,
            mic_y: intro.origin.y + intro.size.height - mic_y,
            height,
        })
    }
}
