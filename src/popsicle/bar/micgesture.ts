import { useEffect, useRef, useState, type RefObject } from "react";
import { invoke } from "@tauri-apps/api/core";
import { playPress } from "./sound";

/*
 * The mic key, by touch:
 * - a tap starts a dictation, another tap stops it;
 * - held down, it talks until let go (push-to-talk), with no setting: the
 *   press and release go to Handy's coordinator in hold-or-toggle mode,
 *   exactly like the transcribe shortcut;
 * - while recording, dragging the mic off the bar and letting go throws the
 *   dictation away, like a voice message on WhatsApp.
 */

/** Past this the mic follows the pointer. */
const DRAG_START = 10;
/** Past this, letting go cancels the dictation. */
const CANCEL_DIST = 60;
/** How far the mic itself travels with the pointer. */
const MAX_TRAVEL = CANCEL_DIST + 18;

type Phase = "idle" | "recording" | "processing";

interface Gesture {
  pointerId: number;
  x0: number;
  y0: number;
  /** A dictation was already going on when the mic was pressed. */
  wasRecording: boolean;
  /** We told the coordinator the mic is down (it started a dictation). */
  pressedSent: boolean;
  at: number;
  dragging: boolean;
  armed: boolean;
  dx: number;
  dy: number;
}

/**
 * Wires the gestures onto the mic key. Returns `consumeClick`: the key's own
 * click handler calls it and does nothing when the pointer already acted
 * (keyboard activation still toggles).
 */
export function useMicGesture({
  rootRef,
  phase,
  sound,
}: {
  rootRef: RefObject<HTMLElement | null>;
  phase: Phase;
  sound: () => boolean;
}): () => boolean {
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const soundRef = useRef(sound);
  soundRef.current = sound;
  const handled = useRef(false);

  useEffect(() => {
    const root = rootRef.current;
    const mic = root?.querySelector<HTMLElement>(".pb-mic");
    if (!root || !mic) return;
    let g: Gesture | null = null;
    const beep = (kind: Parameters<typeof playPress>[0]) => {
      if (soundRef.current()) playPress(kind);
    };
    const setDrag = (state: "on" | "armed" | null, dx = 0, dy = 0) => {
      if (state) {
        root.setAttribute("data-mic-drag", state);
        root.style.setProperty("--pb-drag-x", `${dx}px`);
        root.style.setProperty("--pb-drag-y", `${dy}px`);
      } else {
        root.removeAttribute("data-mic-drag");
        root.style.removeProperty("--pb-drag-x");
        root.style.removeProperty("--pb-drag-y");
      }
    };

    const down = (e: PointerEvent) => {
      if (e.button !== 0 || g) return;
      // The opening, the tour and edit mode have their own say.
      if (root.hasAttribute("data-intro")) return;
      if (root.getAttribute("data-editing") === "true") return;
      handled.current = true;
      const wasRecording = phaseRef.current === "recording";
      g = {
        pointerId: e.pointerId,
        x0: e.clientX,
        y0: e.clientY,
        wasRecording,
        pressedSent: !wasRecording,
        at: performance.now(),
        dragging: false,
        armed: false,
        dx: 0,
        dy: 0,
      };
      try {
        mic.setPointerCapture(e.pointerId);
      } catch {
        // fine without it
      }
      if (!wasRecording) {
        beep("start");
        invoke("popsicle_mic_input", { pressed: true }).catch(() => {});
      }
    };

    const move = (e: PointerEvent) => {
      if (!g || e.pointerId !== g.pointerId) return;
      const dx = e.clientX - g.x0;
      const dy = e.clientY - g.y0;
      const dist = Math.hypot(dx, dy);
      if (!g.dragging && dist < DRAG_START) return;
      g.dragging = true;
      const k = Math.min(1, MAX_TRAVEL / Math.max(dist, 1));
      g.dx = dx * k;
      g.dy = dy * k;
      g.armed = dist > CANCEL_DIST;
      setDrag(g.armed ? "armed" : "on", g.dx, g.dy);
    };

    /** The mic springs back to its place. */
    const snapBack = (dx: number, dy: number) => {
      if (!dx && !dy) return;
      mic.animate(
        [{ translate: `${dx}px ${dy}px` }, { translate: "0px 0px" }],
        { duration: 260, easing: "cubic-bezier(0.34, 1.7, 0.5, 1)" },
      );
    };

    const finish = (e: PointerEvent, cancelled: boolean) => {
      if (!g || e.pointerId !== g.pointerId) return;
      const done = g;
      g = null;
      setDrag(null);
      if (done.armed && !cancelled) {
        // Dragged off the bar: throw the dictation away.
        beep("shrink");
        invoke("cancel_operation").catch(() => {});
        if (done.pressedSent)
          invoke("popsicle_mic_input", { pressed: false }).catch(() => {});
        return;
      }
      snapBack(done.dx, done.dy);
      if (done.pressedSent) {
        // Held long enough, the coordinator stops here; a tap keeps going.
        if (performance.now() - done.at > 300 && !cancelled) beep("stop");
        invoke("popsicle_mic_input", { pressed: false }).catch(() => {});
        return;
      }
      if (!done.dragging && !cancelled) {
        // A tap while recording: stop and paste.
        beep("stop");
        invoke("popsicle_toggle_recording").catch(() => {});
      }
    };
    const up = (e: PointerEvent) => finish(e, false);
    const cancel = (e: PointerEvent) => finish(e, true);

    mic.addEventListener("pointerdown", down);
    mic.addEventListener("pointermove", move);
    mic.addEventListener("pointerup", up);
    mic.addEventListener("pointercancel", cancel);
    return () => {
      mic.removeEventListener("pointerdown", down);
      mic.removeEventListener("pointermove", move);
      mic.removeEventListener("pointerup", up);
      mic.removeEventListener("pointercancel", cancel);
      setDrag(null);
    };
  }, [rootRef]);

  return () => {
    const was = handled.current;
    handled.current = false;
    return was;
  };
}

/** Seconds of the dictation going on (not counting pauses), or null. */
export function useRecordingClock(
  phase: Phase,
  paused: boolean,
): number | null {
  const [seconds, setSeconds] = useState<number | null>(null);
  const recording = phase === "recording";
  useEffect(() => {
    if (!recording) {
      setSeconds(null);
      return;
    }
    setSeconds((s) => s ?? 0);
    if (paused) return;
    const timer = window.setInterval(
      () => setSeconds((s) => (s ?? 0) + 1),
      1000,
    );
    return () => window.clearInterval(timer);
  }, [recording, paused]);
  return seconds;
}

export const formatClock = (s: number) =>
  `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
