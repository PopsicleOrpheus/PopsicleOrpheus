//! Voice commands said at the start of a dictation, in Italian or English:
//! "Bullet: …", "Schema: …", "Pulisci formale: …", "Riassunto: …",
//! "Traduci in inglese: …", "Nota: …" (into the notepad), "Scrivi: …"
//! (plain). An "Ehi Orpheus" in front is dropped too.
//!
//! Speech models don't always write the pause after a command (some write
//! "bullet uno due tre", lowercase, no comma), so:
//! - commands nobody starts a sentence with count as they are: "bullet",
//!   "elenco puntato", "schema", "riassunto", "traduci in inglese",
//!   "pulisci formale";
//! - "nota" too ("nota comprare il latte" is a note), unless the next word
//!   makes it a sentence: "nota bene…", "nota che…", "note that…";
//! - those that are also everyday words ("scrivi", "pulisci", "traduci"
//!   with no language, "appunto") need a pause after them: written by the
//!   model (a comma, a colon…), or heard in the audio (`early_pause`).
//!   "Scrivi, ci vediamo alle cinque" is a command; "scrivi una mail al
//!   capo" said in one go stays text.

use super::notes::NoteMode;

/// What a dictation asked for, and the words left to work on.
#[derive(Debug, Clone, PartialEq, Eq)]
pub struct Spoken {
    /// The mode for this dictation (None: as the bar says).
    pub mode: Option<NoteMode>,
    /// Pulisci's tone for this dictation ("formal", "normal", "friendly").
    pub tone: Option<&'static str>,
    /// Traduci's language for this dictation (ISO code).
    pub translate_to: Option<&'static str>,
    /// "Nota:": the text opens as a new note in the notepad.
    pub to_note: bool,
    /// The dictation without the command.
    pub text: String,
}

/// The wake words, as speech models tend to write them.
const WAKE: &[&str] = &[
    "ehi orpheus",
    "hey orpheus",
    "ei orpheus",
    "eh orpheus",
    "e orpheus",
    "hei orpheus",
    "ehy orpheus",
    "okay orpheus",
    "ok orpheus",
];

/// Plain dictation: the command only says "write".
const WRITE: &[&str] = &["scrivi", "write", "scrivere", "detta", "dictate"];

/// Each mode's words, and whether they're a command even without a pause
/// (nobody starts a sentence with them).
const MODES: &[(&str, NoteMode, bool)] = &[
    ("elenco puntato", NoteMode::Bullets, true),
    ("bullet points", NoteMode::Bullets, true),
    ("bullet point", NoteMode::Bullets, true),
    ("bullets", NoteMode::Bullets, true),
    ("bullet", NoteMode::Bullets, true),
    ("elenco", NoteMode::Bullets, false),
    ("punti", NoteMode::Bullets, false),
    ("mappa concettuale", NoteMode::Map, true),
    ("concept map", NoteMode::Map, true),
    ("schema", NoteMode::Map, true),
    ("outline", NoteMode::Map, true),
    ("mappa", NoteMode::Map, false),
    ("riassumi", NoteMode::Summary, true),
    ("riassunto", NoteMode::Summary, true),
    ("summarize", NoteMode::Summary, true),
    ("summary", NoteMode::Summary, true),
    ("pulisci", NoteMode::Clean, false),
    ("clean up", NoteMode::Clean, false),
    ("clean", NoteMode::Clean, false),
    ("traducilo", NoteMode::Translate, false),
    ("traducila", NoteMode::Translate, false),
    ("traduci", NoteMode::Translate, false),
    ("translate", NoteMode::Translate, false),
];

/// What may come between "traduci" and the language: "traduci questo in…",
/// "traduci tutto in…", "translate this into…".
const TRANSLATE_WHAT: &[&str] = &[
    "il testo",
    "questo",
    "questa",
    "tutto",
    "the text",
    "this",
    "it",
    "everything",
    "all",
];

const TONES: &[(&str, &str)] = &[
    ("in modo formale", "formal"),
    ("formale", "formal"),
    ("formal", "formal"),
    ("formally", "formal"),
    ("in modo amichevole", "friendly"),
    ("amichevole", "friendly"),
    ("friendly", "friendly"),
    ("normale", "normal"),
    ("normal", "normal"),
];

const LANGUAGES: &[(&str, &str)] = &[
    ("inglese", "en"),
    ("english", "en"),
    ("italiano", "it"),
    ("italian", "it"),
    ("francese", "fr"),
    ("french", "fr"),
    ("spagnolo", "es"),
    ("spanish", "es"),
    ("tedesco", "de"),
    ("german", "de"),
    ("portoghese", "pt"),
    ("portuguese", "pt"),
    ("olandese", "nl"),
    ("dutch", "nl"),
    ("cinese", "zh"),
    ("chinese", "zh"),
    ("giapponese", "ja"),
    ("japanese", "ja"),
    // Not in Settings' list, but the model writes them as well (29 Nov:
    // "Traduci in russo: …" went to the stored language, "in russo" left
    // in the text).
    ("russo", "ru"),
    ("russian", "ru"),
    ("arabo", "ar"),
    ("arabic", "ar"),
    ("polacco", "pl"),
    ("polish", "pl"),
    ("greco", "el"),
    ("greek", "el"),
    ("turco", "tr"),
    ("turkish", "tr"),
    ("svedese", "sv"),
    ("swedish", "sv"),
    ("norvegese", "no"),
    ("norwegian", "no"),
    ("danese", "da"),
    ("danish", "da"),
    ("finlandese", "fi"),
    ("finnish", "fi"),
    ("ceco", "cs"),
    ("czech", "cs"),
    ("ungherese", "hu"),
    ("hungarian", "hu"),
    ("rumeno", "ro"),
    ("romeno", "ro"),
    ("romanian", "ro"),
    ("ucraino", "uk"),
    ("ukrainian", "uk"),
    ("ebraico", "he"),
    ("hebrew", "he"),
    ("hindi", "hi"),
    ("coreano", "ko"),
    ("korean", "ko"),
    ("vietnamita", "vi"),
    ("vietnamese", "vi"),
    ("indonesiano", "id"),
    ("indonesian", "id"),
    ("thailandese", "th"),
    ("thai", "th"),
    ("catalano", "ca"),
    ("catalan", "ca"),
    ("latino", "la"),
    ("latin", "la"),
];

/// Into the notepad, and whether it's a command even without a pause.
const NOTE: &[(&str, bool)] = &[
    ("note to self", true),
    ("nota", true),
    // In English "note" starts sentences ("Note to the team: …"): only
    // with a pause after it.
    ("note", false),
    ("appunto", false),
];

/// After "nota" without a pause, these make it a sentence: "nota bene che…",
/// "nota che domani…", "nota spese di ottobre", "note that…".
const NOT_A_NOTE: &[&str] = &[
    "bene", "che", "come", "anche", "pure", "di", "del", "della", "dei", "delle", "musicale",
    "spese", "that", "how", "the", "this",
];

/// Commands that are also nouns a title starts with: "Riassunto della
/// riunione di ieri", "Schema del progetto", "Summary of the call". Said
/// without a pause and followed by one of `TITLE_JOINS`, they're a
/// sentence, not a command (they used to switch the mode on and lose the
/// word).
const TITLES: &[&str] = &[
    "mappa concettuale",
    "concept map",
    "schema",
    "outline",
    "riassunto",
    "summary",
];
const TITLE_JOINS: &[&str] = &[
    "della", "dello", "delle", "degli", "dei", "del", "di", "dal", "dalla", "per", "sul", "sulla",
    "sui", "of", "for", "about", "on",
];

/// What the pause after a command is written as.
const PAUSES: &[char] = &[':', ',', '.', ';', '!', '—', '–', '-'];

/// Reads a command at the start of `transcript`, if there is one. `paused`:
/// the audio has a pause right after its first word (`early_pause`), which
/// counts like a written one.
pub fn parse(transcript: &str, paused: bool) -> Option<Spoken> {
    parse_with(transcript, paused, false)
}

/// Same, for what was said right after "Ehi Orpheus" (already taken off,
/// however the speech model wrote it, wake.rs): a command there needs no
/// pause. None when there's no command.
pub fn parse_woken(rest: &str) -> Option<Spoken> {
    parse_with(rest, false, true)
}

fn parse_with(transcript: &str, paused: bool, woken: bool) -> Option<Spoken> {
    let pause = |rest: &str| -> Option<String> {
        match strip_pause(rest) {
            Some(after) => Some(after.to_string()),
            None if paused => Some(rest.to_string()),
            None => None,
        }
    };
    let mut rest = transcript.trim().to_string();
    let mut said_something = false;

    // "Ehi Orpheus" in front: dropped, and what follows may be a command
    // (said right after the wake words, no pause is needed).
    let woke = if let Some(after) = strip_phrase(&rest, WAKE) {
        rest = strip_pause(after).unwrap_or(after).to_string();
        said_something = true;
        true
    } else {
        woken
    };
    let pause = |r: &str| pause(r).or_else(|| woke.then(|| r.to_string()));
    let mut spoken = Spoken {
        mode: None,
        tone: None,
        translate_to: None,
        to_note: false,
        text: String::new(),
    };

    if let Some(after) = strip_phrase(&rest, WRITE).and_then(pause) {
        rest = after;
        said_something = true;
    } else if let Some(after) = strip_note(&rest).and_then(|(sure, after)| {
        pause(after).or_else(|| {
            (sure && strip_phrase(after, NOT_A_NOTE).is_none()).then(|| after.to_string())
        })
    }) {
        rest = after;
        spoken.to_note = true;
        said_something = true;
    } else if let Some((mode, strong, after)) = strip_mode(&rest) {
        // A title ("Riassunto della riunione…"): only with a pause.
        let titled = strip_phrase(&rest, TITLES).is_some()
            && strip_pause(after).is_none()
            && strip_phrase(after, TITLE_JOINS).is_some();
        let mut after = after.to_string();
        // A tone, or a language, makes it unmistakable too.
        let mut sure = strong && !titled;
        match mode {
            NoteMode::Clean => {
                if let Some((tone, more)) = strip_choice(&after, TONES) {
                    spoken.tone = Some(tone);
                    after = more.to_string();
                    sure = true;
                }
            }
            NoteMode::Translate => {
                if let Some((lang, more)) = strip_language(&after) {
                    spoken.translate_to = Some(lang);
                    after = more.to_string();
                    sure = true;
                }
            }
            _ => {}
        }
        let after = if sure {
            strip_pause(&after).unwrap_or(&after).to_string()
        } else {
            pause(&after)?
        };
        spoken.mode = Some(mode);
        rest = after;
        said_something = true;
    }

    let text = rest.trim();
    if !said_something || text.is_empty() {
        return None;
    }
    spoken.text = capitalize(text);
    Some(spoken)
}

/// Where a sentence ends, before a command said as the last one.
const SENTENCE_ENDS: &[char] = &['.', '!', '?', ';', ':', '\n', '…'];
/// Words that may follow a command at the end without making it a sentence.
const POLITE: &[&str] = &["per favore", "please", "grazie", "thanks"];

/// A command said as the last sentence, on its own: "…e facciamo il punto
/// nove. Traduci in ebraico." (Giacomo, 30 Nov: it's natural to decide at
/// the end). Stricter than at the start, where a command is more plainly
/// one: the sentence before has to end (a full stop, "?", "!", ":"…), and
/// the last one has to be only the command:
/// - Bullet, Schema, Riassunto, Outline, Summary… alone;
/// - Traduci / Translate only with the language, Pulisci / Clean up only
///   with the tone ("Traduci." or "Pulisci." alone stay text);
/// - not Nota or Scrivi, which at the end are too often words.
///
/// "…e poi lo traduci in inglese." stays text. What comes back is the text
/// before the command.
pub fn parse_end(transcript: &str) -> Option<Spoken> {
    let core = transcript
        .trim_end()
        .trim_end_matches(|c: char| PAUSES.contains(&c) || "?!…".contains(c) || c.is_whitespace());
    let cut = core.rfind(SENTENCE_ENDS)?;
    let (body, last) = (core[..cut + 1].trim(), &core[cut + 1..]);
    if !body.chars().any(char::is_alphanumeric) {
        return None;
    }
    let (mode, tone, translate_to) = command_alone(last)?;
    Some(Spoken {
        mode: Some(mode),
        tone,
        translate_to,
        to_note: false,
        text: capitalize(body),
    })
}

/// Whether `text` (a stretch heard while dictating) asks for a mode, at its
/// start or as all of it ("Traduci in ebraico." said apart): its text will
/// go to the local model.
pub fn asks_for_a_mode(text: &str) -> bool {
    command_alone(text).is_some() || parse(text, true).is_some_and(|s| s.mode.is_some())
}

/// The language after "traduci": "in inglese", "to English", "into
/// English", "questo in francese", "in lingua francese", or the language
/// alone. Its code, and what follows.
fn strip_language(after: &str) -> Option<(&'static str, &str)> {
    let mut probe = strip_phrase(after, TRANSLATE_WHAT).unwrap_or(after);
    for joint in ["in", "to", "into"] {
        if let Some(more) = strip_word(probe, joint) {
            probe = more;
            break;
        }
    }
    let probe = strip_phrase(probe, &["lingua", "language"]).unwrap_or(probe);
    strip_choice(probe, LANGUAGES)
}

/// A sentence that is only a command (see `parse_end`).
fn command_alone(sentence: &str) -> Option<(NoteMode, Option<&'static str>, Option<&'static str>)> {
    let (mode, strong, after) = strip_mode(sentence)?;
    let (tone, lang, rest) = match mode {
        NoteMode::Clean => {
            let (tone, more) = strip_choice(after, TONES)?;
            (Some(tone), None, more)
        }
        NoteMode::Translate => {
            let (lang, more) = strip_language(after)?;
            (None, Some(lang), more)
        }
        _ if strong => (None, None, after),
        _ => return None,
    };
    let rest = rest.trim_start_matches(|c: char| PAUSES.contains(&c) || c.is_whitespace());
    let rest = strip_phrase(rest, POLITE).unwrap_or(rest);
    rest.trim().is_empty().then_some((mode, tone, lang))
}

/// `rest` without one of `phrases` at its start (whole words, any case).
fn strip_phrase<'a>(rest: &'a str, phrases: &[&str]) -> Option<&'a str> {
    phrases.iter().find_map(|phrase| strip_words(rest, phrase))
}

fn strip_note(rest: &str) -> Option<(bool, &str)> {
    NOTE.iter()
        .find_map(|(words, sure)| strip_words(rest, words).map(|after| (*sure, after)))
}

fn strip_mode(rest: &str) -> Option<(NoteMode, bool, &str)> {
    MODES.iter().find_map(|(words, mode, strong)| {
        strip_words(rest, words).map(|after| (*mode, *strong, after))
    })
}

fn strip_choice<'a>(
    rest: &'a str,
    choices: &[(&str, &'static str)],
) -> Option<(&'static str, &'a str)> {
    choices
        .iter()
        .find_map(|(words, value)| strip_words(rest, words).map(|after| (*value, after)))
}

/// `rest` without `words` at its start: the same words, any case, ending on
/// a word boundary. Spaces between the words may be any whitespace.
fn strip_words<'a>(rest: &'a str, words: &str) -> Option<&'a str> {
    let mut rest = rest.trim_start();
    for word in words.split_whitespace() {
        rest = strip_word(rest, word)?;
        rest = rest.trim_start();
    }
    Some(rest)
}

fn strip_word<'a>(rest: &'a str, word: &str) -> Option<&'a str> {
    let rest = rest.trim_start();
    let head = rest.get(..word.len())?;
    if !head.eq_ignore_ascii_case(word) {
        return None;
    }
    let after = &rest[word.len()..];
    match after.chars().next() {
        Some(c) if c.is_alphanumeric() => None,
        _ => Some(after),
    }
}

/// The pause after a command: one or more of its marks, then the text.
fn strip_pause(rest: &str) -> Option<&str> {
    let trimmed = rest.trim_start();
    let after = trimmed.trim_start_matches(|c: char| PAUSES.contains(&c) || c.is_whitespace());
    (after.len() < trimmed.len() && trimmed.starts_with(PAUSES)).then_some(after)
}

/// Whether the audio (16 kHz mono) has a pause right after its first word:
/// 0.2 – 1.1 s of speech (a command: "scrivi", "pulisci", "traduci",
/// "elenco"…), then quiet (≥ 300 ms), then speech again. "Scrivi … ci
/// vediamo alle cinque" has one. A pause further on isn't one after the
/// command: "Traduci questo documento … entro domani" and "Punti di forza
/// del progetto … sono tre" stay text (they used to be taken as commands).
pub fn early_pause(samples: &[f32]) -> bool {
    const RATE: usize = 16_000;
    const FRAME: usize = RATE / 50; // 20 ms
    let rms: Vec<f32> = samples
        .chunks(FRAME)
        .map(|f| (f.iter().map(|s| s * s).sum::<f32>() / f.len().max(1) as f32).sqrt())
        .collect();
    if rms.len() < 20 {
        return false;
    }
    // Speech is well above the quiet floor of this recording.
    let mut sorted = rms.clone();
    sorted.sort_by(|a, b| a.total_cmp(b));
    // The quietest 5%: a long stretch is mostly words.
    let floor = sorted[sorted.len() / 20].max(1e-4);
    let voice = (floor * 4.0).max(0.012);
    let quiet = (floor * 1.8).max(voice * 0.35);
    let Some(first) = rms.iter().position(|&r| r > voice) else {
        return false;
    };
    // The first word (200 ms – 1.1 s of it), then the pause: the pause has
    // to begin by then.
    const WORD_MIN: usize = 10;
    const WORD_MAX: usize = 55;
    const PAUSE: usize = 15;
    let limit = (first + WORD_MAX + PAUSE + 25).min(rms.len());
    let mut silent = 0;
    // Where the quiet now running began (frames from `first`).
    let mut quiet_from = 0;
    for (i, &r) in rms[first..limit].iter().enumerate() {
        if r > voice {
            if silent >= PAUSE {
                return (WORD_MIN..=WORD_MAX).contains(&quiet_from);
            }
            silent = 0;
            // Past the first word with no pause yet: none after it.
            if i > WORD_MAX {
                return false;
            }
        } else if r < quiet {
            if silent == 0 {
                quiet_from = i;
            }
            silent += 1;
        }
    }
    false
}

fn capitalize(text: &str) -> String {
    let mut chars = text.chars();
    match chars.next() {
        Some(first) => first.to_uppercase().chain(chars).collect(),
        None => String::new(),
    }
}

#[cfg(test)]
mod tests {
    use super::*;

    fn mode(text: &str) -> Option<NoteMode> {
        parse(text, false).and_then(|s| s.mode)
    }

    #[test]
    fn unmistakable_commands_need_no_pause() {
        assert_eq!(mode("bullet uno due tre quattro."), Some(NoteMode::Bullets));
        assert_eq!(mode("schema le cause della crisi"), Some(NoteMode::Map));
        let s = parse("traduci in inglese ci vediamo domani.", false).unwrap();
        assert_eq!(
            (s.mode, s.translate_to),
            (Some(NoteMode::Translate), Some("en"))
        );
        assert_eq!(s.text, "Ci vediamo domani.");
        let s = parse("pulisci formale volevo chiederle", false).unwrap();
        assert_eq!(s.tone, Some("formal"));
        // "Nota" needs no pause, unless it starts a sentence.
        let s = parse("nota bisogna andare a fare la spesa.", false).unwrap();
        assert!(s.to_note);
        assert_eq!(s.text, "Bisogna andare a fare la spesa.");
        assert!(parse("Note to self buy milk", false).unwrap().to_note);
        assert_eq!(parse("nota bene che domani piove", false), None);
        assert_eq!(parse("Nota che domani piove", false), None);
        assert_eq!(parse("Note that the train is late", false), None);
        assert!(parse("Nota, che domani piove", false).unwrap().to_note);
        // Everyday words need the pause.
        assert_eq!(parse("appunto quello che dicevo", false), None);
        assert_eq!(parse("pulisci la cucina e poi esci.", false), None);
        assert_eq!(parse("scrivi una mail al capo", false), None);
        // A pause heard in the audio counts.
        assert!(parse("nota comprare il latte", true).unwrap().to_note);
        let s = parse("scrivi ciao a tutti", true).unwrap();
        assert_eq!(s.text, "Ciao a tutti");
    }

    #[test]
    fn hears_a_pause() {
        let tone =
            |n: usize| -> Vec<f32> { (0..n).map(|i| (i as f32 * 0.07).sin() * 0.2).collect() };
        let hush = |n: usize| vec![0.0005f32; n];
        // "nota" (400 ms) … 500 ms quiet … then speech.
        let mut a = hush(4000);
        a.extend(tone(6400));
        a.extend(hush(8000));
        a.extend(tone(16000));
        assert!(early_pause(&a));
        // Speech without a pause.
        let mut b = hush(4000);
        b.extend(tone(32000));
        assert!(!early_pause(&b));
        // "Traduci questo documento" (1.6 s) … pause … "entro domani": the
        // pause isn't right after the first word.
        let mut c = hush(4000);
        c.extend(tone(25600));
        c.extend(hush(8000));
        c.extend(tone(16000));
        assert!(!early_pause(&c));
        // A short sound and a pause (a click, an "eh") isn't a word.
        let mut d = hush(4000);
        d.extend(tone(1600));
        d.extend(hush(8000));
        d.extend(tone(16000));
        assert!(!early_pause(&d));
    }

    #[test]
    fn a_title_is_not_a_command() {
        assert_eq!(parse("Riassunto della riunione di ieri", false), None);
        assert_eq!(parse("Schema del progetto per domani", false), None);
        assert_eq!(parse("Summary of the call with Marco", false), None);
        // With a pause it's the command.
        let s = parse("Riassunto: della riunione abbiamo deciso tre cose", false).unwrap();
        assert_eq!(s.mode, Some(NoteMode::Summary));
        // Not followed by a preposition: the command, as before.
        let s = parse("riassunto abbiamo deciso tre cose", false).unwrap();
        assert_eq!(s.mode, Some(NoteMode::Summary));
        // "Bullet" is never a title.
        assert_eq!(
            parse("bullet della spesa pane latte", false).unwrap().mode,
            Some(NoteMode::Bullets)
        );
    }

    #[test]
    fn more_languages_to_translate_into() {
        let s = parse("Traduci in russo: ci vediamo domani", false).unwrap();
        assert_eq!(s.translate_to, Some("ru"));
        assert_eq!(s.text, "Ci vediamo domani");
        let s = parse("translate to korean see you tomorrow", false).unwrap();
        assert_eq!(s.translate_to, Some("ko"));
    }

    #[test]
    fn a_command_as_the_last_sentence() {
        let s = parse_end(
            "Allora passiamo ai punti due tre e quattro e facciamo anche i punti nove. Traduci in ebraico.",
        )
        .unwrap();
        assert_eq!(s.mode, Some(NoteMode::Translate));
        assert_eq!(s.translate_to, Some("he"));
        assert_eq!(
            s.text,
            "Allora passiamo ai punti due tre e quattro e facciamo anche i punti nove."
        );
        let s = parse_end("Pane, latte, uova e caffè. Bullet.").unwrap();
        assert_eq!(s.mode, Some(NoteMode::Bullets));
        assert_eq!(s.text, "Pane, latte, uova e caffè.");
        let s = parse_end("Ci vediamo domani alle cinque. Pulisci formale").unwrap();
        assert_eq!(s.tone, Some("formal"));
        let s = parse_end("See you tomorrow! Translate to Italian please.").unwrap();
        assert_eq!(s.translate_to, Some("it"));
        assert_eq!(
            parse_end("Abbiamo deciso tre cose? Riassunto.")
                .unwrap()
                .mode,
            Some(NoteMode::Summary)
        );
    }

    #[test]
    fn ways_of_asking_for_a_translation() {
        for text in [
            "Traducilo in francese. Ci vediamo domani.",
            "Traduci questo in francese: ci vediamo domani.",
            "Traduci tutto in francese, ci vediamo domani.",
            "Traduci in lingua francese. Ci vediamo domani.",
            "Translate this into French. See you tomorrow.",
        ] {
            let s = parse(text, false).unwrap_or_else(|| panic!("{text}"));
            assert_eq!(s.translate_to, Some("fr"), "{text}");
            assert!(s.text.starts_with("Ci vediamo") || s.text.starts_with("See you"));
        }
        let s = parse_end("Ci vediamo domani. Traducilo in francese.").unwrap();
        assert_eq!(s.translate_to, Some("fr"));
        let s = parse_end("Ci vediamo domani. Traduci tutto in tedesco.").unwrap();
        assert_eq!(s.translate_to, Some("de"));
    }

    #[test]
    fn a_command_heard_apart() {
        assert!(asks_for_a_mode("Traduci in ebraico."));
        assert!(asks_for_a_mode("bullet"));
        assert!(asks_for_a_mode("Riassunto, abbiamo deciso tre cose"));
        assert!(!asks_for_a_mode("Ci vediamo domani."));
        assert!(!asks_for_a_mode("Nota, comprare il latte"));
    }

    #[test]
    fn words_at_the_end_stay_text() {
        // Part of the sentence, not a sentence of its own.
        assert_eq!(parse_end("Domani lo traduci in inglese."), None);
        assert_eq!(
            parse_end("Ho finito il documento, traduci in inglese."),
            None
        );
        // Alone, Traduci and Pulisci are words.
        assert_eq!(parse_end("Devo tradurre il documento. Traduci."), None);
        assert_eq!(parse_end("La cucina è sporca. Pulisci."), None);
        // Something else in the last sentence.
        assert_eq!(parse_end("Prima cosa. Schema del progetto."), None);
        assert_eq!(parse_end("Te l'ho detto. Ho scritto bullet."), None);
        // Nota and Scrivi aren't taken at the end.
        assert_eq!(parse_end("Comprare il latte. Nota."), None);
        // The command alone, nothing before it: that's for `parse`.
        assert_eq!(parse_end("Traduci in ebraico."), None);
    }

    #[test]
    fn english_note_needs_a_pause() {
        assert_eq!(parse("Note to the team the meeting moved", false), None);
        assert!(parse("Note: buy milk", false).unwrap().to_note);
        assert!(parse("note buy milk", true).unwrap().to_note);
    }

    #[test]
    fn after_the_wake_words_no_pause_is_needed() {
        let s = parse_woken("bullet uno due tre").unwrap();
        assert_eq!(s.mode, Some(NoteMode::Bullets));
        let s = parse_woken("traduci ci vediamo domani").unwrap();
        assert_eq!(s.mode, Some(NoteMode::Translate));
        assert_eq!(s.text, "Ci vediamo domani");
        // No command: plain text, said as it is.
        assert_eq!(parse_woken("comprare il latte"), None);
    }

    #[test]
    fn modes_need_a_pause() {
        assert_eq!(
            mode("Bullet, comprare il pane, chiamare Marco."),
            Some(NoteMode::Bullets)
        );
        assert_eq!(
            mode("Elenco puntato: latte, uova."),
            Some(NoteMode::Bullets)
        );
        assert_eq!(mode("Schema. Le cause della crisi."), Some(NoteMode::Map));
        assert_eq!(
            mode("Riassunto: abbiamo parlato di tre cose."),
            Some(NoteMode::Summary)
        );
        assert_eq!(parse("Pulisci la cucina e poi esci.", false), None);
        assert_eq!(parse("Traduci questo documento entro domani.", false), None);
        assert_eq!(parse("Ho scritto il bullet per la riunione.", false), None);
    }

    #[test]
    fn tone_and_language() {
        let s = parse("Pulisci formale, ciao come va", false).unwrap();
        assert_eq!((s.mode, s.tone), (Some(NoteMode::Clean), Some("formal")));
        assert_eq!(s.text, "Ciao come va");
        let s = parse("Traduci in inglese: ci vediamo domani.", false).unwrap();
        assert_eq!(
            (s.mode, s.translate_to),
            (Some(NoteMode::Translate), Some("en"))
        );
        assert_eq!(s.text, "Ci vediamo domani.");
        let s = parse("Translate to Spanish, see you tomorrow", false).unwrap();
        assert_eq!(s.translate_to, Some("es"));
        let s = parse("Traduci, ci vediamo domani", false).unwrap();
        assert_eq!((s.mode, s.translate_to), (Some(NoteMode::Translate), None));
    }

    #[test]
    fn write_note_and_wake() {
        let s = parse("Scrivi: ciao a tutti", false).unwrap();
        assert_eq!(
            (s.mode, s.to_note, s.text.as_str()),
            (None, false, "Ciao a tutti")
        );
        let s = parse("Nota, comprare il latte", false).unwrap();
        assert!(s.to_note);
        let s = parse("Ehi Orpheus, bullet: uno, due", false).unwrap();
        assert_eq!(s.mode, Some(NoteMode::Bullets));
        assert_eq!(s.text, "Uno, due");
        let s = parse("Hey Orpheus, see you at five", false).unwrap();
        assert_eq!((s.mode, s.text.as_str()), (None, "See you at five"));
        assert_eq!(parse("Scrivi una mail al capo", false), None);
        assert_eq!(parse("Bullet.", false), None);
    }
}
