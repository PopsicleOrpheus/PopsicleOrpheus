//! "It's noisy here": while dictating, steady sound with no voice in it (a
//! fan, traffic, music) makes the mascot wince. Loudness alone can't tell
//! that from someone talking; the voice detector (VAD) Handy already runs on
//! every frame of the recording can. The bar gets `true` when it starts and
//! `false` when it's over.

use std::sync::{Mutex, OnceLock};

use log::{debug, warn};
use tauri::{AppHandle, Emitter};

use super::BAR_LABEL;

/// `bool`, to the bar: steady noise and no voice, right now.
const NOISE_EVENT: &str = "popsicle-noise";
const SAMPLE_RATE: f32 = 16_000.0;
/// A frame louder than this (RMS, about -42 dBFS) has sound in it: well
/// above a quiet room, below a voice at a normal distance.
const LOUD_RMS: f32 = 0.008;
/// How many seconds the averages look back.
const WINDOW_SECONDS: f32 = 2.5;
/// Never before this much recording: the averages need to fill up.
const SETTLE_SECONDS: f32 = 3.0;

struct Meter {
    /// Share of recent frames with sound in them (0–1).
    loud: f32,
    /// Share of recent frames the voice detector called speech (0–1).
    speech: f32,
    seconds: f32,
    noisy: bool,
}

static METER: Mutex<Meter> = Mutex::new(Meter {
    loud: 0.0,
    speech: 0.0,
    seconds: 0.0,
    noisy: false,
});
static APP: OnceLock<AppHandle> = OnceLock::new();

pub fn init(app: &AppHandle) {
    let _ = APP.set(app.clone());
}

fn tell_bar(noisy: bool) {
    debug!(
        "Popsicle: noise without voice {}",
        if noisy { "on" } else { "over" }
    );
    if let Some(app) = APP.get() {
        if let Err(e) = app.emit_to(BAR_LABEL, NOISE_EVENT, noisy) {
            warn!("Popsicle: failed to tell the bar about the noise: {e}");
        }
    }
}

/// A recording starts: nothing heard yet.
pub fn reset() {
    let was_noisy = METER
        .lock()
        .map(|mut m| {
            let was = m.noisy;
            *m = Meter {
                loud: 0.0,
                speech: 0.0,
                seconds: 0.0,
                noisy: false,
            };
            was
        })
        .unwrap_or(false);
    if was_noisy {
        tell_bar(false);
    }
}

/// One frame of the recording (16 kHz mono), and whether the voice
/// detector heard speech in it. Called on the audio thread: cheap.
pub fn observe(frame: &[f32], speech: bool) {
    if frame.is_empty() {
        return;
    }
    let rms = (frame.iter().map(|s| s * s).sum::<f32>() / frame.len() as f32).sqrt();
    let seconds = frame.len() as f32 / SAMPLE_RATE;
    let changed = {
        let Ok(mut m) = METER.lock() else {
            return;
        };
        let step = (seconds / WINDOW_SECONDS).min(1.0);
        m.loud += step * (f32::from(u8::from(rms > LOUD_RMS)) - m.loud);
        m.speech += step * (f32::from(u8::from(speech)) - m.speech);
        m.seconds += seconds;
        let next = next_state(m.noisy, m.loud, m.speech, m.seconds);
        let changed = next != m.noisy;
        m.noisy = next;
        changed.then_some(next)
    };
    if let Some(noisy) = changed {
        tell_bar(noisy);
    }
}

/// Noisy once nearly every frame has sound and almost none has a voice; it
/// takes clearly less sound, or a voice, to call it over (no flicker).
fn next_state(noisy: bool, loud: f32, speech: f32, seconds: f32) -> bool {
    if seconds < SETTLE_SECONDS {
        return false;
    }
    if noisy {
        !(loud < 0.4 || speech > 0.35)
    } else {
        loud > 0.75 && speech < 0.12
    }
}

#[cfg(test)]
mod tests {
    use super::next_state;

    #[test]
    fn steady_sound_without_a_voice_is_noise() {
        assert!(next_state(false, 0.9, 0.05, 5.0));
        // Someone talking over it: not "noise".
        assert!(!next_state(false, 0.9, 0.6, 5.0));
        // A quiet room: not noise either (that's "speak up").
        assert!(!next_state(false, 0.1, 0.0, 5.0));
        // Too early to tell.
        assert!(!next_state(false, 0.9, 0.0, 1.0));
    }

    #[test]
    fn it_takes_a_clear_change_to_end() {
        assert!(next_state(true, 0.6, 0.2, 9.0));
        assert!(!next_state(true, 0.3, 0.0, 9.0));
        assert!(!next_state(true, 0.9, 0.5, 9.0));
    }
}
