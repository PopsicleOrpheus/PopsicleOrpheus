import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { Button } from "@/components/ui/Button";

/** Mirrors `Choice` / `CallSettings` in src-tauri/src/popsicle/calls/mod.rs. */
type Choice = "ask" | "always" | "never";
interface CallSettingsState {
  detect: boolean;
  apps: { name: string; choice: Choice }[];
  folder: string;
}

const CHOICES: Choice[] = ["ask", "always", "never"];

/**
 * Settings → Calls: notice calls or not, what to do for each call app
 * (ask, always transcribe, never), where the transcripts go, and the
 * permission macOS asks for.
 */
export function CallsSettings() {
  const { t } = useTranslation();
  const [state, setState] = useState<CallSettingsState | null>(null);
  const refresh = useCallback(() => {
    invoke<CallSettingsState>("popsicle_call_settings").then(
      setState,
      () => {},
    );
  }, []);
  useEffect(refresh, [refresh]);
  if (!state) return null;

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup title={t("popsicle.calls.title")}>
        <ToggleSwitch
          label={t("popsicle.calls.detect.title")}
          description={t("popsicle.calls.detect.description")}
          descriptionMode="inline"
          checked={state.detect}
          onChange={(detect) => {
            setState({ ...state, detect });
            invoke("popsicle_set_call_detect", { enabled: detect }).catch(
              () => {},
            );
          }}
          grouped
        />
        <div className="px-4 py-3 space-y-2">
          <p className="text-sm font-medium">{t("popsicle.calls.apps")}</p>
          <p className="text-xs text-ink-3">{t("popsicle.calls.appsHint")}</p>
          {/* As many columns as fit the panel (not the window): one when
            it's narrow. Three small keys instead of a menu: one click. */}
          <div
            className="grid gap-x-6 gap-y-2 pt-1"
            style={{
              gridTemplateColumns: "repeat(auto-fill, minmax(16.5rem, 1fr))",
            }}
          >
            {state.apps.map((app) => (
              <div
                key={app.name}
                className="flex items-center justify-between gap-3 min-w-0"
              >
                <span className="text-sm truncate">{app.name}</span>
                <div
                  role="radiogroup"
                  aria-label={app.name}
                  className={`flex shrink-0 rounded-md border border-line-strong overflow-hidden text-xs font-semibold ${
                    state.detect ? "" : "opacity-50"
                  }`}
                >
                  {CHOICES.map((c, i) => {
                    const on = app.choice === c;
                    return (
                      <button
                        key={c}
                        type="button"
                        role="radio"
                        aria-checked={on}
                        disabled={!state.detect}
                        className={`px-2.5 py-1 transition-colors ${
                          i > 0 ? "border-l border-line-strong" : ""
                        } ${
                          on
                            ? "bg-logo-primary text-white"
                            : "bg-wash hover:bg-line enabled:cursor-pointer"
                        }`}
                        onClick={() => {
                          if (on) return;
                          setState({
                            ...state,
                            apps: state.apps.map((a) =>
                              a.name === app.name ? { ...a, choice: c } : a,
                            ),
                          });
                          invoke("popsicle_set_call_app", {
                            name: app.name,
                            choice: c,
                          }).catch(() => {});
                        }}
                      >
                        {t(`popsicle.calls.choice.${c}`)}
                      </button>
                    );
                  })}
                </div>
              </div>
            ))}
          </div>
        </div>
      </SettingsGroup>

      <SettingsGroup title={t("popsicle.calls.how.title")}>
        <div className="px-4 py-3 space-y-1.5 text-sm text-ink-2">
          <p>{t("popsicle.calls.how.sides")}</p>
          <p>{t("popsicle.calls.how.result")}</p>
          <p>{t("popsicle.calls.how.headphones")}</p>
          <p>{t("popsicle.calls.how.consent")}</p>
        </div>
        <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
          <p className="text-xs text-ink-3 flex-1 min-w-[16rem] break-all">
            {state.folder}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() => invoke("popsicle_call_open_folder").catch(() => {})}
          >
            {t("popsicle.calls.openFolder")}
          </Button>
        </div>
        <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
          <p className="text-xs text-ink-3 flex-1 min-w-[16rem]">
            {t("popsicle.calls.permission")}
          </p>
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              invoke("popsicle_call_open_permission").catch(() => {})
            }
          >
            {t("popsicle.calls.openPermission")}
          </Button>
        </div>
      </SettingsGroup>
    </div>
  );
}
