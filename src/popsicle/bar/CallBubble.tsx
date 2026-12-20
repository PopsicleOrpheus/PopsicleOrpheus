import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import type { SoundKind } from "./sound";

/** Mirrors `CallView` in src-tauri/src/popsicle/calls/mod.rs. */
export type CallView =
  | { kind: "idle" }
  | { kind: "ask"; app: string }
  | { kind: "recording"; app: string | null; startedMs: number }
  | { kind: "processing"; percent: number }
  | { kind: "done" }
  | { kind: "failed"; reason: string };

/** "03:12", "1:02:45". */
function elapsed(ms: number): string {
  const s = Math.max(0, Math.floor(ms / 1000));
  const two = (n: number) => String(n).padStart(2, "0");
  return s >= 3600
    ? `${Math.floor(s / 3600)}:${two(Math.floor(s / 60) % 60)}:${two(s % 60)}`
    : `${two(Math.floor(s / 60))}:${two(s % 60)}`;
}

function Close({ onPress, label }: { onPress: () => void; label: string }) {
  return (
    <button
      type="button"
      className="pb-tip-x"
      aria-label={label}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={onPress}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 7l10 10M17 7L7 17" />
      </svg>
    </button>
  );
}

/**
 * The call's line above the bar: "transcribe it?", the recording with its
 * clock and a stop key, how far the transcription got, done, or what went
 * wrong (with the way to the permission).
 */
export function CallBubble({
  call,
  now,
  short,
  sound,
}: {
  call: CallView;
  now: number;
  short: boolean;
  sound: (kind: SoundKind) => void;
}) {
  const { t } = useTranslation();
  const button = (
    label: string,
    onPress: () => void,
    kind: SoundKind = "default",
    primary = false,
  ) => (
    <button
      type="button"
      className="pb-tip-btn"
      data-primary={primary}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={() => {
        sound(kind);
        onPress();
      }}
    >
      {label}
    </button>
  );
  const answer = (answer: string) =>
    invoke("popsicle_call_answer", { answer }).catch(() => {});
  const dismiss = () => {
    sound("shrink");
    invoke("popsicle_call_dismiss").catch(() => {});
  };

  switch (call.kind) {
    case "ask":
      return (
        <>
          <span className="pb-tip-text">
            {t(short ? "popsicle.call.askShort" : "popsicle.call.ask", {
              app: call.app,
            })}
          </span>
          {button(t("popsicle.call.yes"), () => answer("yes"), "start", true)}
          {!short && button(t("popsicle.call.always"), () => answer("always"))}
          {button(t("popsicle.call.no"), () => answer("no"), "shrink")}
        </>
      );
    case "recording":
      return (
        <>
          <span className="pb-rec-dot" aria-hidden="true" />
          <span className="pb-tip-text">
            {call.app && !short
              ? t("popsicle.call.recordingWith", { app: call.app })
              : t("popsicle.call.recording")}
          </span>
          <span className="pb-call-clock">{elapsed(now - call.startedMs)}</span>
          {button(
            t("popsicle.call.stop"),
            () => invoke("popsicle_call_toggle").catch(() => {}),
            "stop",
            true,
          )}
        </>
      );
    case "processing":
      return (
        <span className="pb-tip-text">
          {t("popsicle.call.processing", { percent: call.percent })}
        </span>
      );
    case "done":
      return (
        <>
          <span className="pb-tip-text">{t("popsicle.call.done")}</span>
          <Close onPress={dismiss} label={t("popsicle.bar.dismiss")} />
        </>
      );
    case "failed":
      return (
        <>
          <span className="pb-tip-text">
            {t(
              `popsicle.call.${short ? "failedShort" : "failed"}.${
                call.reason === "permission" || call.reason === "silent"
                  ? call.reason
                  : "error"
              }`,
            )}
          </span>
          {(call.reason === "permission" || call.reason === "silent") &&
            button(t("popsicle.call.openPermission"), () =>
              invoke("popsicle_call_open_permission").catch(() => {}),
            )}
          <Close onPress={dismiss} label={t("popsicle.bar.dismiss")} />
        </>
      );
    default:
      return null;
  }
}
