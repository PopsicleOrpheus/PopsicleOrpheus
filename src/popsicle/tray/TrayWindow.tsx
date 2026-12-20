import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWindow, LogicalSize } from "@tauri-apps/api/window";
import { exit } from "@tauri-apps/plugin-process";
import { Eye, EyeOff, Power, Settings, Sparkles } from "lucide-react";
import { TrayPanel } from "@/components/onboarding/TrayPanel";
import { useSettings } from "@/hooks/useSettings";
import { useOsType } from "@/hooks/useOsType";
import { useShortcutCapture } from "@/hooks/useShortcutCapture";
import { keycapLabel } from "@/lib/utils/keyboard";
import { useModelStore } from "@/stores/modelStore";
import { syncLanguageFromSettings } from "@/i18n";
import { syncThemeFromSettings } from "@/lib/utils/theme";
import { useBrandSync } from "@/popsicle/brand/useBrand";

/*
 * The panel under the menu bar icon (popsicle/traypanel.rs): onboarding's
 * last-screen panel, live. Languages and the voice model open Settings;
 * the shortcut is changed right here; then the bar, Settings and Quit.
 */

const WIDTH = 340;

const close = () => invoke("popsicle_tray_hide").catch(() => {});
const openSection = (section: string) => {
  invoke("popsicle_open_section", { section }).catch(() => {});
  close();
};

export function TrayWindow() {
  const { t } = useTranslation();
  useBrandSync();
  const os = useOsType();
  const { getSetting, updateSetting, refreshSettings } = useSettings();
  const models = useModelStore((s) => s.models);
  const currentModel = useModelStore((s) => s.currentModel);
  const initializeModels = useModelStore((s) => s.initialize);
  const [barHidden, setBarHidden] = useState(false);
  const capture = useShortcutCapture("transcribe", os, {
    escapeCancels: true,
  });

  // Fresh each time it opens: settings, models, language, theme, the bar.
  useEffect(() => {
    initializeModels();
    const refresh = () => {
      refreshSettings();
      initializeModels();
      syncLanguageFromSettings();
      syncThemeFromSettings();
      invoke<{ collapsed?: boolean }>("popsicle_bar_state")
        .then((s) => setBarHidden(Boolean(s?.collapsed)))
        .catch(() => {});
    };
    refresh();
    const stop = listen("popsicle-tray-shown", refresh);
    return () => {
      stop.then((s) => s());
    };
    // The store's actions never change: once, as the panel loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // The window fits the panel.
  const root = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    const el = root.current;
    if (!el) return;
    const fit = () =>
      getCurrentWindow()
        .setSize(new LogicalSize(WIDTH, Math.ceil(el.scrollHeight)))
        .catch(() => {});
    fit();
    const watch = new ResizeObserver(fit);
    watch.observe(el);
    return () => watch.disconnect();
  }, []);

  // Esc closes it, like a menu (unless new keys are going in).
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape" && !capture.capturing) close();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [capture.capturing]);

  const model = models.find((m) => m.id === currentModel);
  const languages = getSetting("spoken_languages") ?? [];
  const shortcut = getSetting("bindings")?.transcribe?.current_binding ?? "";
  const toggleKeys =
    getSetting("bindings")?.popsicle_toggle_bar?.current_binding;

  const toggleBar = () => {
    const next = !barHidden;
    setBarHidden(next);
    invoke("popsicle_bar_set_collapsed", { collapsed: next }).catch(() => {});
  };

  return (
    <div ref={root} className="tray-root">
      <TrayPanel
        os={os}
        languages={languages}
        modelName={model?.name ?? t("popsicle.tray.noModel")}
        ready={Boolean(model?.is_downloaded)}
        download={
          <span className="text-ink-3">{t("popsicle.tray.noModelHint")}</span>
        }
        shortcut={shortcut}
        keysDown={false}
        capture={capture}
        atLogin={Boolean(getSetting("autostart_enabled"))}
        onAtLogin={(on) => updateSetting("autostart_enabled", on)}
        onChangeLanguages={() => openSection("dictate/voice")}
        onChangeModel={() => openSection("models")}
        tailAt={WIDTH / 2 - 8}
        extra={
          <>
            <hr className="try-panel-rule" />
            <button type="button" className="tray-action" onClick={toggleBar}>
              {barHidden ? <Eye /> : <EyeOff />}
              <span>
                {t(
                  barHidden ? "popsicle.tray.showBar" : "popsicle.tray.hideBar",
                )}
              </span>
              {toggleKeys && (
                <span className="tray-keys">{keycapLabel(toggleKeys, os)}</span>
              )}
            </button>
            <button
              type="button"
              className="tray-action"
              onClick={() => openSection("home")}
            >
              <Settings />
              <span>{t("popsicle.tray.settings")}</span>
            </button>
            <button
              type="button"
              className="tray-action"
              onClick={() => {
                close();
                invoke("popsicle_guide_replay").catch(() => {});
              }}
            >
              <Sparkles />
              <span>{t("popsicle.tray.guide")}</span>
            </button>
            <button
              type="button"
              className="tray-action"
              onClick={() => exit(0)}
            >
              <Power />
              <span>{t("popsicle.tray.quit")}</span>
            </button>
          </>
        }
      />
    </div>
  );
}
