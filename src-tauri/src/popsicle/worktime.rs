//! How long you've been working: time with the keyboard or mouse in use
//! anywhere on the Mac, back to zero after a real pause. After an hour and
//! a half in a row, Popsicle on the screen (buddy.rs) stretches and
//! suggests a short break, once; the next one an hour and a half later.

use std::sync::Mutex;
use std::time::Duration;

use log::{info, warn};
use tauri::{AppHandle, Emitter};

/// Popsicle on the screen: time for a break (minutes at work so far).
const BREAK_EVENT: &str = "popsicle-break";
/// At work this long without a pause: a break is suggested.
const BREAK_AFTER_MIN: f64 = 90.0;
/// How often the keyboard and mouse are checked.
const TICK: Duration = Duration::from_secs(30);
/// Used in the last this many seconds: at work.
const ACTIVE_WITHIN: f64 = 120.0;
/// Untouched this long: a real pause, the count starts again.
const PAUSE_AFTER: f64 = 600.0;

/// Seconds of work in a row, and where the count was at the last
/// suggestion.
struct Work {
    seconds: f64,
    told_at: f64,
}

static WORK: Mutex<Work> = Mutex::new(Work {
    seconds: 0.0,
    told_at: 0.0,
});

#[cfg(target_os = "macos")]
#[link(name = "CoreGraphics", kind = "framework")]
extern "C" {
    fn CGEventSourceSecondsSinceLastEventType(source: i32, event_type: u32) -> f64;
}

/// Seconds since the last key or mouse event anywhere on the Mac.
fn idle_seconds() -> f64 {
    #[cfg(target_os = "macos")]
    {
        // Combined session state (0), any input event (!0).
        // SAFETY: a plain CoreGraphics query, no pointers.
        unsafe { CGEventSourceSecondsSinceLastEventType(0, u32::MAX) }
    }
    #[cfg(not(target_os = "macos"))]
    0.0
}

/// One check: at work adds up, a real pause starts the count again.
fn tally(work: &mut Work, idle: f64, tick: f64) {
    if idle < ACTIVE_WITHIN {
        work.seconds += tick;
    } else if idle > PAUSE_AFTER {
        work.seconds = 0.0;
        work.told_at = 0.0;
    }
}

/// Time for a break: an hour and a half at work since the last one (or
/// since the start). Marks it told.
fn break_due(work: &mut Work) -> Option<u32> {
    if work.seconds - work.told_at < BREAK_AFTER_MIN * 60.0 {
        return None;
    }
    work.told_at = work.seconds;
    Some((work.seconds / 60.0).round() as u32)
}

/// At startup: starts counting, and tells Popsicle on the screen when a
/// break is due (only while it's out: the bar says nothing).
pub fn init(app: &AppHandle) {
    let app = app.clone();
    let spawned = std::thread::Builder::new()
        .name("popsicle-work-time".into())
        .spawn(move || loop {
            std::thread::sleep(TICK);
            let idle = idle_seconds();
            let due = match WORK.lock() {
                Ok(mut work) => {
                    tally(&mut work, idle, TICK.as_secs_f64());
                    if super::buddy::is_shown() {
                        break_due(&mut work)
                    } else {
                        None
                    }
                }
                Err(_) => None,
            };
            if let Some(minutes) = due {
                info!("Popsicle work time: {minutes} min, a break");
                if let Err(e) = app.emit_to(super::buddy::BUDDY_LABEL, BREAK_EVENT, minutes) {
                    warn!("Popsicle work time: failed to tell Popsicle: {e}");
                }
            }
        });
    if let Err(e) = spawned {
        warn!("Popsicle work time: failed to start: {e}");
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn work_adds_up_and_a_real_pause_starts_again() {
        let mut work = Work {
            seconds: 0.0,
            told_at: 0.0,
        };
        tally(&mut work, 5.0, 30.0);
        tally(&mut work, 60.0, 30.0);
        assert_eq!(work.seconds, 60.0);
        // A few minutes away: it waits.
        tally(&mut work, 300.0, 30.0);
        assert_eq!(work.seconds, 60.0);
        // A real pause: from zero.
        tally(&mut work, 900.0, 30.0);
        assert_eq!(work.seconds, 0.0);
    }

    #[test]
    fn a_break_once_every_hour_and_a_half() {
        let mut work = Work {
            seconds: 89.0 * 60.0,
            told_at: 0.0,
        };
        assert_eq!(break_due(&mut work), None);
        work.seconds = 90.0 * 60.0;
        assert_eq!(break_due(&mut work), Some(90));
        // Told: not again until another hour and a half.
        work.seconds = 120.0 * 60.0;
        assert_eq!(break_due(&mut work), None);
        work.seconds = 180.0 * 60.0;
        assert_eq!(break_due(&mut work), Some(180));
        // A real pause starts both again.
        tally(&mut work, 900.0, 30.0);
        assert_eq!((work.seconds, work.told_at), (0.0, 0.0));
    }
}
