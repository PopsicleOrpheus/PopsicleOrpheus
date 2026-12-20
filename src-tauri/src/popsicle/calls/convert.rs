//! Audio as it comes from a device (any rate, one or more channels) to what
//! the speech models take: 16 kHz mono.

/// The speech models' sample rate.
pub const RATE: u32 = 16_000;

/// Mixes to mono and resamples to 16 kHz, a buffer at a time, keeping its
/// state between buffers. A moving average a sample-period wide keeps the
/// worst aliasing out before the samples are picked; enough for speech.
pub struct ToSpeech {
    /// Input samples per output sample.
    step: f64,
    /// Where the next output sample falls, in `pending` (fractional).
    pos: f64,
    /// Filtered input not yet passed.
    pending: Vec<f32>,
    /// The moving average's window.
    window: Vec<f32>,
    window_at: usize,
    window_sum: f32,
}

impl ToSpeech {
    pub fn new(input_rate: f64) -> Self {
        let step = (input_rate / RATE as f64).max(1e-6);
        let width = step.round().max(1.0) as usize;
        Self {
            step,
            pos: 0.0,
            pending: Vec::new(),
            window: vec![0.0; width],
            window_at: 0,
            window_sum: 0.0,
        }
    }

    /// `input` is interleaved, `channels` per frame. Appends to `out`.
    pub fn push(&mut self, input: &[f32], channels: usize, out: &mut Vec<f32>) {
        let channels = channels.max(1);
        for frame in input.chunks_exact(channels) {
            let mono = frame.iter().sum::<f32>() / channels as f32;
            let mono = if mono.is_finite() { mono } else { 0.0 };
            self.window_sum += mono - self.window[self.window_at];
            self.window[self.window_at] = mono;
            self.window_at = (self.window_at + 1) % self.window.len();
            self.pending
                .push(self.window_sum / self.window.len() as f32);
        }
        while self.pos + 1.0 < self.pending.len() as f64 {
            let i = self.pos.floor() as usize;
            let frac = (self.pos - i as f64) as f32;
            out.push(self.pending[i] * (1.0 - frac) + self.pending[i + 1] * frac);
            self.pos += self.step;
        }
        let used = (self.pos.floor() as usize).min(self.pending.len());
        self.pending.drain(..used);
        self.pos -= used as f64;
    }
}

/// Rates audio devices run at: a measured rate snaps to the nearest.
const DEVICE_RATES: [f64; 10] = [
    8_000.0, 11_025.0, 16_000.0, 22_050.0, 24_000.0, 32_000.0, 44_100.0, 48_000.0, 88_200.0,
    96_000.0,
];
/// A measurement this close to a device rate is that rate.
const SNAP_SHARE: f64 = 0.04;
/// Listen this long before trusting a rate.
const WARMUP_SECONDS: f64 = 1.0;
/// Then measure in windows this long…
const WINDOW_SECONDS: f64 = 2.0;
/// …and change rate after this many windows in a row agree.
const CONFIRM_WINDOWS: u32 = 2;

/// The device rate a measured one is, if it's close to one.
pub fn snap_rate(measured: f64) -> Option<f64> {
    DEVICE_RATES
        .iter()
        .copied()
        .find(|rate| (measured - rate).abs() <= rate * SNAP_SHARE)
}

/// How fast samples really arrive, whatever the device said when it
/// started. AirPods go from 48 kHz to 24 kHz when a call starts (the
/// headset profile): read at the old rate, a voice comes out twice as fast
/// and half as long, and nobody can understand it.
pub struct RateWatch {
    reported: f64,
    current: Option<f64>,
    window_start: Option<f64>,
    window_samples: usize,
    candidate: Option<(f64, u32)>,
}

impl RateWatch {
    pub fn new(reported: f64) -> Self {
        Self {
            reported,
            current: None,
            window_start: None,
            window_samples: 0,
            candidate: None,
        }
    }

    /// `samples` arrived at `now` (seconds, any clock). The rate to convert
    /// with, when it's first known (after a second) and when it changes.
    pub fn arrived(&mut self, samples: usize, now: f64) -> Option<f64> {
        let Some(start) = self.window_start else {
            // What came with the first buffer was made before `now`.
            self.window_start = Some(now);
            return None;
        };
        self.window_samples += samples;
        let elapsed = now - start;
        let needed = if self.current.is_none() {
            WARMUP_SECONDS
        } else {
            WINDOW_SECONDS
        };
        if elapsed < needed {
            return None;
        }
        let measured = self.window_samples as f64 / elapsed;
        self.window_start = Some(now);
        self.window_samples = 0;
        let snapped = snap_rate(measured);
        let Some(current) = self.current else {
            let rate = snapped.unwrap_or(self.reported);
            self.current = Some(rate);
            return Some(rate);
        };
        match snapped {
            Some(rate) if rate != current => {
                let count = match self.candidate {
                    Some((seen, n)) if seen == rate => n + 1,
                    _ => 1,
                };
                if count >= CONFIRM_WINDOWS {
                    self.candidate = None;
                    self.current = Some(rate);
                    return Some(rate);
                }
                self.candidate = Some((rate, count));
            }
            _ => self.candidate = None,
        }
        None
    }

    /// The rate in use; until it's measured, the one the device said.
    pub fn rate(&self) -> f64 {
        self.current.unwrap_or(self.reported)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn tone(rate: f64, hz: f64, seconds: f64, channels: usize) -> Vec<f32> {
        let frames = (rate * seconds) as usize;
        (0..frames)
            .flat_map(|i| {
                let v = (2.0 * std::f64::consts::PI * hz * i as f64 / rate).sin() as f32 * 0.5;
                std::iter::repeat_n(v, channels)
            })
            .collect()
    }

    #[test]
    fn a_second_of_48k_stereo_is_a_second_at_16k() {
        let mut conv = ToSpeech::new(48_000.0);
        let mut out = Vec::new();
        // In uneven buffers, as a device delivers them.
        let input = tone(48_000.0, 440.0, 1.0, 2);
        for chunk in input.chunks(2 * 511) {
            conv.push(chunk, 2, &mut out);
        }
        assert!((out.len() as i64 - 16_000).abs() <= 2, "{}", out.len());
    }

    #[test]
    fn a_voice_frequency_survives() {
        let mut conv = ToSpeech::new(44_100.0);
        let mut out = Vec::new();
        conv.push(&tone(44_100.0, 300.0, 1.0, 1), 1, &mut out);
        // Zero crossings of a 300 Hz tone over about a second: about 600.
        let crossings = out
            .windows(2)
            .filter(|w| (w[0] >= 0.0) != (w[1] >= 0.0))
            .count();
        assert!((560..640).contains(&crossings), "{crossings}");
        let peak = out.iter().fold(0.0f32, |m, v| m.max(v.abs()));
        assert!(peak > 0.4, "{peak}");
    }

    /// Buffers of 10 ms at `rate`, from `from` to `to` seconds; what the
    /// watch says along the way.
    fn feed(watch: &mut RateWatch, rate: f64, from: f64, to: f64) -> Vec<f64> {
        let mut said = Vec::new();
        let mut t = from;
        while t < to {
            if let Some(r) = watch.arrived((rate / 100.0) as usize, t) {
                said.push(r);
            }
            t += 0.01;
        }
        said
    }

    #[test]
    fn airpods_at_24k_while_saying_48k_are_read_at_24k() {
        let mut watch = RateWatch::new(48_000.0);
        assert_eq!(feed(&mut watch, 24_000.0, 0.0, 3.0), vec![24_000.0]);
        assert_eq!(watch.rate(), 24_000.0);
    }

    #[test]
    fn a_steady_device_keeps_its_rate() {
        let mut watch = RateWatch::new(48_000.0);
        assert_eq!(feed(&mut watch, 48_000.0, 0.0, 20.0), vec![48_000.0]);
    }

    #[test]
    fn a_rate_change_mid_call_is_followed() {
        let mut watch = RateWatch::new(48_000.0);
        assert_eq!(feed(&mut watch, 48_000.0, 0.0, 5.0), vec![48_000.0]);
        // The call starts: the headset profile, 24 kHz.
        let said = feed(&mut watch, 24_000.0, 5.0, 12.0);
        assert_eq!(said, vec![24_000.0]);
    }

    #[test]
    fn a_short_gap_is_not_a_new_rate() {
        let mut watch = RateWatch::new(48_000.0);
        feed(&mut watch, 48_000.0, 0.0, 5.0);
        // Half a second of nothing (the device switching), then as before.
        let mut said = feed(&mut watch, 48_000.0, 5.5, 15.0);
        said.retain(|r| *r != 48_000.0);
        assert!(said.is_empty(), "{said:?}");
        assert_eq!(watch.rate(), 48_000.0);
    }

    #[test]
    fn rates_snap_to_device_rates() {
        assert_eq!(snap_rate(47_100.0), Some(48_000.0));
        assert_eq!(snap_rate(23_800.0), Some(24_000.0));
        assert_eq!(snap_rate(30_000.0), None);
    }

    #[test]
    fn already_16k_mono_passes_through() {
        let mut conv = ToSpeech::new(16_000.0);
        let mut out = Vec::new();
        let input = tone(16_000.0, 200.0, 0.5, 1);
        conv.push(&input, 1, &mut out);
        assert!((out.len() as i64 - input.len() as i64).abs() <= 1);
        assert!((out[100] - input[100]).abs() < 1e-4);
    }
}
