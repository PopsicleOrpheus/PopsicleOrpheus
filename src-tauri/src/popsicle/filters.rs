//! Output the user never meant to dictate.

/// A tiny transcript written only in Chinese, Japanese or Korean script when
/// the user speaks none of those, e.g. "呃。" that Qwen3-ASR returns for a
/// cough or a two-second clip with language on auto. It is noise: pasting it
/// would drop stray characters into the user's text.
pub fn is_stray_foreign_filler(text: &str, spoken_languages: &[String]) -> bool {
    if spoken_languages.is_empty() {
        return false;
    }
    let speaks_cjk = spoken_languages.iter().any(|language| {
        let language = language.to_lowercase();
        ["zh", "ja", "ko", "yue"]
            .iter()
            .any(|prefix| language.starts_with(prefix))
    });
    if speaks_cjk {
        return false;
    }
    let letters: Vec<char> = text.chars().filter(|c| c.is_alphanumeric()).collect();
    !letters.is_empty() && letters.len() <= 3 && letters.iter().all(|&c| is_cjk(c))
}

/// With the microphone on and nobody talking, the speech model sometimes
/// writes back the words it was asked to expect (the user's own words and
/// the common English ones, anglicisms.rs): "Orpheus, to-do, meeting,
/// deadline, feedback…". It reads them back as the list goes, so a run of
/// those words at the start or the end of the text is that echo when it
/// names three or more of them in the list's order (or five or more in any
/// order): it goes, and a text made only of such a run goes entirely.
/// Real dictation made of those words stays: "Mario Rossi", "Meeting,
/// feedback.", "Okay, team, call." (not in the list's order).
pub fn strip_vocabulary_echo(text: &str, vocabulary: &[String]) -> String {
    // Each known word and the place in the list of the first term it's in.
    let mut known: std::collections::HashMap<String, usize> = std::collections::HashMap::new();
    for (index, term) in vocabulary.iter().enumerate() {
        for (_, w) in words(term) {
            known.entry(w.to_lowercase()).or_insert(index);
        }
    }
    if known.is_empty() {
        return text.to_string();
    }
    let tokens: Vec<(std::ops::Range<usize>, Option<usize>)> = words(text)
        .map(|(range, w)| (range, known.get(&w.to_lowercase()).copied()))
        .collect();
    if tokens.is_empty() {
        return text.to_string();
    }
    let places = |run: &mut dyn Iterator<Item = &(std::ops::Range<usize>, Option<usize>)>| {
        run.map_while(|(_, place)| *place).collect::<Vec<_>>()
    };
    let lead = places(&mut tokens.iter());
    if lead.len() == tokens.len() {
        return if is_echo(&lead) {
            String::new()
        } else {
            text.to_string()
        };
    }
    let mut tail = places(&mut tokens.iter().rev());
    tail.reverse();
    let start = if is_echo(&lead) {
        tokens[lead.len()].0.start
    } else {
        0
    };
    let end = if is_echo(&tail) {
        tokens[tokens.len() - tail.len() - 1].0.end
    } else {
        text.len()
    };
    if start == 0 && end == text.len() {
        return text.to_string();
    }
    if end <= start {
        return String::new();
    }
    // Keep the sentence's own closing punctuation when the echo trailed it.
    let mut kept = text[start..end].trim().to_string();
    if end < text.len() {
        if let Some(stop) = text[end..]
            .chars()
            .next()
            .filter(|c| matches!(c, '.' | '!' | '?'))
        {
            kept.push(stop);
        }
    }
    kept
}

/// Whether a run of known words (their places in the list) is the list
/// read back: three or more terms in the list's order, or five or more. The
/// words of one term ("Mario Rossi") count once.
fn is_echo(places: &[usize]) -> bool {
    let mut terms = places.to_vec();
    terms.dedup();
    terms.len() >= 5 || (terms.len() >= 3 && terms.windows(2).all(|pair| pair[0] < pair[1]))
}

/// The words of `text` (letters, digits, hyphens and apostrophes inside
/// them) and where each one is.
fn words(text: &str) -> impl Iterator<Item = (std::ops::Range<usize>, &str)> {
    let mut out = Vec::new();
    let mut start: Option<usize> = None;
    for (i, c) in text.char_indices() {
        let inside =
            c.is_alphanumeric() || ((c == '-' || c == '\'' || c == '’') && start.is_some());
        match (inside, start) {
            (true, None) => start = Some(i),
            (false, Some(s)) => {
                out.push(s..i);
                start = None;
            }
            _ => {}
        }
    }
    if let Some(s) = start {
        out.push(s..text.len());
    }
    out.into_iter().map(move |r| {
        let w = text[r.clone()].trim_end_matches(['-', '\'', '’']);
        (r.start..r.start + w.len(), w)
    })
}

fn is_cjk(c: char) -> bool {
    matches!(
        c as u32,
        0x3040..=0x30FF     // Hiragana, Katakana
        | 0x3400..=0x4DBF   // CJK Extension A
        | 0x4E00..=0x9FFF   // CJK Unified Ideographs
        | 0xAC00..=0xD7AF   // Hangul syllables
        | 0xF900..=0xFAFF // CJK Compatibility Ideographs
    )
}

#[cfg(test)]
mod tests {
    use super::{is_stray_foreign_filler, strip_vocabulary_echo};

    fn vocab() -> Vec<String> {
        [
            "Orpheus", "to-do", "meeting", "deadline", "feedback", "Giacomo",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect()
    }

    #[test]
    fn silence_that_reads_back_the_vocabulary_goes() {
        assert_eq!(
            strip_vocabulary_echo("Orpheus, to-do, meeting, deadline.", &vocab()),
            ""
        );
        assert_eq!(
            strip_vocabulary_echo("Meeting, deadline, feedback.", &vocab()),
            ""
        );
    }

    #[test]
    fn an_echo_after_or_before_the_dictation_is_cut() {
        assert_eq!(
            strip_vocabulary_echo(
                "Ci vediamo domani. Orpheus, to-do, meeting, deadline, feedback.",
                &vocab()
            ),
            "Ci vediamo domani."
        );
        assert_eq!(
            strip_vocabulary_echo(
                "Orpheus to-do meeting deadline. Ci vediamo domani.",
                &vocab()
            ),
            "Ci vediamo domani."
        );
    }

    #[test]
    fn real_dictation_with_some_of_those_words_stays() {
        let text = "Il meeting con Giacomo è spostato, la deadline resta venerdì.";
        assert_eq!(strip_vocabulary_echo(text, &vocab()), text);
        assert_eq!(strip_vocabulary_echo("Orpheus", &vocab()), "Orpheus");
        assert_eq!(
            strip_vocabulary_echo("Scrivi a Giacomo: feedback sul meeting", &vocab()),
            "Scrivi a Giacomo: feedback sul meeting"
        );
    }

    #[test]
    fn a_short_dictation_of_known_words_stays() {
        let mine: Vec<String> = [
            "Mario Rossi",
            "Orpheus",
            "meeting",
            "call",
            "feedback",
            "team",
            "okay",
        ]
        .iter()
        .map(|s| s.to_string())
        .collect();
        assert_eq!(strip_vocabulary_echo("Mario Rossi", &mine), "Mario Rossi");
        assert_eq!(strip_vocabulary_echo("Mario Rossi.", &mine), "Mario Rossi.");
        assert_eq!(
            strip_vocabulary_echo("Meeting, feedback.", &mine),
            "Meeting, feedback."
        );
        assert_eq!(
            strip_vocabulary_echo("Okay, team, call.", &mine),
            "Okay, team, call."
        );
        assert_eq!(
            strip_vocabulary_echo("Mario Rossi, meeting.", &mine),
            "Mario Rossi, meeting."
        );
        // The list read back still goes.
        assert_eq!(
            strip_vocabulary_echo("Mario Rossi, Orpheus, meeting, call.", &mine),
            ""
        );
    }

    fn it_en() -> Vec<String> {
        vec!["it".into(), "en".into()]
    }

    #[test]
    fn drops_short_cjk_filler_for_non_cjk_speakers() {
        assert!(is_stray_foreign_filler("呃。", &it_en()));
        assert!(is_stray_foreign_filler(" 嗯。 ", &it_en()));
    }

    #[test]
    fn keeps_real_text() {
        assert!(!is_stray_foreign_filler("ciao", &it_en()));
        assert!(!is_stray_foreign_filler("ok", &it_en()));
        assert!(!is_stray_foreign_filler("", &it_en()));
        assert!(!is_stray_foreign_filler("这是一个很长的句子", &it_en()));
    }

    #[test]
    fn keeps_cjk_for_cjk_speakers_or_unknown_languages() {
        assert!(!is_stray_foreign_filler("嗯。", &["zh".to_string()]));
        assert!(!is_stray_foreign_filler("嗯。", &[]));
    }
}
