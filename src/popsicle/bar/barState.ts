import { useCallback, useEffect, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import type { RecordingStateEvent } from "@/bindings";
import { prefs } from "@/popsicle/prefs";

/*
 * What the bar hears from Rust and keeps: the recording phase, the voice,
 * calls, mini mode, where the bar is, the Freezer, Settings and the notepad
 * around it, the rewards. Split out of Bar.tsx.
 */

export type Phase = "idle" | "recording" | "processing";

/** Mirrors `BarStatus` in src-tauri/src/popsicle/mod.rs. */
export interface BarStatus {
  collapsed: boolean;
  side: "left" | "right";
  /** Native Liquid Glass behind the pill (macOS 26+). */
  glass: boolean;
}

/**
 * If no "transcription complete" arrives (e.g. nothing was said), stop
 * waiting. Long enough for a language model to write bullet points.
 */
export const PROCESSING_TIMEOUT_MS = 90_000;

export function useRecordingPhase(): Phase {
  const [phase, setPhase] = useState<Phase>("idle");
  const timeout = useRef<number | undefined>(undefined);

  useEffect(() => {
    const settle = (next: Phase) => {
      window.clearTimeout(timeout.current);
      setPhase(next);
      if (next === "processing") {
        timeout.current = window.setTimeout(
          () => setPhase("idle"),
          PROCESSING_TIMEOUT_MS,
        );
      }
    };
    const stops = [
      listen<RecordingStateEvent>("recording-state-event", ({ payload }) => {
        if (payload.phase === "started" || payload.phase === "locked")
          settle("recording");
        else if (payload.phase === "stopped") settle("processing");
        else settle("idle");
      }),
      listen("transcription-complete-event", () => settle("idle")),
    ];
    return () => {
      window.clearTimeout(timeout.current);
      stops.forEach((p) => p.then((stop) => stop()));
    };
  }, []);

  return phase;
}

/**
 * While recording, feeds the voice level (0–1, smoothed) to CSS as
 * `--pb-voice`, which opens the mascot's mouth. Set on the element directly:
 * no re-render per level.
 */
export function useVoiceLevel(phase: Phase) {
  useEffect(() => {
    const root = document.documentElement;
    root.style.setProperty("--pb-voice", "0");
    if (phase !== "recording") return;
    let smoothed = 0;
    const stop = listen<number>("popsicle-bar-level", ({ payload }) => {
      // Quiet speech still moves the mouth; loud speech doesn't max it out.
      const target = Math.min(1, Math.pow(Math.max(0, payload), 0.6) * 1.6);
      smoothed = smoothed * 0.35 + target * 0.65;
      root.style.setProperty("--pb-voice", smoothed.toFixed(3));
    });
    return () => {
      stop.then((s) => s());
      root.style.setProperty("--pb-voice", "0");
    };
  }, [phase]);
}

/** Mirrors `CallView` in src-tauri/src/popsicle/calls/mod.rs. */
export type CallView =
  | { kind: "idle" }
  | { kind: "ask"; app: string }
  | { kind: "recording"; app: string | null; startedMs: number }
  | { kind: "processing"; percent: number }
  | { kind: "done" }
  | { kind: "failed"; reason: string };

/** What's happening with calls (Rust says). */
export function useCallView(): CallView {
  const [call, setCall] = useState<CallView>({ kind: "idle" });
  useEffect(() => {
    invoke<CallView>("popsicle_call_state").then(setCall, () => {});
    const stop = listen<CallView>("popsicle-call", ({ payload }) =>
      setCall(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  return call;
}

/** Same store as the appearance (appearance.ts). */
export const MINI_KEY = "barMini";

/** "Only the mic" mode, remembered across launches. */
export function useMiniSetting(): [boolean, (mini: boolean) => void] {
  const [mini, setMini] = useState(false);
  useEffect(() => {
    prefs()
      .then((store) => store.get<boolean>(MINI_KEY))
      .then((value) => setMini(value === true))
      .catch(() => {});
  }, []);
  const save = useCallback((value: boolean) => {
    setMini(value);
    prefs()
      .then((store) => store.set(MINI_KEY, value))
      .catch(() => {});
  }, []);
  return [mini, save];
}

/** Bar or tab, which edge the tab is on, and whether the pointer is near it. */
export function useBarStatus(): BarStatus & { near: boolean } {
  const [status, setStatus] = useState<BarStatus>({
    collapsed: false,
    side: "right",
    glass: false,
  });
  const [near, setNear] = useState(false);
  useEffect(() => {
    invoke<BarStatus>("popsicle_bar_state").then(setStatus, () => {});
    const stops = [
      listen<BarStatus>("popsicle-bar-state", ({ payload }) => {
        setStatus(payload);
        setNear(false);
      }),
      listen<boolean>("popsicle-bar-tab-near", ({ payload }) =>
        setNear(payload),
      ),
    ];
    return () => {
      stops.forEach((p) => p.then((stop) => stop()));
    };
  }, []);
  return { ...status, near };
}

/** How long the Freezer's window takes to show its base under the bar. */
export const BASE_SHOWN_MS = 160;

/** Whether the Freezer is open, and the mic's mascot: away in it, or
 * just back from it (for a moment, while it lands). */
export function useFreezer(
  entering: React.RefObject<boolean>,
): [boolean, "away" | "gone" | "back" | null, boolean] {
  const [open, setOpen] = useState(false);
  const [state, setState] = useState<"away" | "gone" | "back" | null>(null);
  // The bar sits in the Freezer's base (only its keys show there).
  const [inBase, setInBase] = useState(false);
  useEffect(() => {
    // The pill goes a moment after the Freezer's window shows: at once, for
    // a few frames there was no base under the keys yet, only the screen
    // behind them (Paolo, 25 Nov, a screen recording).
    let timer: number | undefined;
    const stop = listen<{ base: number }>(
      "popsicle-freezer-stage",
      ({ payload }) => {
        window.clearTimeout(timer);
        if (payload.base > 0) {
          timer = window.setTimeout(() => setInBase(true), BASE_SHOWN_MS);
        } else setInBase(false);
      },
    );
    return () => {
      window.clearTimeout(timer);
      stop.then((s) => s());
    };
  }, []);
  useEffect(() => {
    let timer: number | undefined;
    const apply = (next: boolean) => {
      setOpen(next);
      // Closed, the base is gone: opened again, the pill waits for the new
      // one (it stayed "in the base" and went at once, before the room).
      if (!next) setInBase(false);
      window.clearTimeout(timer);
      if (next) {
        // Already gone into the key (the way in from it), or off it now.
        setState(entering.current ? "gone" : "away");
      } else {
        setState((s) => (s === "away" || s === "gone" ? "back" : null));
        timer = window.setTimeout(() => setState(null), 900);
      }
    };
    invoke<boolean>("popsicle_freezer_open").then(apply, () => {});
    const stop = listen<boolean>("popsicle-freezer-open", ({ payload }) =>
      apply(payload),
    );
    return () => {
      window.clearTimeout(timer);
      stop.then((s) => s());
    };
  }, [entering]);
  return [open, state, open && inBase];
}

/**
 * Settings out of the gear, in their frame over the bar
 * (popsicle/settings_window.rs): while they're open the frame's bottom
 * edge takes the bar in, and only its keys show there, the Freezer's way.
 */
export function useInSettingsFrame(): boolean {
  const [open, setOpen] = useState(false);
  useEffect(() => {
    invoke<{ open: boolean } | null>("popsicle_settings_frame")
      .then((f) => setOpen(!!f?.open))
      .catch(() => {});
    const stop = listen<{ open: boolean }>(
      "popsicle-settings-frame",
      ({ payload }) => setOpen(payload.open),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  return open;
}

/**
 * The notepad resting on the bar, as wide as it (popsicle/notepad.rs,
 * docs/mockups/note-larghe.html A): the pill squares its top corners so
 * page and bar are one block.
 */
export function useInNoteFrame(): boolean {
  const [docked, setDocked] = useState(false);
  useEffect(() => {
    invoke<{ docked: boolean }>("popsicle_note_dock")
      .then((d) => setDocked(d.docked))
      .catch(() => {});
    const stop = listen<{ docked: boolean }>(
      "popsicle-note-dock",
      ({ payload }) => setDocked(payload.docked),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  return docked;
}

/** What the bar needs from the rewards (popsicle/rewards.rs): how many
 * things wait in the Freezer, the trophies won, the first day of use. */
export interface RewardsInfo {
  /** Trophies won and not looked at, and last week's diary unread. */
  waiting: number;
  won: ReadonlySet<string>;
  firstLaunch: string | null;
}

export function useRewardsInfo(): RewardsInfo {
  const [info, setInfo] = useState<RewardsInfo>({
    waiting: 0,
    won: new Set(),
    firstLaunch: null,
  });
  useEffect(() => {
    const refresh = () => {
      invoke<{
        trophies: { id: string; new: boolean; unlocked: string | null }[];
        diaryUnread?: boolean;
        yearUnread?: boolean;
        firstLaunch?: string | null;
      }>("popsicle_rewards")
        .then((r) =>
          setInfo({
            waiting:
              r.trophies.filter((t) => t.new).length +
              (r.diaryUnread ? 1 : 0) +
              (r.yearUnread ? 1 : 0),
            won: new Set(r.trophies.filter((t) => t.unlocked).map((t) => t.id)),
            firstLaunch: r.firstLaunch ?? null,
          }),
        )
        .catch(() => {});
    };
    refresh();
    const stop = listen("popsicle-rewards-changed", refresh);
    return () => {
      stop.then((s) => s());
    };
  }, []);
  return info;
}
