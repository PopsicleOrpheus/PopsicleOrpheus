import { PLAYLISTS } from "@/popsicle/freezer/cozy/playlists";
import React, { useState, useEffect } from "react";
import { useTranslation } from "react-i18next";
import { getVersion } from "@tauri-apps/api/app";
import { openUrl } from "@tauri-apps/plugin-opener";
import { SettingsGroup } from "../../ui/SettingsGroup";
import { SettingContainer } from "../../ui/SettingContainer";
import { Button } from "../../ui/Button";
import { AppDataDirectory } from "../AppDataDirectory";
import { AppLanguageSelector } from "../AppLanguageSelector";
import { ShowWhatsNewOnUpdate } from "../ShowWhatsNewOnUpdate";
import { WelcomeAgain } from "@/popsicle/settings/WelcomeAgain";
import { LogDirectory } from "../debug";

/** Who plays the Freezer's music, once each, with the license (CC0 and
 * public domain: a name is enough). */
const MUSIC_CREDITS = (() => {
  const seen = new Map<string, string>();
  for (const list of PLAYLISTS)
    for (const t of list.tracks)
      if (t.license !== "CC BY 4.0" && !seen.has(t.artist))
        seen.set(t.artist, t.license);
  return [...seen].map(([artist, license]) => `${artist} (${license})`);
})();

/** CC BY tracks: title, author, source and license, each with its link
 * (what CC BY asks for). */
const CC_BY_TRACKS = PLAYLISTS.flatMap((list) =>
  list.tracks.filter((t) => t.license === "CC BY 4.0"),
);
const CC_BY_URL = "https://creativecommons.org/licenses/by/4.0/";

export const AboutSettings: React.FC = () => {
  const { t } = useTranslation();
  const [version, setVersion] = useState("");

  useEffect(() => {
    const fetchVersion = async () => {
      try {
        const appVersion = await getVersion();
        setVersion(appVersion);
      } catch (error) {
        console.error("Failed to get app version:", error);
        setVersion("0.1.2");
      }
    };

    fetchVersion();
  }, []);

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup title={t("settings.about.title")}>
        <AppLanguageSelector descriptionMode="tooltip" grouped={true} />
        <SettingContainer
          title={t("settings.about.version.title")}
          description={t("settings.about.version.description")}
          grouped={true}
        >
          {/* eslint-disable-next-line i18next/no-literal-string */}
          <span className="text-sm font-mono">v{version}</span>
        </SettingContainer>

        <ShowWhatsNewOnUpdate descriptionMode="tooltip" grouped={true} />
        <WelcomeAgain />

        <AppDataDirectory descriptionMode="tooltip" grouped={true} />
        <LogDirectory grouped={true} />
      </SettingsGroup>

      <SettingsGroup title={t("settings.about.acknowledgments.title")}>
        {/* Popsicle: Handy's MIT notice, the one place it is named. */}
        <SettingContainer
          title={t("settings.about.acknowledgments.handy.title")}
          description={t("settings.about.acknowledgments.handy.description")}
          grouped={true}
        >
          <Button
            variant="secondary"
            size="md"
            onClick={() => openUrl("https://github.com/cjpais/Handy")}
          >
            {t("settings.about.acknowledgments.handy.button")}
          </Button>
        </SettingContainer>
        <SettingContainer
          title={t("settings.about.acknowledgments.ggml.title")}
          description={t("settings.about.acknowledgments.ggml.description")}
          grouped={true}
          layout="stacked"
        >
          <div className="text-sm text-ink-3">
            {t("settings.about.acknowledgments.ggml.details")}
          </div>
        </SettingContainer>
        {/* Popsicle: the Freezer's music and its rain; "Piano" is CC BY,
            its author must be named (freezer/cozy/playlists.ts). */}
        <SettingContainer
          title={t("settings.about.acknowledgments.music.title")}
          description={t("settings.about.acknowledgments.music.description")}
          grouped={true}
          layout="stacked"
        >
          <ul className="text-sm text-ink-3 m-0 ps-4 list-disc">
            {CC_BY_TRACKS.map((track) => (
              <li key={track.file}>
                {t("settings.about.acknowledgments.music.attribution", {
                  title: track.title,
                  artist: track.artist,
                })}{" "}
                (
                <button
                  type="button"
                  className="underline hover:text-ink-2"
                  onClick={() => openUrl(track.source)}
                >
                  {t("settings.about.acknowledgments.music.source")}
                </button>
                ,{" "}
                <button
                  type="button"
                  className="underline hover:text-ink-2"
                  onClick={() => openUrl(CC_BY_URL)}
                >
                  {track.license}
                </button>
                )
              </li>
            ))}
            {MUSIC_CREDITS.map((line) => (
              <li key={line}>{line}</li>
            ))}
            <li>{t("settings.about.acknowledgments.music.rain")}</li>
          </ul>
        </SettingContainer>
      </SettingsGroup>
    </div>
  );
};
