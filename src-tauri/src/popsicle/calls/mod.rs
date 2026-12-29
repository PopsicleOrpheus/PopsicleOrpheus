//! Calls and video calls, transcribed on the Mac.
//!
//! - Recording: two tracks, the call app's sound ("the others", a Core Audio
//!   tap on its processes) and the microphone ("you"), each converted to
//!   16 kHz mono, saved as a WAV and cut into what was said (`segment`).
//! - Each stretch of speech is transcribed while the call goes on; at the
//!   end what's left is, then both sides are put in order (`transcript`),
//!   the echo of the others in the microphone dropped, a summary and the
//!   to-dos asked of the local model (`notes::summarize_call`).
//! - The result opens in the notepad as a new note: the summary, what was
//!   discussed and the to-dos, with the timed transcript kept apart (the
//!   notepad's Transcript key). The `.md` next to the two WAVs in
//!   `~/Documents/PopsicleOrpheus/Calls` (`Chiamate` in Italian) has it all.
//! - Noticing calls (`detect`): when a call app uses the microphone, the bar
//!   asks "transcribe it?" (or starts, or does nothing: per app, Settings →
//!   Calls); when the call ends, the recording does too.

pub mod capture;
pub mod convert;
pub mod detect;
pub mod language;
pub mod segment;
pub mod transcript;

use std::path::{Path, PathBuf};
use std::sync::atomic::{AtomicUsize, Ordering};
use std::sync::mpsc::{self, Receiver, Sender};
use std::sync::{Arc, Mutex, OnceLock};
use std::thread::JoinHandle;
use std::time::{Duration, Instant};

use chrono::Local;
use log::{info, warn};
use serde::{Deserialize, Serialize};
use specta::Type;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;

use crate::audio_toolkit::vad::{EarshotVad, VoiceActivityDetector};
use crate::managers::transcription::TranscriptionManager;
use crate::settings::get_settings;

use capture::{MicCapture, OthersCapture};
use segment::{Segment, Segmenter};
use transcript::{Speaker, Utterance};

use super::BAR_LABEL;

/// `CallView`, to the bar.
const CALL_EVENT: &str = "popsicle-call";
const DETECT_KEY: &str = "callsDetect";
const APPS_KEY: &str = "callApps";
/// The calls' folder in `~/Documents/PopsicleOrpheus`, in Italian and in English.
const CALLS_FOLDER: (&str, &str) = ("Chiamate", "Calls");
const CHECK_EVERY: Duration = Duration::from_secs(2);
/// "Transcribed" stays this long above the bar.
const DONE_SHOWS: Duration = Duration::from_secs(8);
/// How sure Earshot must be that a frame is a voice.
const VOICE_THRESHOLD: f32 = 0.5;

/// What the bar shows about calls.
#[derive(Clone, Debug, PartialEq, Serialize, Type)]
#[serde(tag = "kind", rename_all = "camelCase")]
pub enum CallView {
    Idle,
    /// A call app is on the microphone: transcribe it?
    Ask {
        app: String,
    },
    Recording {
        app: Option<String>,
        #[serde(rename = "startedMs")]
        started_ms: f64,
    },
    /// Transcribing what's left, then the summary.
    Processing {
        percent: u8,
    },
    /// In the notepad now.
    Done,
    /// "permission": the call app can't be heard; "silent": it was heard
    /// as silence the whole time (most likely the permission too);
    /// "error": something else (in the log).
    Failed {
        reason: String,
    },
}

/// Per call app: ask, record by itself, or never.
#[derive(Clone, Copy, Debug, PartialEq, Eq, Serialize, Deserialize, Type)]
#[serde(rename_all = "lowercase")]
pub enum Choice {
    Ask,
    Always,
    Never,
}

#[derive(Clone, Debug, Serialize, Type)]
pub struct CallAppChoice {
    pub name: String,
    pub choice: Choice,
}

#[derive(Clone, Debug, Serialize, Type)]
pub struct CallSettings {
    /// Notice calls at all.
    pub detect: bool,
    pub apps: Vec<CallAppChoice>,
    /// Where the transcripts and recordings go.
    pub folder: String,
}

/// Tries for a piece of the call whose transcription a cancelled
/// dictation took with it.
const CANCELLED_TRIES: u32 = 3;

fn was_cancelled(e: &anyhow::Error) -> bool {
    matches!(
        e.downcast_ref::<crate::engine_supervisor::EngineError>(),
        Some(crate::engine_supervisor::EngineError::Cancelled)
    )
}

/// How often a call's WAVs get their header brought up to date.
const WAV_FLUSH_EVERY: Duration = Duration::from_secs(5);

/// A stretch of speech to transcribe, and whose.
struct Job {
    speaker: Speaker,
    segment: Segment,
}

/// What a track's thread reports when it's done.
struct TrackEnd {
    /// Loudest sample: zero means nothing was heard at all.
    peak: f32,
}

struct Session {
    app: Option<&'static str>,
    clock: Instant,
    others: Option<OthersCapture>,
    mic: Option<MicCapture>,
    tracks: Vec<(Speaker, JoinHandle<TrackEnd>)>,
    transcriber: JoinHandle<Heard>,
    /// Pieces handed to the transcriber, and those it has done.
    sent: Arc<AtomicUsize>,
    done: Arc<AtomicUsize>,
    /// The files' path, without " - Tu.wav", ".md".
    base: PathBuf,
}

#[derive(Default)]
struct State {
    view: Option<CallView>,
    session: Option<Session>,
    /// The call app on the microphone now (from detection).
    current: Option<&'static str>,
    /// Said "no" for this call: not asked again until it ends.
    declined: Option<&'static str>,
}

static STATE: Mutex<Option<State>> = Mutex::new(None);
static APP: OnceLock<AppHandle> = OnceLock::new();

fn with_state<R>(f: impl FnOnce(&mut State) -> R) -> R {
    let mut guard = STATE.lock().unwrap_or_else(|e| e.into_inner());
    f(guard.get_or_insert_with(State::default))
}

/// A call is being recorded (the "Ehi Orpheus" listener steps aside).
pub fn is_recording() -> bool {
    with_state(|s| s.session.is_some())
}

fn view() -> CallView {
    with_state(|s| s.view.clone().unwrap_or(CallView::Idle))
}

fn set_view(app: &AppHandle, view: CallView) {
    with_state(|s| s.view = Some(view.clone()));
    if let Err(e) = app.emit_to(BAR_LABEL, CALL_EVENT, &view) {
        warn!("Popsicle call: failed to tell the bar: {e}");
    }
    // The call is a banner in the capsule at the top of the screen (the
    // question, the recording with its clock, the result).
    let _ = app.emit_to("recording_overlay", CALL_EVENT, &view);
    if matches!(view, CallView::Idle) {
        crate::overlay::hide_banner(app, "call");
    } else {
        crate::overlay::show_banner(app, "call");
    }
}

// ---------- settings ----------

fn detect_enabled(app: &AppHandle) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(DETECT_KEY))
        .and_then(|v| v.as_bool())
        .unwrap_or(true)
}

fn choice_for(app: &AppHandle, name: &str) -> Choice {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(APPS_KEY))
        .and_then(|v| v.get(name).cloned())
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or(Choice::Ask)
}

fn save(app: &AppHandle, key: &str, value: serde_json::Value) {
    match app.store(super::STORE_FILE) {
        Ok(store) => {
            store.set(key, value);
            if let Err(e) = store.save() {
                warn!("Popsicle call: failed to save {key}: {e}");
            }
        }
        Err(e) => warn!("Popsicle call: can't open the store: {e}"),
    }
}

fn set_choice(app: &AppHandle, name: &str, choice: Choice) {
    let mut apps = app
        .store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get(APPS_KEY))
        .and_then(|v| v.as_object().cloned())
        .unwrap_or_default();
    apps.insert(name.to_string(), serde_json::json!(choice));
    save(app, APPS_KEY, serde_json::Value::Object(apps));
}

fn calls_dir(app: &AppHandle) -> Result<PathBuf, String> {
    super::archive::documents_folder(app, CALLS_FOLDER)
}

fn labels(app: &AppHandle) -> transcript::Labels {
    transcript::labels_for(&get_settings(app).app_language)
}

/// The note's words in the call's language when Popsicle has them, else in
/// the app's.
fn note_labels(app: &AppHandle, language: Option<&str>) -> transcript::Labels {
    match language {
        Some(code) if code.starts_with("it") || code.starts_with("en") => {
            transcript::labels_for(code)
        }
        _ => labels(app),
    }
}

/// The user's first name, as macOS has it ("Giacomo" of "Giacomo Rossi").
fn user_first_name() -> Option<String> {
    #[cfg(target_os = "macos")]
    {
        let full = objc2_foundation::NSFullUserName().to_string();
        full.split_whitespace()
            .next()
            .filter(|n| n.chars().any(char::is_alphabetic))
            .map(str::to_string)
    }
    #[cfg(not(target_os = "macos"))]
    {
        None
    }
}

fn title(app: &AppHandle, name: Option<&str>) -> String {
    let labels = labels(app);
    match name {
        Some(name) => format!("{} {name}", labels.call_with),
        None => labels.call.to_string(),
    }
}

// ---------- recording ----------

/// Converts a side's samples, writes them to its WAV, cuts them into what
/// was said and hands each piece to the transcriber.
fn track_thread(
    speaker: Speaker,
    samples: Receiver<Vec<f32>>,
    rate: f64,
    wav: PathBuf,
    jobs: Sender<Job>,
    sent: Arc<AtomicUsize>,
) -> Result<JoinHandle<TrackEnd>, String> {
    std::thread::Builder::new()
        .name(format!("popsicle-call-{speaker:?}").to_lowercase())
        .spawn(move || {
            let spec = hound::WavSpec {
                channels: 1,
                sample_rate: convert::RATE,
                bits_per_sample: 16,
                sample_format: hound::SampleFormat::Int,
            };
            let mut writer = match hound::WavWriter::create(&wav, spec) {
                Ok(w) => Some(w),
                Err(e) => {
                    warn!("Popsicle call: can't write {}: {e}", wav.display());
                    None
                }
            };
            let mut vad = EarshotVad::new(VOICE_THRESHOLD).ok();
            let frame = vad.as_ref().map(|v| v.frame_samples()).unwrap_or(256);
            let mut segmenter = Segmenter::new(frame, move |f: &[f32]| {
                vad.as_mut().is_some_and(|v| v.is_voice(f).unwrap_or(false))
            });
            let mut out = Vec::new();
            let mut peak = 0.0f32;
            // The WAV's header says how long it is only when updated: every
            // few seconds, so a Popsicle that quits or crashes mid-call
            // leaves files that open, with the call up to there.
            let mut flushed = Instant::now();
            let send = |segment: Segment| {
                sent.fetch_add(1, Ordering::SeqCst);
                let _ = jobs.send(Job { speaker, segment });
            };
            // Converts, writes and cuts what arrives at `rate`.
            let mut take = |chunk: &[f32], to_speech: &mut convert::ToSpeech| {
                out.clear();
                to_speech.push(chunk, 1, &mut out);
                if let Some(writer) = writer.as_mut() {
                    for s in &out {
                        let _ = writer.write_sample((s.clamp(-1.0, 1.0) * i16::MAX as f32) as i16);
                    }
                    if flushed.elapsed() >= WAV_FLUSH_EVERY {
                        flushed = Instant::now();
                        if let Err(e) = writer.flush() {
                            warn!("Popsicle call: can't update {}: {e}", wav.display());
                        }
                    }
                }
                peak = out.iter().fold(peak, |m, s| m.max(s.abs()));
                for segment in segmenter.push(&out) {
                    send(segment);
                }
            };
            // The rate the device said may not be the one it runs at (AirPods
            // switch to 24 kHz when a call starts): measure it, hold the
            // first second until it's known, follow it when it changes.
            let mut watch = convert::RateWatch::new(rate);
            let mut to_speech: Option<convert::ToSpeech> = None;
            let mut held: Vec<f32> = Vec::new();
            let clock = Instant::now();
            for chunk in samples {
                if let Some(measured) = watch.arrived(chunk.len(), clock.elapsed().as_secs_f64()) {
                    if (measured - rate).abs() > 1.0 || to_speech.is_some() {
                        info!("Popsicle call: {speaker:?} audio really at {measured} Hz (said {rate})");
                    }
                    to_speech = Some(convert::ToSpeech::new(measured));
                }
                match to_speech.as_mut() {
                    None => held.extend_from_slice(&chunk),
                    Some(conv) => {
                        if !held.is_empty() {
                            take(&std::mem::take(&mut held), conv);
                        }
                        take(&chunk, conv);
                    }
                }
            }
            if !held.is_empty() {
                let mut conv = convert::ToSpeech::new(watch.rate());
                take(&std::mem::take(&mut held), &mut conv);
            }
            drop(take);
            if let Some(segment) = segmenter.finish() {
                send(segment);
            }
            if let Some(writer) = writer {
                if let Err(e) = writer.finalize() {
                    warn!("Popsicle call: can't finish {}: {e}", wav.display());
                }
            }
            TrackEnd { peak }
        })
        .map_err(|e| format!("can't start the {speaker:?} track: {e}"))
}

/// Transcribes the pieces one at a time, as they come.
/// The `.md` is written as the call goes, with what was said so far: if
/// Popsicle quits before the end, the transcript up to there stays (the
/// finished note takes its place when the call ends).
struct SoFar {
    md: PathBuf,
    title: String,
    clock: Instant,
}

/// What the transcriber heard: every piece in the order it came, and the
/// language most of the call was in.
#[derive(Default)]
struct Heard {
    said: Vec<Utterance>,
    language: Option<String>,
}

/// One piece through the speech model, in `language` when the call has
/// one. Esc on a dictation cancels every transcription running or waiting,
/// a piece of the call included: that piece goes again (the user cancelled
/// their dictation, not the call).
fn transcribe_piece(
    tm: &TranscriptionManager,
    samples: &[f32],
    language: Option<&str>,
) -> anyhow::Result<crate::managers::transcription::Transcription> {
    tm.initiate_model_load(false);
    let mut tries = 0;
    loop {
        tries += 1;
        match tm.transcribe_in(samples.to_vec(), language) {
            Err(e) if tries < CANCELLED_TRIES && was_cancelled(&e) => {
                info!("Popsicle call: a piece was cancelled with a dictation, again");
            }
            other => break other,
        }
    }
}

/// The pieces done before the call's language was known, kept to go again
/// in it: where they are in `said`, their audio and the language they ran in.
struct Pending {
    index: usize,
    samples: Vec<f32>,
    language: Option<String>,
}

/// The call's language is known: the pieces done in another one go again.
fn redo_pending(
    tm: &TranscriptionManager,
    said: &mut [Utterance],
    pending: &mut Vec<Pending>,
    language: &str,
) {
    let redo: Vec<Pending> = pending
        .drain(..)
        .filter(|p| p.language.as_deref() != Some(language))
        .collect();
    if redo.is_empty() {
        info!("Popsicle call: in {language}");
        return;
    }
    info!(
        "Popsicle call: in {language}, {} piece(s) again in it",
        redo.len()
    );
    for piece in redo {
        match transcribe_piece(tm, &piece.samples, Some(language)) {
            Ok(t) => said[piece.index].text = t.text,
            Err(e) => warn!("Popsicle call: a piece wasn't transcribed again: {e}"),
        }
    }
}

fn transcriber_thread(
    app: AppHandle,
    jobs: Receiver<Job>,
    sent: Arc<AtomicUsize>,
    done: Arc<AtomicUsize>,
    so_far: SoFar,
) -> Result<JoinHandle<Heard>, String> {
    std::thread::Builder::new()
        .name("popsicle-call-transcriber".into())
        .spawn(move || {
            let tm = Arc::clone(&app.state::<Arc<TranscriptionManager>>());
            let mut said: Vec<Utterance> = Vec::new();
            let mut call = language::CallLanguage::default();
            let mut pending: Vec<Pending> = Vec::new();
            let write_so_far = |said: &[Utterance]| {
                let labels = labels(&app);
                let turns = transcript::conversation(said.to_vec());
                let markdown = format!(
                    "{}\n\n_{}_\n",
                    transcript::note(
                        &so_far.title,
                        so_far.clock.elapsed().as_millis() as u64,
                        &turns,
                        None,
                        &labels,
                        true,
                    )
                    .trim_end(),
                    labels.so_far
                );
                if let Err(e) = std::fs::write(&so_far.md, markdown) {
                    warn!("Popsicle call: can't write {}: {e}", so_far.md.display());
                }
            };
            for job in jobs {
                let (start_ms, end_ms) = (job.segment.start_ms(), job.segment.end_ms());
                let seconds = job.segment.samples.len() as f64 / convert::RATE as f64;
                match transcribe_piece(&tm, &job.segment.samples, call.locked()) {
                    Ok(t) => {
                        let decision = t.language.clone();
                        let heard = !t.text.trim().is_empty();
                        // Empty ones are kept too: in the call's language
                        // they may say something.
                        said.push(Utterance {
                            speaker: job.speaker,
                            start_ms,
                            end_ms,
                            text: t.text,
                        });
                        if call.deciding() {
                            pending.push(Pending {
                                index: said.len() - 1,
                                samples: job.segment.samples,
                                language: decision.as_ref().and_then(|d| d.language.clone()),
                            });
                        }
                        let mut changed = heard;
                        if let Some(locked) = call.vote(decision.as_ref(), seconds) {
                            redo_pending(&tm, &mut said, &mut pending, &locked);
                            changed = true;
                        } else if !call.deciding() {
                            // Mixed: each piece keeps its own language.
                            pending.clear();
                        }
                        if changed {
                            write_so_far(&said);
                        }
                    }
                    Err(e) => warn!("Popsicle call: a piece wasn't transcribed: {e}"),
                }
                let done = done.fetch_add(1, Ordering::SeqCst) + 1;
                if let CallView::Processing { percent: was } = view() {
                    let total = sent.load(Ordering::SeqCst).max(done);
                    let percent = transcribing_percent(done, total).max(was);
                    if percent != was {
                        set_view(&app, CallView::Processing { percent });
                    }
                }
            }
            if let Some(locked) = call.finish() {
                redo_pending(&tm, &mut said, &mut pending, &locked);
            }
            Heard {
                language: call.main().map(str::to_string),
                said,
            }
        })
        .map_err(|e| format!("can't start the transcriber: {e}"))
}

/// The progress shown while a call is finished: the pieces still to
/// transcribe take it to `TRANSCRIBED`, the summary the rest of the way.
const TRANSCRIBED: u8 = 60;

fn transcribing_percent(done: usize, total: usize) -> u8 {
    (done.min(total) * TRANSCRIBED as usize / total.max(1)) as u8
}

/// "2026-11-12 15.30 Zoom": the files' common name.
fn base_name(
    started: &chrono::DateTime<Local>,
    name: Option<&str>,
    labels: &transcript::Labels,
) -> String {
    let who = name.unwrap_or(labels.call);
    format!("{} {who}", started.format("%Y-%m-%d %H.%M"))
}

/// `base` in `dir`, or "… 2", "… 3" when a call in the same minute already
/// has its files there (a call that dropped and came back): never written
/// over.
fn free_base(dir: &Path, base: &str, labels: &transcript::Labels) -> PathBuf {
    let taken = |candidate: &str| {
        [
            format!("{candidate}.md"),
            format!("{candidate} - {}.wav", labels.me),
            format!("{candidate} - {}.wav", labels.others),
        ]
        .iter()
        .any(|file| dir.join(file).exists())
    };
    let mut candidate = base.to_string();
    let mut n = 2;
    while taken(&candidate) {
        candidate = format!("{base} {n}");
        n += 1;
    }
    dir.join(candidate)
}

/// Starts recording a call with `name` (or, without one, everything the Mac
/// plays but Popsicle) and the microphone.
pub fn start(app: &AppHandle, name: Option<&'static str>) -> Result<(), String> {
    if with_state(|s| s.session.is_some()) {
        return Ok(());
    }
    let own = std::process::id() as i32;
    let processes = capture::audio_processes();
    let targets = name
        .map(|n| detect::processes_of(&processes, n, own))
        .unwrap_or_default();

    let dir = calls_dir(app)?;
    std::fs::create_dir_all(&dir).map_err(|e| format!("can't make {}: {e}", dir.display()))?;
    let started = Local::now();
    let labels = labels(app);
    let base = free_base(&dir, &base_name(&started, name, &labels), &labels);
    let wav = |side: &str| PathBuf::from(format!("{} - {side}.wav", base.display()));

    let sent = Arc::new(AtomicUsize::new(0));
    let done = Arc::new(AtomicUsize::new(0));
    let (jobs_tx, jobs_rx) = mpsc::channel::<Job>();
    let transcriber = transcriber_thread(
        app.clone(),
        jobs_rx,
        sent.clone(),
        done.clone(),
        SoFar {
            md: PathBuf::from(format!("{}.md", base.display())),
            title: title(app, name),
            clock: Instant::now(),
        },
    )
    .inspect_err(|e| warn!("Popsicle call: {e}"))?;

    // The others first: without them there's no call to record.
    let (others_tx, others_rx) = mpsc::sync_channel::<Vec<f32>>(1024);
    let others = OthersCapture::start(
        &targets,
        Box::new(move |s: &[f32]| {
            let _ = others_tx.try_send(s.to_vec());
        }),
    )
    .map_err(|e| {
        warn!("Popsicle call: {e}");
        "permission".to_string()
    })?;
    let others_track = match track_thread(
        Speaker::Others,
        others_rx,
        others.rate,
        wav(labels.others),
        jobs_tx.clone(),
        sent.clone(),
    ) {
        Ok(track) => track,
        Err(e) => {
            // No call without the others: nothing recorded, the
            // transcriber ends with its channel.
            warn!("Popsicle call: {e}");
            others.stop();
            return Err(e);
        }
    };
    let mut tracks = vec![(Speaker::Others, others_track)];

    let (mic_tx, mic_rx) = mpsc::sync_channel::<Vec<f32>>(1024);
    let microphone = get_settings(app).selected_microphone;
    let mic = match MicCapture::start(
        microphone.as_deref(),
        Box::new(move |s: &[f32]| {
            let _ = mic_tx.try_send(s.to_vec());
        }),
    ) {
        Ok(mic) => match track_thread(
            Speaker::Me,
            mic_rx,
            mic.rate,
            wav(labels.me),
            jobs_tx,
            sent.clone(),
        ) {
            Ok(track) => {
                tracks.push((Speaker::Me, track));
                Some(mic)
            }
            Err(e) => {
                // The others alone are still worth having.
                warn!("Popsicle call: no microphone track: {e}");
                mic.stop();
                None
            }
        },
        Err(e) => {
            // The others alone are still worth having.
            warn!("Popsicle call: no microphone: {e}");
            None
        }
    };

    info!(
        "Popsicle call: recording {} into {}",
        name.unwrap_or("all sound"),
        base.display()
    );
    with_state(|s| {
        s.session = Some(Session {
            app: name,
            clock: Instant::now(),
            others: Some(others),
            mic,
            tracks,
            transcriber,
            sent,
            done,
            base,
        })
    });
    set_view(
        app,
        CallView::Recording {
            app: name.map(str::to_string),
            started_ms: started.timestamp_millis() as f64,
        },
    );
    Ok(())
}

/// Stops the recording; the rest (transcribing, summary, note) goes on in
/// the background while the bar shows how far it got.
pub fn stop(app: &AppHandle) {
    let Some(mut session) = with_state(|s| s.session.take()) else {
        return;
    };
    // What's transcribed so far shows at once (it stayed at 0% through the
    // whole summary when nothing was left to transcribe), and the text
    // model starts loading while the last pieces are transcribed.
    let percent = transcribing_percent(
        session.done.load(Ordering::SeqCst),
        session.sent.load(Ordering::SeqCst),
    );
    set_view(app, CallView::Processing { percent });
    super::llm::warm(app);
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-call-finish".into())
        .spawn(move || {
            let duration_ms = session.clock.elapsed().as_millis() as u64;
            // Stopping the captures closes their channels: the tracks drain.
            if let Some(others) = session.others.take() {
                others.stop();
            }
            if let Some(mic) = session.mic.take() {
                mic.stop();
            }
            let mut heard_others = false;
            for (speaker, track) in session.tracks.drain(..) {
                let end = track.join().unwrap_or(TrackEnd { peak: 0.0 });
                if speaker == Speaker::Others {
                    heard_others = end.peak > 0.0;
                }
            }
            let heard = session.transcriber.join().unwrap_or_default();
            if matches!(view(), CallView::Processing { .. }) {
                set_view(
                    &app,
                    CallView::Processing {
                        percent: TRANSCRIBED,
                    },
                );
            }
            let progress = |done: f32| {
                if matches!(view(), CallView::Processing { .. }) {
                    let rest = f32::from(100 - TRANSCRIBED) * done.clamp(0.0, 1.0);
                    let percent = (TRANSCRIBED + rest as u8).min(99);
                    set_view(&app, CallView::Processing { percent });
                }
            };
            let note = finish_note(&app, session.app, duration_ms, heard, &progress);
            let md = PathBuf::from(format!("{}.md", session.base.display()));
            if let Err(e) = std::fs::write(&md, &note.markdown) {
                warn!("Popsicle call: can't write {}: {e}", md.display());
            }
            info!(
                "Popsicle call: done, {} min, {} heard from the app",
                duration_ms / 60_000,
                if heard_others { "something" } else { "nothing" }
            );
            super::notepad::open_call_note(&app, note.title, note.text, note.transcript);
            super::rewards::first_time(&app, "call");
            if heard_others {
                set_view(&app, CallView::Done);
                let app = app.clone();
                std::thread::spawn(move || {
                    std::thread::sleep(DONE_SHOWS);
                    if view() == CallView::Done {
                        set_view(&app, CallView::Idle);
                    }
                });
            } else {
                set_view(
                    &app,
                    CallView::Failed {
                        reason: "silent".into(),
                    },
                );
            }
        });
    if let Err(e) = spawned {
        warn!("Popsicle call: can't finish: {e}");
    }
}

/// Popsicle is quitting during a call: the recording stops and its WAVs
/// are finished, so they open whole (`handy --transcribe-call` can make the
/// note from them). What was transcribed so far is already in the `.md`;
/// the rest isn't waited for, nor the summary.
pub fn on_exit() {
    let Some(mut session) = with_state(|s| s.session.take()) else {
        return;
    };
    info!(
        "Popsicle call: the app quits mid-call, the recording stops at {}",
        session.base.display()
    );
    if let Some(others) = session.others.take() {
        others.stop();
    }
    if let Some(mic) = session.mic.take() {
        mic.stop();
    }
    // The tracks end once their channels close: their WAVs are finished.
    for (_, track) in session.tracks.drain(..) {
        let _ = track.join();
    }
}

/// A finished call, as the notepad and the `.md` get it.
struct CallNote {
    title: String,
    /// For the notepad: the summary, what was discussed, the to-dos. The
    /// whole transcript when no model answered (nothing else to show).
    text: String,
    /// The timed transcript, apart from `text` when it isn't in it.
    transcript: Option<String>,
    /// Everything, transcript included: the `.md` next to the WAVs.
    markdown: String,
}

/// The conversation in order, with the summary, what was discussed and the
/// to-dos when a model answers.
fn finish_note(
    app: &AppHandle,
    name: Option<&str>,
    duration_ms: u64,
    heard: Heard,
    progress: &(dyn Fn(f32) + Sync),
) -> CallNote {
    // In the call's language: an Italian call's note had English headings
    // and "You:"/"Others:" lines with an English Popsicle, and the model
    // mixed the two.
    let turns = transcript::conversation(heard.said);
    // The pieces only vote when Handy detects their language: with one picked
    // in Settings, or a model that decides itself, the words tell it.
    let language = heard.language.or_else(|| {
        let words = turns
            .iter()
            .map(|u| u.text.as_str())
            .collect::<Vec<_>>()
            .join("\n");
        super::notes::written_language(app, &words)
    });
    let labels = note_labels(app, language.as_deref());
    let summary = if turns.is_empty() {
        None
    } else {
        let lines = transcript::as_lines(&turns, &labels);
        let context = super::notes::CallContext {
            me: labels.me,
            others: labels.others,
            user: user_first_name(),
            language: language.clone(),
        };
        tauri::async_runtime::block_on(super::notes::summarize_call(
            app, &lines, &context, progress,
        ))
    };
    let title = match name {
        Some(name) => format!("{} {name}", labels.call_with),
        None => labels.call.to_string(),
    };
    let markdown = transcript::note(&title, duration_ms, &turns, summary.as_ref(), &labels, true);
    let short = summary.as_ref().filter(|s| s.says_something());
    let (text, transcript) = match short {
        Some(summary) => (
            transcript::note(&title, duration_ms, &turns, Some(summary), &labels, false),
            Some(transcript::timed_lines(&turns, &labels)),
        ),
        None => (markdown.clone(), None),
    };
    CallNote {
        title,
        text,
        transcript,
        markdown,
    }
}

// ---------- noticing calls ----------

fn on_call_started(app: &AppHandle, name: &'static str) {
    info!("Popsicle call: {name} is on the microphone");
    with_state(|s| s.current = Some(name));
    if with_state(|s| s.session.is_some() || s.declined == Some(name)) {
        return;
    }
    match choice_for(app, name) {
        Choice::Never => {}
        Choice::Always => {
            if let Err(reason) = start(app, Some(name)) {
                set_view(app, CallView::Failed { reason });
            }
        }
        Choice::Ask => {
            // The question must show: bring the bar back from its tab.
            if super::is_collapsed() {
                super::set_collapsed(app, false);
            }
            set_view(
                app,
                CallView::Ask {
                    app: name.to_string(),
                },
            );
        }
    }
}

fn on_call_ended(app: &AppHandle, name: &'static str) {
    info!("Popsicle call: {name} left the microphone");
    with_state(|s| {
        s.current = None;
        if s.declined == Some(name) {
            s.declined = None;
        }
    });
    if view()
        == (CallView::Ask {
            app: name.to_string(),
        })
    {
        set_view(app, CallView::Idle);
    }
    if with_state(|s| {
        s.session
            .as_ref()
            .is_some_and(|session| session.app == Some(name))
    }) {
        stop(app);
    }
}

/// A call app is using the microphone (seen at the last check, whether
/// calls are asked about or not): "Ehi Orpheus" steps aside (wake.rs).
static CALL_ON_MIC: std::sync::atomic::AtomicBool = std::sync::atomic::AtomicBool::new(false);

/// A call app uses the microphone now (Zoom, Teams, Meet in the browser…),
/// recorded by Popsicle or not.
pub fn call_on_microphone() -> bool {
    CALL_ON_MIC.load(std::sync::atomic::Ordering::Relaxed)
}

/// At startup: watch for calls (a check every two seconds).
pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-calls".into())
        .spawn(move || {
            let own = std::process::id() as i32;
            let mut detector = detect::Detector::default();
            loop {
                std::thread::sleep(CHECK_EVERY);
                let on_mic = detect::app_on_microphone(&capture::audio_processes(), own);
                CALL_ON_MIC.store(on_mic.is_some(), std::sync::atomic::Ordering::Relaxed);
                let on_mic = if detect_enabled(&app) { on_mic } else { None };
                match detector.step(on_mic) {
                    Some(detect::Change::Started(name)) => on_call_started(&app, name),
                    Some(detect::Change::Ended(name)) => on_call_ended(&app, name),
                    None => {}
                }
            }
        });
    if let Err(e) = spawned {
        warn!("Popsicle call: can't watch for calls: {e}");
    }
}

// ---------- commands ----------

#[tauri::command]
#[specta::specta]
pub fn popsicle_call_state() -> CallView {
    view()
}

/// Starts recording (the call on the microphone, or everything the Mac
/// plays), or stops. The bar's Call key, and `--toggle-call`.
pub fn toggle(app: &AppHandle) {
    if with_state(|s| s.session.is_some()) {
        stop(app);
        return;
    }
    if matches!(view(), CallView::Processing { .. }) {
        return;
    }
    let current = with_state(|s| s.current);
    if let Err(reason) = start(app, current) {
        set_view(app, CallView::Failed { reason });
    }
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_call_toggle(app: AppHandle) {
    toggle(&app);
}

/// The answer to "transcribe it?": "yes", "always" (for this app) or "no".
#[tauri::command]
#[specta::specta]
pub fn popsicle_call_answer(app: AppHandle, answer: String) {
    let CallView::Ask { app: name } = view() else {
        return;
    };
    let Some(name) = detect::app_names().into_iter().find(|n| *n == name) else {
        return;
    };
    match answer.as_str() {
        "always" | "yes" => {
            if answer == "always" {
                set_choice(&app, name, Choice::Always);
            }
            if let Err(reason) = start(&app, Some(name)) {
                set_view(&app, CallView::Failed { reason });
            }
        }
        _ => {
            with_state(|s| s.declined = Some(name));
            set_view(&app, CallView::Idle);
        }
    }
}

/// Closes "done" or a failure.
#[tauri::command]
#[specta::specta]
pub fn popsicle_call_dismiss(app: AppHandle) {
    if matches!(view(), CallView::Done | CallView::Failed { .. }) {
        set_view(&app, CallView::Idle);
    }
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_call_settings(app: AppHandle) -> CallSettings {
    CallSettings {
        detect: detect_enabled(&app),
        apps: detect::app_names()
            .into_iter()
            .map(|name| CallAppChoice {
                name: name.to_string(),
                choice: choice_for(&app, name),
            })
            .collect(),
        folder: calls_dir(&app)
            .map(|d| d.display().to_string())
            .unwrap_or_default(),
    }
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_set_call_detect(app: AppHandle, enabled: bool) {
    save(&app, DETECT_KEY, serde_json::json!(enabled));
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_set_call_app(app: AppHandle, name: String, choice: Choice) {
    if let Some(name) = detect::app_names().into_iter().find(|n| *n == name) {
        set_choice(&app, name, choice);
    }
}

/// System Settings, where "system audio recording" is allowed.
#[tauri::command]
#[specta::specta]
pub fn popsicle_call_open_permission() {
    let _ = std::process::Command::new("open")
        .arg("x-apple.systempreferences:com.apple.preference.security?Privacy_ScreenCapture")
        .spawn();
}

/// The folder with the calls, in Finder.
#[tauri::command]
#[specta::specta]
pub fn popsicle_call_open_folder(app: AppHandle) {
    if let Ok(dir) = calls_dir(&app) {
        let _ = std::fs::create_dir_all(&dir);
        let _ = std::process::Command::new("open").arg(dir).spawn();
    }
}

// ---------- from the command line, for testing ----------

/// A call from two WAVs (16 kHz mono: you, the others), as the app would
/// make it: cut, transcribed, put in order, summarized. `--transcribe-call`.
pub fn transcribe_files(app: &AppHandle, mine: &Path, theirs: &Path) -> Result<String, String> {
    let read = |path: &Path| {
        crate::audio_toolkit::read_wav_samples(path)
            .map_err(|e| format!("can't read {}: {e}", path.display()))
    };
    let tracks = [(Speaker::Me, read(mine)?), (Speaker::Others, read(theirs)?)];
    let duration_ms = tracks
        .iter()
        .map(|(_, s)| s.len() as u64 * 1000 / convert::RATE as u64)
        .max()
        .unwrap_or(0);
    let tm = Arc::clone(&app.state::<Arc<TranscriptionManager>>());
    let mut said = Vec::new();
    let mut call = language::CallLanguage::default();
    let mut pending: Vec<Pending> = Vec::new();
    for (speaker, samples) in tracks {
        let mut vad = EarshotVad::new(VOICE_THRESHOLD).map_err(|e| e.to_string())?;
        let frame = vad.frame_samples();
        let mut segmenter =
            Segmenter::new(frame, move |f: &[f32]| vad.is_voice(f).unwrap_or(false));
        let mut segments = segmenter.push(&samples);
        segments.extend(segmenter.finish());
        for segment in segments {
            let (start_ms, end_ms) = (segment.start_ms(), segment.end_ms());
            let seconds = segment.samples.len() as f64 / convert::RATE as f64;
            let t = transcribe_piece(&tm, &segment.samples, call.locked())
                .map_err(|e| e.to_string())?;
            eprintln!("{speaker:?} {start_ms}–{end_ms} ms: {}", t.text);
            said.push(Utterance {
                speaker,
                start_ms,
                end_ms,
                text: t.text,
            });
            if call.deciding() {
                pending.push(Pending {
                    index: said.len() - 1,
                    samples: segment.samples,
                    language: t.language.as_ref().and_then(|d| d.language.clone()),
                });
            }
            if let Some(locked) = call.vote(t.language.as_ref(), seconds) {
                redo_pending(&tm, &mut said, &mut pending, &locked);
            }
        }
    }
    if let Some(locked) = call.finish() {
        redo_pending(&tm, &mut said, &mut pending, &locked);
    }
    let heard = Heard {
        language: call.main().map(str::to_string),
        said,
    };
    let note = finish_note(app, Some("Test"), duration_ms, heard, &|_| {});
    super::llm::shutdown();
    Ok(note.markdown)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn a_call_in_the_same_minute_never_writes_over_another() {
        let dir = std::env::temp_dir().join(format!("popsicle-calls-{}", std::process::id()));
        let _ = std::fs::remove_dir_all(&dir);
        std::fs::create_dir_all(&dir).unwrap();
        let labels = transcript::ITALIAN;
        let base = "2026-12-01 15.30 Zoom";
        assert_eq!(free_base(&dir, base, &labels), dir.join(base));
        std::fs::write(dir.join(format!("{base} - {}.wav", labels.others)), b"").unwrap();
        assert_eq!(
            free_base(&dir, base, &labels),
            dir.join(format!("{base} 2"))
        );
        std::fs::write(dir.join(format!("{base} 2.md")), b"").unwrap();
        assert_eq!(
            free_base(&dir, base, &labels),
            dir.join(format!("{base} 3"))
        );
        let _ = std::fs::remove_dir_all(&dir);
    }
}
