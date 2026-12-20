//! "Ehi Orpheus": with its switch on (Settings → Voice commands, off by
//! default), Popsicle keeps the microphone open and listens, on the Mac:
//!
//! - the voice detector cuts what's heard into stretches of speech; only the
//!   first couple of seconds of each are transcribed, to see if they start
//!   with "Ehi Orpheus" (nothing is kept, nothing leaves the Mac);
//! - "Ehi Orpheus" alone: the bar comes out and a dictation starts, which
//!   stops by itself once you've been quiet for a moment (or is cancelled
//!   if nothing is said); a command at its start works as always
//!   ("Bullet, …", voice.rs);
//! - "Ehi Orpheus, bullet, comprare il pane…" in one go: the whole stretch
//!   is transcribed, the command applied and the text pasted.
//!
//! It steps aside while a call is going on. macOS shows the orange
//! microphone dot the whole time it's on: Settings says so.
//!
//! During any dictation (by voice, shortcut or the bar's mic; its own
//! switch, on by default, and no need for "Ehi Orpheus"), it also listens
//! for "Orpheus, stop" (or basta, fine, invia), which stops and pastes, and
//! "Orpheus, cancella" (or annulla, lascia stare, scarta), which throws the
//! dictation away. Only short stretches said after a pause are checked (the
//! command may end them: "no vabbè, Orpheus, cancella"), and the words of
//! the command are taken off the end of the text (`strip_end_command`). The
//! name keeps "cancella la riunione" plain text.

use std::sync::atomic::{AtomicBool, AtomicU64, AtomicUsize, Ordering};
use std::sync::mpsc;
use std::sync::{Arc, Mutex, OnceLock};
use std::time::{Duration, Instant};

use log::{debug, info, warn};
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

use super::calls::{capture, convert, segment::Segmenter};
use crate::audio_toolkit::vad::{EarshotVad, VoiceActivityDetector};
use crate::managers::audio::AudioRecordingManager;
use crate::managers::transcription::TranscriptionManager;

/// `bool` in popsicle.json.
const KEY: &str = "wakeWord";
/// `bool` in popsicle.json: "Orpheus, stop / cancella" while dictating.
const STOP_KEY: &str = "voiceStop";
/// What's checked for "Orpheus, stop": a short stretch, said apart.
const END_MIN: usize = convert::RATE as usize * 3 / 10;
const END_MAX: usize = convert::RATE as usize * 22 / 10;
/// To the bar: "I heard you" (the mascot perks up).
const HEARD_EVENT: &str = "popsicle-wake-heard";
/// Only this much of a long stretch is transcribed first, to look for the
/// wake words ("Ehi Orpheus" takes about a second).
const HEAD: usize = (convert::RATE as usize) * 9 / 5;
/// A stretch up to this long is transcribed whole at once: its head first
/// and then all of it was two transcriptions, the start twice.
const ONE_GO: usize = (convert::RATE as usize) * 4;
/// Voice stands this many times over the room's steady sound (music from
/// the speakers): you, near the Mac, over what plays from across it.
const OVER_FLOOR: f32 = 2.2;
/// "Ehi Orpheus" alone is no longer than this.
const ALONE_MAX: usize = (convert::RATE as usize) * 3;
/// Stretches shorter than this aren't "Ehi Orpheus…".
const MIN_STRETCH: usize = convert::RATE as usize / 2;
/// What's said in one breath after "Ehi Orpheus" stays one piece up to
/// this long (ms). Longer ones used to be skipped, said for nothing.
const LONGEST_SAID_MS: usize = 60_000;
/// A dictation started by voice stops after this much quiet (1.5 s cut
/// off a pause to think)…
const END_QUIET: Duration = Duration::from_millis(2500);
/// …or is cancelled if nothing is said for this long.
const NOTHING_SAID: Duration = Duration::from_secs(6);
/// How much voice counts as "you've started talking" (seconds): less is a
/// cough, a click, a word from someone in the room. Any sound over a
/// fixed level counted, and on a Mac with a livelier microphone the
/// dictation stopped 2.5 s in, nothing said, instead of waiting 6 s
/// (Giacomo, 11 Dec).
const HEARD_SECONDS: f64 = 0.4;
/// A dictation asked for begins within this (else it never did).
const START_WAIT: Duration = Duration::from_secs(5);
const VOICE_THRESHOLD: f32 = 0.5;
/// How much of what was just heard is kept: the words said after "Ehi
/// Orpheus" while the dictation's own microphone opens come from here.
const HISTORY: usize = (convert::RATE as usize) * 8;
/// Checks waiting their turn at most: past these, one more heard in the
/// room is skipped rather than make the listening wait.
const QUEUE: usize = 4;
/// No sound from the microphone for this long: it's gone (unplugged,
/// AirPods put away) and is opened again.
const SILENT_MIC: Duration = Duration::from_secs(5);
/// After the microphone failed to open, this long before trying again.
const RETRY: Duration = Duration::from_secs(5);

struct Listener {
    capture: capture::MicCapture,
    stop: Arc<AtomicBool>,
    /// The microphone it was opened on (Settings' choice then).
    mic: Option<String>,
    /// When the last sound came from it (`now_ms`).
    last_sound: Arc<AtomicU64>,
}

static LISTENER: Mutex<Option<Listener>> = Mutex::new(None);

/// When "Orpheus, stop" began to be said, for the dictation it stopped:
/// its recording is cut there (actions.rs, `take_voice_stop`), so the
/// command isn't transcribed again and doesn't end up in the text.
static VOICE_STOP: Mutex<Option<Instant>> = Mutex::new(None);
/// A stop older than this belongs to no dictation still ending.
const VOICE_STOP_FRESH: Duration = Duration::from_secs(10);

/// The dictation ending now was stopped by "Orpheus, stop", said from the
/// returned moment on (once: taken).
pub fn take_voice_stop() -> Option<Instant> {
    VOICE_STOP
        .lock()
        .ok()
        .and_then(|mut s| s.take())
        .filter(|at| at.elapsed() < VOICE_STOP_FRESH)
}

/// The last dictation pasted into a text field, and where: "Orpheus,
/// invia" said afterwards sends it (Enter), once, if that field still has
/// the keyboard.
static LAST_PASTE: Mutex<Option<(Instant, super::focus::Spot)>> = Mutex::new(None);
/// "Orpheus, invia" sends what was pasted this long ago at most: later,
/// it's no longer clearly about that text. A minute (was two, 11 Dec): the
/// shorter it is, the less a next dictation's "invia" can reach this one.
const SEND_WINDOW: Duration = Duration::from_secs(60);

/// A dictation was just pasted: "Orpheus, invia" may send it. Only with
/// the listener on (nothing else hears it), not on the main thread: asks
/// the app what has the keyboard (up to ~150 ms).
pub fn remember_paste() {
    if !is_listening() {
        return;
    }
    let spot = super::focus::spot();
    if let Ok(mut last) = LAST_PASTE.lock() {
        *last = spot.map(|spot| (Instant::now(), spot));
    }
}

/// A dictation went elsewhere (the notepad, nowhere): "Orpheus, invia"
/// mustn't send the one before.
pub fn forget_paste() {
    if let Ok(mut last) = LAST_PASTE.lock() {
        *last = None;
    }
}

/// "Orpheus, invia" after a dictation: Enter (the submit key chosen in
/// Settings → Dictate → Pasting), if the text was pasted a short while ago
/// and the field it went into still has the keyboard.
fn send_last(app: &AppHandle) {
    let last = LAST_PASTE.lock().ok().and_then(|mut l| l.take());
    let Some((at, spot)) = last else {
        info!("Popsicle voice: \"Orpheus, invia\" but nothing was pasted to send");
        return;
    };
    if at.elapsed() > SEND_WINDOW {
        info!(
            "Popsicle voice: \"Orpheus, invia\" {:.0} s after the paste: too late, not sent",
            at.elapsed().as_secs_f64()
        );
        return;
    }
    if !super::focus::still_at(&spot) {
        info!("Popsicle voice: \"Orpheus, invia\" but the field pasted into lost the keyboard: not sent");
        return;
    }
    match crate::clipboard::press_submit(app) {
        Ok(()) => info!("Popsicle voice: \"Orpheus, invia\": sent"),
        Err(e) => warn!("Popsicle voice: \"Orpheus, invia\": couldn't press the key: {e}"),
    }
}

/// What was heard after "Ehi Orpheus" while the dictation it started was
/// opening its microphone (16 kHz), and when that recording began: it goes
/// in front of the recording (actions.rs, `take_preroll`). The words said
/// right after the name used to be lost.
static PREROLL: Mutex<Option<(Vec<f32>, Instant)>> = Mutex::new(None);

/// What to put in front of the recording just stopped, `recorded` seconds
/// long: only for the recording that began when it was kept. A later one
/// never gets it: every recording forgets it as it starts
/// (`forget_preroll`), and it's kept only once its own has begun. The
/// recording may be shorter than the time since (a pause drops its audio:
/// it used to need the two to match, and a pause lost the first words), not
/// longer.
pub fn take_preroll(recorded: f64) -> Option<Vec<f32>> {
    let (audio, began) = PREROLL.lock().ok()?.take()?;
    (recorded < began.elapsed().as_secs_f64() + 1.5).then_some(audio)
}

/// A recording starts: what was kept for an earlier one (cancelled) isn't
/// for it.
pub fn forget_preroll() {
    if let Ok(mut preroll) = PREROLL.lock() {
        *preroll = None;
    }
}

/// Milliseconds on one clock shared by the threads.
fn now_ms() -> u64 {
    static START: OnceLock<Instant> = OnceLock::new();
    START.get_or_init(Instant::now).elapsed().as_millis() as u64
}

fn stored_bool(app: &AppHandle, key: &str, default: bool) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(key))
        .and_then(|v| v.as_bool())
        .unwrap_or(default)
}

fn enabled(app: &AppHandle) -> bool {
    stored_bool(app, KEY, false)
}

fn stop_enabled(app: &AppHandle) -> bool {
    stored_bool(app, STOP_KEY, true)
}

/// At startup: a watcher that keeps the microphone stream open when it's
/// needed: always for "Ehi Orpheus", or just while dictating for "Orpheus,
/// stop / cancella". It opens it again when the microphone chosen in
/// Settings changes, or when it goes silent (unplugged, AirPods put away):
/// it used to stay on the first one, deaf, until Popsicle restarted.
pub fn init(app: &AppHandle) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-voice-watch".into())
        .spawn(move || {
            let mut retry_at = Instant::now();
            loop {
                std::thread::sleep(Duration::from_millis(250));
                let wanted = enabled(&app) || (stop_enabled(&app) && is_dictating(&app));
                let running = LISTENER.lock().ok().and_then(|l| {
                    l.as_ref()
                        .map(|l| (l.mic.clone(), l.last_sound.load(Ordering::Relaxed)))
                });
                match running {
                    None if wanted && Instant::now() >= retry_at => {
                        if !start(&app) {
                            retry_at = Instant::now() + RETRY;
                        }
                    }
                    Some(_) if !wanted => stop(),
                    Some((mic, last)) => {
                        let chosen = crate::settings::get_settings(&app).selected_microphone;
                        let silent = now_ms().saturating_sub(last) > SILENT_MIC.as_millis() as u64;
                        if chosen != mic || silent {
                            info!(
                                "Popsicle wake: {}, opening the microphone again",
                                if silent {
                                    "no sound from the microphone"
                                } else {
                                    "another microphone chosen"
                                }
                            );
                            stop();
                        }
                    }
                    None => {}
                }
            }
        });
    if let Err(e) = spawned {
        warn!("Popsicle wake: failed to start the watcher: {e}");
    }
}

/// "Ehi Orpheus" is on and listening: the speech model stays loaded
/// (managers/transcription.rs), so it answers at once.
pub fn is_listening() -> bool {
    LISTENER.lock().map(|l| l.is_some()).unwrap_or(false)
}

fn is_dictating(app: &AppHandle) -> bool {
    app.try_state::<Arc<AudioRecordingManager>>()
        .is_some_and(|audio| audio.is_recording())
}

/// Someone else has the floor: Popsicle records a call, or a call app uses
/// the microphone (a call not recorded: its voices aren't for "Ehi
/// Orpheus", and they all went through the speech model).
fn in_a_call() -> bool {
    super::calls::is_recording() || super::calls::call_on_microphone()
}

/// Opens the microphone and starts listening; false if it couldn't.
fn start(app: &AppHandle) -> bool {
    let Ok(mut slot) = LISTENER.lock() else {
        return false;
    };
    if slot.is_some() {
        return true;
    }
    let (tx, rx) = mpsc::sync_channel::<Vec<f32>>(256);
    let mic = crate::settings::get_settings(app).selected_microphone;
    let last_sound = Arc::new(AtomicU64::new(now_ms()));
    let sound = last_sound.clone();
    let capture = match capture::MicCapture::start(
        mic.as_deref(),
        Box::new(move |samples: &[f32]| {
            sound.store(now_ms(), Ordering::Relaxed);
            // Never block Core Audio's thread: drop a chunk if we're behind.
            let _ = tx.try_send(samples.to_vec());
        }),
    ) {
        Ok(c) => c,
        Err(e) => {
            warn!("Popsicle wake: can't open the microphone: {e}");
            return false;
        }
    };
    let stop = Arc::new(AtomicBool::new(false));
    let rate = capture.rate;
    let (app2, stop2) = (app.clone(), stop.clone());
    let spawned = std::thread::Builder::new()
        .name("popsicle-wake".into())
        .spawn(move || listen(app2, rx, rate, stop2));
    if let Err(e) = spawned {
        warn!("Popsicle wake: failed to start: {e}");
        capture.stop();
        return false;
    }
    info!("Popsicle wake: listening");
    *slot = Some(Listener {
        capture,
        stop,
        mic,
        last_sound,
    });
    // The model loaded now, not at the first "Ehi Orpheus".
    if let Some(tm) = app.try_state::<Arc<TranscriptionManager>>() {
        tm.initiate_model_load(false);
    }
    true
}

fn stop() {
    let listener = LISTENER.lock().ok().and_then(|mut s| s.take());
    if let Some(listener) = listener {
        listener.stop.store(true, Ordering::SeqCst);
        listener.capture.stop();
        info!("Popsicle wake: stopped listening");
    }
}

/// What the listener is doing.
enum Mode {
    /// Waiting for "Ehi Orpheus".
    Listening,
    /// It started a dictation and stops it when you've finished.
    Dictating {
        since: Instant,
        /// The recording has begun (it takes a moment after asking).
        started: bool,
        /// `voiced` when "Ehi Orpheus" was heard: what's voiced since
        /// counts towards `heard_voice`.
        voiced_from: usize,
        heard_voice: bool,
        quiet_since: Option<Instant>,
        /// What's heard until it begins: in front of the recording.
        gap: Vec<f32>,
    },
}

/// Transcriptions asked of the checker, so the listening never waits for
/// them (it did: 1–3 s with no audio read, and chunks lost).
enum Check {
    /// A stretch heard with nothing dictated: "Ehi Orpheus…"? `end`: where
    /// it ended, in the listener's samples.
    Wake { samples: Vec<f32>, end: usize },
    /// A short stretch heard while dictating: "Orpheus, stop"? `said_at`:
    /// when it began.
    End { samples: Vec<f32>, said_at: Instant },
}

/// What the checker tells the listener.
enum Found {
    /// "Ehi Orpheus" alone: a dictation was asked for; what's heard from
    /// `from` (the name's end) until it begins goes in front of it.
    Dictation { from: usize },
}

fn listen(app: AppHandle, rx: mpsc::Receiver<Vec<f32>>, rate: f64, stop: Arc<AtomicBool>) {
    let mut vad = EarshotVad::new(VOICE_THRESHOLD).ok();
    let frame = vad.as_ref().map(|v| v.frame_samples()).unwrap_or(256);
    // The last frame's verdict, shared by the segmenter and the dictation's
    // end (one detector, called once per frame).
    let last_voice = Arc::new(AtomicBool::new(false));
    let lv = last_voice.clone();
    // Frames heard as voice so far: how much has been said.
    let voiced = Arc::new(AtomicUsize::new(0));
    let vc = voiced.clone();
    let heard_frames = ((convert::RATE as f64 * HEARD_SECONDS) / frame as f64).ceil() as usize;
    // The room's steady sound (music from the speakers, a fan): what's
    // voice has to stand out of it, or with music on everything was
    // "voice", stretches never ended and "Ehi Orpheus" was never heard.
    let mut floor = 0.0f32;
    let mut segmenter = Segmenter::new(frame, move |f: &[f32]| {
        let rms = (f.iter().map(|s| s * s).sum::<f32>() / f.len().max(1) as f32).sqrt();
        let vad_voice = vad.as_mut().is_some_and(|v| v.is_voice(f).unwrap_or(false));
        let voice = vad_voice && rms > floor * OVER_FLOOR;
        // Down quickly, up slowly (a few seconds), so speech doesn't
        // become the floor.
        floor = if rms < floor {
            floor * 0.9 + rms * 0.1
        } else {
            floor * 0.997 + rms * 0.003
        };
        lv.store(voice, Ordering::Relaxed);
        if voice {
            vc.fetch_add(1, Ordering::Relaxed);
        }
        voice
    })
    // A command wants a quick answer.
    .with_end_silence(550)
    .with_max_length(LONGEST_SAID_MS);
    // The checker: the transcriptions, on a thread of their own.
    let (check_tx, check_rx) = mpsc::sync_channel::<Check>(QUEUE);
    let (found_tx, found_rx) = mpsc::channel::<Found>();
    let checker_app = app.clone();
    if let Err(e) = std::thread::Builder::new()
        .name("popsicle-wake-check".into())
        .spawn(move || checker(checker_app, check_rx, found_tx))
    {
        warn!("Popsicle wake: failed to start the checker: {e}");
        return;
    }
    let mut watch = convert::RateWatch::new(rate);
    let mut to_speech = convert::ToSpeech::new(rate);
    let clock = Instant::now();
    let mut out = Vec::new();
    // How much audio went to the segmenter: with when the last of it did,
    // where a stretch starts, in time.
    let mut pushed = 0usize;
    // The last seconds heard, from sample `history_start` on.
    let mut history: std::collections::VecDeque<f32> = std::collections::VecDeque::new();
    let mut history_start = 0usize;
    let mut mode = Mode::Listening;
    // The switches, read again every second.
    let mut wake_on = enabled(&app);
    let mut stop_on = stop_enabled(&app);
    let mut read_at = Instant::now();

    while !stop.load(Ordering::SeqCst) {
        let chunk = match rx.recv_timeout(Duration::from_millis(500)) {
            Ok(chunk) => chunk,
            Err(mpsc::RecvTimeoutError::Timeout) => continue,
            // The microphone's stream is gone: no more audio will come. It
            // came back at once, and the loop spun a core at 100% (C, 1 Dec).
            // The watcher (`init`) hears the silence and opens it again.
            Err(mpsc::RecvTimeoutError::Disconnected) => {
                info!("Popsicle wake: the microphone's stream ended");
                break;
            }
        };
        if let Some(measured) = watch.arrived(chunk.len(), clock.elapsed().as_secs_f64()) {
            to_speech = convert::ToSpeech::new(measured);
        }
        out.clear();
        to_speech.push(&chunk, 1, &mut out);
        let segments = segmenter.push(&out);
        pushed += out.len();
        let pushed_at = Instant::now();
        history.extend(out.iter().copied());
        if history.len() > HISTORY {
            let extra = history.len() - HISTORY;
            history.drain(..extra);
            history_start += extra;
        }
        // The moment sample `at` (16 kHz, from the listener's start) was heard.
        let heard_at = |at: usize| {
            pushed_at
                .checked_sub(Duration::from_secs_f64(
                    pushed.saturating_sub(at) as f64 / convert::RATE as f64,
                ))
                .unwrap_or(pushed_at)
        };
        if read_at.elapsed() > Duration::from_secs(1) {
            wake_on = enabled(&app);
            stop_on = stop_enabled(&app);
            read_at = Instant::now();
        }

        // "Ehi Orpheus" alone was heard: a dictation is starting; what
        // was said since the name is kept for it.
        while let Ok(Found::Dictation { from }) = found_rx.try_recv() {
            let skip = from.saturating_sub(history_start).min(history.len());
            let gap: Vec<f32> = history.iter().skip(skip).copied().collect();
            mode = Mode::Dictating {
                since: Instant::now(),
                started: false,
                voiced_from: voiced.load(Ordering::Relaxed),
                heard_voice: false,
                quiet_since: None,
                gap,
            };
        }

        // Any dictation: "Orpheus, stop" / "Orpheus, cancella".
        if stop_on && is_dictating(&app) {
            for stretch in &segments {
                // Said apart, or at the end of a longer stretch after a short
                // pause ("…il latte. Orpheus, stop").
                let candidate = if (END_MIN..=END_MAX).contains(&stretch.samples.len()) {
                    Some((0, stretch.samples.clone()))
                } else {
                    last_burst(&stretch.samples)
                };
                let Some((offset, samples)) = candidate else {
                    debug!(
                        "Popsicle voice: a {:.1} s stretch, no short ending to check",
                        stretch.samples.len() as f64 / convert::RATE as f64
                    );
                    continue;
                };
                let said_at = heard_at(stretch.start + offset);
                if check_tx.try_send(Check::End { samples, said_at }).is_err() {
                    debug!("Popsicle voice: checks behind, a stretch not checked for a stop");
                }
            }
        }

        match &mut mode {
            Mode::Dictating {
                since,
                started,
                voiced_from,
                heard_voice,
                quiet_since,
                gap,
            } => {
                if voiced.load(Ordering::Relaxed).saturating_sub(*voiced_from) >= heard_frames {
                    *heard_voice = true;
                }
                if !is_dictating(&app) {
                    // Not yet begun: opening the microphone takes a moment
                    // (a second or more), and until then this isn't the end
                    // (it was, and the dictation then never stopped by
                    // itself). Stopped by hand, or done; or it never began.
                    if *started || since.elapsed() > START_WAIT {
                        mode = Mode::Listening;
                    } else {
                        gap.extend_from_slice(&out);
                    }
                    continue;
                }
                if !*started {
                    *started = true;
                    *since = Instant::now();
                    if !gap.is_empty() {
                        debug!(
                            "Popsicle wake: {:.1} s heard before the dictation began, kept for it",
                            gap.len() as f64 / convert::RATE as f64
                        );
                        if let Ok(mut preroll) = PREROLL.lock() {
                            *preroll = Some((std::mem::take(gap), Instant::now()));
                        }
                    }
                }
                let now = Instant::now();
                // Paused (the bar's pause key, ctrl+option+p): the silence
                // isn't the end, nor "nothing said". It stopped the
                // dictation 2.5 s into a pause.
                if super::recording::is_paused(&app) {
                    *quiet_since = None;
                    *since = now;
                    continue;
                }
                if last_voice.load(Ordering::Relaxed) {
                    *quiet_since = None;
                } else if quiet_since.is_none() {
                    *quiet_since = Some(now);
                }
                let quiet_for = quiet_since.map(|q| now - q).unwrap_or_default();
                if *heard_voice && quiet_for >= END_QUIET {
                    info!("Popsicle wake: you're done, stopping the dictation");
                    crate::signal_handle::send_transcription_input(
                        &app,
                        "transcribe",
                        "popsicle_wake",
                    );
                    mode = Mode::Listening;
                } else if !*heard_voice && now - *since >= NOTHING_SAID {
                    info!("Popsicle wake: nothing said, cancelling");
                    crate::utils::cancel_current_operation(&app);
                    mode = Mode::Listening;
                }
            }
            Mode::Listening => {
                // Only listening for the stop words, or a dictation or a call
                // has the floor.
                if !wake_on || is_dictating(&app) || in_a_call() {
                    continue;
                }
                for stretch in segments {
                    if stretch.samples.len() < MIN_STRETCH {
                        continue;
                    }
                    let end = stretch.start + stretch.samples.len();
                    let check = Check::Wake {
                        samples: stretch.samples,
                        end,
                    };
                    if check_tx.try_send(check).is_err() {
                        debug!("Popsicle wake: checks behind, a stretch skipped");
                    }
                }
            }
        }
    }
}

/// The checker's thread: the stretches the listener hands over, one at a
/// time, while it goes on listening.
fn checker(app: AppHandle, rx: mpsc::Receiver<Check>, found: mpsc::Sender<Found>) {
    while let Ok(check) = rx.recv() {
        match check {
            Check::End { samples, said_at } => {
                // Stopped meanwhile (by hand, or by the check before): not
                // checked, or the dictation's own transcription would wait
                // behind it (one speech model, one queue).
                if !is_dictating(&app) {
                    continue;
                }
                let Some(end) = end_heard(&app, samples) else {
                    continue;
                };
                if !is_dictating(&app) {
                    continue;
                }
                match end {
                    // While dictating "invia" stops: what was said can be
                    // read before sending it ("Orpheus, invia" again).
                    End::Stop | End::Send => {
                        info!("Popsicle voice: \"Orpheus, stop\": stopping the dictation");
                        if let Ok(mut said) = VOICE_STOP.lock() {
                            *said = Some(said_at);
                        }
                        super::rewards::first_time(&app, "stop");
                        crate::signal_handle::send_transcription_input(
                            &app,
                            "transcribe",
                            "popsicle_voice",
                        );
                    }
                    End::Cancel => {
                        info!("Popsicle voice: \"Orpheus, cancella\": cancelling");
                        super::rewards::first_time(&app, "stop");
                        crate::utils::cancel_current_operation(&app);
                    }
                }
            }
            Check::Wake { samples, end } => {
                if is_dictating(&app) || in_a_call() {
                    continue;
                }
                if heard(&app, samples) {
                    let _ = found.send(Found::Dictation { from: end });
                }
            }
        }
    }
}

/// A stretch of speech: if it starts with "Ehi Orpheus", acts on it. True
/// when it was the name alone and a dictation was asked for.
fn heard(app: &AppHandle, samples: Vec<f32>) -> bool {
    let tm = Arc::clone(&app.state::<Arc<TranscriptionManager>>());
    tm.initiate_model_load(false);
    // Short: all of it at once. Long: its head first, so that what isn't
    // for Popsicle costs little.
    let one_go = samples.len() <= ONE_GO;
    let first = if one_go {
        samples.clone()
    } else {
        samples[..HEAD].to_vec()
    };
    let text = match tm.transcribe(first) {
        Ok(t) => t,
        Err(e) => {
            debug!("Popsicle wake: {e}");
            return false;
        }
    };
    let Some(rest) = after_wake(&text) else {
        debug!(
            "Popsicle wake: not the wake words: {:?}",
            crate::utils::redact_text(&text)
        );
        return false;
    };
    // "Orpheus, invia" after a dictation: Enter, no dictation.
    if one_go && is_send(&rest) {
        send_last(app);
        return false;
    }
    // "Orpheus, stop" (or "cancella") with nothing being dictated: there's
    // nothing to stop. It was taken for "Ehi Orpheus, …" and "stop" was
    // pasted (11 Dec).
    if one_go && is_end_only(&rest) {
        info!("Popsicle voice: a stop with nothing to stop, ignored");
        return false;
    }
    info!("Popsicle wake: heard \"Ehi Orpheus\"");
    // A command may follow: the local model starts meanwhile.
    super::llm::warm(app);
    super::rewards::first_time(app, "wake");
    let _ = app.emit(HEARD_EVENT, ());
    if super::is_collapsed() {
        super::set_collapsed(app, false);
    }

    // The rest of a long stretch, past what was checked.
    let full = if one_go {
        text
    } else {
        tm.transcribe(samples.clone()).unwrap_or(text)
    };

    // Only the wake words (nothing after them): a dictation starts, and
    // stops when you've finished.
    if after_wake(&full).is_none_or(|rest| rest.trim().is_empty()) {
        if samples.len() > ALONE_MAX {
            return false;
        }
        crate::signal_handle::send_transcription_input(app, "transcribe", "popsicle_wake");
        return true;
    }

    // Said in one go: the whole stretch is the dictation.
    let app = app.clone();
    tauri::async_runtime::spawn(async move { deliver(&app, &full, samples).await });
    false
}

/// How a dictation is ended by voice.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
enum End {
    /// "Orpheus, stop": stop, transcribe, paste.
    Stop,
    /// "Orpheus, invia": while dictating, as stop; after, Enter
    /// (`send_last`).
    Send,
    /// "Orpheus, cancella": throw it away.
    Cancel,
}

const STOP_WORDS: &[&str] = &[
    "stop", "stoppa", "stopp", "top", "basta", "fine", "finito", "ferma", "fermati", "done",
    "finish", "stopped",
];
/// "Orpheus, invia": after a dictation, Enter. "invio" and "enter" are the key.
const SEND_WORDS: &[&str] = &[
    "invia", "invialo", "inviala", "invio", "manda", "mandalo", "mandala", "enter", "send",
    "submit", // "send" as the speech model wrote it after the name ("Orpheus Sand").
    "sand",
];
const CANCEL_WORDS: &[&str] = &[
    "cancella",
    "annulla",
    // "annulla" as speech models write it: "Orpheus a nulla".
    "nulla",
    "annullare",
    "cancellare",
    "lascia",
    "scarta",
    "elimina",
    "cestina",
    "cancel",
    "abort",
    "discard",
];
/// Words that may come with a command without making it a sentence.
const FILLERS: &[&str] = &[
    "stare", "per", "favore", "grazie", "così", "cosi", "ora", "adesso", "please", "thanks", "now",
    "ok", "okay", "it",
];

/// The last thing said in `samples` (16 kHz) after a short pause, when it's
/// short enough to be a command: "…il latte. [pause] Orpheus, stop". With
/// where it starts in `samples`.
fn last_burst(samples: &[f32]) -> Option<(usize, Vec<f32>)> {
    const FRAME: usize = convert::RATE as usize / 50; // 20 ms
    let rms: Vec<f32> = samples
        .chunks(FRAME)
        .map(|f| (f.iter().map(|s| s * s).sum::<f32>() / f.len().max(1) as f32).sqrt())
        .collect();
    if rms.len() < 30 {
        return None;
    }
    let mut sorted = rms.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    // The quietest 5%: a long stretch is mostly words.
    let floor = sorted[sorted.len() / 20].max(1e-4);
    let voice = (floor * 4.0).max(0.012);
    let quiet = (floor * 1.8).max(voice * 0.35);
    // Back from the end: past the quiet tail, through the last words, to a
    // pause of at least 260 ms.
    let mut i = rms.len();
    while i > 0 && rms[i - 1] < voice {
        i -= 1;
    }
    let end = i;
    let mut silent = 0;
    while i > 0 {
        if rms[i - 1] < quiet {
            silent += 1;
            if silent >= 13 {
                break;
            }
        } else {
            silent = 0;
        }
        i -= 1;
    }
    if i == 0 {
        return None;
    }
    // The pause is frames i-1 … i-2+silent; the words start after it.
    let start = i - 1 + silent;
    let frames = end.saturating_sub(start);
    // 0.3 – 2.2 s of words.
    if !(15..=110).contains(&frames) {
        return None;
    }
    let from = start.saturating_sub(5) * FRAME;
    let to = ((end + 5) * FRAME).min(samples.len());
    Some((from, samples[from..to].to_vec()))
}

/// A recording stopped by "Orpheus, stop", without the command: cut where
/// it began to be said (`said`), the recording having ended at `ended`.
/// A little less is cut than measured: the two microphones' clocks differ
/// by a few tens of milliseconds, and what's left of the command comes off
/// the text (`strip_end_command`). Nothing is cut if too little would stay.
pub fn cut_at_command(mut samples: Vec<f32>, ended: Instant, said: Instant) -> Vec<f32> {
    const MARGIN: f64 = 0.08;
    let rate = crate::audio_toolkit::constants::WHISPER_SAMPLE_RATE as f64;
    let back = ended.saturating_duration_since(said).as_secs_f64() - MARGIN;
    if back <= 0.0 {
        return samples;
    }
    let cut = (back * rate) as usize;
    let keep = samples.len().saturating_sub(cut);
    if keep < (rate * 0.3) as usize {
        return samples;
    }
    info!("Popsicle voice: {back:.1} s of \"Orpheus, stop\" cut off the recording");
    samples.truncate(keep);
    samples
}

/// "Orpheus, stop", "Stop Orpheus", "Ehi Orpheus, cancella"… in a short
/// utterance (a few words, the name among them).
fn end_command(text: &str) -> Option<End> {
    let words = command_words(text);
    // One word only when it's the name and the command glued together.
    if words.is_empty() || words.len() > 5 {
        return None;
    }
    // Only the command's own words: a greeting, the name (maybe in two
    // pieces), stop or cancel words. Anything else and it's a sentence.
    let mut named = false;
    let mut i = 0;
    while i < words.len() {
        let w = words[i].as_str();
        // "orpheustop": the name and the command glued together.
        let glued = STOP_WORDS
            .iter()
            .chain(CANCEL_WORDS)
            .chain(SEND_WORDS)
            .find(|c| w.len() > c.len() + 3 && w.ends_with(*c))
            .filter(|c| sounds_like_name(&w[..w.len() - c.len()]));
        if let Some(command) = glued {
            return Some(if CANCEL_WORDS.contains(command) {
                End::Cancel
            } else if SEND_WORDS.contains(command) {
                End::Send
            } else {
                End::Stop
            });
        }
        if sounds_like_name(w) {
            named = true;
        } else if i + 1 < words.len()
            && w.starts_with("or")
            && sounds_like_name(&format!("{w}{}", words[i + 1]))
        {
            named = true;
            i += 1;
        } else if !(GREETINGS.contains(&w)
            || STOP_WORDS.contains(&w)
            || CANCEL_WORDS.contains(&w)
            || SEND_WORDS.contains(&w)
            || FILLERS.contains(&w))
        {
            return None;
        }
        i += 1;
    }
    if !named {
        return None;
    }
    if words.iter().any(|w| CANCEL_WORDS.contains(&w.as_str())) {
        Some(End::Cancel)
    } else if words.iter().any(|w| SEND_WORDS.contains(&w.as_str())) {
        Some(End::Send)
    } else if words.iter().any(|w| STOP_WORDS.contains(&w.as_str())) {
        Some(End::Stop)
    } else {
        None
    }
}

/// The words of a short command, lowercase. "in via" is "invia", as speech
/// models write it ("Orpheus in via").
fn command_words(text: &str) -> Vec<String> {
    let mut words: Vec<String> = Vec::new();
    for w in text
        .to_lowercase()
        .split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
    {
        // "l'": an article before the key ("Orpheus, l'invio"). It made
        // "invio" part of a sentence, and "l'invio" was pasted.
        if w == "l" {
            continue;
        }
        if matches!(w, "via" | "vio") && words.last().is_some_and(|last| last == "in") {
            words.pop();
            words.push(format!("in{w}"));
        } else {
            words.push(w.to_string());
        }
    }
    words
}

/// What follows the name is only "invia" (or "enter", "manda"…): "Ehi
/// Orpheus, invia", "Orpheus invio per favore".
fn is_send(rest: &str) -> bool {
    let words = command_words(rest);
    words.iter().any(|w| SEND_WORDS.contains(&w.as_str()))
        && words
            .iter()
            .all(|w| SEND_WORDS.contains(&w.as_str()) || FILLERS.contains(&w.as_str()))
}

/// What follows the name is only a stop or cancel word ("Orpheus, stop",
/// "Orpheus basta", "Orpheus, cancella").
fn is_end_only(rest: &str) -> bool {
    // As if said while dictating: the same words, and the same pairs ("a
    // nulla").
    matches!(
        end_command(&format!("Orpheus {rest}")),
        Some(End::Stop | End::Cancel)
    )
}

/// A short stretch heard while dictating: "Orpheus, stop" or "cancella"?
fn end_heard(app: &AppHandle, samples: Vec<f32>) -> Option<End> {
    let tm = Arc::clone(&app.state::<Arc<TranscriptionManager>>());
    let seconds = samples.len() as f64 / convert::RATE as f64;
    let text = match tm.transcribe(samples) {
        Ok(text) => text,
        Err(e) => {
            // Was silent: a failure here looked like "voice commands don't
            // work" with nothing in the log.
            warn!("Popsicle voice: couldn't transcribe {seconds:.1} s to look for a stop: {e}");
            return None;
        }
    };
    let end = end_command(&text).or_else(|| end_at_tail(&text));
    if end.is_none() {
        debug!(
            "Popsicle voice: not a stop: {:?}",
            crate::utils::redact_text(&text)
        );
        // A command said apart ("Traduci in ebraico." and a pause): this
        // check has just read it, for free. Its text will go to the local
        // model: it starts now, while the dictation goes on.
        if super::voice::asks_for_a_mode(&text) {
            super::llm::warm(app);
        }
    }
    end
}

/// The command ending a short stretch said without a pause before it:
/// "no vabbè, Orpheus, cancella".
fn end_at_tail(text: &str) -> Option<End> {
    let before = strip_end_command(text);
    if before.len() == text.len() {
        return None;
    }
    // `before` is the start of `text`: the rest is the command.
    end_command(&text[before.len()..])
}

/// The dictation without "Orpheus, stop" (and the like) at its end: the
/// command was heard while recording, so it's in the recording.
pub fn strip_end_command(text: &str) -> String {
    // Where each word starts, in the original text.
    let mut starts = Vec::new();
    let mut in_word = false;
    for (i, c) in text.char_indices() {
        if c.is_alphanumeric() {
            if !in_word {
                starts.push(i);
                in_word = true;
            }
        } else {
            in_word = false;
        }
    }
    for k in (2..=5).rev() {
        if starts.len() < k {
            continue;
        }
        let from = starts[starts.len() - k];
        if end_command(&text[from..]).is_some() {
            return text[..from]
                .trim_end_matches(|c: char| c.is_whitespace() || c == ',' || c == ';')
                .to_string();
        }
    }
    text.to_string()
}

/// What speech models write for "ehi", "hey" and the like.
const GREETINGS: &[&str] = &[
    "ehi", "hey", "ei", "eh", "e", "hei", "ehy", "hi", "he", "ah", "a", "ai", "oi", "ok", "okay",
    "yo", "hej", "ay", "aye", "eih", "ey",
];

/// Edit distance between two short words.
fn distance(a: &str, b: &str) -> usize {
    let a: Vec<char> = a.chars().collect();
    let b: Vec<char> = b.chars().collect();
    let mut row: Vec<usize> = (0..=b.len()).collect();
    for i in 1..=a.len() {
        let mut prev = row[0];
        row[0] = i;
        for j in 1..=b.len() {
            let here = row[j];
            row[j] = (row[j] + 1)
                .min(row[j - 1] + 1)
                .min(prev + usize::from(a[i - 1] != b[j - 1]));
            prev = here;
        }
    }
    row[b.len()]
}

/// Sounds like "Orpheus", as speech models write it: "orpheus", "orfeus",
/// "orfeos", "orfos", "orfius", "morpheus", "or feus"… The spellings come
/// from Cohere Transcribe 2, which takes no custom words: it can't be told
/// to expect the name, so it's recognized here.
///
/// Not every word a few letters away: one letter from the name at most,
/// so "orphans", "orfani", "office" or "Morfeo" said in the room (with "Ehi
/// Orpheus" on) aren't it. "Orfeo", the name in Italian, is.
fn sounds_like_name(word: &str) -> bool {
    matches!(word, "orfeo" | "orpheo" | "orfos" | "orphos")
        || ["orpheus", "orfeus"]
            .iter()
            .any(|name| distance(word, name) <= 1)
}

/// The words after "Ehi Orpheus" when `text` starts with them, however the
/// speech model wrote them: "Ehi Orpheus", "Hey, or feus!", "E Orfeos",
/// "Eiorpheus", "Hey Orfeo…". The name may come first, after a greeting, or
/// glued to it, in up to three pieces.
fn after_wake(text: &str) -> Option<String> {
    // The words, lowercase, with where each ends in the original text.
    let mut words: Vec<(String, usize)> = Vec::new();
    let mut current = String::new();
    for (i, c) in text.char_indices() {
        if c.is_alphanumeric() {
            current.extend(c.to_lowercase());
        } else if !current.is_empty() {
            words.push((std::mem::take(&mut current), i));
        }
    }
    if !current.is_empty() {
        words.push((current, text.len()));
    }
    if words.is_empty() {
        return None;
    }
    let first = &words[0].0;
    // The name starts at the first word, or at the second after a greeting.
    let mut starts = vec![0];
    if GREETINGS.contains(&first.as_str()) {
        starts.push(1);
    }
    for start in starts {
        let mut joined = String::new();
        for end in start..(start + 3).min(words.len()) {
            joined.push_str(&words[end].0);
            // A greeting glued to the name ("eiorpheus", "heyorpheus").
            let unglued = GREETINGS
                .iter()
                .filter(|g| g.len() >= 2)
                .find_map(|g| joined.strip_prefix(g))
                .filter(|_| start == 0);
            if sounds_like_name(&joined) || unglued.is_some_and(sounds_like_name) {
                // What follows, without the pause marks after the name.
                let rest = text[words[end].1..].trim_start_matches(|c: char| !c.is_alphanumeric());
                return Some(rest.to_string());
            }
        }
    }
    None
}

/// "Ehi Orpheus, bullet, …" said in one go: the command applied, the text
/// pasted (or into the notepad), like any dictation: kept in History with
/// its audio (so "paste the last one again" finds it), and "Not pasted"
/// when nothing takes text. The command is read in what follows the name,
/// however the speech model wrote it ("Ehi, Orpheus, bullet…" too: it was
/// missed, and the words pasted as they were).
async fn deliver(app: &AppHandle, said: &str, samples: Vec<f32>) {
    let Some(rest) = after_wake(said) else {
        return;
    };
    let spoken = super::voice::parse_woken(&rest).or_else(|| super::voice::parse_end(&rest));
    let (mode, text, to_note, tone, lang) = match &spoken {
        Some(s) => (s.mode, s.text.clone(), s.to_note, s.tone, s.translate_to),
        None => (None, rest.trim().to_string(), false, None, None),
    };
    if text.trim().is_empty() {
        return;
    }
    let reward = super::rewards::Dictation {
        words: super::rewards::count_words(&text),
        mode: mode.unwrap_or_default(),
        notepad: to_note || super::notepad::is_open(),
        command: spoken.is_some(),
        brrr: super::rewards::says_ghiacciolo(&text),
        ..Default::default()
    };
    let shaped = match mode {
        Some(mode) => Some(super::notes::reshape_spoken(app, mode, &text, tone, lang).await),
        None => None,
    };
    keep_in_history(app, &samples, &text, mode, shaped.clone());
    let text = shaped.unwrap_or(text);
    super::usage::record_day(app);
    super::rewards::dictated(app, reward);
    let app = app.clone();
    std::thread::spawn(move || {
        if to_note {
            forget_paste();
            super::notepad::open_new_note(&app, String::new(), text);
            return;
        }
        if super::notepad::deliver(&app, &text) {
            forget_paste();
            return;
        }
        match crate::utils::paste_waiting_at_least(text, app.clone(), 450) {
            Ok(crate::utils::PasteOutcome::Pasted) => {}
            Ok(crate::utils::PasteOutcome::Blocked) => {
                warn!("Popsicle wake: the window in front takes no input; not pasted");
                return;
            }
            Err(e) => {
                warn!("Popsicle wake: paste failed: {e}");
                return;
            }
        }
        remember_paste();
        // Pasted where nothing takes text: the capsule says how to put it
        // where it belongs, as after any dictation.
        if super::focus::field() == super::focus::Field::NotText {
            super::recording::tell_bar_no_field(&app);
            crate::notices::raise(
                &app,
                crate::notices::Notice::new(
                    crate::notices::NoticeCode::NotPasted,
                    crate::notices::NoticeSource::Dictation,
                ),
            );
        }
    });
}

/// A dictation said in one go after "Ehi Orpheus", in History like the
/// others: its audio, what was said, and what the mode made of it.
fn keep_in_history(
    app: &AppHandle,
    samples: &[f32],
    text: &str,
    mode: Option<super::notes::NoteMode>,
    shaped: Option<String>,
) {
    let Some(hm) = app.try_state::<Arc<crate::managers::history::HistoryManager>>() else {
        return;
    };
    let file_name = format!("handy-{}.wav", chrono::Utc::now().timestamp());
    let path = hm.recordings_dir().join(&file_name);
    if let Err(e) = crate::audio_toolkit::save_wav_file(&path, samples) {
        warn!("Popsicle wake: couldn't keep the audio: {e}");
        return;
    }
    if let Err(e) = hm.save_entry(
        file_name,
        text.to_string(),
        mode.is_some(),
        shaped,
        mode.map(|m| super::notes::label(m).to_string()),
        None,
    ) {
        warn!("Popsicle wake: couldn't keep it in History: {e}");
    }
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_wake_enabled(app: AppHandle) -> bool {
    enabled(&app)
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_voice_stop_enabled(app: AppHandle) -> bool {
    stop_enabled(&app)
}

/// The switch for "Orpheus, stop / cancella" while dictating.
#[tauri::command]
#[specta::specta]
pub fn popsicle_set_voice_stop(app: AppHandle, enabled: bool) {
    if let Ok(store) = app.store(super::STORE_FILE) {
        store.set(STOP_KEY, serde_json::json!(enabled));
        let _ = store.save();
    }
}

/// The switch in Settings → Voice commands.
#[tauri::command]
#[specta::specta]
pub fn popsicle_set_wake(app: AppHandle, enabled: bool) {
    if let Ok(store) = app.store(super::STORE_FILE) {
        store.set(KEY, serde_json::json!(enabled));
        let _ = store.save();
    }
    if enabled {
        start(&app);
    } else {
        stop();
    }
}

#[cfg(test)]
mod tests {
    use super::{
        after_wake, cut_at_command, end_at_tail, end_command, forget_preroll, is_end_only, is_send,
        last_burst, sounds_like_name, strip_end_command, take_preroll, End, PREROLL,
    };
    use std::time::{Duration, Instant};

    #[test]
    fn stop_and_cancel_by_voice() {
        assert_eq!(end_command("Orpheus, stop."), Some(End::Stop));
        assert_eq!(end_command("Stop, Orpheus!"), Some(End::Stop));
        assert_eq!(end_command("Ehi Orpheus, basta"), Some(End::Stop));
        assert_eq!(end_command("orpheus annulla"), Some(End::Cancel));
        assert_eq!(end_command("Orpheus, lascia stare."), Some(End::Cancel));
        assert_eq!(end_command("or feus cancella"), Some(End::Cancel));
        assert_eq!(end_command("Orpheus top."), Some(End::Stop));
        assert_eq!(end_command("Orpheustop"), Some(End::Stop));
        assert_eq!(end_command("Orpheus, ferma, grazie."), Some(End::Stop));
        assert_eq!(end_command("Orpheus stop per favore"), Some(End::Stop));
        assert_eq!(end_command("Ok orpheus annulla"), Some(End::Cancel));
        assert_eq!(end_command("Orpheus, cancella."), Some(End::Cancel));
        // "annulla" written in two words.
        assert_eq!(end_command("orpheus a nulla."), Some(End::Cancel));
        // "Orpheus, invia": while dictating, a stop.
        assert_eq!(end_command("Orpheus, invia."), Some(End::Send));
        assert_eq!(end_command("Orpheus invio"), Some(End::Send));
        assert_eq!(end_command("Orpheus, enter!"), Some(End::Send));
        assert_eq!(end_command("Orpheus, send it"), Some(End::Send));
        assert_eq!(end_command("Orpheus send"), Some(End::Send));
        assert_eq!(
            end_command("Ehi Orpheus, mandalo per favore"),
            Some(End::Send)
        );
        assert_eq!(end_command("Orpheusinvia"), Some(End::Send));
        assert_eq!(end_command("Orpheus in via."), Some(End::Send));
        assert_eq!(end_at_tail("ok tutto qui, Orpheus invia"), Some(End::Send));
        assert_eq!(end_command("Invia la mail a Marco"), None);
        assert_eq!(end_command("Manda il file, Orpheus, a Marco"), None);
        // The command ending a short stretch.
        assert_eq!(end_at_tail("no vabbè orpheus a nulla."), Some(End::Cancel));
        assert_eq!(end_at_tail("ok ci sono, Orpheus stop"), Some(End::Stop));
        assert_eq!(end_at_tail("Ho comprato un disco di orpheus"), None);
        assert_eq!(end_at_tail("Cancella la riunione"), None);
        // Without the name, or in a sentence: text.
        assert_eq!(end_command("Stop."), None);
        assert_eq!(end_command("Annulla la riunione di domani"), None);
        assert_eq!(end_command("Cancella la riunione di domani"), None);
        assert_eq!(
            end_command("Ho detto al capo di annullare la riunione"),
            None
        );
    }

    #[test]
    fn hears_the_command_after_a_short_pause() {
        let words =
            |n: usize| -> Vec<f32> { (0..n).map(|i| (i as f32 * 0.07).sin() * 0.2).collect() };
        let hush = |n: usize| vec![0.0005f32; n];
        // 3 s of dictation, 400 ms pause, 1 s "Orpheus stop", quiet tail.
        let mut a = words(48_000);
        a.extend(hush(6_400));
        a.extend(words(16_000));
        a.extend(hush(4_000));
        let (from, burst) = last_burst(&a).expect("the command at the end");
        assert!(burst.len() > 15_000 && burst.len() < 20_000);
        // It starts in the pause, close before the command (where the
        // recording is cut): not in the words before it.
        assert!(from > 48_000 && from <= 48_000 + 6_400);
        // No pause before the end: nothing to check.
        let mut b = words(64_000);
        b.extend(hush(4_000));
        assert!(last_burst(&b).is_none());
    }

    #[test]
    fn everyday_words_are_not_the_name() {
        for word in [
            "orphans", "orfani", "orfano", "orphan", "office", "morfeo", "forse", "orefice", "ora",
            "popsicle",
        ] {
            assert!(!sounds_like_name(word), "{word}");
        }
        for word in [
            "orpheus", "orfeus", "orfeos", "orfius", "orphius", "orfos", "orfeo", "morpheus",
            "orpheas",
        ] {
            assert!(sounds_like_name(word), "{word}");
        }
        assert_eq!(after_wake("Orfani di guerra"), None);
        assert_eq!(after_wake("E ora forse basta."), None);
        assert_eq!(end_command("Ora, fine."), None);
        // The old name isn't called any more.
        assert_eq!(after_wake("Ehi Popsicle, bullet"), None);
        assert_eq!(end_command("Popsicle, stop."), None);
    }

    #[test]
    fn what_was_heard_goes_only_before_its_own_recording() {
        // Kept as a 3 s recording began: a 3 s recording gets it.
        *PREROLL.lock().unwrap() = Some((vec![0.1; 800], Instant::now() - Duration::from_secs(3)));
        assert_eq!(take_preroll(3.2).map(|a| a.len()), Some(800));
        // Taken: nothing left for the next one.
        assert_eq!(take_preroll(3.2), None);
        // Paused halfway: 10 s went by, 6 s recorded; it's still its own.
        *PREROLL.lock().unwrap() = Some((vec![0.1; 800], Instant::now() - Duration::from_secs(10)));
        assert_eq!(take_preroll(6.0).map(|a| a.len()), Some(800));
        // Kept for a dictation cancelled 30 s ago: the next recording
        // forgets it as it starts.
        *PREROLL.lock().unwrap() = Some((vec![0.1; 800], Instant::now() - Duration::from_secs(30)));
        forget_preroll();
        assert_eq!(take_preroll(2.0), None);
        // Never for a recording longer than the time since it was kept.
        *PREROLL.lock().unwrap() = Some((vec![0.1; 800], Instant::now() - Duration::from_secs(2)));
        assert_eq!(take_preroll(9.0), None);
    }

    #[test]
    fn the_recording_is_cut_where_the_command_began() {
        let ended = Instant::now();
        let said = ended - Duration::from_millis(2_080);
        // 5 s recorded, the command 2 s before the end (plus the margin).
        let cut = cut_at_command(vec![0.0; 80_000], ended, said);
        assert_eq!(cut.len(), 80_000 - 32_000);
        // Too little would be left: nothing is cut.
        let short = cut_at_command(vec![0.0; 34_000], ended, said);
        assert_eq!(short.len(), 34_000);
    }

    #[test]
    fn invia_after_the_name() {
        for said in [
            "Orpheus invia.",
            "Ehi Orpheus, in via!",
            "Orpheus invio",
            "Hey Orpheus, send it.",
            "Orpheus, manda per favore",
            "Orpheus Sand.",
            "Orfeos l'invio.",
            "Orpheus, l'invio",
        ] {
            let rest = after_wake(said).expect(said);
            assert!(is_send(&rest), "{said}");
        }
        for said in [
            "Orpheus ciao.",
            "Ehi Orpheus, invia la mail a Marco",
            "Orpheus in vacanza",
            "Orpheus.",
        ] {
            let rest = after_wake(said).unwrap_or_default();
            assert!(!is_send(&rest), "{said}");
        }
    }

    #[test]
    fn invia_with_an_article() {
        assert_eq!(end_command("Orfeos l'invio."), Some(End::Send));
        assert_eq!(end_command("Orfeos l'invio"), Some(End::Send));
    }

    #[test]
    fn a_stop_with_nothing_to_stop() {
        for said in [
            "E orpheus stop",
            "Orpheus Stop",
            "Ehi Orpheus, basta.",
            "Orpheus, cancella",
            "Orpheus a nulla",
        ] {
            let rest = after_wake(said).expect(said);
            assert!(is_end_only(&rest), "{said}");
        }
        for said in [
            "Ehi Orpheus, stop alla riunione di domani",
            "Orpheus, cancella la mail",
            "Orpheus invia",
            "Orpheus.",
        ] {
            let rest = after_wake(said).unwrap_or_default();
            assert!(!is_end_only(&rest), "{said}");
        }
    }

    #[test]
    fn the_command_comes_off_the_text() {
        assert_eq!(
            strip_end_command("Comprare il pane e il latte. Orpheus, stop."),
            "Comprare il pane e il latte."
        );
        assert_eq!(
            strip_end_command("bullet uno due tre orpheus stop."),
            "bullet uno due tre"
        );
        assert_eq!(
            strip_end_command("Ci vediamo domani, ehi Orpheus basta"),
            "Ci vediamo domani"
        );
        assert_eq!(
            strip_end_command("Domani niente stop."),
            "Domani niente stop."
        );
        assert_eq!(
            strip_end_command("Ci sono tra cinque minuti. Orpheus, invia."),
            "Ci sono tra cinque minuti."
        );
    }

    #[test]
    fn finds_the_wake_words() {
        assert_eq!(after_wake("Ehi Orpheus.").as_deref(), Some(""));
        assert_eq!(
            after_wake("Hey, Orpheus! Bullet, uno").as_deref(),
            Some("Bullet, uno")
        );
        assert_eq!(after_wake("E Orfeos scrivi").as_deref(), Some("scrivi"));
        assert_eq!(
            after_wake("Orpheus, nota: latte").as_deref(),
            Some("nota: latte")
        );
        assert_eq!(
            after_wake("Ehi, or feus! Bullet").as_deref(),
            Some("Bullet")
        );
        assert_eq!(after_wake("Hey Orfeo.").as_deref(), Some(""));
        assert_eq!(after_wake("Eiorpheus scrivi").as_deref(), Some("scrivi"));
        assert_eq!(after_wake("Ei, Orfeus.").as_deref(), Some(""));
        assert_eq!(after_wake("Hey, Morpheus").as_deref(), Some(""));
        assert_eq!(after_wake("A orfos, nota").as_deref(), Some("nota"));
        assert_eq!(after_wake("Ehi orfani"), None);
        assert_eq!(after_wake("Ehi Paolo, come stai?"), None);
        assert_eq!(after_wake("Orphans need a home"), None);
        assert_eq!(after_wake("Ho comprato un disco di orpheus ieri"), None);
        assert_eq!(after_wake("Ehi Marco, come va?"), None);
    }
}
