import { useEffect, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { requestAccessibilityPermission } from "tauri-plugin-macos-permissions-api";
import { AlertTriangle, Check, ChevronRight, Minus } from "lucide-react";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { Button } from "@/components/ui/Button";
import { useOsType } from "@/hooks/useOsType";
import { keycapLabel, type OSType } from "@/lib/utils/keyboard";
import { Keycaps } from "@/components/shared/Keycaps";
import { PopsicleMascot } from "@/popsicle/brand/PopsicleMascot";
import { useRewards } from "@/popsicle/freezer/trophies";
import { FirstsList } from "@/popsicle/firsts";
import {
  askMicrophone,
  goTo as go,
  useReadiness,
  type Trouble,
} from "./readiness";
import { asideUntilBack } from "./aside";
import "./home.css";

/*
 * Settings → Popsicle: is it ready? The mascot says it in one line, with
 * the button that fixes the first thing that isn't (a permission, the voice
 * model, a microphone gone, the shortcut off; readiness.ts); under it each
 * check on its own row, leading to where it's set; then the numbers so far.
 */

type Check = "ok" | "problem" | "off" | "checking";

/** A sentence with the shortcut in it drawn as keys, not written out. */
function withKeycaps(
  text: string,
  keys: string,
  binding: string,
  os: OSType,
): ReactNode {
  const at = text.indexOf(keys);
  if (at < 0) return text;
  return (
    <>
      {text.slice(0, at)}
      <Keycaps binding={binding} osType={os} size="screen" className="mx-0.5" />
      {text.slice(at + keys.length)}
    </>
  );
}

/** What the mascot says about each trouble (also on its key, SectionKeys). */
export function useTroubleText(): (
  trouble: Trouble,
  vars: { keys?: string; name?: string },
) => string {
  const { t } = useTranslation();
  return (trouble, vars) => t(`popsicle.home.say.${trouble}`, vars);
}

interface LocalModel {
  enabled: boolean;
  model: string;
  models: { id: string; name: string; downloaded: boolean }[];
}

/** A check: where it's set when there's a `place` (opened on its row,
 * `row`), or what to do right here (`action`). */
function Row({
  state,
  title,
  detail,
  place,
  row,
  action,
}: {
  state: Check;
  title: string;
  detail: ReactNode;
  place?: string;
  row?: string;
  action?: ReactNode;
}) {
  const icon =
    state === "ok" ? (
      <Check className="size-3" strokeWidth={3} />
    ) : state === "problem" ? (
      <AlertTriangle className="size-3" strokeWidth={2.6} />
    ) : (
      <Minus className="size-3" strokeWidth={3} />
    );
  const body = (
    <>
      <span
        aria-hidden="true"
        className={`grid size-5 shrink-0 place-items-center rounded-full text-white ${
          state === "ok"
            ? "bg-moss"
            : state === "problem"
              ? "bg-warning"
              : "bg-ink-3/50"
        }`}
      >
        {state === "checking" ? null : icon}
      </span>
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-medium">{title}</span>
        {/* Words cut short; keys whole, with their drop. */}
        <span
          className={`block text-xs text-ink-2 ${typeof detail === "string" ? "truncate" : "pb-[3px]"}`}
        >
          {detail}
        </span>
      </span>
      {place ? (
        <ChevronRight
          aria-hidden="true"
          className="size-4 shrink-0 text-ink-3"
        />
      ) : (
        action
      )}
    </>
  );
  if (!place) {
    return (
      <div className="flex w-full items-center gap-3 px-4 py-3 text-start">
        {body}
      </div>
    );
  }
  return (
    <button
      type="button"
      onClick={() => go(place, row)}
      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-wash focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary"
    >
      {body}
    </button>
  );
}

function Stat({ value, label }: { value: string; label: string }) {
  return (
    <div className="flex min-w-0 flex-1 flex-col gap-0.5 px-4 py-3">
      <span
        data-ui="title"
        className="text-[18px] font-[650] leading-tight tabular-nums"
      >
        {value}
      </span>
      <span className="text-[11.5px] text-ink-2">{label}</span>
    </div>
  );
}

export function HomeSettings() {
  const { t } = useTranslation();
  const os = useOsType();
  const ready = useReadiness();
  const { permissions, modelReady, micGone, binding } = ready;
  const chosen = ready.microphone;
  const rewards = useRewards();
  const [local, setLocal] = useState<LocalModel | null>(null);

  useEffect(() => {
    invoke<LocalModel>("popsicle_llm_status")
      .then(setLocal)
      .catch(() => {});
  }, []);

  const model = ready.modelName ? { name: ready.modelName } : undefined;
  const micName = ready.micIsDefault ? t("popsicle.home.micDefault") : chosen;
  const keys = binding ? keycapLabel(binding, os) : "";
  const say = useTroubleText()(ready.trouble, { keys, name: chosen });

  // Text cleanup on the Mac.
  const localModel = local?.models.find((m) => m.id === local.model);
  const localOn = Boolean(local?.enabled && localModel?.downloaded);

  // The rows each setting is on, by their titles on those pages.
  const micRow = t("settings.sound.microphone.title");
  const shortcutRow = t("popsicle.shortcuts.items.transcribe.name");
  const localRow = t("popsicle.localModel.switch.title");

  /** A permission's row: "Allowed", or the button that asks for it. */
  const permission = (granted: boolean | null, ask: () => void) =>
    granted === null ? null : granted ? (
      <span className="shrink-0 text-xs text-ink-2">
        {t("popsicle.home.granted")}
      </span>
    ) : (
      <Button variant="primary" size="sm" onClick={ask}>
        {t("popsicle.home.allow")}
      </Button>
    );

  // The button that fixes it.
  const worried = ready.trouble !== "ready" && ready.trouble !== "checking";
  const fix: Partial<Record<Trouble, [string, () => void]>> = {
    micPermission: [
      "popsicle.home.allow",
      () => void asideUntilBack(askMicrophone),
    ],
    accessibility: [
      "popsicle.home.allow",
      () => void asideUntilBack(requestAccessibilityPermission),
    ],
    model: ["popsicle.home.chooseModel", () => go("models")],
    micGone: ["popsicle.home.chooseMic", () => go("dictate/voice", micRow)],
    noShortcut: [
      "popsicle.home.setShortcut",
      () => go("system/shortcuts", shortcutRow),
    ],
  };
  const fixing = fix[ready.trouble];
  const action: ReactNode = fixing ? (
    <Button variant="primary" size="sm" onClick={fixing[1]}>
      {t(fixing[0])}
    </Button>
  ) : null;

  const number = (n: number) => n.toLocaleString();
  const minutes = Math.round((rewards?.savedSeconds ?? 0) / 60);
  const saved =
    minutes < 60
      ? t("popsicle.rewards.time.minutes", { count: minutes })
      : minutes % 60 === 0
        ? t("popsicle.rewards.time.hours", { count: minutes / 60 })
        : t("popsicle.rewards.time.hoursMinutes", {
            hours: Math.floor(minutes / 60),
            minutes: minutes % 60,
          });

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      {/* The mascot says how things are. */}
      <div className="flex items-end gap-4 px-1 pt-1">
        <div
          className={`ps-home-mascot shrink-0 ${worried ? "ps-home-worried" : ""}`}
        >
          <PopsicleMascot height={92} />
        </div>
        <div
          data-ui="card"
          role="status"
          className="ps-home-bubble relative mb-3 flex min-w-0 flex-1 flex-col items-start gap-2.5 rounded-2xl border border-line bg-surface px-4 py-3 shadow-[0_1px_2px_rgba(29,39,64,.05),0_8px_24px_-18px_rgba(29,39,64,.25)]"
        >
          <p className="text-[14px] leading-snug">
            {binding && keys ? withKeycaps(say, keys, binding, os) : say}
          </p>
          {action}
        </div>
      </div>

      <SettingsGroup title={t("popsicle.home.checks")}>
        <Row
          state={
            permissions.microphone === null
              ? "checking"
              : permissions.microphone
                ? "ok"
                : "problem"
          }
          title={t("popsicle.home.micPermission")}
          detail={t("popsicle.home.micPermissionWhy")}
          action={permission(
            permissions.microphone,
            () => void askMicrophone(),
          )}
        />
        <Row
          state={
            permissions.accessibility === null
              ? "checking"
              : permissions.accessibility
                ? "ok"
                : "problem"
          }
          title={t("popsicle.home.accessibility")}
          detail={t("popsicle.home.accessibilityWhy")}
          action={permission(permissions.accessibility, () => {
            void asideUntilBack(requestAccessibilityPermission);
          })}
        />
        <Row
          state={modelReady ? "ok" : "problem"}
          title={t("popsicle.home.voiceModel")}
          detail={
            modelReady && model
              ? t("popsicle.home.voiceModelOk", { name: model.name })
              : t("popsicle.home.voiceModelMissing")
          }
          place="models"
        />
        <Row
          state={micGone ? "problem" : "ok"}
          title={t("popsicle.home.microphone")}
          detail={
            micGone
              ? t("popsicle.home.micGoneShort", { name: chosen })
              : micName
          }
          place="dictate/voice"
          row={micRow}
        />
        <Row
          state={binding ? "ok" : "problem"}
          title={t("popsicle.home.shortcut")}
          detail={
            binding ? (
              <Keycaps
                binding={binding}
                osType={os}
                size="screen"
                className="mt-1"
              />
            ) : (
              t("popsicle.home.shortcutOff")
            )
          }
          place="system/shortcuts"
          row={shortcutRow}
        />
        <Row
          state={local === null ? "checking" : localOn ? "ok" : "off"}
          title={t("popsicle.home.cleanText")}
          detail={
            localOn && localModel
              ? t("popsicle.home.cleanTextOn", { name: localModel.name })
              : t("popsicle.home.cleanTextOff")
          }
          place="text/model"
          row={localRow}
        />
      </SettingsGroup>

      {rewards && (
        <SettingsGroup title={t("popsicle.home.sofar")}>
          <div className="flex flex-wrap divide-x divide-line">
            <Stat
              value={number(rewards.words)}
              label={t("popsicle.rewards.stats.words", {
                count: rewards.words,
              })}
            />
            <Stat value={saved} label={t("popsicle.rewards.stats.saved")} />
            <Stat
              value={number(rewards.daysOfUse)}
              label={t("popsicle.rewards.stats.days", {
                count: rewards.daysOfUse,
              })}
            />
          </div>
        </SettingsGroup>
      )}

      {rewards && (
        <SettingsGroup title={t("popsicle.firsts.title")}>
          <FirstsList rewards={rewards} look="settings" />
        </SettingsGroup>
      )}
    </div>
  );
}
