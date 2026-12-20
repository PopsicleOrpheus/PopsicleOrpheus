//! The two macOS permissions Popsicle can't work without: the microphone (to
//! hear you) and Accessibility (the shortcut, and pasting). Rust has the last
//! word on them, not only the welcome's screen (Paolo, 29 Nov: a developer got
//! into the app with one missing, and nothing worked):
//!
//! - the welcome can't be marked done without them (`complete_onboarding`);
//! - the bar doesn't come out without them, even when the welcome's window is
//!   closed halfway (`intro.rs`); it comes once they're granted;
//! - a dictation doesn't start without them: Settings open on the Popsicle
//!   page, which says what's missing, with its "Allow" key;
//! - taken back later in System Settings, they're noticed while Popsicle
//!   runs: that same page opens, once. Nothing else is reset: no welcome
//!   again, the bar and everything else stay as they were.

use std::sync::atomic::{AtomicBool, Ordering};
use std::time::Duration;

use log::{info, warn};
use tauri::{AppHandle, Manager};

/// How often they're looked at while Popsicle runs.
const EVERY: Duration = Duration::from_secs(2);

/// Settings were opened for a permission taken back: not again until both
/// are back.
static ASKED: AtomicBool = AtomicBool::new(false);

#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub struct Granted {
    pub microphone: bool,
    pub accessibility: bool,
}

impl Granted {
    pub fn all(self) -> bool {
        self.microphone && self.accessibility
    }
}

/// What macOS says now. Both answers come at once (nothing is awaited inside
/// the plugin's checks), so they're read without a runtime, from any thread.
pub fn granted() -> Granted {
    #[cfg(target_os = "macos")]
    {
        use futures_util::FutureExt;
        Granted {
            microphone: tauri_plugin_macos_permissions::check_microphone_permission()
                .now_or_never()
                .unwrap_or(true),
            accessibility: tauri_plugin_macos_permissions::check_accessibility_permission()
                .now_or_never()
                .unwrap_or(true),
        }
    }
    #[cfg(not(target_os = "macos"))]
    Granted {
        microphone: true,
        accessibility: true,
    }
}

pub fn all_granted() -> bool {
    granted().all()
}

/// Opens Settings on the Popsicle page, which says what's missing.
fn ask(app: &AppHandle, why: &str) {
    let now = granted();
    info!(
        "Popsicle permissions: {why} (microphone {}, accessibility {}): Settings open on the Popsicle page",
        now.microphone, now.accessibility
    );
    let handle = app.clone();
    let _ = app.run_on_main_thread(move || {
        super::settings_window::open_from_bar(&handle, Some("home".into()));
    });
}

/// Before a dictation: true when it can work. Without a permission it
/// doesn't start, and (the welcome done) Settings open on what's missing.
pub fn allow_dictation(app: &AppHandle) -> bool {
    if all_granted() {
        return true;
    }
    warn!("Popsicle permissions: a dictation without them, not started");
    if crate::settings::get_settings(app).onboarding_completed && !super::intro::waiting() {
        ask(app, "a dictation was asked for");
    }
    false
}

/// What the watcher does about what it sees.
#[derive(Debug, PartialEq, Eq)]
enum Step {
    Nothing,
    /// Granted while the bar waited for them, the window asking closed.
    ReleaseBar,
    /// Taken back while Popsicle runs.
    AskAgain,
}

fn decide(
    onboarded: bool,
    granted: bool,
    bar_waiting: bool,
    window_shown: bool,
    asked: bool,
) -> Step {
    if !onboarded {
        return Step::Nothing;
    }
    if granted {
        if bar_waiting && !window_shown {
            Step::ReleaseBar
        } else {
            Step::Nothing
        }
    } else if !bar_waiting && !asked {
        Step::AskAgain
    } else {
        Step::Nothing
    }
}

/// Looks at them every `EVERY` while Popsicle runs.
pub fn watch(app: &AppHandle) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-permissions".into())
        .spawn(move || {
            // Accessibility was missing when last looked at.
            let mut had_no_ax = !granted().accessibility;
            loop {
                std::thread::sleep(EVERY);
                let now = granted();
                let all = now.all();
                // Just granted: pasting and the shortcuts start now (they wait
                // for it, commands/mod.rs, so macOS doesn't ask by itself).
                if now.accessibility && had_no_ax {
                    info!("Popsicle permissions: Accessibility granted, input and shortcuts on");
                    let handle = app.clone();
                    let _ = app.run_on_main_thread(move || {
                        let _ = crate::commands::initialize_enigo(handle.clone());
                        let _ = crate::commands::initialize_shortcuts(handle);
                    });
                }
                had_no_ax = !now.accessibility;
                let onboarded = crate::settings::get_settings(&app).onboarding_completed;
                let window_shown = app
                    .get_webview_window("main")
                    .and_then(|w| w.is_visible().ok())
                    .unwrap_or(false);
                match decide(
                    onboarded,
                    all,
                    super::intro::waiting(),
                    window_shown,
                    ASKED.load(Ordering::SeqCst),
                ) {
                    Step::ReleaseBar => super::intro::release(&app, "the permissions are granted"),
                    Step::AskAgain => {
                        ASKED.store(true, Ordering::SeqCst);
                        ask(&app, "taken back while Popsicle runs");
                    }
                    Step::Nothing => {}
                }
                if all {
                    ASKED.store(false, Ordering::SeqCst);
                }
            }
        });
    if let Err(e) = spawned {
        warn!("Popsicle permissions: couldn't start watching them: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn nothing_before_the_welcome_is_done() {
        for granted in [true, false] {
            for waiting in [true, false] {
                assert_eq!(decide(false, granted, waiting, false, false), Step::Nothing);
            }
        }
    }

    #[test]
    fn the_bar_comes_once_granted_with_the_window_closed() {
        assert_eq!(decide(true, true, true, false, false), Step::ReleaseBar);
        // The window still asking: its Continue brings the bar (and the opening).
        assert_eq!(decide(true, true, true, true, false), Step::Nothing);
        // Missing: the bar keeps waiting.
        assert_eq!(decide(true, false, true, false, false), Step::Nothing);
    }

    #[test]
    fn taken_back_settings_open_once() {
        assert_eq!(decide(true, false, false, false, false), Step::AskAgain);
        assert_eq!(decide(true, false, false, true, false), Step::AskAgain);
        assert_eq!(decide(true, false, false, false, true), Step::Nothing);
        assert_eq!(decide(true, true, false, false, false), Step::Nothing);
    }
}
