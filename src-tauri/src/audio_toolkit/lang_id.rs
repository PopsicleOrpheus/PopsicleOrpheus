//! Confidence-gated text-based language identification.
//!
//! Last-resort evidence for filler-word removal and Chinese script conversion
//! when neither the user's language selection nor the transcription model
//! identifies the output language. Detection is constrained to the languages
//! the active model can produce and fails closed: any doubt returns `None`,
//! which callers treat as an unknown output language.

use whatlang::{Detector, Lang};

/// Minimum whatlang confidence (0.0–1.0) to accept a detection, on top of
/// whatlang's own `is_reliable()` heuristic. A wrong accepted language can
/// reintroduce real-word deletion (e.g. Portuguese "um"), so the gate is
/// deliberately strict: calibrated on ~8k short Tatoeba sentences across the
/// 16 filler-profile languages, `is_reliable() && confidence >= 0.9` fires on
/// ~66% of sentences with 99.9% accuracy (script-distinct languages ~100%,
/// Latin-script languages 22–64%). Missed detections merely skip gated filler
/// removal; the universal tier still applies.
const MIN_CONFIDENCE: f64 = 0.9;

/// Converts a model language code to whatlang's ISO 639-3 enum.
///
/// Model metadata may use ISO 639-1, ISO 639-3, or BCP-47-style regional and
/// script tags. Filler profiles only care about the primary language, so
/// `pt-BR`/`PT_br` normalize to `pt` and `zh-Hant` normalizes to `zh`.
/// Whatlang represents Mandarin as `cmn`, which has no ISO 639-1 form.
fn whatlang_lang_for_model_code(code: &str) -> Option<Lang> {
    let primary = code
        .trim()
        .split(&['-', '_'][..])
        .next()?
        .to_ascii_lowercase();

    if primary == "zh" {
        return Some(Lang::Cmn);
    }

    let language = match primary.len() {
        2 => isolang::Language::from_639_1(&primary)?,
        3 => isolang::Language::from_639_3(&primary)?,
        _ => return None,
    };

    Lang::from_code(language.to_639_3())
}

fn iso639_1_for_whatlang(lang: Lang) -> Option<&'static str> {
    match lang {
        Lang::Cmn => Some("zh"),
        other => isolang::Language::from_639_3(other.code())?.to_639_1(),
    }
}

/// Detects the language of transcribed text, constrained to the languages the
/// model can output. Returns an ISO 639-1 code only for a reliable,
/// high-confidence detection; `None` otherwise.
pub fn detect_output_language(text: &str, supported_languages: &[String]) -> Option<String> {
    // Codes whatlang cannot represent (e.g. Maltese in Parakeet V3's list,
    // Cantonese in SenseVoice's) are dropped rather than disabling detection
    // for the whole model. Text in a dropped language only causes harm if it
    // clears the confidence gate as en/de/fr — the only gated filler profiles —
    // which is the same misdetection risk the gate already absorbs for in-list
    // confusions like pt vs es.
    let allowlist: Vec<Lang> = supported_languages
        .iter()
        .filter_map(|code| whatlang_lang_for_model_code(code))
        .collect();

    let detector = if supported_languages.is_empty() {
        // No published metadata means no constraint, not no detection.
        Detector::new()
    } else if allowlist.is_empty() {
        // Metadata exists but none of it is representable: any detection
        // would name a language the model cannot output.
        return None;
    } else {
        Detector::with_allowlist(allowlist)
    };
    let info = detector.detect(text)?;
    if !info.is_reliable() || info.confidence() < MIN_CONFIDENCE {
        return None;
    }

    iso639_1_for_whatlang(info.lang()).map(str::to_string)
}

/// The language a text is mostly written in, for telling a language model
/// which one to write: a confident detection first, whatever the language;
/// when in doubt (a short or mixed text), the likeliest of the languages the
/// person speaks. `None` when they speak fewer than two and it's in doubt.
pub fn detect_main_language(text: &str, spoken_languages: &[String]) -> Option<String> {
    if let Some(language) = detect_output_language(text, &[]) {
        return Some(language);
    }
    let spoken: Vec<Lang> = spoken_languages
        .iter()
        .filter_map(|code| whatlang_lang_for_model_code(code))
        .collect();
    if spoken.len() < 2 {
        return None;
    }
    let lang = Detector::with_allowlist(spoken).detect_lang(text)?;
    iso639_1_for_whatlang(lang).map(str::to_string)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn the_main_language_is_the_one_most_of_the_text_is_in() {
        let spoken = langs(&["it", "en"]);
        for (text, expected) in [
            ("So I'm just testing the recording of the call.", "en"),
            ("Ricordati di comprare il latte e il pane.", "it"),
            ("Let me know if the notes look right.", "en"),
            (
                "Allora, dobbiamo sistemare la pagina dei pagamenti entro venerdì. The budget is still ten thousand. Poi domani mando il documento a Giulia e lei lo controlla.",
                "it",
            ),
            (
                "So we have to fix the payment page by Friday. Il budget è ancora diecimila. Then tomorrow I send the document to Julia and she checks it.",
                "en",
            ),
        ] {
            assert_eq!(
                detect_main_language(text, &spoken).as_deref(),
                Some(expected),
                "{text}"
            );
        }
        // Not one of theirs, but clear.
        assert_eq!(
            detect_main_language(
                "Nous avons décidé de repousser le lancement à la semaine prochaine parce que la page de paiement ne fonctionne pas encore.",
                &spoken
            )
            .as_deref(),
            Some("fr")
        );
        // In doubt, with nothing to choose between.
        assert_eq!(detect_main_language("ok", &langs(&["it"])), None);
    }

    fn langs(codes: &[&str]) -> Vec<String> {
        codes.iter().map(|c| c.to_string()).collect()
    }

    #[test]
    fn detects_portuguese_sentence_containing_um() {
        let detected = detect_output_language(
            "eu vi um carro na rua ontem de manhã quando fui ao mercado",
            &langs(&["en", "pt", "es"]),
        );
        assert_eq!(detected.as_deref(), Some("pt"));
    }

    #[test]
    fn short_ambiguous_text_returns_none() {
        let detected = detect_output_language("um ok", &langs(&["en", "pt"]));
        assert_eq!(detected, None);
    }

    #[test]
    fn normalizes_model_language_codes() {
        assert_eq!(whatlang_lang_for_model_code("pt-BR"), Some(Lang::Por));
        assert_eq!(whatlang_lang_for_model_code("PT_br"), Some(Lang::Por));
        assert_eq!(whatlang_lang_for_model_code("eng"), Some(Lang::Eng));
        assert_eq!(whatlang_lang_for_model_code("zh-Hant"), Some(Lang::Cmn));
        assert_eq!(iso639_1_for_whatlang(Lang::Cmn), Some("zh"));
    }

    #[test]
    fn regional_allowlist_preserves_portuguese_detection() {
        let detected = detect_output_language(
            "eu vi um carro na rua ontem de manhã quando fui ao mercado",
            &langs(&["en", "pt-BR"]),
        );
        assert_eq!(detected.as_deref(), Some("pt"));
    }

    #[test]
    fn unmappable_codes_are_dropped_not_fatal() {
        // SenseVoice lists Cantonese (`yue`), which whatlang cannot represent;
        // detection must still work for the representable languages.
        let detected = detect_output_language(
            "um so the weather forecast said it would probably rain throughout the whole weekend",
            &langs(&["zh", "yue", "en", "ja", "ko"]),
        );
        assert_eq!(detected.as_deref(), Some("en"));
    }

    #[test]
    fn parakeet_v3_language_list_still_detects() {
        // Parakeet V3's metadata includes Maltese (`mt`), unrepresentable in
        // whatlang; the remaining 24 languages must stay detectable.
        let parakeet_v3 = langs(&[
            "bg", "hr", "cs", "da", "nl", "en", "et", "fi", "fr", "de", "el", "hu", "it", "lv",
            "lt", "mt", "pl", "pt", "ro", "sk", "sl", "es", "sv", "ru", "uk",
        ]);
        let detected = detect_output_language(
            "eu vi um carro na rua ontem de manhã quando fui ao mercado",
            &parakeet_v3,
        );
        assert_eq!(detected.as_deref(), Some("pt"));
    }

    #[test]
    fn fully_unmappable_metadata_fails_closed() {
        // If nothing the model outputs is representable, any answer would name
        // a language the model cannot produce.
        let text = "eu vi um carro na rua ontem de manhã quando fui ao mercado";
        assert_eq!(detect_output_language(text, &langs(&["yue"])), None);
    }

    #[test]
    fn missing_metadata_detects_unconstrained() {
        let detected = detect_output_language(
            "eu vi um carro na rua ontem de manhã quando fui ao mercado",
            &[],
        );
        assert_eq!(detected.as_deref(), Some("pt"));
    }
}
