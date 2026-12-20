//! Noticing a call: an app that makes calls (Zoom, Teams, FaceTime, a
//! browser for Meet…) is using the microphone, for a few seconds in a row.
//! It's over when it stops using it for a few seconds.

use super::capture::AudioProcess;

/// Apps that make calls, by bundle id; their helper processes (whose ids
/// start with the app's, as "com.google.Chrome.helper") count as the app.
const CALL_APPS: &[(&str, &str)] = &[
    ("us.zoom.xos", "Zoom"),
    ("com.microsoft.teams2", "Teams"),
    ("com.microsoft.teams", "Teams"),
    ("com.apple.FaceTime", "FaceTime"),
    // FaceTime's audio goes through this daemon.
    ("com.apple.avconferenced", "FaceTime"),
    ("net.whatsapp.WhatsApp", "WhatsApp"),
    ("desktop.WhatsApp", "WhatsApp"),
    ("com.tinyspeck.slackmacgap", "Slack"),
    ("com.hnc.Discord", "Discord"),
    ("com.skype.skype", "Skype"),
    ("com.cisco.webexmeetingsapp", "Webex"),
    ("Cisco-Systems.Spark", "Webex"),
    ("ru.keepcoder.Telegram", "Telegram"),
    ("org.telegram.desktop", "Telegram"),
    ("org.whispersystems.signal-desktop", "Signal"),
    // Browsers: Meet and the like.
    ("com.google.Chrome", "Chrome"),
    ("com.apple.Safari", "Safari"),
    ("com.apple.WebKit.GPU", "Safari"),
    ("company.thebrowser.Browser", "Arc"),
    ("com.microsoft.edgemac", "Edge"),
    ("org.mozilla.firefox", "Firefox"),
    ("com.brave.Browser", "Brave"),
];

/// The call app a bundle id belongs to, by name.
pub fn call_app(bundle: &str) -> Option<&'static str> {
    CALL_APPS
        .iter()
        .find(|(id, _)| {
            bundle == *id
                || bundle
                    .strip_prefix(id)
                    .is_some_and(|rest| rest.starts_with('.'))
        })
        .map(|(_, name)| *name)
}

/// The names Settings lists, once each, in order.
pub fn app_names() -> Vec<&'static str> {
    let mut names: Vec<&'static str> = Vec::new();
    for (_, name) in CALL_APPS {
        if !names.contains(name) {
            names.push(name);
        }
    }
    names
}

/// The call app using the microphone now, if any (never Popsicle).
pub fn app_on_microphone(processes: &[AudioProcess], own_pid: i32) -> Option<&'static str> {
    processes
        .iter()
        .filter(|p| p.input && p.pid != own_pid)
        .find_map(|p| call_app(&p.bundle))
}

/// The processes of a call app, to listen to (the ones playing sound
/// first; all of them if none is playing yet).
pub fn processes_of(processes: &[AudioProcess], app: &str, own_pid: i32) -> Vec<u32> {
    let of_app: Vec<&AudioProcess> = processes
        .iter()
        .filter(|p| p.pid != own_pid && call_app(&p.bundle) == Some(app))
        .collect();
    let playing: Vec<u32> = of_app
        .iter()
        .filter(|p| p.output)
        .map(|p| p.object)
        .collect();
    if playing.is_empty() {
        of_app.iter().map(|p| p.object).collect()
    } else {
        playing
    }
}

/// Checks in a row with the app on the microphone before it's a call.
const START_AFTER: u32 = 2;
/// Checks in a row without it before the call is over.
const END_AFTER: u32 = 3;

#[derive(Debug, Clone, PartialEq, Eq)]
pub enum Change {
    Started(&'static str),
    Ended(&'static str),
}

/// Turns what's on the microphone, check after check, into calls starting
/// and ending.
#[derive(Default)]
pub struct Detector {
    seen: Option<(&'static str, u32)>,
    call: Option<&'static str>,
    missing: u32,
}

impl Detector {
    pub fn step(&mut self, on_microphone: Option<&'static str>) -> Option<Change> {
        if let Some(call) = self.call {
            if on_microphone == Some(call) {
                self.missing = 0;
                return None;
            }
            self.missing += 1;
            if self.missing >= END_AFTER {
                self.call = None;
                self.missing = 0;
                self.seen = None;
                return Some(Change::Ended(call));
            }
            return None;
        }
        let Some(app) = on_microphone else {
            self.seen = None;
            return None;
        };
        let count = match self.seen {
            Some((seen, n)) if seen == app => n + 1,
            _ => 1,
        };
        self.seen = Some((app, count));
        if count >= START_AFTER {
            self.call = Some(app);
            self.missing = 0;
            return Some(Change::Started(app));
        }
        None
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn process(pid: i32, bundle: &str, input: bool, output: bool) -> AudioProcess {
        AudioProcess {
            object: pid as u32 + 1000,
            pid,
            bundle: bundle.into(),
            input,
            output,
        }
    }

    /// Asks the real Core Audio which processes use sound now (read-only,
    /// no permission). `cargo test --lib list_audio_processes -- --ignored --nocapture`
    #[test]
    #[ignore]
    fn list_audio_processes() {
        let list = super::super::capture::audio_processes();
        for p in &list {
            println!(
                "{:>6} {:<45} in:{} out:{} app:{:?}",
                p.pid,
                p.bundle,
                p.input,
                p.output,
                call_app(&p.bundle)
            );
        }
        assert!(!list.is_empty(), "Core Audio listed no process at all");
    }

    #[test]
    fn helpers_count_as_their_app() {
        assert_eq!(call_app("us.zoom.xos"), Some("Zoom"));
        assert_eq!(call_app("com.google.Chrome.helper"), Some("Chrome"));
        assert_eq!(call_app("com.google.Chromecast"), None);
        assert_eq!(call_app("com.apple.Music"), None);
    }

    #[test]
    fn popsicle_on_the_microphone_is_not_a_call() {
        let list = vec![
            process(10, "com.popsicleorpheus.app", true, false),
            process(20, "com.apple.Music", false, true),
        ];
        assert_eq!(app_on_microphone(&list, 10), None);
        let list = vec![process(30, "us.zoom.xos", true, true)];
        assert_eq!(app_on_microphone(&list, 10), Some("Zoom"));
    }

    #[test]
    fn listens_to_the_app_processes_that_play() {
        let list = vec![
            process(1, "com.google.Chrome", true, false),
            process(2, "com.google.Chrome.helper", false, true),
            process(3, "com.apple.Music", false, true),
        ];
        assert_eq!(processes_of(&list, "Chrome", 99), vec![1002]);
        let quiet = vec![process(1, "us.zoom.xos", true, false)];
        assert_eq!(processes_of(&quiet, "Zoom", 99), vec![1001]);
    }

    #[test]
    fn a_call_starts_after_a_moment_and_ends_after_a_pause() {
        let mut d = Detector::default();
        assert_eq!(d.step(Some("Zoom")), None);
        assert_eq!(d.step(Some("Zoom")), Some(Change::Started("Zoom")));
        assert_eq!(d.step(Some("Zoom")), None);
        // A short gap (the mic muted for a moment) isn't the end.
        assert_eq!(d.step(None), None);
        assert_eq!(d.step(Some("Zoom")), None);
        assert_eq!(d.step(None), None);
        assert_eq!(d.step(None), None);
        assert_eq!(d.step(None), Some(Change::Ended("Zoom")));
        // And it can start again.
        assert_eq!(d.step(Some("Zoom")), None);
        assert_eq!(d.step(Some("Zoom")), Some(Change::Started("Zoom")));
    }

    #[test]
    fn a_blip_is_not_a_call() {
        let mut d = Detector::default();
        assert_eq!(d.step(Some("Chrome")), None);
        assert_eq!(d.step(None), None);
        assert_eq!(d.step(Some("Chrome")), None);
        assert_eq!(d.step(None), None);
    }
}
