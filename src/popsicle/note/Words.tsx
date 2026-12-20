import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { X } from "lucide-react";
import { commands } from "@/bindings";
import type { SoundKind } from "@/popsicle/bar/sound";

/** Mirrors `Anglicisms` in src-tauri/src/popsicle/anglicisms.rs. */
interface Anglicisms {
  enabled: boolean;
  words: string[];
}

/** As Settings → Advanced → Custom Words cleans a new word. */
const normalize = (word: string) =>
  word
    .replace(/[<>"']/g, "")
    .replace(/\s+/g, " ")
    .trim();

const MAX_LENGTH = 50;
/** How long "added" shows under the field. */
const ADDED_MS = 2200;

/**
 * Add a word the speech model should recognize (Handy's custom words, the
 * same list as in Settings, where they can all be seen and removed), and
 * switch the common English words for Italian speakers. Opened from the
 * tab under the page.
 */
export function WordsPanel({
  sound,
  onClose,
}: {
  sound: (kind: SoundKind) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [words, setWords] = useState<string[] | null>(null);
  const [english, setEnglish] = useState<Anglicisms | null>(null);
  const [draft, setDraft] = useState("");
  const [added, setAdded] = useState<string | null>(null);
  const addedTimer = useRef<number | undefined>(undefined);

  useEffect(() => {
    commands
      .getAppSettings()
      .then((r) =>
        setWords(r.status === "ok" ? (r.data.custom_words ?? []) : []),
      )
      .catch(() => setWords([]));
    invoke<Anglicisms>("popsicle_anglicisms").then(setEnglish, () => {});
    return () => window.clearTimeout(addedTimer.current);
  }, []);

  const word = normalize(draft);
  const add = () => {
    if (!words || !word || word.length > MAX_LENGTH) return;
    sound("default");
    const known = words.some((w) => w.toLowerCase() === word.toLowerCase());
    if (!known) {
      const next = [...words, word];
      setWords(next);
      commands.updateCustomWords(next).catch(() => {});
    }
    setDraft("");
    setAdded(word);
    window.clearTimeout(addedTimer.current);
    addedTimer.current = window.setTimeout(() => setAdded(null), ADDED_MS);
  };
  const onKey = (e: KeyboardEvent<HTMLInputElement>) => {
    if (e.nativeEvent.isComposing) return;
    if (e.key === "Enter") {
      e.preventDefault();
      add();
    }
  };

  return (
    <div className="pn-pop pn-words" role="dialog">
      <div className="pn-pop-head">
        <span>{t("popsicle.note.words.title")}</span>
        <button
          type="button"
          className="pn-pop-x"
          aria-label={t("popsicle.note.words.close")}
          title={t("popsicle.note.words.close")}
          onClick={() => {
            sound("shrink");
            onClose();
          }}
        >
          <X size={14} strokeWidth={2.6} />
        </button>
      </div>
      <p className="pn-words-hint">{t("popsicle.note.words.hint")}</p>
      {/* All of them, to see and remove: Settings → Advanced. */}
      <button
        type="button"
        className="pn-words-settings"
        onClick={() => {
          sound("default");
          invoke("popsicle_open_section", {
            section: "dictate#popsicle-words",
          }).catch(() => {});
        }}
      >
        {t("popsicle.note.words.seeAll", { count: words?.length ?? 0 })}
      </button>
      <div className="pn-words-add">
        <input
          type="text"
          value={draft}
          maxLength={MAX_LENGTH}
          placeholder={t("popsicle.note.words.placeholder")}
          onChange={(e) => setDraft(e.target.value)}
          onKeyDown={onKey}
        />
        <button type="button" disabled={!word} onClick={add}>
          {t("popsicle.note.words.add")}
        </button>
      </div>
      <p className="pn-words-added" aria-live="polite">
        {added && t("popsicle.note.words.added", { word: added })}
      </p>
      {english && (
        <div className="pn-words-english">
          <span>
            {t("popsicle.note.words.english", {
              count: english.words.length,
            })}
          </span>
          <button
            type="button"
            role="switch"
            className="pn-switch"
            aria-checked={english.enabled}
            aria-label={t("popsicle.settings.anglicisms.title")}
            onClick={() => {
              sound("toggle");
              const enabled = !english.enabled;
              setEnglish({ ...english, enabled });
              invoke("popsicle_set_anglicisms", { enabled }).catch(() => {});
            }}
          />
        </div>
      )}
    </div>
  );
}
