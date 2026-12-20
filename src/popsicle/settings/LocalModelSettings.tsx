import { useCallback, useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { Check, Download, Trash2, X } from "lucide-react";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { Button } from "@/components/ui/Button";

/** Mirrors `LocalModelStatus` in src-tauri/src/popsicle/llm.rs. */
interface ModelInfo {
  id: string;
  name: string;
  sizeMb: number;
  minRamGb: number;
  expectedTokensPerSec: number;
  downloaded: boolean;
}

interface Status {
  enabled: boolean;
  model: string;
  serverAvailable: boolean;
  running: boolean;
  downloading: string | null;
  lastRun: { tokensPerSec: number; seconds: number } | null;
  memoryMb: number | null;
  totalRamGb: number;
  recommended: string;
  models: ModelInfo[];
}

interface Progress {
  id: string;
  downloadedMb: number;
  totalMb: number;
}

/** What each one is for, in the catalog's order. */
const KIND: Record<string, string> = {
  "qwen3.5-0.8b": "tiny",
  "qwen3.5-2b": "light",
  "qwen3.5-4b": "balanced",
  "qwen3.5-9b": "best",
  "qwen3.5-9b-q8": "max",
};

/**
 * Settings → Local model: Bullet, Map, Clean and Summary on the Mac, with
 * nothing to set up but a switch and a choice of three models.
 */
export function LocalModelSettings() {
  const { t, i18n } = useTranslation();
  const [status, setStatus] = useState<Status | null>(null);
  const [progress, setProgress] = useState<Progress | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [trying, setTrying] = useState(false);
  const [tryResult, setTryResult] = useState<string | null>(null);

  const refresh = useCallback(() => {
    invoke<Status>("popsicle_llm_status")
      .then(setStatus)
      .catch(() => {});
  }, []);

  useEffect(() => {
    refresh();
    const stops = [
      listen("popsicle-llm-changed", refresh),
      listen<Progress>("popsicle-llm-progress", ({ payload }) =>
        setProgress(payload),
      ),
    ];
    // Memory and "running" change on their own (the server stops when idle):
    // asked every 5 s while Settings show, not once they're closed (only
    // hidden: each time Rust ran `ps`, G/C 1 Dec); shown again, at once.
    const timer = window.setInterval(() => {
      if (!document.hidden) refresh();
    }, 5000);
    const onVisible = () => {
      if (!document.hidden) refresh();
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      window.clearInterval(timer);
      document.removeEventListener("visibilitychange", onVisible);
      stops.forEach((p) => p.then((s) => s()));
    };
  }, [refresh]);

  if (!status) return null;

  const gb = (mb: number) =>
    (mb / 1000).toLocaleString(i18n.language, { maximumFractionDigits: 1 });
  const selected = status.models.find((m) => m.id === status.model);

  const set = (enabled: boolean, model?: string) =>
    invoke("popsicle_llm_set", { enabled, model: model ?? null })
      .then(refresh)
      .catch((e) => setError(String(e)));

  const download = async (id: string) => {
    setError(null);
    setProgress(null);
    try {
      await invoke("popsicle_llm_download", { id });
    } catch (e) {
      if (String(e) !== "cancelled")
        setError(t("popsicle.localModel.downloadFailed"));
    }
    setProgress(null);
    refresh();
  };

  const remove = (id: string) =>
    invoke("popsicle_llm_delete", { id })
      .then(refresh)
      .catch((e) => setError(String(e)));

  const tryIt = async () => {
    setTrying(true);
    setTryResult(null);
    setError(null);
    try {
      setTryResult(
        await invoke<string>("popsicle_llm_try", {
          text: t("popsicle.localModel.sample"),
        }),
      );
    } catch (e) {
      setError(String(e));
    }
    setTrying(false);
    refresh();
  };

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup title={t("popsicle.localModel.title")}>
        <ToggleSwitch
          label={t("popsicle.localModel.switch.title")}
          description={t("popsicle.localModel.switch.description")}
          descriptionMode="inline"
          checked={status.enabled}
          disabled={!status.serverAvailable}
          onChange={(on) => set(on)}
          grouped
        />

        {/* On, with the chosen model not on the Mac yet: nothing starts by
          itself, it says what it is and how much it weighs, and asks. */}
        {status.enabled &&
          selected &&
          !selected.downloaded &&
          status.downloading === null && (
            <div className="mx-4 my-3 rounded-lg border border-logo-primary bg-wash p-3 flex items-center gap-3 flex-wrap">
              <p className="text-sm flex-1 min-w-[16rem]">
                {t("popsicle.localModel.needsDownload", {
                  name: selected.name,
                  size: gb(selected.sizeMb),
                })}
              </p>
              <Button
                variant="primary"
                size="sm"
                onClick={() => download(selected.id)}
              >
                <span className="flex items-center gap-1.5">
                  <Download className="w-3.5 h-3.5" />
                  {t("popsicle.localModel.downloadSize", {
                    size: gb(selected.sizeMb),
                  })}
                </span>
              </Button>
            </div>
          )}

        <div className="px-4 py-3 space-y-2">
          <p className="text-sm font-medium">
            {t("popsicle.localModel.choose")}
          </p>
          {status.models.map((m) => {
            const active = m.id === status.model;
            const tooBig =
              status.totalRamGb > 0 && status.totalRamGb < m.minRamGb;
            const loading = status.downloading === m.id;
            const percent =
              loading && progress?.id === m.id && progress.totalMb > 0
                ? Math.round((progress.downloadedMb / progress.totalMb) * 100)
                : 0;
            return (
              <div
                key={m.id}
                role="radio"
                aria-checked={active}
                tabIndex={0}
                onClick={() => !active && set(status.enabled, m.id)}
                onKeyDown={(e) => {
                  if ((e.key === "Enter" || e.key === " ") && !active)
                    set(status.enabled, m.id);
                }}
                className={`rounded-lg border p-3 cursor-pointer transition-colors ${
                  active
                    ? "border-logo-primary bg-wash"
                    : "border-line hover:bg-wash"
                }`}
              >
                <div className="flex items-center gap-3">
                  {/* The chosen model: a filled circle with a check. */}
                  <span
                    className={`grid place-items-center w-5 h-5 shrink-0 rounded-full border-2 transition-colors ${
                      active
                        ? "border-logo-primary bg-logo-primary text-white"
                        : "border-line-strong"
                    }`}
                    aria-hidden="true"
                  >
                    {active && <Check className="w-3 h-3" strokeWidth={3.5} />}
                  </span>
                  <div className="flex-1 min-w-0">
                    <p className="text-sm font-medium">
                      {m.name}{" "}
                      <span className="text-ink-3 font-normal">
                        ·{" "}
                        {t(
                          `popsicle.localModel.kind.${KIND[m.id] ?? "balanced"}`,
                        )}
                      </span>
                      {m.id === status.recommended && (
                        <span className="ml-2 rounded-full bg-logo-primary/20 px-2 py-0.5 text-[11px] font-medium">
                          {t("popsicle.localModel.forYourMac")}
                        </span>
                      )}
                    </p>
                    <p className="text-xs text-ink-3">
                      {t("popsicle.localModel.facts", {
                        size: gb(m.sizeMb),
                        speed: m.expectedTokensPerSec,
                        ram: m.minRamGb,
                      })}
                      {tooBig &&
                        ` · ${t("popsicle.localModel.tooBig", { ram: status.totalRamGb })}`}
                    </p>
                  </div>
                  <div
                    className="flex items-center gap-2"
                    onClick={(e) => e.stopPropagation()}
                  >
                    {m.downloaded ? (
                      <>
                        <span className="flex items-center gap-1 text-xs text-ink-3">
                          <Check className="w-3.5 h-3.5" />
                          {t("popsicle.localModel.downloaded")}
                        </span>
                        <button
                          type="button"
                          className="p-1.5 rounded-md text-ink-3 hover:bg-wash hover:text-red-500"
                          aria-label={t("popsicle.localModel.delete")}
                          title={t("popsicle.localModel.delete")}
                          onClick={() => remove(m.id)}
                        >
                          <Trash2 className="w-4 h-4" />
                        </button>
                      </>
                    ) : loading ? (
                      <button
                        type="button"
                        className="p-1.5 rounded-md text-ink-3 hover:bg-wash hover:text-text"
                        aria-label={t("popsicle.localModel.cancel")}
                        title={t("popsicle.localModel.cancel")}
                        onClick={() => invoke("popsicle_llm_cancel_download")}
                      >
                        <X className="w-4 h-4" />
                      </button>
                    ) : (
                      <Button
                        variant="secondary"
                        size="sm"
                        disabled={status.downloading !== null}
                        onClick={() => download(m.id)}
                      >
                        <span className="flex items-center gap-1.5">
                          <Download className="w-3.5 h-3.5" />
                          {t("popsicle.localModel.download")}
                        </span>
                      </Button>
                    )}
                  </div>
                </div>
                {loading && (
                  <div className="mt-2.5">
                    <div className="h-1.5 rounded-full bg-line overflow-hidden">
                      <div
                        className="h-full bg-logo-primary transition-[width] duration-200"
                        style={{ width: `${percent}%` }}
                      />
                    </div>
                    <p className="mt-1 text-xs text-ink-3">
                      {progress?.id === m.id
                        ? t("popsicle.localModel.progress", {
                            done: gb(progress.downloadedMb),
                            total: gb(progress.totalMb),
                            percent,
                          })
                        : t("popsicle.localModel.starting")}
                    </p>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
          <p className="text-xs text-ink-3 flex-1 min-w-[16rem]">
            {status.running
              ? t("popsicle.localModel.running", {
                  memory: status.memoryMb ? gb(status.memoryMb) : "–",
                })
              : t("popsicle.localModel.sleeping")}
            {status.lastRun &&
              ` · ${t("popsicle.localModel.lastRun", {
                speed: Math.round(status.lastRun.tokensPerSec),
                seconds: status.lastRun.seconds.toLocaleString(i18n.language, {
                  maximumFractionDigits: 1,
                }),
              })}`}
          </p>
          <Button
            variant="secondary"
            size="sm"
            disabled={trying || !status.enabled || !selected?.downloaded}
            onClick={tryIt}
          >
            {trying
              ? t("popsicle.localModel.trying")
              : t("popsicle.localModel.try")}
          </Button>
        </div>

        {tryResult && (
          <div className="px-4 pb-3">
            <p className="text-xs text-ink-3 mb-1">
              {t("popsicle.localModel.tryInput")}
            </p>
            <p className="text-xs text-ink-2 italic mb-2">
              {t("popsicle.localModel.sample")}
            </p>
            <pre className="text-sm whitespace-pre-wrap font-sans rounded-lg bg-wash p-3">
              {tryResult}
            </pre>
          </div>
        )}

        {error && (
          <p className="px-4 pb-3 text-xs text-red-500" role="alert">
            {error}
          </p>
        )}

        {!status.serverAvailable && (
          <p className="px-4 pb-3 text-xs text-red-500" role="alert">
            {t("popsicle.localModel.noServer")}
          </p>
        )}
      </SettingsGroup>
    </div>
  );
}
