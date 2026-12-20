//! Popsicle's own local language model, for Bullet / Map / Clean / Summary.
//!
//! llama.cpp's `llama-server` ships inside the app (a Tauri sidecar built by
//! `scripts/build-llama-server.sh`). The person turns it on and picks one of
//! a few ready models in Settings → Local model; Popsicle downloads it, then
//! starts the server the first time a note needs it and stops it after a
//! while unused, so the memory comes back. Everything stays on the Mac.

use std::path::PathBuf;
use std::process::{Child, Command, Stdio};
use std::sync::atomic::{AtomicBool, Ordering};
use std::sync::Mutex;
use std::time::{Duration, Instant};

use futures_util::StreamExt;
use log::{info, warn};
use serde::{Deserialize, Serialize};
use serde_json::json;
use specta::Type;
use tauri::{AppHandle, Emitter, Manager};
use tauri_plugin_store::StoreExt;
use tokio::io::AsyncWriteExt;

const STORE_FILE: &str = "popsicle.json";
const SETTINGS_KEY: &str = "localModel";
/// `DownloadProgress`, to every window: a model download moving on.
const PROGRESS_EVENT: &str = "popsicle-llm-progress";
/// `()`, to every window: something in `LocalModelStatus` changed.
const CHANGED_EVENT: &str = "popsicle-llm-changed";
/// The server stops after this long unused, giving its memory back.
const IDLE_STOP: Duration = Duration::from_secs(15 * 60);
/// Loading a model from disk; the 9B takes a few seconds on a fast Mac.
const START_TIMEOUT: Duration = Duration::from_secs(120);
/// One answer; a long note on the biggest model on a slow Mac.
const ANSWER_TIMEOUT: Duration = Duration::from_secs(300);
/// Enough for a long note and its rewrite.
const CONTEXT_TOKENS: u32 = 8192;

/// One model Popsicle offers. Sizes are the Q4_K_M files on Hugging Face.
struct Catalog {
    id: &'static str,
    name: &'static str,
    repo: &'static str,
    /// The repo's commit the file is taken from: `main` can change under us.
    revision: &'static str,
    file: &'static str,
    /// The file's exact size and SHA-256 (from Hugging Face's LFS pointer),
    /// checked before a download counts as done.
    bytes: u64,
    sha256: &'static str,
    size_mb: u32,
    /// Below this much memory the Mac would struggle.
    min_ram_gb: u32,
    /// Rough speed on a recent Apple Silicon Mac, for the choice (the 4B
    /// measured 35 tokens/s on a base M5, a note in 2-3 s); the real speed
    /// is measured and shown after the first use.
    expected_tokens_per_sec: u32,
}

const MODELS: &[Catalog] = &[
    Catalog {
        id: "qwen3.5-0.8b",
        name: "Qwen3.5 0.8B",
        repo: "unsloth/Qwen3.5-0.8B-GGUF",
        revision: "6ab461498e2023f6e3c1baea90a8f0fe38ab64d0",
        file: "Qwen3.5-0.8B-Q4_K_M.gguf",
        bytes: 532517120,
        sha256: "bd258782e35f7f458f8aced1adc053e6e92e89bc735ba3be89d38a06121dc517",
        size_mb: 533,
        min_ram_gb: 4,
        expected_tokens_per_sec: 110,
    },
    Catalog {
        id: "qwen3.5-2b",
        name: "Qwen3.5 2B",
        repo: "unsloth/Qwen3.5-2B-GGUF",
        revision: "f6d5376be1edb4d416d56da11e5397a961aca8ae",
        file: "Qwen3.5-2B-Q4_K_M.gguf",
        bytes: 1280835840,
        sha256: "aaf42c8b7c3cab2bf3d69c355048d4a0ee9973d48f16c731c0520ee914699223",
        size_mb: 1281,
        min_ram_gb: 8,
        expected_tokens_per_sec: 60,
    },
    Catalog {
        id: "qwen3.5-4b",
        name: "Qwen3.5 4B",
        repo: "unsloth/Qwen3.5-4B-GGUF",
        revision: "e87f176479d0855a907a41277aca2f8ee7a09523",
        file: "Qwen3.5-4B-Q4_K_M.gguf",
        bytes: 2740937888,
        sha256: "00fe7986ff5f6b463e62455821146049db6f9313603938a70800d1fb69ef11a4",
        size_mb: 2741,
        min_ram_gb: 8,
        expected_tokens_per_sec: 35,
    },
    Catalog {
        id: "qwen3.5-9b",
        name: "Qwen3.5 9B",
        repo: "unsloth/Qwen3.5-9B-GGUF",
        revision: "3885219b6810b007914f3a7950a8d1b469d598a5",
        file: "Qwen3.5-9B-Q4_K_M.gguf",
        bytes: 5680522464,
        sha256: "03b74727a860a56338e042c4420bb3f04b2fec5734175f4cb9fa853daf52b7e8",
        size_mb: 5681,
        min_ram_gb: 16,
        expected_tokens_per_sec: 18,
    },
    // 8-bit: practically the original (BF16 is 18 GB and wants a 32 GB Mac).
    Catalog {
        id: "qwen3.5-9b-q8",
        name: "Qwen3.5 9B 8-bit",
        repo: "unsloth/Qwen3.5-9B-GGUF",
        revision: "3885219b6810b007914f3a7950a8d1b469d598a5",
        file: "Qwen3.5-9B-Q8_0.gguf",
        bytes: 9527502048,
        sha256: "809626574d0cb43d4becfa56169980da2bb448f2299270f7be443cb89d0a6ae4",
        size_mb: 9528,
        min_ram_gb: 24,
        expected_tokens_per_sec: 12,
    },
];

/// The model that suits a Mac with this much memory: quality where there's
/// room, speed and lightness where there isn't.
fn recommended_for(ram_gb: u32) -> &'static str {
    match ram_gb {
        0 => "qwen3.5-4b",
        1..=7 => "qwen3.5-0.8b",
        8..=15 => "qwen3.5-2b",
        16..=23 => "qwen3.5-4b",
        _ => "qwen3.5-9b",
    }
}

#[derive(Serialize, Deserialize, Type, Clone, Debug, Default)]
#[serde(rename_all = "camelCase")]
pub struct LocalModelSettings {
    pub enabled: bool,
    pub model: Option<String>,
}

#[derive(Serialize, Type, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LocalModelInfo {
    pub id: String,
    pub name: String,
    pub size_mb: u32,
    pub min_ram_gb: u32,
    pub expected_tokens_per_sec: u32,
    pub downloaded: bool,
}

#[derive(Serialize, Type, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LastRun {
    pub tokens_per_sec: f64,
    pub seconds: f64,
}

#[derive(Serialize, Type, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct LocalModelStatus {
    pub enabled: bool,
    pub model: String,
    /// The app has its llama-server (missing only in a broken build).
    pub server_available: bool,
    pub running: bool,
    pub downloading: Option<String>,
    pub last_run: Option<LastRun>,
    /// Memory the server uses right now.
    pub memory_mb: Option<u32>,
    pub total_ram_gb: u32,
    /// The model that suits this Mac.
    pub recommended: String,
    pub models: Vec<LocalModelInfo>,
}

#[derive(Serialize, Type, Clone, Debug)]
#[serde(rename_all = "camelCase")]
pub struct DownloadProgress {
    pub id: String,
    pub downloaded_mb: f64,
    pub total_mb: f64,
}

struct Server {
    child: Child,
    port: u16,
    model: String,
    last_used: Instant,
    /// Where its pid is written, so a Popsicle that quits without stopping
    /// it stops it at the next launch; gone once it's stopped.
    pid_file: Option<PathBuf>,
}

static SERVER: Mutex<Option<Server>> = Mutex::new(None);
/// One start at a time: two notes at once must not start two servers.
static STARTING: tokio::sync::Mutex<()> = tokio::sync::Mutex::const_new(());
static DOWNLOADING: Mutex<Option<String>> = Mutex::new(None);
static CANCEL_DOWNLOAD: AtomicBool = AtomicBool::new(false);
static LAST_RUN: Mutex<Option<LastRun>> = Mutex::new(None);

fn catalog(id: &str) -> Option<&'static Catalog> {
    MODELS.iter().find(|m| m.id == id)
}

fn models_dir(app: &AppHandle) -> Result<PathBuf, String> {
    app.path()
        .app_data_dir()
        .map(|d| d.join("local-models"))
        .map_err(|e| format!("no app data folder: {e}"))
}

fn model_path(app: &AppHandle, model: &Catalog) -> Result<PathBuf, String> {
    Ok(models_dir(app)?.join(model.file))
}

fn is_downloaded(app: &AppHandle, model: &Catalog) -> bool {
    model_path(app, model).is_ok_and(|p| p.is_file())
}

/// The bundled llama-server: next to Popsicle's own executable, both in the
/// built app (Contents/MacOS) and in development (target/debug).
fn server_binary() -> Option<PathBuf> {
    let exe = std::env::current_exe().ok()?;
    let path = exe.parent()?.join("llama-server");
    path.is_file().then_some(path)
}

pub fn settings(app: &AppHandle) -> LocalModelSettings {
    app.store(STORE_FILE)
        .ok()
        .and_then(|s| s.get(SETTINGS_KEY))
        .and_then(|v| serde_json::from_value(v).ok())
        .unwrap_or_default()
}

fn save_settings(app: &AppHandle, value: &LocalModelSettings) -> Result<(), String> {
    let store = app.store(STORE_FILE).map_err(|e| e.to_string())?;
    store.set(SETTINGS_KEY, json!(value));
    store.save().map_err(|e| e.to_string())
}

/// The person's pick, else the one recommended for this Mac.
fn chosen(settings: &LocalModelSettings) -> &'static Catalog {
    settings
        .model
        .as_deref()
        .and_then(catalog)
        .or_else(|| catalog(recommended_for(total_ram_gb())))
        .expect("the recommended model is in the catalog")
}

/// Whether notes should go to the local model: on, downloaded, runnable.
pub fn is_ready(app: &AppHandle) -> bool {
    let settings = settings(app);
    settings.enabled && is_downloaded(app, chosen(&settings)) && server_binary().is_some()
}

fn notify_changed(app: &AppHandle) {
    let _ = app.emit(CHANGED_EVENT, ());
}

/// 8 GB or less (0 when unknown counts as more): every gigabyte matters.
pub fn small_memory() -> bool {
    (1..=8).contains(&total_ram_gb())
}

fn total_ram_gb() -> u32 {
    static RAM: std::sync::OnceLock<u32> = std::sync::OnceLock::new();
    *RAM.get_or_init(read_total_ram_gb)
}

fn read_total_ram_gb() -> u32 {
    Command::new("sysctl")
        .args(["-n", "hw.memsize"])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .and_then(|s| s.trim().parse::<u64>().ok())
        .map(|bytes| (bytes / (1024 * 1024 * 1024)) as u32)
        .unwrap_or(0)
}

/// Resident memory of a process, in MB.
fn memory_mb(pid: u32) -> Option<u32> {
    let out = Command::new("ps")
        .args(["-o", "rss=", "-p", &pid.to_string()])
        .output()
        .ok()?;
    let kb: u64 = String::from_utf8(out.stdout).ok()?.trim().parse().ok()?;
    Some((kb / 1024) as u32)
}

// ---------- server ----------

/// The key the server asks for (`--api-key-file`), new at every launch of
/// Popsicle: it listens on 127.0.0.1, and without one any program on the Mac
/// could use the model (C, 1 Dec). Its health check stays open.
fn api_key() -> &'static str {
    static KEY: std::sync::OnceLock<String> = std::sync::OnceLock::new();
    KEY.get_or_init(|| {
        use std::io::Read;
        let mut bytes = [0u8; 24];
        let random = std::fs::File::open("/dev/urandom")
            .and_then(|mut f| f.read_exact(&mut bytes))
            .is_ok();
        if !random {
            // No /dev/urandom (never on a Mac): time and pid, still unguessable
            // enough for a local key, never empty.
            let seed = format!("{:?}{}", std::time::SystemTime::now(), std::process::id());
            use sha2::Digest;
            bytes.copy_from_slice(&sha2::Sha256::digest(seed.as_bytes())[..24]);
        }
        bytes.iter().map(|b| format!("{b:02x}")).collect()
    })
}

/// The file the server reads its key from, written now, readable only by
/// this user.
fn key_file(app: &AppHandle) -> Result<PathBuf, String> {
    use std::io::Write;
    let file = models_dir(app)?.join("llama-server.key");
    let _ = std::fs::remove_file(&file);
    let mut options = std::fs::OpenOptions::new();
    options.write(true).create_new(true);
    #[cfg(unix)]
    {
        use std::os::unix::fs::OpenOptionsExt;
        options.mode(0o600);
    }
    options
        .open(&file)
        .and_then(|mut f| writeln!(f, "{}", api_key()))
        .map_err(|e| format!("can't write the local model's key: {e}"))?;
    Ok(file)
}

/// Whether a process's command line is a llama-server Popsicle started: the
/// binary's name and one of our models after it. Its name alone wasn't
/// enough: after a restart the pid may be another program's (C, 1 Dec).
fn is_our_server(command: &str, models: &std::path::Path) -> bool {
    let models = models.to_string_lossy();
    command.contains("llama-server") && command.contains(&format!("--model {models}"))
}

fn free_port() -> Result<u16, String> {
    std::net::TcpListener::bind("127.0.0.1:0")
        .and_then(|l| l.local_addr())
        .map(|a| a.port())
        .map_err(|e| format!("no free port: {e}"))
}

/// Where the running server's process id is kept, to stop one left behind
/// by a Popsicle that didn't quit cleanly.
fn pid_file(app: &AppHandle) -> Option<PathBuf> {
    models_dir(app).ok().map(|d| d.join("llama-server.pid"))
}

/// At startup: stop a llama-server a previous Popsicle left running, and
/// watch for one left unused. The watch starts whatever happened before:
/// it used to start only when a server had been left running, so on a
/// fresh install the server, once started, kept its memory until quit.
pub fn init(app: &AppHandle) {
    stop_leftover(app);
    start_idle_watch();
}

fn stop_leftover(app: &AppHandle) {
    let Some(file) = pid_file(app) else {
        return;
    };
    let Some(pid) = std::fs::read_to_string(&file)
        .ok()
        .and_then(|s| s.trim().parse::<u32>().ok())
    else {
        return;
    };
    let Ok(models) = models_dir(app) else {
        return;
    };
    let is_ours = Command::new("ps")
        .args(["-o", "command=", "-p", &pid.to_string()])
        .output()
        .ok()
        .and_then(|o| String::from_utf8(o.stdout).ok())
        .is_some_and(|command| is_our_server(command.trim(), &models));
    if is_ours {
        info!("Popsicle: stopping a llama-server left running ({pid})");
        let _ = Command::new("kill").arg(pid.to_string()).status();
    }
    let _ = std::fs::remove_file(file);
}

fn stop_server(server: &mut Server) {
    let _ = server.child.kill();
    let _ = server.child.wait();
    if let Some(file) = &server.pid_file {
        let _ = std::fs::remove_file(file);
    }
}

/// At quit, and when the model changes or is turned off.
pub fn shutdown() {
    if let Ok(mut slot) = SERVER.lock() {
        if let Some(mut server) = slot.take() {
            info!("Popsicle: stopping llama-server");
            stop_server(&mut server);
        }
    }
}

fn start_idle_watch() {
    static STARTED: std::sync::Once = std::sync::Once::new();
    STARTED.call_once(|| {
        std::thread::spawn(idle_watch);
    });
}

fn idle_watch() {
    loop {
        std::thread::sleep(Duration::from_secs(30));
        let Ok(mut slot) = SERVER.lock() else {
            continue;
        };
        let idle = slot
            .as_ref()
            .is_some_and(|s| s.last_used.elapsed() > IDLE_STOP);
        if idle {
            if let Some(mut server) = slot.take() {
                info!("Popsicle: llama-server unused for a while, stopping it");
                stop_server(&mut server);
            }
        }
    }
}

/// Starts the local model now, in the background, if it's on: a mode was
/// turned on, a dictation began with one, or a command was heard while
/// dictating, so the text will go to the model. Loading it takes seconds;
/// done while you speak, they're not added to the wait after (it used to
/// start only once the text was there). An already running server is only
/// kept from going idle.
///
/// Never while the opening's film plays: loading the model then made it
/// stutter (a mode pinned on started it at launch). The opening starts it
/// itself once the film is over (intro.rs).
pub fn warm(app: &AppHandle) {
    if !is_ready(app) || super::intro::film_playing() {
        return;
    }
    let app = app.clone();
    tauri::async_runtime::spawn(async move { warm_now(&app).await });
}

/// Same, waited for: the model is up (or failed) when it returns.
pub async fn warm_now(app: &AppHandle) {
    if !is_ready(app) {
        return;
    }
    let model = chosen(&settings(app));
    if let Err(e) = ensure_server(app, model).await {
        warn!("Popsicle: couldn't warm the local model up: {e}");
    }
}

/// The port of a running server for `model`, starting one if needed.
async fn ensure_server(app: &AppHandle, model: &'static Catalog) -> Result<u16, String> {
    let _starting = STARTING.lock().await;
    {
        let mut slot = SERVER.lock().map_err(|e| e.to_string())?;
        if let Some(server) = slot.as_mut() {
            let alive = matches!(server.child.try_wait(), Ok(None));
            if alive && server.model == model.id {
                server.last_used = Instant::now();
                return Ok(server.port);
            }
            if let Some(mut old) = slot.take() {
                stop_server(&mut old);
            }
        }
    }

    let binary = server_binary().ok_or("llama-server is missing from the app")?;
    let path = model_path(app, model)?;
    if !path.is_file() {
        return Err(format!("{} isn't downloaded", model.name));
    }
    let port = free_port()?;
    info!(
        "Popsicle: starting llama-server with {} on {port}",
        model.name
    );
    let child = Command::new(binary)
        .arg("--model")
        .arg(&path)
        .args(["--host", "127.0.0.1", "--port", &port.to_string()])
        // The key from a file only Popsicle can read: on the command line
        // anyone could see it with `ps`.
        .arg("--api-key-file")
        .arg(key_file(app)?)
        .args(["--ctx-size", &CONTEXT_TOKENS.to_string()])
        // Everything on the GPU (Metal), one request at a time.
        .args(["--n-gpu-layers", "999", "--parallel", "1"])
        // The model's own chat template; no thinking before answering.
        .args(["--jinja", "--reasoning-budget", "0"])
        .arg("--no-webui")
        .stdin(Stdio::null())
        .stdout(Stdio::null())
        .stderr(Stdio::null())
        .spawn()
        .map_err(|e| format!("can't start llama-server: {e}"))?;
    let pid_file = pid_file(app);
    if let Some(file) = &pid_file {
        let _ = std::fs::write(file, child.id().to_string());
    }
    *SERVER.lock().map_err(|e| e.to_string())? = Some(Server {
        child,
        port,
        model: model.id.to_string(),
        last_used: Instant::now(),
        pid_file,
    });
    notify_changed(app);

    // Ready once the model is loaded: /health answers 503 until then.
    let client = reqwest::Client::new();
    let started = Instant::now();
    loop {
        let exited = SERVER
            .lock()
            .ok()
            .and_then(|mut s| s.as_mut().map(|s| !matches!(s.child.try_wait(), Ok(None))))
            .unwrap_or(true);
        if exited {
            shutdown();
            return Err(format!("llama-server stopped while loading {}", model.name));
        }
        let health = client
            .get(format!("http://127.0.0.1:{port}/health"))
            .timeout(Duration::from_secs(2))
            .send()
            .await;
        if health.is_ok_and(|r| r.status().is_success()) {
            // llama-server has warmed itself up already (one empty run,
            // its default): the first answer doesn't wait for the GPU.
            info!(
                "Popsicle: {} ready in {:.1}s",
                model.name,
                started.elapsed().as_secs_f64()
            );
            return Ok(port);
        }
        if started.elapsed() > START_TIMEOUT {
            shutdown();
            return Err(format!("{} took too long to load", model.name));
        }
        tokio::time::sleep(Duration::from_millis(250)).await;
    }
}

/// The most tokens an answer may take: about twice the text it works on
/// (a translation into Japanese or Hebrew takes more tokens than the
/// Italian it comes from), never less than a short note needs and never
/// more than the context leaves. A 2B model that starts repeating itself
/// used to write until the 5-minute timeout, with "working on it" up all
/// the while.
fn answer_limit(prompt: &str, text: &str) -> u32 {
    let text_tokens = (text.chars().count() / 3) as u32;
    let room = CONTEXT_TOKENS.saturating_sub((prompt.chars().count() / 3) as u32 + text_tokens);
    (text_tokens * 2 + 512).clamp(1024, room.max(1024))
}

/// Asks the local model: `prompt` as the instructions, `text` to work on.
pub async fn ask(app: &AppHandle, prompt: &str, text: &str) -> Result<String, String> {
    ask_with(app, prompt, text, 0.3).await
}

/// Same, at a given temperature (higher: freer wording, for "do it again").
pub async fn ask_with(
    app: &AppHandle,
    prompt: &str,
    text: &str,
    temperature: f32,
) -> Result<String, String> {
    let settings = settings(app);
    let model = chosen(&settings);
    let port = ensure_server(app, model).await?;
    let body = json!({
        "messages": [
            { "role": "system", "content": prompt },
            { "role": "user", "content": text },
        ],
        "temperature": temperature,
        "max_tokens": answer_limit(prompt, text),
        "stream": false,
        "chat_template_kwargs": { "enable_thinking": false },
    });
    let started = Instant::now();
    let reply: serde_json::Value = reqwest::Client::new()
        .post(format!("http://127.0.0.1:{port}/v1/chat/completions"))
        .bearer_auth(api_key())
        .json(&body)
        .timeout(ANSWER_TIMEOUT)
        .send()
        .await
        .map_err(|e| format!("{} didn't answer: {e}", model.name))?
        .error_for_status()
        .map_err(|e| format!("{} failed: {e}", model.name))?
        .json()
        .await
        .map_err(|e| format!("{} gave an unreadable answer: {e}", model.name))?;
    if let Ok(mut slot) = SERVER.lock() {
        if let Some(server) = slot.as_mut() {
            server.last_used = Instant::now();
        }
    }
    let tokens_per_sec = reply["timings"]["predicted_per_second"]
        .as_f64()
        .unwrap_or(0.0);
    let run = LastRun {
        tokens_per_sec,
        seconds: started.elapsed().as_secs_f64(),
    };
    info!(
        "Popsicle: {} wrote at {:.0} tokens/s, {:.1}s in all",
        model.name, run.tokens_per_sec, run.seconds
    );
    if let Ok(mut last) = LAST_RUN.lock() {
        *last = Some(run);
    }
    notify_changed(app);
    // Cut off at the limit: what's there is half an answer, or the same
    // line over and over. Better nothing (the text stays as dictated).
    if reply["choices"][0]["finish_reason"].as_str() == Some("length") {
        warn!(
            "Popsicle: {} ran past its limit, answer dropped",
            model.name
        );
        return Err(format!("{} wrote too long an answer", model.name));
    }
    reply["choices"][0]["message"]["content"]
        .as_str()
        .map(str::to_string)
        .filter(|s| !s.trim().is_empty())
        .ok_or_else(|| format!("{} gave no answer", model.name))
}

// ---------- download ----------

/// The model file comes in pieces this big…
const PIECE: u64 = 32 * 1024 * 1024;
/// …fetched over this many connections at once: on a fast line one stream
/// often can't fill it; on a slow one the line is the limit anyway, and more
/// connections only crowd it (4, as Handy's voice models use).
const STREAMS: usize = 4;
/// Tries per piece before the download stops (it resumes from there).
const PIECE_TRIES: u32 = 4;

/// Where a model's file is, at the commit it was checked at.
fn file_url(model: &Catalog) -> String {
    format!(
        "https://huggingface.co/{}/resolve/{}/{}",
        model.repo, model.revision, model.file
    )
}

/// Whether the finished download is exactly the model's file (size and
/// SHA-256). If not it's thrown away, so the next try starts clean: a
/// damaged file would only fail later, at loading, with no way out.
async fn verify(part: &std::path::Path, model: &'static Catalog) -> Result<(), String> {
    let path = part.to_path_buf();
    let started = Instant::now();
    let sum = tokio::task::spawn_blocking(move || -> std::io::Result<(u64, String)> {
        use sha2::{Digest, Sha256};
        use std::io::Read;
        let mut file = std::fs::File::open(&path)?;
        let mut hasher = Sha256::new();
        let mut buffer = vec![0u8; 4 * 1024 * 1024];
        let mut len = 0u64;
        loop {
            let n = file.read(&mut buffer)?;
            if n == 0 {
                break;
            }
            hasher.update(&buffer[..n]);
            len += n as u64;
        }
        let hex = hasher
            .finalize()
            .iter()
            .map(|b| format!("{b:02x}"))
            .collect::<String>();
        Ok((len, hex))
    })
    .await
    .map_err(|e| e.to_string())?;
    let ok = matches!(&sum, Ok((len, hex)) if *len == model.bytes && hex == model.sha256);
    if ok {
        info!(
            "Popsicle: {} checked in {:.1} s",
            model.name,
            started.elapsed().as_secs_f64()
        );
        return Ok(());
    }
    warn!(
        "Popsicle: {} downloaded damaged ({:?}); thrown away",
        model.name,
        sum.as_ref().map(|(len, _)| len)
    );
    let _ = tokio::fs::remove_file(part).await;
    let _ = tokio::fs::remove_file(part.with_extension("part.pieces")).await;
    Err("the downloaded file is damaged: download it again".into())
}

/// Downloads a model in pieces over several connections, resuming what a
/// stopped download left; falls back to one stream when the server doesn't
/// serve ranges.
async fn download(app: &AppHandle, model: &'static Catalog) -> Result<(), String> {
    let dir = models_dir(app)?;
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("can't create {}: {e}", dir.display()))?;
    let url = file_url(model);
    let client = reqwest::Client::new();
    let Some(total) = ranged_size(&client, &url).await else {
        info!("Popsicle: {} downloads in one stream", model.name);
        return download_single(app, model).await;
    };
    if total != model.bytes {
        return Err(format!(
            "the server has a different file than expected ({total} bytes, not {})",
            model.bytes
        ));
    }
    let path = dir.join(model.file);
    let part = dir.join(format!("{}.part", model.file));
    let done_list = dir.join(format!("{}.part.pieces", model.file));
    let pieces = total.div_ceil(PIECE);

    // What's already there: the pieces listed as done; or, from a download
    // made in one stream before, the whole pieces it got in a row.
    let have = tokio::fs::metadata(&part)
        .await
        .map(|m| m.len())
        .unwrap_or(0);
    let mut done: std::collections::BTreeSet<u64> = match tokio::fs::read_to_string(&done_list)
        .await
    {
        // The list only holds for the file it was written with: one made
        // room for the whole model at once. A `.part` recreated since (or
        // gone) has none of those pieces.
        Ok(text) if have == total => text.lines().filter_map(|l| l.trim().parse().ok()).collect(),
        Ok(_) => {
            info!("Popsicle: the pieces list doesn't match the file; starting over");
            Default::default()
        }
        Err(_) => (0..(have / PIECE).min(pieces)).collect(),
    };
    done.retain(|&i| i < pieces);
    {
        let file = tokio::fs::OpenOptions::new()
            .create(true)
            .write(true)
            .truncate(false)
            .open(&part)
            .await
            .map_err(|e| format!("can't write {}: {e}", part.display()))?;
        file.set_len(total)
            .await
            .map_err(|e| format!("can't make room for the model: {e}"))?;
    }
    let list_text: String = done.iter().map(|i| format!("{i}\n")).collect();
    tokio::fs::write(&done_list, list_text)
        .await
        .map_err(|e| format!("can't write {}: {e}", done_list.display()))?;

    let todo: Vec<u64> = (0..pieces).filter(|i| !done.contains(i)).collect();
    info!(
        "Popsicle: {} downloading {} of {} pieces over {} connections",
        model.name,
        todo.len(),
        pieces,
        STREAMS
    );
    let piece_len = move |i: u64| PIECE.min(total - i * PIECE);
    let received = std::sync::Arc::new(std::sync::atomic::AtomicU64::new(
        done.iter().map(|&i| piece_len(i)).sum(),
    ));
    let queue = std::sync::Arc::new(Mutex::new(todo.into_iter()));
    let list_lock = std::sync::Arc::new(tokio::sync::Mutex::new(()));

    let mut workers = tokio::task::JoinSet::new();
    for _ in 0..STREAMS {
        let (client, url, part, done_list) =
            (client.clone(), url.clone(), part.clone(), done_list.clone());
        let (received, queue, list_lock) = (received.clone(), queue.clone(), list_lock.clone());
        workers.spawn(async move {
            loop {
                let next = queue.lock().ok().and_then(|mut q| q.next());
                let Some(i) = next else { return Ok(()) };
                let start = i * PIECE;
                let len = piece_len(i);
                let mut tries = 0;
                loop {
                    tries += 1;
                    match fetch_piece(&client, &url, &part, start, len, &received).await {
                        Ok(()) => break,
                        Err(e) if e == "cancelled" => return Err(e),
                        Err(e) if tries < PIECE_TRIES => {
                            warn!("Popsicle: piece {i} failed ({e}), trying again");
                            tokio::time::sleep(Duration::from_millis(600 * tries as u64)).await;
                        }
                        Err(e) => return Err(e),
                    }
                }
                // Listed once it's whole, so a resume skips it.
                let _guard = list_lock.lock().await;
                let mut list = tokio::fs::OpenOptions::new()
                    .append(true)
                    .open(&done_list)
                    .await
                    .map_err(|e| e.to_string())?;
                list.write_all(format!("{i}\n").as_bytes())
                    .await
                    .map_err(|e| e.to_string())?;
            }
        });
    }

    // Progress while the pieces come in; the first error stops the rest.
    let mut failure: Option<String> = None;
    let mut ticker = tokio::time::interval(Duration::from_millis(200));
    loop {
        tokio::select! {
            joined = workers.join_next() => match joined {
                None => break,
                Some(Ok(Ok(()))) => {}
                Some(Ok(Err(e))) => {
                    failure.get_or_insert(e);
                    workers.abort_all();
                }
                Some(Err(e)) if e.is_cancelled() => {}
                Some(Err(e)) => {
                    failure.get_or_insert(e.to_string());
                    workers.abort_all();
                }
            },
            _ = ticker.tick() => {
                let _ = app.emit(
                    PROGRESS_EVENT,
                    DownloadProgress {
                        id: model.id.to_string(),
                        downloaded_mb: received.load(Ordering::Relaxed) as f64 / 1e6,
                        total_mb: total as f64 / 1e6,
                    },
                );
            }
        }
    }
    if let Some(e) = failure {
        return Err(e);
    }
    if received.load(Ordering::Relaxed) != total {
        return Err("the download stopped early".into());
    }
    verify(&part, model).await?;
    tokio::fs::rename(&part, &path)
        .await
        .map_err(|e| format!("can't finish the download: {e}"))?;
    let _ = tokio::fs::remove_file(&done_list).await;
    info!("Popsicle: {} downloaded", model.name);
    Ok(())
}

/// The file's size, if the server serves byte ranges (else None).
async fn ranged_size(client: &reqwest::Client, url: &str) -> Option<u64> {
    let response = client
        .get(url)
        .header(reqwest::header::RANGE, "bytes=0-0")
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .send()
        .await
        .ok()?;
    if response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        return None;
    }
    // "bytes 0-0/4920734176"
    response
        .headers()
        .get(reqwest::header::CONTENT_RANGE)?
        .to_str()
        .ok()?
        .rsplit('/')
        .next()?
        .parse()
        .ok()
}

/// One piece, written at its place in the file.
async fn fetch_piece(
    client: &reqwest::Client,
    url: &str,
    part: &std::path::Path,
    start: u64,
    len: u64,
    received: &std::sync::atomic::AtomicU64,
) -> Result<(), String> {
    use tokio::io::AsyncSeekExt;
    let response = client
        .get(url)
        .header(
            reqwest::header::RANGE,
            format!("bytes={}-{}", start, start + len - 1),
        )
        .header(reqwest::header::ACCEPT_ENCODING, "identity")
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("download failed: {e}"))?;
    if response.status() != reqwest::StatusCode::PARTIAL_CONTENT {
        return Err("the server sent the whole file instead of a piece".into());
    }
    let mut file = tokio::fs::OpenOptions::new()
        .write(true)
        .open(part)
        .await
        .map_err(|e| format!("can't write the model: {e}"))?;
    file.seek(std::io::SeekFrom::Start(start))
        .await
        .map_err(|e| e.to_string())?;
    let mut got = 0u64;
    let mut stream = response.bytes_stream();
    let result = async {
        while let Some(chunk) = stream.next().await {
            if CANCEL_DOWNLOAD.load(Ordering::SeqCst) {
                return Err("cancelled".to_string());
            }
            let chunk = chunk.map_err(|e| format!("download interrupted: {e}"))?;
            file.write_all(&chunk)
                .await
                .map_err(|e| format!("can't write the model: {e}"))?;
            got += chunk.len() as u64;
            received.fetch_add(chunk.len() as u64, Ordering::Relaxed);
        }
        file.flush().await.map_err(|e| e.to_string())?;
        if got != len {
            return Err("a piece stopped early".to_string());
        }
        Ok(())
    }
    .await;
    if result.is_err() {
        // What this try counted doesn't stay: the piece comes again whole.
        received.fetch_sub(got, Ordering::Relaxed);
    }
    result
}

/// The old way, one stream from start to end (servers without ranges).
async fn download_single(app: &AppHandle, model: &'static Catalog) -> Result<(), String> {
    let dir = models_dir(app)?;
    tokio::fs::create_dir_all(&dir)
        .await
        .map_err(|e| format!("can't create {}: {e}", dir.display()))?;
    let path = dir.join(model.file);
    let part = dir.join(format!("{}.part", model.file));
    let have = tokio::fs::metadata(&part)
        .await
        .map(|m| m.len())
        .unwrap_or(0);

    let url = file_url(model);
    let mut request = reqwest::Client::new().get(&url);
    if have > 0 {
        request = request.header("Range", format!("bytes={have}-"));
    }
    let response = request
        .send()
        .await
        .and_then(|r| r.error_for_status())
        .map_err(|e| format!("download failed: {e}"))?;
    // A server that ignores the range sends the whole file again.
    let resumed = have > 0 && response.status() == reqwest::StatusCode::PARTIAL_CONTENT;
    let start = if resumed { have } else { 0 };
    let total = start + response.content_length().unwrap_or(0);

    let mut file = tokio::fs::OpenOptions::new()
        .create(true)
        .write(true)
        .append(resumed)
        .truncate(!resumed)
        .open(&part)
        .await
        .map_err(|e| format!("can't write {}: {e}", part.display()))?;
    let mut done = start;
    let mut last_emit = Instant::now() - Duration::from_secs(1);
    let mut stream = response.bytes_stream();
    while let Some(chunk) = stream.next().await {
        if CANCEL_DOWNLOAD.load(Ordering::SeqCst) {
            return Err("cancelled".into());
        }
        let chunk = chunk.map_err(|e| format!("download interrupted: {e}"))?;
        file.write_all(&chunk)
            .await
            .map_err(|e| format!("can't write the model: {e}"))?;
        done += chunk.len() as u64;
        if last_emit.elapsed() > Duration::from_millis(200) {
            last_emit = Instant::now();
            let _ = app.emit(
                PROGRESS_EVENT,
                DownloadProgress {
                    id: model.id.to_string(),
                    downloaded_mb: done as f64 / 1e6,
                    total_mb: total as f64 / 1e6,
                },
            );
        }
    }
    file.flush().await.map_err(|e| e.to_string())?;
    drop(file);
    if total > 0 && done != total {
        return Err("the download stopped early".into());
    }
    verify(&part, model).await?;
    tokio::fs::rename(&part, &path)
        .await
        .map_err(|e| format!("can't finish the download: {e}"))?;
    info!("Popsicle: {} downloaded", model.name);
    Ok(())
}

// ---------- commands ----------

#[tauri::command]
#[specta::specta]
pub fn popsicle_llm_status(app: AppHandle) -> LocalModelStatus {
    let settings = settings(&app);
    let (running, memory) = SERVER
        .lock()
        .ok()
        .and_then(|mut s| {
            s.as_mut().map(|s| {
                let alive = matches!(s.child.try_wait(), Ok(None));
                (alive, if alive { memory_mb(s.child.id()) } else { None })
            })
        })
        .unwrap_or((false, None));
    LocalModelStatus {
        enabled: settings.enabled,
        model: chosen(&settings).id.to_string(),
        server_available: server_binary().is_some(),
        running,
        downloading: DOWNLOADING.lock().ok().and_then(|d| d.clone()),
        last_run: LAST_RUN.lock().ok().and_then(|l| l.clone()),
        memory_mb: memory,
        total_ram_gb: total_ram_gb(),
        recommended: recommended_for(total_ram_gb()).to_string(),
        models: MODELS
            .iter()
            .map(|m| LocalModelInfo {
                id: m.id.to_string(),
                name: m.name.to_string(),
                size_mb: m.size_mb,
                min_ram_gb: m.min_ram_gb,
                expected_tokens_per_sec: m.expected_tokens_per_sec,
                downloaded: is_downloaded(&app, m),
            })
            .collect(),
    }
}

/// Turns the local model on or off, and picks which one.
#[tauri::command]
#[specta::specta]
pub fn popsicle_llm_set(
    app: AppHandle,
    enabled: bool,
    model: Option<String>,
) -> Result<(), String> {
    let mut value = settings(&app);
    let changed_model = model.is_some() && model != value.model;
    value.enabled = enabled;
    if let Some(model) = model {
        if catalog(&model).is_none() {
            return Err(format!("unknown model {model}"));
        }
        value.model = Some(model);
    }
    save_settings(&app, &value)?;
    if !enabled || changed_model {
        shutdown();
    }
    notify_changed(&app);
    Ok(())
}

/// Downloads a model (resuming a stopped download). Returns when done.
#[tauri::command]
#[specta::specta]
pub async fn popsicle_llm_download(app: AppHandle, id: String) -> Result<(), String> {
    let model = catalog(&id).ok_or_else(|| format!("unknown model {id}"))?;
    {
        let mut slot = DOWNLOADING.lock().map_err(|e| e.to_string())?;
        if slot.is_some() {
            return Err("another model is downloading".into());
        }
        *slot = Some(id.clone());
    }
    CANCEL_DOWNLOAD.store(false, Ordering::SeqCst);
    notify_changed(&app);
    let result = download(&app, model).await;
    if let Ok(mut slot) = DOWNLOADING.lock() {
        *slot = None;
    }
    if let Err(e) = &result {
        warn!("Popsicle: {} download: {e}", model.name);
    }
    notify_changed(&app);
    result
}

#[tauri::command]
#[specta::specta]
pub fn popsicle_llm_cancel_download() {
    CANCEL_DOWNLOAD.store(true, Ordering::SeqCst);
}

/// Deletes a downloaded model (and stops it if it's running).
#[tauri::command]
#[specta::specta]
pub fn popsicle_llm_delete(app: AppHandle, id: String) -> Result<(), String> {
    let model = catalog(&id).ok_or_else(|| format!("unknown model {id}"))?;
    if SERVER
        .lock()
        .ok()
        .is_some_and(|s| s.as_ref().is_some_and(|s| s.model == id))
    {
        shutdown();
    }
    let path = model_path(&app, model)?;
    if path.is_file() {
        std::fs::remove_file(&path).map_err(|e| format!("can't delete the model: {e}"))?;
    }
    notify_changed(&app);
    Ok(())
}

/// Tries the model on a short text, to see it work and measure its speed.
#[tauri::command]
#[specta::specta]
pub async fn popsicle_llm_try(app: AppHandle, text: String) -> Result<String, String> {
    ask(
        &app,
        "Riscrivi il testo come elenco puntato breve, nella stessa lingua. \
         Rewrite the text as a short bullet list, in the same language.",
        &text,
    )
    .await
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn only_our_own_server_is_stopped() {
        let models = std::path::Path::new(
            "/Users/x/Library/Application Support/com.popsicleorpheus.app/local-models",
        );
        assert!(is_our_server(
            "/Applications/PopsicleOrpheus.app/Contents/MacOS/llama-server --model /Users/x/Library/Application Support/com.popsicleorpheus.app/local-models/q.gguf --host 127.0.0.1",
            models
        ));
        // Someone else's llama-server, or another program with the pid.
        assert!(!is_our_server(
            "/opt/homebrew/bin/llama-server --model /Users/x/models/q.gguf",
            models
        ));
        assert!(!is_our_server("/usr/bin/some-daemon", models));
    }

    #[test]
    fn the_key_is_long_and_stays_the_same() {
        assert_eq!(api_key().len(), 48);
        assert_eq!(api_key(), api_key());
    }

    #[test]
    fn a_short_note_gets_room_enough() {
        assert_eq!(answer_limit("Clean it up.", "ci vediamo domani"), 1024);
    }

    #[test]
    fn a_long_text_gets_about_twice_its_length() {
        let text = "parola ".repeat(600); // 4,200 chars, ~1,400 tokens
        let limit = answer_limit("Clean it up.", &text);
        assert!((3000..=3400).contains(&limit), "{limit}");
    }

    #[test]
    fn never_more_than_the_context_leaves() {
        let text = "x".repeat(18_000); // ~6,000 tokens
        let limit = answer_limit("", &text);
        assert!(limit <= CONTEXT_TOKENS - 6000, "{limit}");
    }
}
