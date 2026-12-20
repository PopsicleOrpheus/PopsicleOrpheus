import { useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { CallBubble, type CallView } from "@/popsicle/bar/CallBubble";
import { TONES, useNotePrefs, usePinnedMode } from "@/popsicle/bar/buttons";
import { playPress } from "@/popsicle/bar/sound";
import { keycapLabels } from "@/lib/utils/keyboard";
import { useOsType } from "@/hooks/useOsType";
import "./banners.css";

/**
 * The capsule at the top of the screen as a banner (overlay.rs, show_banner):
 * what used to be bubbles over the bar. A raised, circled ✕ on the left
 * closes it, then the line.
 */
export type BannerKind = "call" | "tone" | "tip";

/** The circled ✕ that closes a banner (and cancels a dictation). */
export function CloseKey({
  onPress,
  label,
}: {
  onPress: () => void;
  label: string;
}) {
  return (
    <button
      type="button"
      className="pbanner-x"
      aria-label={label}
      onClick={() => {
        playPress("shrink");
        onPress();
      }}
    >
      <svg viewBox="0 0 24 24" aria-hidden="true">
        <path d="M7 7l10 10M17 7L7 17" />
      </svg>
    </button>
  );
}

const hideBanner = (kind: BannerKind) =>
  invoke("popsicle_banner_hide", { kind }).catch(() => {});

/** A call: "transcribe it?", the recording with its clock, the result. */
export function CallBanner() {
  const { t } = useTranslation();
  const [call, setCall] = useState<CallView>({ kind: "idle" });
  const [now, setNow] = useState(Date.now());
  useEffect(() => {
    invoke<CallView>("popsicle_call_state").then(setCall, () => {});
    const stop = listen<CallView>("popsicle-call", ({ payload }) =>
      setCall(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  useEffect(() => {
    if (call.kind !== "recording") return;
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, [call.kind]);
  return (
    <div className="pbanner-row">
      <CloseKey
        label={t("popsicle.bar.dismiss")}
        onPress={() => {
          // "Transcribe it?": no. Done or failed: gone. Recording: the
          // banner goes, the call goes on.
          if (call.kind === "ask")
            invoke("popsicle_call_answer", { answer: "no" }).catch(() => {});
          else if (call.kind === "done" || call.kind === "failed")
            invoke("popsicle_call_dismiss").catch(() => {});
          else hideBanner("call");
        }}
      />
      <CallBubble
        call={call}
        now={now}
        short={false}
        sound={(kind) => playPress(kind)}
      />
    </div>
  );
}

/** How long Pulisci's tone stays, if left alone. */
const TONE_STAY_MS = 4500;

/** Pulisci turned on: its tone and "always", for a few seconds. */
export function ToneBanner() {
  const { t } = useTranslation();
  const [prefs, setPrefs] = useNotePrefs();
  const [pinned, setPinned] = usePinnedMode();
  const timer = useRef<number | undefined>(undefined);
  const leave = (ms = TONE_STAY_MS) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(
      () => invoke("popsicle_banner_hide", { kind: "tone" }).catch(() => {}),
      ms,
    );
  };
  useEffect(() => {
    leave();
    return () => window.clearTimeout(timer.current);
  }, []);
  return (
    <div
      className="pbanner-row"
      onPointerEnter={() => window.clearTimeout(timer.current)}
      onPointerLeave={() => leave(2000)}
    >
      <CloseKey
        label={t("popsicle.bar.dismiss")}
        onPress={() => hideBanner("tone")}
      />
      <span className="pb-tip-text">
        {t("popsicle.buttons.items.clean.name")}
      </span>
      <span className="pbanner-seg" role="radiogroup">
        {TONES.map((tone) => (
          <button
            key={tone}
            type="button"
            role="radio"
            className="pb-tip-btn"
            data-on={prefs.tone === tone}
            aria-checked={prefs.tone === tone}
            onClick={() => {
              playPress("toggle");
              setPrefs({ tone });
              leave();
            }}
          >
            {t(`popsicle.bar.toneShort.${tone}`)}
          </button>
        ))}
      </span>
      <button
        type="button"
        role="switch"
        className="pb-tip-btn"
        data-on={pinned === "clean"}
        aria-checked={pinned === "clean"}
        onClick={() => {
          playPress("toggle");
          setPinned(pinned === "clean" ? null : "clean");
          leave();
        }}
      >
        {t("popsicle.bar.always")}
      </button>
    </div>
  );
}

/** Mirrors `TipView` in popsicle/tips.rs. */
interface TipView {
  id: string;
  keys: string | null;
}

/** How long a tip stays, if left alone. */
const TIP_STAY_MS = 12000;

/** A tip, once (popsicle/tips.rs): the line, and "Don't show again". */
export function TipBanner() {
  const { t } = useTranslation();
  const os = useOsType();
  const [tip, setTip] = useState<TipView | null>(null);
  const [off, setOff] = useState(false);
  const timer = useRef<number | undefined>(undefined);
  const leave = (ms = TIP_STAY_MS) => {
    window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => hideBanner("tip"), ms);
  };
  useEffect(() => {
    invoke<TipView | null>("popsicle_tip_current").then(setTip, () => {});
    leave();
    return () => window.clearTimeout(timer.current);
  }, []);
  if (!tip) return null;
  const keys = tip.keys ? keycapLabels(tip.keys, os).join(" ") : "";
  return (
    <div
      className="pbanner-row"
      onPointerEnter={() => window.clearTimeout(timer.current)}
      onPointerLeave={() => leave(3000)}
    >
      <CloseKey
        label={t("popsicle.bar.dismiss")}
        onPress={() => hideBanner("tip")}
      />
      <span className="pb-tip-text">
        {off ? t("popsicle.tips.off") : t(`popsicle.tips.${tip.id}`, { keys })}
      </span>
      {!off && tip.id === "favorites" && (
        <button
          type="button"
          className="pb-tip-btn"
          data-primary="true"
          onClick={() => {
            playPress("default");
            invoke("popsicle_open_section", { section: "archive/history" })
              .catch(() => {})
              .finally(() => hideBanner("tip"));
          }}
        >
          {t("popsicle.tips.openHistory")}
        </button>
      )}
      {!off && (
        <button
          type="button"
          className="pb-tip-btn"
          onClick={() => {
            playPress("toggle");
            invoke("popsicle_set_tips", { enabled: false }).catch(() => {});
            setOff(true);
            leave(2200);
          }}
        >
          {t("popsicle.tips.never")}
        </button>
      )}
    </div>
  );
}
