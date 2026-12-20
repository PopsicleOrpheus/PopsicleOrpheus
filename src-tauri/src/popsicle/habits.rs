//! Typing by hand, for Popsicle on the screen (Paolo, 25 Nov): the more you
//! type, the grumpier it gets; a pause of more than 5 seconds and it's
//! sunny again, and says how much time dictating would have saved.
//!
//! Only counts, never what's typed: how many keys (the window server's own
//! counter of key presses), and how many words, from how many times the
//! space bar or return went down (their state, polled). Keys pressed with
//! ⌘ or ctrl held (shortcuts) and arrows aren't typing and don't count; a
//! deletion takes one key back. No permission is asked; if macOS doesn't tell the space
//! bar's state, words are estimated from the keys (about 5.5 a word).
//! The page decides what to do with it (`buddy/Buddy.tsx`, "typing"), and
//! only while Popsicle is on the screen.

use std::time::{Duration, Instant};

use log::warn;
use serde::Serialize;
use tauri::{AppHandle, Emitter};
use tauri_plugin_store::StoreExt;

/// To Popsicle on the screen, every second while you type and once when
/// you stop: `{ typing, seconds, keys, words }`, the typing in a row so far
/// (or, with `typing` false, all of it).
const TYPING_EVENT: &str = "popsicle-typing";

/// How often the keys are counted, and told.
const TICK: Duration = Duration::from_secs(1);
/// While typing, how often the space bar, return, arrows and ⌘ are looked
/// at (a key stays down about 80 ms).
const POLL: Duration = Duration::from_millis(25);
/// Keys in a second that count as typing.
const TYPING_KEYS: u64 = 2;
/// A pause this long ends the typing in a row (Paolo: 5 seconds).
const GAP: Duration = Duration::from_secs(5);
/// Keys a word, when the words can't be counted.
const KEYS_A_WORD: f64 = 5.5;
/// With this many keys and not one space, the space bar can't be seen:
/// estimate the words from the keys.
const BLIND_AFTER: u64 = 12;

#[derive(Clone, Copy, Debug, PartialEq, Serialize)]
pub struct Typing {
    pub typing: bool,
    pub seconds: u64,
    pub keys: u64,
    pub words: u64,
}

/// One second of typing: the keys that wrote something, the words ended
/// (space, return, tab), and whether some were typed after the last end.
#[derive(Clone, Copy, Debug, Default, PartialEq)]
struct Second {
    keys: u64,
    ends: u64,
    /// Keys typed after the last word end, at the end of the second (a word
    /// still being written).
    open: bool,
}

/// Typing in a row: when it started, the keys and words so far, the last
/// second with typing in it.
#[derive(Default)]
struct Streak {
    since: Option<Instant>,
    keys: u64,
    ends: u64,
    open: bool,
    last: Option<Instant>,
}

impl Streak {
    fn words(&self) -> u64 {
        if self.ends == 0 && self.keys >= BLIND_AFTER {
            return (self.keys as f64 / KEYS_A_WORD).round() as u64;
        }
        self.ends + u64::from(self.open)
    }

    fn told(&self, typing: bool, until: Instant) -> Typing {
        let since = self.since.unwrap_or(until);
        Typing {
            typing,
            // The last second counts too: a burst of one second is one.
            seconds: until.duration_since(since).as_secs() + 1,
            keys: self.keys,
            words: self.words(),
        }
    }

    /// One second, at `now`: what to tell, if anything (while typing, and
    /// once when it's over).
    fn tick(&mut self, s: Second, now: Instant) -> Option<Typing> {
        if s.keys > 0 || s.ends > 0 {
            self.keys += s.keys;
            self.ends += s.ends;
            if s.keys > 0 {
                self.open = s.open;
            }
        }
        if s.keys >= TYPING_KEYS {
            self.since.get_or_insert(now);
            self.last = Some(now);
            return Some(self.told(true, now));
        }
        let last = self.last?;
        if now.duration_since(last) <= GAP {
            return None;
        }
        let done = self.told(false, last);
        *self = Streak::default();
        Some(done)
    }
}

/// Counts one second's keys from quick looks at the keyboard's state.
#[derive(Default)]
struct Watch {
    second: Second,
    /// Which watched keys were down at the last look.
    down: [bool; WATCHED.len()],
}

/// Keys watched: what they are.
#[derive(Clone, Copy, PartialEq)]
enum Kind {
    /// Ends a word, and writes (space, return, tab).
    End,
    /// Doesn't write (arrows).
    Not,
    /// Takes back what was written (delete, forward delete).
    Delete,
}

/// Mac key codes: space, return, keypad enter, tab; delete, forward delete;
/// the four arrows.
const WATCHED: [(u16, Kind); 10] = [
    (49, Kind::End),
    (36, Kind::End),
    (76, Kind::End),
    (48, Kind::End),
    (51, Kind::Delete),
    (117, Kind::Delete),
    (123, Kind::Not),
    (124, Kind::Not),
    (125, Kind::Not),
    (126, Kind::Not),
];

impl Watch {
    /// One look: `pressed` keys since the last one, which watched keys are
    /// down, and whether ⌘ or ctrl is held.
    fn look(&mut self, pressed: u64, down: [bool; WATCHED.len()], shortcut: bool) {
        let mut ends = 0;
        let mut not = 0;
        let mut deleted = 0;
        for (i, (_, kind)) in WATCHED.iter().enumerate() {
            if down[i] && !self.down[i] {
                match kind {
                    Kind::End => ends += 1,
                    Kind::Not => not += 1,
                    Kind::Delete => deleted += 1,
                }
            }
        }
        self.down = down;
        if shortcut {
            return;
        }
        let writing = pressed.saturating_sub(not + deleted);
        // A deletion takes back a key typed before.
        self.second.keys = (self.second.keys + writing).saturating_sub(deleted);
        self.second.ends += ends;
        if writing > ends {
            self.second.open = true;
        } else if ends > 0 {
            self.second.open = false;
        }
    }

    fn take(&mut self) -> Second {
        let s = self.second;
        // A word still open stays open into the next second.
        self.second = Second {
            open: s.open,
            ..Second::default()
        };
        s
    }
}

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceCounterForEventType(source: i32, event_type: u32) -> u32;
    fn CGEventSourceKeyState(source: i32, key: u16) -> bool;
    fn CGEventSourceFlagsState(source: i32) -> u64;
}

/// Combined session state.
#[cfg(target_os = "macos")]
const SESSION: i32 = 0;

/// Key presses seen by the window server since it started (a count only).
fn key_presses() -> u64 {
    #[cfg(target_os = "macos")]
    {
        // Key down (10).
        // SAFETY: a plain CoreGraphics query, no pointers.
        u64::from(unsafe { CGEventSourceCounterForEventType(SESSION, 10) })
    }
    #[cfg(not(target_os = "macos"))]
    0
}

/// Which watched keys are down now.
fn watched_down() -> [bool; WATCHED.len()] {
    let mut down = [false; WATCHED.len()];
    #[cfg(target_os = "macos")]
    for (i, (code, _)) in WATCHED.iter().enumerate() {
        // SAFETY: a plain CoreGraphics query, no pointers.
        down[i] = unsafe { CGEventSourceKeyState(SESSION, *code) };
    }
    down
}

/// ⌘ or ctrl held: what's pressed now is a shortcut.
fn shortcut_held() -> bool {
    #[cfg(target_os = "macos")]
    {
        const COMMAND: u64 = 1 << 20;
        const CONTROL: u64 = 1 << 18;
        // SAFETY: a plain CoreGraphics query, no pointers.
        let flags = unsafe { CGEventSourceFlagsState(SESSION) };
        flags & (COMMAND | CONTROL) != 0
    }
    #[cfg(not(target_os = "macos"))]
    false
}

/// The switch in Settings → Mascot ("buddyHelps", on unless turned off).
fn switched_on(app: &AppHandle) -> bool {
    app.store(super::STORE_FILE)
        .ok()
        .and_then(|s| s.get("buddyHelps"))
        .and_then(|v| v.as_bool())
        != Some(false)
}

/// Whether to count now: Popsicle is on the screen and the switch is on.
/// Otherwise nothing is looked at (Giacomo's and Claude's reviews: it
/// watched the keyboard 40 times a second with the switch off).
fn wanted(app: &AppHandle) -> bool {
    super::buddy::is_shown() && switched_on(app)
}

/// At startup: counts the keys in the background, only while wanted.
pub fn init(app: &AppHandle) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-typing".into())
        .spawn(move || {
            let mut streak = Streak::default();
            let mut watch = Watch::default();
            let mut seen = 0;
            let mut second = Instant::now();
            // Counting (re)starts from the keys pressed by then.
            let mut fresh = true;
            loop {
                if !wanted(&app) {
                    // Off: nothing counted; it starts afresh when back on.
                    streak = Streak::default();
                    watch = Watch::default();
                    fresh = true;
                    std::thread::sleep(TICK);
                    continue;
                }
                if fresh {
                    // Back on: what was typed meanwhile isn't counted.
                    fresh = false;
                    seen = key_presses();
                    second = Instant::now();
                }
                // Quick looks only while something is being typed; else one
                // look a second, at the counter alone.
                let busy = streak.last.is_some() || watch.second.keys > 0;
                std::thread::sleep(if busy { POLL } else { TICK });
                let count = key_presses();
                let pressed = count.saturating_sub(seen);
                seen = count;
                if busy || pressed > 0 {
                    watch.look(pressed, watched_down(), shortcut_held());
                }
                let now = Instant::now();
                if now.duration_since(second) < TICK {
                    continue;
                }
                second = now;
                let Some(told) = streak.tick(watch.take(), now) else {
                    continue;
                };
                if let Err(e) = app.emit_to(super::buddy::BUDDY_LABEL, TYPING_EVENT, told) {
                    warn!("Popsicle typing: failed to tell Popsicle: {e}");
                }
            }
        });
    if let Err(e) = spawned {
        warn!("Popsicle typing: failed to start: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn sec(keys: u64, ends: u64, open: bool) -> Second {
        Second { keys, ends, open }
    }

    #[test]
    fn typing_in_a_row_adds_up_and_ends_after_five_seconds() {
        let start = Instant::now();
        let at = |s: u64| start + Duration::from_secs(s);
        let mut streak = Streak::default();
        // Nothing typed: nothing to say.
        assert_eq!(streak.tick(Second::default(), at(0)), None);
        assert_eq!(
            streak.tick(sec(6, 1, true), at(1)),
            Some(Typing {
                typing: true,
                seconds: 1,
                keys: 6,
                words: 2
            })
        );
        assert_eq!(
            streak
                .tick(sec(5, 1, false), at(2))
                .map(|t| (t.seconds, t.words)),
            Some((2, 2))
        );
        // A short pause (thinking): nothing new, still the same streak.
        assert_eq!(streak.tick(sec(1, 0, true), at(5)), None);
        assert_eq!(
            streak
                .tick(sec(4, 1, false), at(6))
                .map(|t| (t.seconds, t.keys, t.words)),
            Some((6, 16, 3))
        );
        // Five seconds aren't a pause yet; six are: over, with all of it.
        assert_eq!(streak.tick(Second::default(), at(11)), None);
        assert_eq!(
            streak.tick(Second::default(), at(12)),
            Some(Typing {
                typing: false,
                seconds: 6,
                keys: 16,
                words: 3
            })
        );
        assert_eq!(streak.tick(Second::default(), at(13)), None);
    }

    #[test]
    fn without_the_space_bar_words_come_from_the_keys() {
        let start = Instant::now();
        let mut streak = Streak::default();
        let told = streak.tick(sec(55, 0, true), start).unwrap();
        assert_eq!(told.words, 10);
        // A short word alone is one word, not an estimate.
        let mut streak = Streak::default();
        assert_eq!(streak.tick(sec(4, 0, true), start).unwrap().words, 1);
    }

    #[test]
    fn spaces_end_words_and_arrows_shortcuts_and_deletes_do_not_count() {
        let none = [false; WATCHED.len()];
        let mut space = none;
        space[0] = true;
        let mut delete = none;
        delete[4] = true;
        let mut w = Watch::default();
        // "ciao " : four letters, then the space (pressed and released).
        w.look(4, none, false);
        w.look(1, space, false);
        w.look(0, none, false);
        // "mo", one deleted.
        w.look(2, none, false);
        w.look(1, delete, false);
        w.look(0, none, false);
        // ⌘C, ⌘V: shortcuts.
        w.look(2, none, true);
        assert_eq!(w.take(), sec(6, 1, true));
        // The open word carries on into the next second.
        assert_eq!(w.take(), sec(0, 0, true));
    }
}
