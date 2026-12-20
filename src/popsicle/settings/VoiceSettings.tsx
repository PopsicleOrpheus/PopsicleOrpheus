import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { TriangleAlert } from "lucide-react";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";

/*
 * Settings → Voice commands: the commands said at the start of a dictation
 * (always on, popsicle/voice.rs), and "Ehi Orpheus" (popsicle/wake.rs), off
 * until turned on here, with what it costs said plainly.
 */

/** Each command, its example, in the order they're listed. */
const COMMANDS = [
  "write",
  "bullets",
  "map",
  "clean",
  "summary",
  "translate",
  "note",
] as const;

export function VoiceSettings() {
  const { t } = useTranslation();
  const [wake, setWake] = useState(false);
  const [busy, setBusy] = useState(false);
  const [voiceStop, setVoiceStop] = useState(true);

  useEffect(() => {
    invoke<boolean>("popsicle_wake_enabled").then(setWake, () => {});
    invoke<boolean>("popsicle_voice_stop_enabled").then(setVoiceStop, () => {});
  }, []);

  const toggleVoiceStop = (on: boolean) => {
    setVoiceStop(on);
    invoke("popsicle_set_voice_stop", { enabled: on }).catch(() =>
      setVoiceStop(!on),
    );
  };

  const toggleWake = (on: boolean) => {
    setWake(on);
    setBusy(true);
    invoke("popsicle_set_wake", { enabled: on })
      .catch(() => setWake(!on))
      .finally(() => setBusy(false));
  };

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup
        title={t("popsicle.voice.commands.title")}
        description={t("popsicle.voice.commands.description")}
      >
        {COMMANDS.map((id) => (
          <div key={id} className="flex items-start gap-4 px-4 py-3">
            <span className="w-32 shrink-0 pt-0.5 text-sm font-semibold">
              {t(`popsicle.voice.commands.items.${id}.say`)}
            </span>
            <span className="min-w-0 flex-1">
              <span className="block text-sm">
                {t(`popsicle.voice.commands.items.${id}.what`)}
              </span>
              <span className="mt-0.5 block text-xs italic text-ink-2">
                {t(`popsicle.voice.commands.items.${id}.example`)}
              </span>
            </span>
          </div>
        ))}
      </SettingsGroup>

      <SettingsGroup
        title={t("popsicle.voice.end.title")}
        description={t("popsicle.voice.end.description")}
      >
        {(["stop", "send", "cancel"] as const).map((id) => (
          <div key={id} className="flex items-start gap-4 px-4 py-3">
            <span className="w-32 shrink-0 pt-0.5 text-sm font-semibold">
              {t(`popsicle.voice.end.${id}.say`)}
            </span>
            <span className="min-w-0 flex-1 text-sm">
              {t(`popsicle.voice.end.${id}.what`)}
            </span>
          </div>
        ))}
        <ToggleSwitch
          label={t("popsicle.voice.end.toggle")}
          description={t("popsicle.voice.end.toggleHint")}
          descriptionMode="inline"
          checked={voiceStop}
          onChange={toggleVoiceStop}
          grouped
        />
      </SettingsGroup>

      <SettingsGroup
        title={t("popsicle.voice.wake.title")}
        description={t("popsicle.voice.wake.description")}
      >
        <ToggleSwitch
          label={t("popsicle.voice.wake.toggle")}
          description={t("popsicle.voice.wake.toggleHint")}
          descriptionMode="inline"
          checked={wake}
          isUpdating={busy}
          onChange={toggleWake}
          grouped
        />
        <div className="flex items-start gap-2.5 px-4 py-3 text-xs leading-relaxed text-ink-2">
          <TriangleAlert className="mt-0.5 size-4 shrink-0 text-warning" />
          <span>{t("popsicle.voice.wake.costs")}</span>
        </div>
      </SettingsGroup>
    </div>
  );
}
