import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { commands, type PromptId, type PromptText } from "@/bindings";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { Button } from "@/components/ui/Button";
import { Textarea } from "@/components/ui/Textarea";

/*
 * Settings → Prompts: what Popsicle tells the language model for each key
 * and for a call's note (popsicle/prompts.rs). Each one can be read,
 * rewritten and put back as it was.
 */

/** A key's name on the bar; a call's note has none. */
const NAME_KEYS: Record<PromptId, string> = {
  clean: "popsicle.buttons.items.clean.name",
  bullets: "popsicle.buttons.items.bullets.name",
  map: "popsicle.buttons.items.map.name",
  summary: "popsicle.buttons.items.summary.name",
  translate: "popsicle.buttons.items.translate.name",
  call: "sidebar.calls",
};

/** How long "Saved" shows. */
const SAVED_MS = 1800;

function PromptRow({
  prompt,
  onChange,
}: {
  prompt: PromptText;
  onChange: (custom: string | null) => void;
}) {
  const { t } = useTranslation();
  const current = prompt.custom ?? prompt.original;
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState(current);
  const [saved, setSaved] = useState(false);
  // After "Reset": the text it replaced, to take it back.
  const [undo, setUndo] = useState<string | null>(null);

  useEffect(() => setDraft(current), [current]);
  useEffect(() => {
    if (!saved) return;
    const timer = window.setTimeout(() => setSaved(false), SAVED_MS);
    return () => window.clearTimeout(timer);
  }, [saved]);

  const save = () => {
    const text = draft.trim();
    onChange(text && text !== prompt.original.trim() ? text : null);
    setUndo(null);
    setSaved(true);
  };
  const reset = () => {
    setUndo(prompt.custom);
    onChange(null);
  };
  const takeBack = () => {
    onChange(undo);
    setUndo(null);
  };

  const changed = draft.trim() !== current.trim();
  return (
    <div className="px-4 py-3">
      <button
        type="button"
        aria-expanded={open}
        onClick={() => setOpen(!open)}
        className="flex w-full cursor-pointer items-start gap-3 text-start"
      >
        <span className="min-w-0 flex-1">
          <span className="flex items-center gap-2">
            <span className="text-sm font-semibold">
              {t(NAME_KEYS[prompt.id])}
            </span>
            {prompt.custom && (
              <span className="rounded-full bg-logo-primary/12 px-2 py-px text-[11px] font-medium text-text">
                {t("popsicle.prompts.custom")}
              </span>
            )}
          </span>
          <span className="mt-0.5 block text-xs text-ink-2">
            {t(`popsicle.prompts.items.${prompt.id}`)}
          </span>
        </span>
        <span className="flex shrink-0 items-center gap-1 pt-0.5 text-xs font-medium text-ink-2">
          {t(open ? "popsicle.prompts.close" : "popsicle.prompts.edit")}
          <ChevronDown
            className={`h-4 w-4 transition-transform ${open ? "rotate-180" : ""}`}
          />
        </span>
      </button>

      {open && (
        <div className="mt-3 space-y-2">
          <Textarea
            value={draft}
            onChange={(e) => setDraft(e.target.value)}
            spellCheck={false}
            rows={12}
            className="w-full font-mono text-xs leading-relaxed"
            aria-label={t(NAME_KEYS[prompt.id])}
          />
          <p className="text-xs text-ink-2">
            {t(`popsicle.prompts.notes.${prompt.id}`)}
          </p>
          <div className="flex flex-wrap items-center gap-2">
            <Button size="sm" disabled={!changed} onClick={save}>
              {t("popsicle.prompts.save")}
            </Button>
            <Button
              size="sm"
              variant="secondary"
              disabled={!prompt.custom && !changed}
              onClick={
                changed && !prompt.custom ? () => setDraft(current) : reset
              }
            >
              {t(
                changed && !prompt.custom
                  ? "popsicle.prompts.discard"
                  : "popsicle.prompts.reset",
              )}
            </Button>
            <span className="text-xs text-ink-2" aria-live="polite">
              {saved && !changed && t("popsicle.prompts.saved")}
              {undo !== null && (
                <>
                  {t("popsicle.prompts.resetDone")}{" "}
                  <button
                    type="button"
                    onClick={takeBack}
                    className="cursor-pointer font-medium text-text underline underline-offset-2"
                  >
                    {t("popsicle.prompts.undo")}
                  </button>
                </>
              )}
            </span>
          </div>
        </div>
      )}
    </div>
  );
}

export function PromptsSettings() {
  const { t } = useTranslation();
  const [prompts, setPrompts] = useState<PromptText[] | null>(null);

  useEffect(() => {
    commands.popsiclePrompts().then(setPrompts, () => setPrompts([]));
  }, []);

  const change = (id: PromptId, custom: string | null) => {
    setPrompts(
      (all) => all?.map((p) => (p.id === id ? { ...p, custom } : p)) ?? all,
    );
    commands.popsicleSetPrompt(id, custom).catch(() => {});
  };

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup
        title={t("popsicle.prompts.title")}
        description={t("popsicle.prompts.intro")}
      >
        {(prompts ?? []).map((prompt) => (
          <PromptRow
            key={prompt.id}
            prompt={prompt}
            onChange={(custom) => change(prompt.id, custom)}
          />
        ))}
      </SettingsGroup>
      <p className="px-1 text-xs text-ink-3">{t("popsicle.prompts.how")}</p>
    </div>
  );
}
