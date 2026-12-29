//! One language for a whole call.
//!
//! With Auto, every piece of a call was given its own language, and on a
//! second or two of call audio (compressed, through earphones) detection is
//! close to a coin toss: in an Italian call of 28 Dec a third of the pieces
//! came out "English", most under 5 s, and the speech model then wrote an
//! English sentence nobody said. So the pieces vote, weighted by their
//! length; once enough speech agrees on one language the call is locked in
//! it, the pieces already done in another one are transcribed again, and
//! the rest run in it without detecting. A call that really mixes two
//! languages never agrees enough, and keeps one language a piece.

use crate::language_detection::{LanguageDecision, LanguageSource};

/// Seconds of voted speech before the call can be locked.
const ENOUGH_SECONDS: f64 = 45.0;
/// How much of the voted speech the winner needs.
const MAJORITY: f64 = 0.65;
/// Past this much speech with no majority, the call mixes languages.
const MIXED_AFTER_SECONDS: f64 = 180.0;
/// At the end of a short call: the least speech a lock is decided on.
const LEAST_SECONDS: f64 = 8.0;

#[derive(Debug, Default)]
pub struct CallLanguage {
    votes: Vec<(String, f64)>,
    locked: Option<String>,
    mixed: bool,
}

impl CallLanguage {
    /// The call's language, once decided.
    pub fn locked(&self) -> Option<&str> {
        self.locked.as_deref()
    }

    /// Still deciding: pieces done in the meantime may have to go again.
    pub fn deciding(&self) -> bool {
        self.locked.is_none() && !self.mixed
    }

    /// One piece's language, `seconds` long. Only Handy's detector votes:
    /// a language the person chose isn't a guess. Returns the language the
    /// call is locked in, the one time it gets locked.
    pub fn vote(&mut self, decision: Option<&LanguageDecision>, seconds: f64) -> Option<String> {
        if !self.deciding() {
            return None;
        }
        let Some(LanguageDecision {
            language: Some(language),
            source: LanguageSource::Detected,
        }) = decision
        else {
            return None;
        };
        match self.votes.iter_mut().find(|(l, _)| l == language) {
            Some((_, total)) => *total += seconds.max(0.0),
            None => self.votes.push((language.clone(), seconds.max(0.0))),
        }
        let total = self.total();
        if total < ENOUGH_SECONDS {
            return None;
        }
        if let Some(winner) = self.winner() {
            self.locked = Some(winner.clone());
            return Some(winner);
        }
        if total >= MIXED_AFTER_SECONDS {
            self.mixed = true;
        }
        None
    }

    /// The call is over: a short one is locked on what it has, if it agrees.
    pub fn finish(&mut self) -> Option<String> {
        if !self.deciding() || self.total() < LEAST_SECONDS {
            return None;
        }
        let winner = self.winner()?;
        self.locked = Some(winner.clone());
        Some(winner)
    }

    /// The language most of the call was in, locked or not.
    pub fn main(&self) -> Option<&str> {
        if let Some(locked) = &self.locked {
            return Some(locked);
        }
        self.votes
            .iter()
            .max_by(|a, b| a.1.total_cmp(&b.1))
            .map(|(l, _)| l.as_str())
    }

    fn total(&self) -> f64 {
        self.votes.iter().map(|(_, s)| s).sum()
    }

    fn winner(&self) -> Option<String> {
        let total = self.total();
        let (language, seconds) = self.votes.iter().max_by(|a, b| a.1.total_cmp(&b.1))?;
        (total > 0.0 && seconds / total >= MAJORITY).then(|| language.clone())
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn detected(language: &str) -> LanguageDecision {
        LanguageDecision {
            language: Some(language.to_string()),
            source: LanguageSource::Detected,
        }
    }

    #[test]
    fn an_italian_call_with_stray_english_pieces_is_locked_in_italian() {
        let mut call = CallLanguage::default();
        let mut locked = None;
        // The 28 Dec pattern: long Italian pieces, short "English" ones.
        for i in 0..40 {
            let (language, seconds) = if i % 3 == 0 { ("en", 1.5) } else { ("it", 4.0) };
            if let Some(l) = call.vote(Some(&detected(language)), seconds) {
                locked = Some(l);
                break;
            }
        }
        assert_eq!(locked.as_deref(), Some("it"));
        assert_eq!(call.locked(), Some("it"));
        // Locked: no more votes, and nothing locks again.
        assert_eq!(call.vote(Some(&detected("en")), 60.0), None);
        assert_eq!(call.finish(), None);
    }

    #[test]
    fn nothing_is_locked_on_too_little_speech() {
        let mut call = CallLanguage::default();
        assert_eq!(call.vote(Some(&detected("it")), 20.0), None);
        assert_eq!(call.vote(Some(&detected("it")), 20.0), None);
        assert!(call.deciding());
        assert_eq!(call.vote(Some(&detected("it")), 6.0).as_deref(), Some("it"));
    }

    #[test]
    fn a_call_in_two_languages_stays_one_language_a_piece() {
        let mut call = CallLanguage::default();
        for _ in 0..20 {
            assert_eq!(call.vote(Some(&detected("it")), 5.0), None);
            assert_eq!(call.vote(Some(&detected("en")), 5.0), None);
        }
        assert!(!call.deciding());
        assert_eq!(call.finish(), None);
        assert_eq!(call.locked(), None);
    }

    #[test]
    fn a_short_call_is_locked_when_it_ends() {
        let mut call = CallLanguage::default();
        call.vote(Some(&detected("en")), 12.0);
        call.vote(Some(&detected("it")), 2.0);
        assert_eq!(call.finish().as_deref(), Some("en"));
        assert_eq!(call.main(), Some("en"));
    }

    #[test]
    fn a_chosen_language_doesnt_vote() {
        let mut call = CallLanguage::default();
        let chosen = LanguageDecision {
            language: Some("it".into()),
            source: LanguageSource::Selected,
        };
        assert_eq!(call.vote(Some(&chosen), 100.0), None);
        assert_eq!(call.vote(None, 100.0), None);
        assert_eq!(call.finish(), None);
        assert_eq!(call.main(), None);
    }
}
