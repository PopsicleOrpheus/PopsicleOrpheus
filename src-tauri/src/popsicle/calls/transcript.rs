//! The two tracks' texts as one conversation: who spoke when, in order,
//! without what the microphone heard from the speakers, as a note.

use std::collections::HashSet;

/// The microphone (the person using Popsicle) or the call app's sound.
#[derive(Debug, Clone, Copy, PartialEq, Eq)]
pub enum Speaker {
    Me,
    Others,
}

#[derive(Debug, Clone, PartialEq)]
pub struct Utterance {
    pub speaker: Speaker,
    pub start_ms: u64,
    pub end_ms: u64,
    pub text: String,
}

/// Same speaker within this gap: one turn.
const JOIN_GAP_MS: u64 = 2_000;
/// How far apart in time a line and its echo can be.
const ECHO_SLACK_MS: u64 = 1_500;
/// Share of a microphone line's words heard from the others at that time
/// that makes it an echo.
const ECHO_SHARE: f64 = 0.6;

fn words(text: &str) -> Vec<String> {
    text.split(|c: char| !c.is_alphanumeric())
        .filter(|w| !w.is_empty())
        .map(str::to_lowercase)
        .collect()
}

/// Without headphones the microphone hears the others from the speakers:
/// a line of ours that says mostly what they said, at the same time.
fn is_echo(mine: &Utterance, theirs: &[Utterance]) -> bool {
    let my_words = words(&mine.text);
    if my_words.is_empty() {
        return false;
    }
    let heard: HashSet<String> = theirs
        .iter()
        .filter(|u| {
            u.start_ms <= mine.end_ms + ECHO_SLACK_MS && mine.start_ms <= u.end_ms + ECHO_SLACK_MS
        })
        .flat_map(|u| words(&u.text))
        .collect();
    if heard.is_empty() {
        return false;
    }
    let shared = my_words.iter().filter(|w| heard.contains(*w)).count();
    shared as f64 / my_words.len() as f64 >= ECHO_SHARE
}

/// Everything said, in order: empty lines and echoes gone, a speaker's
/// lines close together joined into one turn.
pub fn conversation(mut lines: Vec<Utterance>) -> Vec<Utterance> {
    lines.retain(|u| !u.text.trim().is_empty());
    let theirs: Vec<Utterance> = lines
        .iter()
        .filter(|u| u.speaker == Speaker::Others)
        .cloned()
        .collect();
    lines.retain(|u| u.speaker == Speaker::Others || !is_echo(u, &theirs));
    lines.sort_by_key(|u| (u.start_ms, u.speaker == Speaker::Others));
    let mut turns: Vec<Utterance> = Vec::new();
    for line in lines {
        match turns.last_mut() {
            Some(last)
                if last.speaker == line.speaker && line.start_ms <= last.end_ms + JOIN_GAP_MS =>
            {
                last.text = format!("{} {}", last.text.trim_end(), line.text.trim());
                last.end_ms = last.end_ms.max(line.end_ms);
            }
            _ => turns.push(Utterance {
                text: line.text.trim().to_string(),
                ..line
            }),
        }
    }
    turns
}

/// The words of the note, in the app's language.
#[derive(Debug, Clone, Copy)]
pub struct Labels {
    pub me: &'static str,
    pub others: &'static str,
    pub call: &'static str,
    pub call_with: &'static str,
    pub summary: &'static str,
    pub points: &'static str,
    pub todo: &'static str,
    pub nothing_to_do: &'static str,
    pub transcript: &'static str,
    pub nothing_said: &'static str,
    pub minutes: &'static str,
    /// Under the transcript while the call is still being written down: if
    /// Popsicle quits before the end, that's what stays.
    pub so_far: &'static str,
}

pub const ITALIAN: Labels = Labels {
    me: "Tu",
    others: "Altri",
    call: "Chiamata",
    call_with: "Chiamata con",
    summary: "Riassunto",
    points: "Di cosa avete parlato",
    todo: "Cose da fare",
    nothing_to_do: "Nessuna.",
    transcript: "Trascrizione",
    nothing_said: "Nella registrazione non si sente parlare nessuno.",
    minutes: "min",
    so_far: "Trascrizione fino a qui. Se resta così, PopsicleOrpheus si è chiuso prima della fine della chiamata: l'audio intero è nei due file .wav accanto.",
};

pub const ENGLISH: Labels = Labels {
    me: "You",
    others: "Others",
    call: "Call",
    call_with: "Call with",
    summary: "Summary",
    points: "What was discussed",
    todo: "To do",
    nothing_to_do: "Nothing.",
    transcript: "Transcript",
    nothing_said: "Nobody can be heard speaking in the recording.",
    minutes: "min",
    so_far: "Transcript so far. If it stays like this, PopsicleOrpheus closed before the call ended: the full audio is in the two .wav files next to it.",
};

pub fn labels_for(app_language: &str) -> Labels {
    if app_language.starts_with("it") {
        ITALIAN
    } else {
        ENGLISH
    }
}

fn clock(ms: u64) -> String {
    let s = ms / 1000;
    if s >= 3600 {
        format!("{}:{:02}:{:02}", s / 3600, s / 60 % 60, s % 60)
    } else {
        format!("{:02}:{:02}", s / 60, s % 60)
    }
}

/// The conversation as plain lines ("Tu: …"), for the summary model.
pub fn as_lines(turns: &[Utterance], labels: &Labels) -> String {
    turns
        .iter()
        .map(|u| {
            let who = match u.speaker {
                Speaker::Me => labels.me,
                Speaker::Others => labels.others,
            };
            format!("{who}: {}", u.text)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// What the summary model made of the call.
#[derive(Debug, Clone, PartialEq, Default)]
pub struct Summary {
    pub text: String,
    /// What was discussed, a short line each.
    pub points: Vec<String>,
    pub todos: Vec<String>,
}

impl Summary {
    /// Says something: a summary or points (to-dos alone don't tell the call).
    pub fn says_something(&self) -> bool {
        !self.text.trim().is_empty() || !self.points.is_empty()
    }
}

/// The conversation with times and who spoke: "[01:05] Altri: …".
pub fn timed_lines(turns: &[Utterance], labels: &Labels) -> String {
    if turns.is_empty() {
        return labels.nothing_said.to_string();
    }
    turns
        .iter()
        .map(|u| {
            let who = match u.speaker {
                Speaker::Me => labels.me,
                Speaker::Others => labels.others,
            };
            format!("[{}] {who}: {}", clock(u.start_ms), u.text)
        })
        .collect::<Vec<_>>()
        .join("\n")
}

/// The note: title, summary, what was discussed and to-dos (when a model
/// answered), then the transcript unless `with_transcript` is false (the
/// notepad keeps it apart, the `.md` has it all).
pub fn note(
    title: &str,
    duration_ms: u64,
    turns: &[Utterance],
    summary: Option<&Summary>,
    labels: &Labels,
    with_transcript: bool,
) -> String {
    let mut out = vec![format!(
        "{title} · {} {}",
        duration_ms.div_ceil(60_000),
        labels.minutes
    )];
    if let Some(summary) = summary {
        if !summary.text.trim().is_empty() {
            out.push(String::new());
            out.push(format!("{}:", labels.summary));
            out.push(summary.text.trim().to_string());
        }
        if !summary.points.is_empty() {
            out.push(String::new());
            out.push(format!("{}:", labels.points));
            out.extend(summary.points.iter().map(|p| format!("• {p}")));
        }
        out.push(String::new());
        out.push(format!("{}:", labels.todo));
        if summary.todos.is_empty() {
            out.push(labels.nothing_to_do.to_string());
        } else {
            out.extend(summary.todos.iter().map(|t| format!("• {t}")));
        }
    }
    if with_transcript {
        out.push(String::new());
        out.push(format!("{}:", labels.transcript));
        out.push(timed_lines(turns, labels));
    }
    out.join("\n")
}

#[cfg(test)]
mod tests {
    use super::*;

    fn line(speaker: Speaker, start_s: u64, end_s: u64, text: &str) -> Utterance {
        Utterance {
            speaker,
            start_ms: start_s * 1000,
            end_ms: end_s * 1000,
            text: text.into(),
        }
    }

    #[test]
    fn turns_come_in_order_and_close_lines_join() {
        let turns = conversation(vec![
            line(Speaker::Others, 5, 8, "Va bene, mando io il feedback."),
            line(Speaker::Me, 0, 2, "Spostiamo la riunione"),
            line(Speaker::Me, 3, 4, "a giovedì."),
            line(Speaker::Me, 10, 11, "Grazie."),
        ]);
        let said: Vec<_> = turns.iter().map(|u| (u.speaker, u.text.as_str())).collect();
        assert_eq!(
            said,
            vec![
                (Speaker::Me, "Spostiamo la riunione a giovedì."),
                (Speaker::Others, "Va bene, mando io il feedback."),
                (Speaker::Me, "Grazie."),
            ]
        );
    }

    #[test]
    fn the_microphone_hearing_the_speakers_is_dropped() {
        let turns = conversation(vec![
            line(
                Speaker::Others,
                10,
                14,
                "Il preventivo arriva lunedì mattina.",
            ),
            // The same words, a moment later, quieter: from the speakers.
            line(Speaker::Me, 10, 15, "preventivo arriva lunedì mattina"),
            line(Speaker::Me, 16, 18, "Perfetto, allora aspetto lunedì."),
        ]);
        assert_eq!(turns.len(), 2);
        assert_eq!(turns[1].text, "Perfetto, allora aspetto lunedì.");
    }

    #[test]
    fn the_same_words_at_another_time_are_not_an_echo() {
        let turns = conversation(vec![
            line(Speaker::Others, 0, 3, "Ci vediamo giovedì."),
            line(Speaker::Me, 60, 62, "Ci vediamo giovedì."),
        ]);
        assert_eq!(turns.len(), 2);
    }

    #[test]
    fn the_note_has_summary_todos_and_timed_lines() {
        let turns = conversation(vec![
            line(Speaker::Me, 0, 2, "Ciao."),
            line(Speaker::Others, 65, 67, "Ciao a te."),
        ]);
        let summary = Summary {
            text: "Un saluto.".into(),
            points: vec!["I saluti di inizio settimana".into()],
            todos: vec!["Marco: mandare il feedback (sabato)".into()],
        };
        let note = note(
            "Chiamata con Zoom",
            125_000,
            &turns,
            Some(&summary),
            &ITALIAN,
            true,
        );
        assert!(note.starts_with("Chiamata con Zoom · 3 min"));
        assert!(note.contains("Riassunto:\nUn saluto."));
        assert!(note.contains("Di cosa avete parlato:\n• I saluti di inizio settimana"));
        assert!(note.contains("• Marco: mandare il feedback (sabato)"));
        assert!(note.contains("[00:00] Tu: Ciao."));
        assert!(note.contains("[01:05] Altri: Ciao a te."));
        assert_eq!(as_lines(&turns, &ITALIAN), "Tu: Ciao.\nAltri: Ciao a te.");
    }

    #[test]
    fn the_notepad_note_leaves_the_transcript_out() {
        let turns = conversation(vec![line(Speaker::Me, 0, 2, "Ciao.")]);
        let summary = Summary {
            text: "Un saluto.".into(),
            ..Default::default()
        };
        let short = note("Chiamata", 60_000, &turns, Some(&summary), &ITALIAN, false);
        assert!(short.contains("Riassunto:\nUn saluto."));
        assert!(!short.contains("Trascrizione"));
        assert!(!short.contains("[00:00]"));
        assert_eq!(timed_lines(&turns, &ITALIAN), "[00:00] Tu: Ciao.");
    }

    #[test]
    fn a_silent_call_says_so() {
        let note = note("Chiamata con Zoom", 30_000, &[], None, &ITALIAN, true);
        assert!(note.contains("non si sente parlare nessuno"));
        assert!(!note.contains("Riassunto"));
    }
}
