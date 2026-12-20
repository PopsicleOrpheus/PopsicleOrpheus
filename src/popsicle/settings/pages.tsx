import { useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronDown } from "lucide-react";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { useSettings } from "@/hooks/useSettings";
import { isChinese } from "@/lib/utils/languageSuggestions";
import { AccelerationSelector } from "@/components/settings/AccelerationSelector";
import { AirPodsMode } from "@/components/settings/AirPodsMode";
import { AppendTrailingSpace } from "@/components/settings/AppendTrailingSpace";
import { AudioFeedback } from "@/components/settings/AudioFeedback";
import { AutoSubmit } from "@/components/settings/AutoSubmit";
import { AutostartToggle } from "@/components/settings/AutostartToggle";
import { ChannelSelector } from "@/components/settings/ChannelSelector";
import { ChineseScriptSetting } from "@/components/settings/ChineseScript";
import { ClipboardHandlingSetting } from "@/components/settings/ClipboardHandling";
import { CustomWords } from "@/components/settings/CustomWords";
import { ExperimentalToggle } from "@/components/settings/ExperimentalToggle";
import { FillerWordRemoval } from "@/components/settings/FillerWordRemoval";
import { HistoryLimit } from "@/components/settings/HistoryLimit";
import { LanguageDetection } from "@/components/settings/LanguageDetection";
import { LazyStreamClose } from "@/components/settings/LazyStreamClose";
import { LongFormChunking } from "@/components/settings/LongFormChunking";
import { MicrophoneSelector } from "@/components/settings/MicrophoneSelector";
import { ModelUnloadTimeoutSetting } from "@/components/settings/ModelUnloadTimeout";
import { MuteWhileRecording } from "@/components/settings/MuteWhileRecording";
import { OutputDeviceSelector } from "@/components/settings/OutputDeviceSelector";
import { PasteMethodSetting } from "@/components/settings/PasteMethod";
import { PostProcessingToggle } from "@/components/settings/PostProcessingToggle";
import { PreferredLanguages } from "@/components/settings/PreferredLanguages";
import { RecordingRetentionPeriodSelector } from "@/components/settings/RecordingRetentionPeriod";
import { ShowTrayIcon } from "@/components/settings/ShowTrayIcon";
import { StartHidden } from "@/components/settings/StartHidden";
import { TypingToolSetting } from "@/components/settings/TypingTool";
import { VadBackendSelector } from "@/components/settings/VadBackendSelector";
import { VoiceActivityDetection } from "@/components/settings/VoiceActivityDetection";
import { VolumeSlider } from "@/components/settings/VolumeSlider";
import { KeyboardImplementationSelector } from "@/components/settings/debug/KeyboardImplementationSelector";
import { ModelSettingsCard } from "@/components/settings/general/ModelSettingsCard";
import { HistorySettings } from "@/components/settings/history/HistorySettings";
import { PostProcessingSettings } from "@/components/settings/post-processing/PostProcessingSettings";
import { AnglicismsSetting } from "./AnglicismsSetting";
import { ShortcutsLink } from "./ShortcutsSettings";

/*
 * The pages that gather settings from where Handy kept them (General,
 * Advanced) into Popsicle's sections (components/Sidebar.tsx): each one
 * answers one question, and the technical ones wait behind a fold.
 */

/** Dictate → Voice: the shortcut, your languages, the microphone and its
 * sounds, the words to expect. */
export function DictateSettings() {
  const { t } = useTranslation();
  const { audioFeedbackEnabled, getSetting } = useSettings();
  const experimental = getSetting("experimental_enabled") || false;
  // Only for Chinese speakers, or anyone who already picked a script.
  const speaksChinese =
    (getSetting("spoken_languages") ?? []).some(isChinese) ||
    (getSetting("chinese_script") ?? "as_transcribed") !== "as_transcribed";
  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup title={t("popsicle.sections.dictate.shortcut")}>
        <ShortcutsLink hint={t("popsicle.shortcuts.linkGeneral")} />
      </SettingsGroup>
      <SettingsGroup title={t("settings.languages.title")}>
        <PreferredLanguages descriptionMode="tooltip" grouped={true} />
        {speaksChinese && (
          <ChineseScriptSetting descriptionMode="tooltip" grouped={true} />
        )}
        {experimental && (
          <LanguageDetection descriptionMode="tooltip" grouped={true} />
        )}
      </SettingsGroup>
      <ModelSettingsCard />
      <SettingsGroup title={t("settings.sound.title")}>
        <MicrophoneSelector descriptionMode="tooltip" grouped={true} />
        <ChannelSelector descriptionMode="tooltip" grouped={true} />
        <MuteWhileRecording descriptionMode="tooltip" grouped={true} />
        {experimental && (
          <AirPodsMode descriptionMode="tooltip" grouped={true} />
        )}
        <AudioFeedback descriptionMode="tooltip" grouped={true} />
        <OutputDeviceSelector
          descriptionMode="tooltip"
          grouped={true}
          disabled={!audioFeedbackEnabled}
        />
        <VolumeSlider disabled={!audioFeedbackEnabled} />
      </SettingsGroup>
      {/* "dictate#popsicle-words" (the notepad's words panel) lands on
        Custom Words and the anglicisms right under it. */}
      <SettingsGroup title={t("popsicle.sections.dictate.words")}>
        <CustomWords descriptionMode="tooltip" grouped />
        <AnglicismsSetting grouped />
        <FillerWordRemoval descriptionMode="tooltip" grouped={true} />
      </SettingsGroup>
    </div>
  );
}

/** Dictate → Pasting: how the text gets where the cursor is. */
export function PasteSettings() {
  const { t } = useTranslation();
  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup title={t("settings.advanced.groups.output")}>
        <PasteMethodSetting descriptionMode="tooltip" grouped={true} />
        <TypingToolSetting descriptionMode="tooltip" grouped={true} />
        <ClipboardHandlingSetting descriptionMode="tooltip" grouped={true} />
        <AutoSubmit descriptionMode="tooltip" grouped={true} />
        <AppendTrailingSpace descriptionMode="tooltip" grouped={true} />
      </SettingsGroup>
    </div>
  );
}

/** Archive → History: how long it keeps them, then the dictations. */
export function HistoryPage() {
  const { t } = useTranslation();
  return (
    <>
      <div className="max-w-3xl w-full mx-auto">
        <SettingsGroup title={t("popsicle.sections.archive.keep")}>
          <HistoryLimit descriptionMode="tooltip" grouped={true} />
          <RecordingRetentionPeriodSelector
            descriptionMode="tooltip"
            grouped={true}
          />
        </SettingsGroup>
      </div>
      <HistorySettings />
    </>
  );
}

/** Clean text → Online service: Handy's post-processing, behind its
 * switch (an experimental one). */
export function ServicePage() {
  const { getSetting } = useSettings();
  const { t } = useTranslation();
  const experimental = getSetting("experimental_enabled") || false;
  const enabled = getSetting("post_process_enabled") || false;
  return (
    <>
      {experimental && (
        <div className="max-w-3xl w-full mx-auto">
          <SettingsGroup title={t("popsicle.sections.text.serviceSwitch")}>
            <PostProcessingToggle descriptionMode="tooltip" grouped={true} />
          </SettingsGroup>
        </div>
      )}
      {enabled && <PostProcessingSettings />}
    </>
  );
}

/** System → General: how Popsicle starts, and the technical options,
 * folded away. */
export function SystemSettings() {
  const { t } = useTranslation();
  const { getSetting } = useSettings();
  const experimental = getSetting("experimental_enabled") || false;
  const [technical, setTechnical] = useState(false);
  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup title={t("settings.advanced.groups.app")}>
        <AutostartToggle descriptionMode="tooltip" grouped={true} />
        <StartHidden descriptionMode="tooltip" grouped={true} />
        <ShowTrayIcon descriptionMode="tooltip" grouped={true} />
      </SettingsGroup>

      <div className="space-y-2">
        <button
          type="button"
          aria-expanded={technical}
          data-fold
          onClick={() => setTechnical(!technical)}
          className="flex w-full cursor-pointer items-start gap-2 rounded-lg px-1 text-start focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary"
        >
          <span className="min-w-0 flex-1">
            <span
              data-ui="group-title"
              className="block text-[13px] font-semibold text-text"
            >
              {t("popsicle.sections.system.technical")}
            </span>
            <span className="mt-0.5 block text-xs text-ink-2">
              {t("popsicle.sections.system.technicalHint")}
            </span>
          </span>
          <ChevronDown
            aria-hidden="true"
            className={`mt-0.5 size-4 shrink-0 text-ink-2 transition-transform ${technical ? "rotate-180" : ""}`}
          />
        </button>
        {technical && (
          <SettingsGroup>
            <ModelUnloadTimeoutSetting
              descriptionMode="tooltip"
              grouped={true}
            />
            <VoiceActivityDetection descriptionMode="tooltip" grouped={true} />
            <LongFormChunking descriptionMode="tooltip" grouped={true} />
            <ExperimentalToggle descriptionMode="tooltip" grouped={true} />
            {experimental && (
              <>
                <KeyboardImplementationSelector
                  descriptionMode="tooltip"
                  grouped={true}
                />
                <AccelerationSelector
                  descriptionMode="tooltip"
                  grouped={true}
                />
                <LazyStreamClose descriptionMode="tooltip" grouped={true} />
                <VadBackendSelector descriptionMode="tooltip" grouped={true} />
              </>
            )}
          </SettingsGroup>
        )}
      </div>
    </div>
  );
}
