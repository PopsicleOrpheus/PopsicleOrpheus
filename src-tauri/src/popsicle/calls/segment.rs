//! A call track cut into what was said, one stretch of speech at a time, as
//! it is recorded: each one can be transcribed while the call goes on, and
//! knows when it started (for "who spoke when").

use super::convert::RATE;

const fn ms(ms: usize) -> usize {
    ms * RATE as usize / 1000
}

/// Kept from before the first voiced frame, so a word's start isn't cut.
const PREROLL: usize = ms(300);
/// This much quiet ends what was being said.
const END_SILENCE: usize = ms(800);
/// Quiet kept after the last voiced frame.
const TAIL: usize = ms(250);
/// A stretch this long is cut anyway (a model takes ~30 s at most).
const MAX_LENGTH: usize = ms(25_000);
/// Less voice than this is a cough or a click, not speech.
const MIN_VOICED: usize = ms(250);

/// What was said, from `start` (samples since the track started).
#[derive(Debug, Clone, PartialEq)]
pub struct Segment {
    pub start: usize,
    pub samples: Vec<f32>,
}

impl Segment {
    pub fn start_ms(&self) -> u64 {
        (self.start as u64 * 1000) / RATE as u64
    }

    pub fn end_ms(&self) -> u64 {
        ((self.start + self.samples.len()) as u64 * 1000) / RATE as u64
    }
}

/// Feeds 16 kHz mono samples through a voice detector (`is_voice`, called
/// on frames of `frame` samples) and hands out each finished segment.
pub struct Segmenter<V: FnMut(&[f32]) -> bool> {
    is_voice: V,
    frame: usize,
    /// Samples not yet a whole frame.
    pending: Vec<f32>,
    /// Where the next frame starts, in samples since the track started.
    position: usize,
    preroll: Vec<f32>,
    current: Option<Segment>,
    voiced: usize,
    silence: usize,
    /// This much quiet ends what was being said (END_SILENCE unless set).
    end_silence: usize,
    /// Longer than this, what's being said is handed out anyway
    /// (MAX_LENGTH unless set).
    max_length: usize,
}

impl<V: FnMut(&[f32]) -> bool> Segmenter<V> {
    pub fn new(frame: usize, is_voice: V) -> Self {
        Self {
            is_voice,
            frame: frame.max(1),
            pending: Vec::new(),
            position: 0,
            preroll: Vec::new(),
            current: None,
            voiced: 0,
            silence: 0,
            end_silence: END_SILENCE,
            max_length: MAX_LENGTH,
        }
    }

    /// Hands out what's being said only after `ms_long` (a voice command
    /// said in one long breath stays one piece).
    pub fn with_max_length(mut self, ms_long: usize) -> Self {
        self.max_length = ms(ms_long);
        self
    }

    /// Ends what was being said after `ms` of quiet instead (a voice command
    /// wants a quicker answer than a call's transcript).
    pub fn with_end_silence(mut self, ms_quiet: usize) -> Self {
        self.end_silence = ms(ms_quiet);
        self
    }

    pub fn push(&mut self, samples: &[f32]) -> Vec<Segment> {
        self.pending.extend_from_slice(samples);
        let mut done = Vec::new();
        let whole = self.pending.len() / self.frame * self.frame;
        let frames: Vec<f32> = self.pending.drain(..whole).collect();
        for frame in frames.chunks(self.frame) {
            if let Some(segment) = self.step(frame) {
                done.push(segment);
            }
        }
        done
    }

    /// The end of the track: what was being said when it stopped.
    pub fn finish(&mut self) -> Option<Segment> {
        let rest = std::mem::take(&mut self.pending);
        if let Some(current) = self.current.as_mut() {
            current.samples.extend_from_slice(&rest);
        }
        self.close(false)
    }

    fn step(&mut self, frame: &[f32]) -> Option<Segment> {
        let start = self.position;
        self.position += frame.len();
        let voice = (self.is_voice)(frame);
        let Some(current) = self.current.as_mut() else {
            if voice {
                let mut samples = std::mem::take(&mut self.preroll);
                let from = start - samples.len();
                samples.extend_from_slice(frame);
                self.current = Some(Segment {
                    start: from,
                    samples,
                });
                self.voiced = frame.len();
                self.silence = 0;
            } else {
                self.preroll.extend_from_slice(frame);
                let extra = self.preroll.len().saturating_sub(PREROLL);
                self.preroll.drain(..extra);
            }
            return None;
        };
        current.samples.extend_from_slice(frame);
        if voice {
            self.voiced += frame.len();
            self.silence = 0;
        } else {
            self.silence += frame.len();
        }
        if self.silence >= self.end_silence {
            self.close(true)
        } else if current.samples.len() >= self.max_length {
            self.close(false)
        } else {
            None
        }
    }

    /// Ends the current segment (trimming the quiet at its end) and returns
    /// it if there was enough voice in it.
    fn close(&mut self, trim: bool) -> Option<Segment> {
        let mut segment = self.current.take()?;
        if trim {
            let cut = self.silence.saturating_sub(TAIL).min(segment.samples.len());
            let keep = segment.samples.len() - cut;
            // The quiet trimmed off can be the next segment's lead-in.
            let tail = segment.samples.split_off(keep);
            self.preroll = tail[tail.len().saturating_sub(PREROLL)..].to_vec();
        }
        let voiced = std::mem::take(&mut self.voiced);
        self.silence = 0;
        (voiced >= MIN_VOICED).then_some(segment)
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    const FRAME: usize = 256;

    /// Loud = voice, for the tests.
    fn loud(frame: &[f32]) -> bool {
        frame.iter().map(|s| s.abs()).sum::<f32>() / frame.len() as f32 > 0.1
    }

    fn voice(len_ms: usize) -> Vec<f32> {
        vec![0.5; ms(len_ms)]
    }

    fn quiet(len_ms: usize) -> Vec<f32> {
        vec![0.0; ms(len_ms)]
    }

    #[test]
    fn two_sentences_with_a_pause_are_two_segments() {
        let mut s = Segmenter::new(FRAME, loud);
        let mut out = Vec::new();
        for part in [
            quiet(1000),
            voice(1500),
            quiet(1200),
            voice(800),
            quiet(100),
        ] {
            out.extend(s.push(&part));
        }
        out.extend(s.finish());
        assert_eq!(
            out.len(),
            2,
            "{:?}",
            out.iter()
                .map(|x| (x.start_ms(), x.end_ms()))
                .collect::<Vec<_>>()
        );
        // The first starts a little before the voice (pre-roll), at ~1 s.
        assert!(
            (650..=1000).contains(&out[0].start_ms()),
            "{}",
            out[0].start_ms()
        );
        // It ends a quarter second after the voice stopped.
        assert!(
            (2700..=2800).contains(&out[0].end_ms()),
            "{}",
            out[0].end_ms()
        );
        // The second starts around 3.7 s.
        assert!(
            (3350..=3700).contains(&out[1].start_ms()),
            "{}",
            out[1].start_ms()
        );
    }

    #[test]
    fn a_short_pause_does_not_split() {
        let mut s = Segmenter::new(FRAME, loud);
        let mut out = s.push(&[voice(1000), quiet(400), voice(1000), quiet(1000)].concat());
        out.extend(s.finish());
        assert_eq!(out.len(), 1);
    }

    #[test]
    fn a_click_is_not_speech() {
        let mut s = Segmenter::new(FRAME, loud);
        let mut out = s.push(&[quiet(500), voice(100), quiet(1500)].concat());
        out.extend(s.finish());
        assert!(out.is_empty());
    }

    #[test]
    fn a_long_monologue_is_cut_and_the_end_kept() {
        let mut s = Segmenter::new(FRAME, loud);
        let mut out = s.push(&voice(60_000));
        out.extend(s.finish());
        assert_eq!(out.len(), 3);
        let total: usize = out.iter().map(|x| x.samples.len()).sum();
        assert!(total >= ms(60_000) - FRAME);
        // Back to back.
        assert_eq!(out[1].start, out[0].start + out[0].samples.len());
    }

    #[test]
    fn audio_in_odd_buffers_gives_the_same_cut() {
        let audio = [quiet(700), voice(1200), quiet(1000)].concat();
        let mut whole = Segmenter::new(FRAME, loud);
        let mut a = whole.push(&audio);
        a.extend(whole.finish());
        let mut bits = Segmenter::new(FRAME, loud);
        let mut b = Vec::new();
        for chunk in audio.chunks(333) {
            b.extend(bits.push(chunk));
        }
        b.extend(bits.finish());
        assert_eq!(a, b);
    }

    #[test]
    fn a_longer_piece_when_asked() {
        // 30 s of speech: cut at 25 s by default, whole with a longer limit.
        let speech = vec![1.0f32; ms(30_000)];
        let mut short = Segmenter::new(160, |f: &[f32]| f[0] > 0.5);
        let pieces = short.push(&speech);
        assert_eq!(pieces.len(), 1);
        let mut long = Segmenter::new(160, |f: &[f32]| f[0] > 0.5).with_max_length(60_000);
        assert!(long.push(&speech).is_empty());
    }
}
