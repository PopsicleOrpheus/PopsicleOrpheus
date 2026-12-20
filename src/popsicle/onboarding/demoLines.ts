import { demoLine } from "@/components/onboarding/data/samples";
import type { ChineseScriptChoice } from "@/lib/utils/languageSuggestions";

/*
 * What's said and what lands in onboarding's demo, now that it shows two of
 * the bar's keys: Translate (a chat reply, said in your language, written in
 * another) and Bullet points (a note, said as a sentence, written as a
 * list). Sample speech, not UI copy, so not in i18n.
 */

const LINES = {
  it: {
    reply: "Sì! Arrivo dieci minuti in ritardo, tienimi un posto.",
    note: "Sabato picnic al parco, poi cena da Rosa. Portare la coperta blu e la cassa.",
    list: "• Sabato: picnic al parco\n• Cena da Rosa\n• Coperta blu e cassa",
  },
  en: {
    reply: "Yes! Running ten minutes late, save me a seat.",
    note: "Picnic in the park on Saturday, then dinner at Rosa's. Bring the blue blanket and the speaker.",
    list: "• Saturday: picnic in the park\n• Dinner at Rosa's\n• Blue blanket and speaker",
  },
};

/** The design-review question every other sample starts with, in English. */
const REVIEW_EN = "Can we move tomorrow's design review to three?";

export type DemoKey = "translate" | "bullets";

export interface DemoTake {
  /** What the person says, and in which language. */
  said: string;
  saidLang: string;
  /** What lands in the app, and in which language. */
  text: string;
  lang: string;
}

export function demoTake(
  key: DemoKey,
  languages: string[],
  script: ChineseScriptChoice,
): DemoTake {
  const known = languages.find((l) => l === "it" || l === "en");
  if (key === "bullets") {
    const l = known ?? "en";
    return { said: LINES[l].note, saidLang: l, text: LINES[l].list, lang: l };
  }
  if (known) {
    const other = known === "it" ? "en" : "it";
    return {
      said: LINES[known].reply,
      saidLang: known,
      text: LINES[other].reply,
      lang: other,
    };
  }
  // Another language: its own line, written in English.
  const line = demoLine(languages, script, "hold");
  return {
    said: line.text,
    saidLang: line.language,
    text: REVIEW_EN,
    lang: "en",
  };
}
