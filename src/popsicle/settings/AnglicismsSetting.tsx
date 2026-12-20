import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";

/** Mirrors `Anglicisms` in src-tauri/src/popsicle/anglicisms.rs. */
interface Anglicisms {
  enabled: boolean;
  words: string[];
}

/**
 * Under Custom Words: the English words Italians use every day, which the
 * speech model is told to expect when Italian is spoken, and their list.
 */
export function AnglicismsSetting({ grouped }: { grouped?: boolean }) {
  const { t } = useTranslation();
  const [state, setState] = useState<Anglicisms | null>(null);
  const [listOpen, setListOpen] = useState(false);
  useEffect(() => {
    invoke<Anglicisms>("popsicle_anglicisms").then(setState, () => {});
  }, []);
  if (!state) return null;
  return (
    // The notepad's "Words to recognize" panel opens Settings here
    // ("dictate#popsicle-words"): this and Custom Words just above.
    <div id="popsicle-words">
      <ToggleSwitch
        label={t("popsicle.settings.anglicisms.title")}
        description={t("popsicle.settings.anglicisms.description", {
          examples: state.words.slice(0, 6).join(", "),
        })}
        descriptionMode="tooltip"
        checked={state.enabled}
        onChange={(enabled) => {
          setState({ ...state, enabled });
          invoke("popsicle_set_anglicisms", { enabled }).catch(() => {});
        }}
        grouped={grouped}
      />
      <div className="px-4 pb-3 -mt-1 text-xs text-ink-3">
        <button
          type="button"
          className="underline underline-offset-2 hover:text-text"
          onClick={() => setListOpen(!listOpen)}
        >
          {listOpen
            ? t("popsicle.settings.anglicisms.hide")
            : t("popsicle.settings.anglicisms.show", {
                count: state.words.length,
              })}
        </button>
        {listOpen && (
          <p className="mt-1.5 leading-relaxed">{state.words.join(", ")}</p>
        )}
      </div>
    </div>
  );
}
