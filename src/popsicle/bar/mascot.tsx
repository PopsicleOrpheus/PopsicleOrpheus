import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { load } from "@tauri-apps/plugin-store";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { playChord, playNote } from "./sound";
import { CHEER_EVENT } from "./extras";
import type { TranscriptionCompleteEvent } from "@/bindings";
import { prefs } from "@/popsicle/prefs";

/*
 * The mascot's life on the bar: how it reacts (a nod when the text went in,
 * a puzzled "?" when it heard nothing, sweat on a very long dictation, a
 * cheer for the first saved note), its moods (asleep after an hour unused),
 * its eyes following the pointer near the bar, and a wordless tour on first
 * launch. Everything is drawn with CSS on the mic (bar.css, "mascot life"),
 * through the mascot's classes: pb-head, pb-eye, pb-mouth. It works on the
 * Cartoon 3D mascot and on the "face on the mic" of the other styles; with a
 * plain mic only the marks (?, z, drops, sparkles) and the hops show.
 */

export type Mood =
  | "quiet"
  | "noise"
  | "nod"
  | "confused"
  | "cheer"
  | "wake"
  | "sweat"
  | "asleep"
  // Gestures it learns with the rewards (docs/PREMI.md).
  | "dance"
  | "flip"
  | "whistle"
  | "wave"
  | null;

/** The gestures it can do, learned with the rewards. */
export type Gesture = "dance" | "flip" | "whistle" | "wave";

const NOTES_FILE = "popsicle-notes.json";
/** Set once the first-launch tour has been shown (Settings can reset it). */
export const TOUR_KEY = "mascotTourSeen";

const SLEEP_AFTER_MS = 60 * 60 * 1000;
const SWEAT_AFTER_MS = 60_000;
/** Nothing above a whisper for this long: "speak up". */
const QUIET_AFTER_MS = 4000;
/** Below this (0–1, as the mouth sees it) the voice counts as too low. */
const QUIET_LEVEL = 0.14;
/** How long each reaction plays; must cover its animation in bar.css. */
const REACTION_MS: Record<
  "nod" | "confused" | "cheer" | "wake" | Gesture,
  number
> = {
  nod: 1600,
  confused: 2400,
  cheer: 2600,
  wake: 700,
  dance: 2400,
  flip: 950,
  whistle: 3200,
  wave: 1900,
};

/** A dictation this long (s) ends with a little dance, once learned. */
const DANCE_AFTER_S = 30;
/** About one dictation in this many ends with a somersault, once learned. */
const FLIP_ODDS = 30;
/** Nothing done for this long: it whistles (once in a while). */
const WHISTLE_IDLE_MS = 4 * 60 * 1000;
const WHISTLE_EVERY_MS = 12 * 60 * 1000;
/** Back after this long away: it waves hello, once learned. */
const WAVE_AFTER_MS = 60 * 60 * 1000;

type Phase = "idle" | "recording" | "processing";
type Point = { x: number; y: number };

/** Where the mic sits in the webview: what the eyes look from. */
function micCenter(root: HTMLElement | null): Point | null {
  const mic = root?.querySelector(".pb-mic");
  if (!mic) return null;
  const r = mic.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
}

/** While the opening animation runs, it decides where the eyes go. */
let gazeTaken = false;

/** Points the eyes at `target` (webview points), or straight ahead. */
function look(root: HTMLElement | null, target: Point | null) {
  if (!root) return;
  const center = target ? micCenter(root) : null;
  const gx = center
    ? Math.max(-1, Math.min(1, (target!.x - center.x) / 140))
    : 0;
  const gy = center
    ? Math.max(-1, Math.min(1, (target!.y - center.y) / 70))
    : 0;
  root.style.setProperty("--pb-gaze-x", gx.toFixed(2));
  root.style.setProperty("--pb-gaze-y", gy.toFixed(2));
}

/** The mascot's current mood. */
export function useMascotMood({
  phase,
  paused,
  enabled,
  rootRef,
  gestures,
}: {
  phase: Phase;
  paused: boolean;
  enabled: boolean;
  rootRef: RefObject<HTMLElement | null>;
  /** The gestures learned so far. */
  gestures: ReadonlySet<Gesture>;
}): Mood {
  const gesturesRef = useRef(gestures);
  gesturesRef.current = gestures;
  const phaseRef = useRef(phase);
  phaseRef.current = phase;
  const [reaction, setReaction] = useState<Mood>(null);
  const [sweating, setSweating] = useState(false);
  const [quiet, setQuiet] = useState(false);
  const [noisy, setNoisy] = useState(false);
  const [asleep, setAsleep] = useState(false);
  const reactionTimer = useRef<number | undefined>(undefined);
  const lastActivity = useRef(Date.now());
  const asleepRef = useRef(false);
  const enabledRef = useRef(enabled);
  enabledRef.current = enabled;

  const react = useCallback((mood: keyof typeof REACTION_MS) => {
    if (!enabledRef.current) return;
    window.clearTimeout(reactionTimer.current);
    setReaction(mood);
    reactionTimer.current = window.setTimeout(
      () => setReaction(null),
      REACTION_MS[mood],
    );
  }, []);

  /** Anything the user does keeps it awake, and wakes it up; back after a
   * long while, it waves hello (once it has learned to). */
  const touch = useCallback(() => {
    const away = Date.now() - lastActivity.current;
    lastActivity.current = Date.now();
    if (asleepRef.current || away > WAVE_AFTER_MS) {
      asleepRef.current = false;
      setAsleep(false);
      react(gesturesRef.current.has("wave") ? "wave" : "wake");
    }
  }, [react]);

  // Reactions to how a dictation ended.
  useEffect(() => {
    const stop = listen<TranscriptionCompleteEvent>(
      "transcription-complete-event",
      ({ payload }) => {
        if (payload.outcome === "typed") {
          // A long one: a little dance; now and then a somersault.
          const learned = gesturesRef.current;
          if (learned.has("dance") && payload.audio_seconds >= DANCE_AFTER_S)
            react("dance");
          else if (learned.has("flip") && Math.random() < 1 / FLIP_ODDS)
            react("flip");
          else react("nod");
        } else if (payload.outcome === "empty" || payload.outcome === "silent")
          react("confused");
      },
    );
    return () => {
      stop.then((s) => s());
    };
  }, [react]);

  // A hat just unlocked (extras.tsx): a cheer.
  useEffect(() => {
    const cheer = () => react("cheer");
    window.addEventListener(CHEER_EVENT, cheer);
    return () => window.removeEventListener(CHEER_EVENT, cheer);
  }, [react]);

  // A very long dictation makes it sweat, until it ends.
  useEffect(() => {
    touch();
    if (phase !== "recording") {
      setSweating(false);
      return;
    }
    const timer = window.setTimeout(() => setSweating(true), SWEAT_AFTER_MS);
    return () => window.clearTimeout(timer);
  }, [phase, touch]);

  // Too quiet for a few seconds while recording: a hand to its ear. Loud
  // enough again, it lets go.
  useEffect(() => {
    setQuiet(false);
    if (phase !== "recording" || paused) return;
    let lastLoud = Date.now();
    const stop = listen<number>("popsicle-bar-level", ({ payload }) => {
      const level = Math.min(1, Math.pow(Math.max(0, payload), 0.6) * 1.6);
      if (level > QUIET_LEVEL) {
        lastLoud = Date.now();
        setQuiet(false);
      }
    });
    const timer = window.setInterval(() => {
      if (Date.now() - lastLoud > QUIET_AFTER_MS) setQuiet(true);
    }, 500);
    return () => {
      window.clearInterval(timer);
      stop.then((s) => s());
    };
  }, [phase, paused]);

  // Steady noise and no voice (Rust asks the voice detector,
  // popsicle/noise.rs): it winces, until the noise stops or someone talks.
  useEffect(() => {
    setNoisy(false);
    if (phase !== "recording" || paused) return;
    const stop = listen<boolean>("popsicle-noise", ({ payload }) =>
      setNoisy(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, [phase, paused]);

  // Left alone a few minutes (not asleep yet): it whistles a tune, now and
  // then.
  useEffect(() => {
    let lastWhistle = 0;
    const timer = window.setInterval(() => {
      const idle = Date.now() - lastActivity.current;
      if (
        gesturesRef.current.has("whistle") &&
        !asleepRef.current &&
        phaseRef.current === "idle" &&
        idle > WHISTLE_IDLE_MS &&
        Date.now() - lastWhistle > WHISTLE_EVERY_MS
      ) {
        lastWhistle = Date.now();
        react("whistle");
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, [react]);

  // Falls asleep after an hour of nothing.
  useEffect(() => {
    const timer = window.setInterval(() => {
      if (
        !asleepRef.current &&
        Date.now() - lastActivity.current > SLEEP_AFTER_MS
      ) {
        asleepRef.current = true;
        setAsleep(true);
      }
    }, 30_000);
    return () => window.clearInterval(timer);
  }, []);

  // Eyes on the pointer while it is near the bar (Rust reports it); the
  // pointer coming near also wakes it up.
  useEffect(() => {
    const stop = listen<Point | null>("popsicle-bar-gaze", ({ payload }) => {
      if (payload) touch();
      if (gazeTaken || !enabledRef.current) return;
      look(rootRef.current, payload);
    });
    return () => {
      stop.then((s) => s());
    };
  }, [rootRef, touch]);

  useEffect(() => {
    if (!enabled) look(rootRef.current, null);
  }, [enabled, rootRef]);

  // A new note saved (in the notepad or Settings) gets a cheer. Notes save
  // themselves while typed: what counts is a note that wasn't there before.
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    const count = (value: unknown) => (Array.isArray(value) ? value.length : 0);
    load(NOTES_FILE, { autoSave: true, defaults: {} })
      .then(async (notes) => {
        let known = count(await notes.get("notes"));
        const off = await notes.onKeyChange("notes", (value) => {
          const now = count(value);
          if (now > known) react("cheer");
          known = now;
        });
        if (alive) stop = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, [react]);

  useEffect(() => () => window.clearTimeout(reactionTimer.current), []);

  if (!enabled) return null;
  if (reaction) return reaction;
  if (phase === "recording")
    return noisy ? "noise" : quiet ? "quiet" : sweating ? "sweat" : null;
  return asleep ? "asleep" : null;
}

/** The little signs next to the mic's head that go with a mood. */
export function MoodMark({ mood }: { mood: Mood }) {
  const Q = "?";
  const Z = "z";
  const OK = "✓";
  switch (mood) {
    case "nod":
      return (
        <span className="pb-mark pb-mark-ok" aria-hidden="true">
          {OK}
        </span>
      );
    case "confused":
      return (
        <span className="pb-mark pb-mark-q" aria-hidden="true">
          {Q}
        </span>
      );
    case "asleep":
      return (
        <span className="pb-mark pb-mark-z" aria-hidden="true">
          <i>{Z}</i>
          <i>{Z}</i>
        </span>
      );
    case "sweat":
      // A drop on each temple, in turn.
      return (
        <span className="pb-mark pb-mark-sweat" aria-hidden="true">
          <i />
          <i />
        </span>
      );
    case "quiet":
      // A hand cupped to the ear, and the sound it is waiting for.
      return (
        <span className="pb-mark pb-mark-ear" aria-hidden="true">
          <svg viewBox="0 0 22 18">
            <path
              className="ear-wave"
              d="M3 6a5 5 0 0 0 0 6M6 4a8 8 0 0 0 0 10"
            />
            <path
              className="ear-hand"
              d="M17.5 2.5c-3.4-.3-6.6 2.4-6.9 6-.2 2.5 1 4.3 2.7 5.4 1 .6 1.8-.3 1.4-1.2-.6-1.2-.9-2.4-.5-3.6.5-1.6 2-2.5 3.6-2.3 1 .1 1.5-.6 1.2-1.5-.2-1.2-.6-2.7-1.5-2.8z"
            />
          </svg>
        </span>
      );
    case "noise":
      // Jagged sound waves on both sides: what it hears isn't a voice.
      return (
        <span className="pb-mark pb-mark-noise" aria-hidden="true">
          <svg viewBox="0 0 40 16">
            <path d="M1 5l2.5 3L6 4l2.5 6L11 6" />
            <path d="M29 6l2.5 4L34 4l2.5 4L39 5" />
          </svg>
        </span>
      );
    case "whistle":
      // Notes floating up from the mouth.
      return (
        <span className="pb-mark pb-mark-whistle" aria-hidden="true">
          <svg viewBox="0 0 24 20">
            <path d="M5 16V7l6-2v9" />
            <circle cx="3.6" cy="16" r="1.8" />
            <circle cx="9.6" cy="14" r="1.8" />
            <path d="M17 12V5l4-1.4v6.4" />
            <circle cx="15.8" cy="12" r="1.4" />
          </svg>
        </span>
      );
    case "dance":
    case "wave":
      // Little sparkles: it's showing off.
      return (
        <span className="pb-mark pb-mark-cheer" aria-hidden="true">
          {Array.from({ length: 5 }, (_, i) => (
            <i key={i} style={{ ["--i" as string]: i }} />
          ))}
        </span>
      );
    case "cheer":
      return (
        <span className="pb-mark pb-mark-cheer" aria-hidden="true">
          {Array.from({ length: 7 }, (_, i) => (
            <i key={i} style={{ ["--i" as string]: i }} />
          ))}
        </span>
      );
    default:
      return null;
  }
}

// ---------- opening: the mic builds the bar (and, once, teaches it) ----------

/** What the tour's pictogram bubble shows above the bar. */
export type PicKind =
  | "bullets"
  | "map"
  | "clean"
  | "summary"
  | "notes"
  | "hold"
  | "dictate";

export interface TourView {
  /** Ring around what the mascot is showing, in the root's coordinates. */
  ring: { kind: "tap" | "hold" | "wait"; box: Box; loud?: number } | null;
  /** Wordless bubble above the bar: a pictogram of what the key does. */
  bubble: { kind: PicKind; x: number } | null;
  /** Progress, ●○○○. */
  dots: { count: number; current: number } | null;
  /** The tour's own way out: a × over the bar's right end. */
  skip: { box: Box; onSkip: () => void } | null;
}

type Box = { left: number; top: number; width: number; height: number };

const EMPTY_VIEW: TourView = {
  ring: null,
  bubble: null,
  dots: null,
  skip: null,
};
const MODE_IDS = ["bullets", "map", "clean", "summary"];

/** Thrown when the opening is cut short (a click, a dictation…). */
class Stopped extends Error {}

/** The running opening: what may be clicked, and how to stop it. */
interface Control {
  stopped: boolean;
  /** Pending waits, rejected on stop. */
  waiters: Set<() => void>;
  /** A click inside this is the answer the tour waits for, not a skip. */
  allowed: HTMLElement | null;
  /** The tour is waiting for the user to start edit mode. */
  allowEdit: boolean;
  /** The tour (not a plain opening): clicks don't end it. */
  tour: boolean;
  /** A click while the mascot shows something: play the rest faster. */
  hurry: boolean;
  /** Set by the running opening: speed up / shake its head. */
  onHurry: () => void;
  onStray: () => void;
}

/**
 * When the bar opens, only the mic is there; the bar grows behind it as it
 * hops onto each key's place, and each key pops out with a note of a rising
 * scale. The first opening of the day gets the full show, later ones a
 * quick roll. The first time ever (or when Settings asks) it's a tour that
 * waits for the user to try: a mode key, the notepad's tab, holding a key,
 * and a first dictation, each with a wordless pictogram above the bar. Any
 * other click on the bar ends it. Driven with the Web Animations API on the
 * real mic; bar.css hides the rest while it runs (data-intro).
 */
export function useBarIntro({
  rootRef,
  restRef,
  open,
  skipOnce,
  ready,
  editing,
  enabled,
  soundOn,
  holdAnchor,
  exitEdit,
}: {
  rootRef: RefObject<HTMLElement | null>;
  restRef: RefObject<HTMLElement | null>;
  /** The bar is out (not a tab at the screen edge). */
  open: boolean;
  /** This opening isn't played (the app's opening just showed the bar
   * coming out); asked once per opening. The first-launch tour still is. */
  skipOnce: () => boolean;
  /** Not mini, not recording: the keys can be shown. */
  ready: boolean;
  editing: boolean;
  enabled: boolean;
  soundOn: () => boolean;
  /** Keep the window's left edge (the mic) still while the bar grows. */
  holdAnchor: (ms: number) => void;
  exitEdit: () => void;
}): TourView {
  const [view, setView] = useState<TourView>(EMPTY_VIEW);
  const [tourPending, setTourPending] = useState(false);
  /** Bumps each time the bar comes out: that's an opening to play. */
  const [openings, setOpenings] = useState(0);
  const played = useRef(0);
  const control = useRef<Control | null>(null);
  const stopRef = useRef<(() => void) | null>(null);
  const deps = useRef({ soundOn, holdAnchor, exitEdit, skipOnce });
  deps.current = { soundOn, holdAnchor, exitEdit, skipOnce };

  useEffect(() => {
    if (open) setOpenings((n) => n + 1);
  }, [open]);

  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    prefs()
      .then(async (store) => {
        if ((await store.get<boolean>(TOUR_KEY)) !== true && alive)
          setTourPending(true);
        // Both ways: on a first launch the bar's page reads the key unset,
        // then the opening's sheet sets it (the guide on the bar takes the
        // tour's place). Only ever setting it pending played the old tour
        // with the guide, its clicks blocked (11 Dec).
        const off = await store.onKeyChange<boolean>(TOUR_KEY, (value) => {
          setTourPending(value !== true);
        });
        if (alive) stop = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);

  useEffect(() => {
    const root = rootRef.current;
    const rest = restRef.current;
    if (!root || !rest || stopRef.current || !open) return;
    if (!ready || editing) {
      // Opened as the mini bar (or mid-dictation): nothing to build.
      if (!tourPending && openings > played.current) {
        played.current = openings;
        deps.current.skipOnce();
      }
      return;
    }
    if (!(openings > played.current || tourPending)) return;
    played.current = openings;
    if (deps.current.skipOnce() && !tourPending) return;
    const reduced = window.matchMedia("(prefers-reduced-motion: reduce)");
    if (!enabled || reduced.matches) {
      if (tourPending) markSeen(setTourPending);
      return;
    }
    const tour = tourPending;
    const ctl: Control = {
      stopped: false,
      waiters: new Set(),
      allowed: null,
      allowEdit: false,
      tour,
      hurry: false,
      onHurry: () => {},
      onStray: () => {},
    };
    const cleanups: (() => void)[] = [];
    const stop = () => {
      if (ctl.stopped) return;
      ctl.stopped = true;
      ctl.waiters.forEach((reject) => reject());
      cleanups.splice(0).forEach((c) => c());
    };
    control.current = ctl;
    stopRef.current = stop;
    // Any click on the bar ends it, except the one the tour asks for.
    // A plain opening ends at the first click. The tour doesn't: a click
    // while it shows something makes it hurry; while it waits, a click
    // anywhere but the asked-for key does nothing (the mascot shakes its
    // head). Only its × ends it.
    const isAnswer = (e: Event) => {
      const target = e.target as Element | null;
      return (
        !!target?.closest?.(".pb-tour-skip") ||
        (!!ctl.allowed && ctl.allowed.contains(target))
      );
    };
    const onDown = (e: Event) => {
      if (isAnswer(e)) return;
      if (!ctl.tour) {
        stop();
        return;
      }
      e.stopPropagation();
      e.preventDefault();
      if (ctl.allowed) ctl.onStray();
      else ctl.onHurry();
    };
    const onClick = (e: Event) => {
      if (ctl.tour && !isAnswer(e)) {
        e.stopPropagation();
        e.preventDefault();
      }
    };
    root.addEventListener("pointerdown", onDown, { capture: true });
    root.addEventListener("click", onClick, { capture: true });
    cleanups.push(() => {
      root.removeEventListener("pointerdown", onDown, { capture: true });
      root.removeEventListener("click", onClick, { capture: true });
    });
    if (tour) {
      const handle = root.querySelector(".pb-handle");
      const pill = root.querySelector(".pb-pill");
      const anchor = handle ?? pill;
      if (anchor) {
        const r = anchor.getBoundingClientRect();
        const b = root.getBoundingClientRect();
        const size = 22;
        const box = {
          left:
            (handle ? r.left + r.width / 2 : r.right - r.height / 2) -
            b.left -
            size / 2,
          top: r.top + r.height / 2 - b.top - size / 2,
          width: size,
          height: size,
        };
        setView((v) => ({ ...v, skip: { box, onSkip: stop } }));
      }
    }
    (async () => {
      // The bar coming out (from its tab, or at launch without the film):
      // always the quick roll. The full one, the mic hopping key by key,
      // played the first time each day and was glitchy (Giacomo, 11 Dec).
      await playIntro({
        root,
        rest,
        ctl,
        cleanups,
        mode: tour ? "tour" : "quick",
        setView,
        sound: () => deps.current.soundOn(),
        holdAnchor: (ms) => deps.current.holdAnchor(ms),
        exitEdit: () => deps.current.exitEdit(),
      });
    })()
      .catch((e) => {
        if (!(e instanceof Stopped)) console.warn("bar intro:", e);
      })
      .finally(() => {
        stop();
        stopRef.current = null;
        control.current = null;
        if (tour) markSeen(setTourPending);
      });
  }, [openings, tourPending, ready, editing, open, enabled, rootRef, restRef]);

  // A dictation, the bar going away, mini or (unasked) edit mode: stop.
  useEffect(() => {
    const ctl = control.current;
    if (!ctl || !stopRef.current) return;
    if (!ready || !open || (editing && !ctl.allowEdit)) stopRef.current();
  }, [ready, open, editing]);

  useEffect(() => () => stopRef.current?.(), []);

  return view;
}

function markSeen(setPending: (v: boolean) => void) {
  setPending(false);
  prefs()
    .then((store) => store.set(TOUR_KEY, true))
    .catch(() => {});
}

async function playIntro({
  root,
  rest,
  ctl,
  cleanups,
  mode,
  setView,
  sound,
  holdAnchor,
  exitEdit,
}: {
  root: HTMLElement;
  rest: HTMLElement;
  ctl: Control;
  cleanups: (() => void)[];
  mode: "tour" | "quick";
  setView: (v: TourView | ((v: TourView) => TourView)) => void;
  sound: () => boolean;
  holdAnchor: (ms: number) => void;
  exitEdit: () => void;
}) {
  const mic = root.querySelector<HTMLElement>(".pb-mic");
  const pill = root.querySelector<HTMLElement>(".pb-pill");
  const slots = Array.from(
    rest.querySelectorAll<HTMLElement>(":scope > .pb-slot:not(.pb-ghost)"),
  );
  if (!mic || !pill) return;
  const s = parseFloat(getComputedStyle(root).getPropertyValue("--pb-s")) || 1;
  const anims: Animation[] = [];
  const temp: HTMLElement[] = [];

  // ---- geometry (the mic never moves in the layout; the window keeps
  // its left edge while the bar grows) ----
  const rootBox = () => root.getBoundingClientRect();
  const boxOf = (el: Element): Box => {
    const r = el.getBoundingClientRect();
    const b = rootBox();
    return {
      left: r.left - b.left,
      top: r.top - b.top,
      width: r.width,
      height: r.height,
    };
  };
  const cx = (el: Element) => {
    const r = el.getBoundingClientRect();
    return r.left + r.width / 2;
  };
  const center = (el: Element) => {
    const r = el.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
  };
  const home = cx(mic);
  const natural = rest.getBoundingClientRect().width;
  const ends = slots.map((slot) => slot.offsetLeft + slot.offsetWidth);

  // ---- start: only the mic, the bar shrunk around it ----
  root.setAttribute("data-intro", "keys");
  gazeTaken = true;
  holdAnchor(600);
  rest.style.transition = "none";
  rest.style.width = "0px";
  void rest.offsetWidth;
  rest.style.transition = `width ${mode === "quick" ? 420 : 300}ms cubic-bezier(0.3, 0.7, 0.3, 1)`;
  cleanups.push(() => {
    anims.forEach((a) => a.cancel());
    temp.forEach((el) => el.remove());
    holdAnchor(500);
    rest.style.transition = "";
    rest.style.width = "";
    root.removeAttribute("data-intro");
    root.removeAttribute("data-tour");
    slots.forEach((el) => el.removeAttribute("data-born"));
    root
      .querySelectorAll("[data-tour-target]")
      .forEach((el) => el.removeAttribute("data-tour-target"));
    setView(EMPTY_VIEW);
    gazeTaken = false;
    look(root, null);
  });

  const check = () => {
    if (ctl.stopped) throw new Stopped();
  };
  const wait = async (ms: number) => {
    await new Promise((r) => window.setTimeout(r, ctl.hurry ? ms * 0.2 : ms));
    check();
  };
  ctl.onHurry = () => {
    ctl.hurry = true;
    anims.forEach((a) => {
      if (a.playState === "running") a.playbackRate = 4;
    });
  };
  const run = async (a: Animation) => {
    if (ctl.hurry) a.playbackRate = 4;
    anims.push(a);
    try {
      await a.finished;
    } catch {
      // cancelled
    }
    check();
  };
  /** Resolves when `arm` calls back; rejects if the opening is stopped. */
  const until = (arm: (done: () => void) => () => void) =>
    new Promise<void>((resolve, reject) => {
      const fail = () => {
        disarm();
        reject(new Stopped());
      };
      const disarm = arm(() => {
        ctl.waiters.delete(fail);
        disarm();
        resolve();
      });
      ctl.waiters.add(fail);
    });

  let x = 0;
  const pose = (dx: number, dy = 0, sx = 1, sy = 1, rot = 0) =>
    `translate(${dx}px, ${dy * s}px) rotate(${rot}deg) scale(${sx}, ${sy})`;
  const note = (step: number) => {
    if (sound()) playNote(step);
  };
  const eyesOn = (el: Element | null) => look(root, el ? center(el) : null);
  const blink = () =>
    root
      .querySelectorAll<SVGElement>(".pb-mic .pb-eye")
      .forEach((eye) =>
        anims.push(
          eye.animate(
            [
              { transform: "scaleY(1)" },
              { transform: "scaleY(0.1)" },
              { transform: "scaleY(1)" },
            ],
            { duration: 170 },
          ),
        ),
      );
  /** A little puff of dust where the mic lands. */
  const puff = () => {
    const m = boxOf(mic);
    const el = document.createElement("span");
    el.className = "pb-puff";
    el.style.left = `${m.left + m.width / 2}px`;
    el.style.top = `${m.top + m.height}px`;
    el.innerHTML = "<i></i><i></i><i></i><i></i>";
    root.appendChild(el);
    temp.push(el);
    window.setTimeout(() => el.remove(), 600);
  };
  /** Sparkles around the mic: the user got it right. */
  const burst = () => {
    const m = boxOf(mic);
    const el = document.createElement("span");
    el.className = "pb-burst";
    el.style.left = `${m.left + m.width / 2}px`;
    el.style.top = `${m.top + m.height / 2}px`;
    el.innerHTML = Array.from(
      { length: 8 },
      (_, i) => `<i style="--i:${i}"></i>`,
    ).join("");
    root.appendChild(el);
    temp.push(el);
    window.setTimeout(() => el.remove(), 1300);
  };
  /** Crouch, spring up in an arc, squash on landing, settle. */
  const hop = async (to: number, ms = 360, height = 22) => {
    await run(
      mic.animate(
        [
          { transform: pose(x) },
          { transform: pose(x, 2, 1.12, 0.84), offset: 0.16 },
          { transform: pose(x + (to - x) * 0.18, -8, 0.88, 1.14), offset: 0.3 },
          {
            transform: pose(x + (to - x) * 0.55, -height, 0.97, 1.04),
            offset: 0.55,
          },
          { transform: pose(to, 0, 1.18, 0.82), offset: 0.82 },
          { transform: pose(to, 0, 0.96, 1.05), offset: 0.92 },
          { transform: pose(to) },
        ],
        { duration: ms, easing: "ease-in-out", fill: "forwards" },
      ),
    );
    x = to;
  };
  /** Bounces on the spot, pressing the key under it. */
  const tap = async (key?: HTMLElement | null) => {
    const face = key?.querySelector<HTMLElement>(".pb-face");
    if (face)
      anims.push(
        face.animate(
          [
            { transform: "none" },
            { transform: `translateY(${3 * s}px)`, offset: 0.55 },
            { transform: "none" },
          ],
          { duration: 340, delay: 140, easing: "ease-out" },
        ),
      );
    await run(
      mic.animate(
        [
          { transform: pose(x) },
          { transform: pose(x, -10, 0.95, 1.06), offset: 0.35 },
          { transform: pose(x, 2, 1.14, 0.86), offset: 0.7 },
          { transform: pose(x) },
        ],
        { duration: 460, easing: "ease-in-out", fill: "forwards" },
      ),
    );
  };
  /** Two happy hops and sparkles. */
  const cheer = async () => {
    if (sound()) playChord([4, 7, 9]);
    burst();
    for (let i = 0; i < 2; i++)
      await run(
        mic.animate(
          [
            { transform: pose(x) },
            { transform: pose(x, -12, 0.94, 1.08, i ? 8 : -8), offset: 0.45 },
            { transform: pose(x, 0, 1.1, 0.9), offset: 0.85 },
            { transform: pose(x) },
          ],
          { duration: 420, easing: "ease-in-out", fill: "forwards" },
        ),
      );
  };
  /** Breathing and looking at the user, between two scenes. */
  const pause = async (ms = 650) => {
    look(root, null);
    await run(
      mic.animate(
        [
          { transform: pose(x) },
          { transform: pose(x, 1, 1.03, 0.97), offset: 0.5 },
          { transform: pose(x) },
        ],
        { duration: ms, easing: "ease-in-out", fill: "forwards" },
      ),
    );
  };
  /** Waits for `arm`, nudging toward `target` every few seconds. */
  const waitForUser = async (
    target: HTMLElement,
    arm: (done: () => void) => () => void,
  ) => {
    const nudge = window.setInterval(() => {
      if (ctl.stopped) return;
      const dir = Math.sign(cx(target) - (home + x)) || 0;
      anims.push(
        mic.animate(
          [
            { transform: pose(x) },
            {
              transform: pose(x + dir * 5 * s, -6, 0.96, 1.05, dir * 8),
              offset: 0.4,
            },
            { transform: pose(x) },
          ],
          { duration: 520, easing: "ease-in-out", fill: "forwards" },
        ),
      );
    }, 3200);
    ctl.allowed = target;
    ctl.hurry = false;
    // A click elsewhere: "no, not there", and the ring calls louder.
    ctl.onStray = () => {
      anims.push(
        mic.animate(
          [
            { transform: pose(x) },
            { transform: pose(x, 0, 1, 1, -10), offset: 0.2 },
            { transform: pose(x, 0, 1, 1, 10), offset: 0.45 },
            { transform: pose(x, 0, 1, 1, -7), offset: 0.7 },
            { transform: pose(x) },
          ],
          { duration: 520, easing: "ease-in-out", fill: "forwards" },
        ),
      );
      setView((v) =>
        v.ring
          ? { ...v, ring: { ...v.ring, kind: "wait", loud: Date.now() } }
          : v,
      );
    };
    try {
      await until(arm);
    } finally {
      window.clearInterval(nudge);
      ctl.allowed = null;
    }
    check();
  };
  const clickOn = (el: HTMLElement) => (done: () => void) => {
    const on = () => done();
    el.addEventListener("click", on);
    return () => el.removeEventListener("click", on);
  };

  // ---------------- quick: a roll along the bar ----------------
  if (mode === "quick") {
    const last = slots[slots.length - 1];
    holdAnchor(900);
    rest.style.width = `${natural}px`;
    if (sound()) playNote(4, 0.5);
    if (last) {
      const to = cx(last) - home;
      // Keys pop out as the mic rolls past them.
      slots.forEach((slot) => {
        const at = ((cx(slot) - home) / to) * 340;
        window.setTimeout(() => {
          if (!ctl.stopped) slot.setAttribute("data-born", "true");
        }, at);
      });
      await run(
        mic.animate(
          [
            { transform: pose(0), transformOrigin: "50% 50%" },
            { transform: pose(to, 0, 1, 1, 360), transformOrigin: "50% 50%" },
          ],
          {
            duration: 340,
            easing: "cubic-bezier(0.4, 0, 0.6, 1)",
            fill: "forwards",
          },
        ),
      );
      x = to;
    }
    root.setAttribute("data-intro", "tour");
    await run(
      mic.animate(
        [
          { transform: pose(x) },
          { transform: pose(-4 * s, 0, 1.06, 0.95), offset: 0.75 },
          { transform: pose(0) },
        ],
        {
          duration: 260,
          easing: "cubic-bezier(0.3, 0, 0.2, 1)",
          fill: "forwards",
        },
      ),
    );
    return;
  }

  // ---------------- tour: build the bar key by key ----------------
  await wait(140);
  for (const [i, slot] of slots.entries()) {
    eyesOn(slot);
    await wait(90);
    holdAnchor(700);
    rest.style.width = `${ends[i] + 2}px`;
    await hop(cx(slot) - home, mode === "tour" ? 380 : 330);
    slot.setAttribute("data-born", "true");
    note(i);
    puff();
    blink();
  }
  holdAnchor(600);
  rest.style.width = `${natural}px`;
  root.setAttribute("data-intro", "tour");

  if (mode === "tour") {
    // The scenes, each waiting for the user to try.
    const modeSlot = slots.find((sl) => MODE_IDS.includes(sl.dataset.id ?? ""));
    const tab = root.querySelector<HTMLElement>(".pb-notetab");
    const holdSlot = slots[0];
    const scenes = [
      modeSlot && "mode",
      tab && "notes",
      holdSlot && "hold",
      "dictate",
    ].filter(Boolean) as string[];
    const step = (name: string) =>
      setView((v) => ({
        ...v,
        dots: { count: scenes.length, current: scenes.indexOf(name) },
      }));
    await pause(500);

    if (modeSlot) {
      step("mode");
      const key = modeSlot.querySelector<HTMLElement>(".pb-btn")!;
      eyesOn(key);
      await hop(cx(modeSlot) - home, 380);
      setView((v) => ({
        ...v,
        bubble: {
          kind: modeSlot.dataset.id as PicKind,
          x: boxOf(key).left + boxOf(key).width / 2,
        },
        ring: { kind: "tap", box: boxOf(key) },
      }));
      await tap(key);
      await wait(250);
      // Step aside (back toward home) and let the user press it.
      await hop(
        Math.max(0, cx(modeSlot) - home - (mic.offsetWidth + 6 * s)),
        320,
        14,
      );
      eyesOn(key);
      setView((v) => ({ ...v, ring: { kind: "wait", box: boxOf(key) } }));
      await waitForUser(key, clickOn(key));
      setView((v) => ({ ...v, ring: null }));
      await cheer();
      // It was only a try: the next dictation stays plain.
      invoke("popsicle_set_note_mode", { mode: "plain" }).catch(() => {});
      setView((v) => ({ ...v, bubble: null }));
      await pause();
    }

    if (tab) {
      step("notes");
      root.setAttribute("data-tour", "notes");
      await hop(cx(tab) - home, 400);
      eyesOn(tab);
      setView((v) => ({
        ...v,
        bubble: { kind: "notes", x: boxOf(tab).left + boxOf(tab).width / 2 },
        ring: { kind: "wait", box: boxOf(tab) },
      }));
      // Points down at it.
      for (let i = 0; i < 2; i++)
        await run(
          mic.animate(
            [
              { transform: pose(x) },
              { transform: pose(x, 5, 1.05, 0.93), offset: 0.5 },
              { transform: pose(x) },
            ],
            { duration: 480, easing: "ease-in-out", fill: "forwards" },
          ),
        );
      await waitForUser(tab, clickOn(tab));
      setView((v) => ({ ...v, ring: null }));
      await cheer();
      await wait(900);
      // Close the page again; the tour goes on.
      invoke("popsicle_note_set_open", { open: false }).catch(() => {});
      root.removeAttribute("data-tour");
      setView((v) => ({ ...v, bubble: null }));
      await pause();
    }

    if (holdSlot) {
      step("hold");
      const key = holdSlot.querySelector<HTMLElement>(".pb-btn")!;
      eyesOn(key);
      await hop(cx(holdSlot) - home, 380);
      setView((v) => ({
        ...v,
        bubble: { kind: "hold", x: boxOf(key).left + boxOf(key).width / 2 },
        ring: { kind: "hold", box: boxOf(key) },
      }));
      key.setAttribute("data-tour-target", "hold");
      await run(
        mic.animate(
          [
            { transform: pose(x) },
            { transform: pose(x, 3, 1.12, 0.88), offset: 0.15 },
            { transform: pose(x, 3, 1.12, 0.88), offset: 0.9 },
            { transform: pose(x) },
          ],
          { duration: 2400, easing: "ease-in-out", fill: "forwards" },
        ),
      );
      await wait(700);
      key.removeAttribute("data-tour-target");
      await hop(
        Math.max(0, cx(holdSlot) - home - (mic.offsetWidth + 6 * s)),
        320,
        14,
      );
      eyesOn(key);
      setView((v) => ({ ...v, ring: { kind: "wait", box: boxOf(key) } }));
      ctl.allowEdit = true;
      await waitForUser(key, (done) => {
        const seen = new MutationObserver(() => {
          if (root.getAttribute("data-editing") === "true") done();
        });
        seen.observe(root, {
          attributes: true,
          attributeFilter: ["data-editing"],
        });
        return () => seen.disconnect();
      });
      setView((v) => ({ ...v, ring: null }));
      await cheer();
      await wait(900);
      exitEdit();
      ctl.allowEdit = false;
      setView((v) => ({ ...v, bubble: null }));
      await pause();
    }

    // Last: back home, and the user's first dictation ends the tour.
    step("dictate");
    await hop(0, 420);
    look(root, null);
    setView((v) => ({
      ...v,
      bubble: { kind: "dictate", x: boxOf(mic).left + boxOf(mic).width / 2 },
      ring: { kind: "wait", box: boxOf(mic) },
    }));
    // Waits until a dictation starts: that stops the opening (ready goes
    // false) and the tour is done.
    await waitForUser(mic, () => () => {});
    return;
  }

  // Home: a long slide back along the bar, a little overshoot, a chord.
  look(root, null);
  const back = Math.sign(x) * -6 * s;
  if (sound()) window.setTimeout(() => playChord([0, 2, 4]), 180);
  await run(
    mic.animate(
      [
        { transform: pose(x, 0, 1, 1, -4) },
        { transform: pose(back, 0, 1.05, 0.96, 3), offset: 0.8 },
        { transform: pose(0) },
      ],
      {
        duration: Math.min(700, 280 + Math.abs(x) * 1.1),
        easing: "cubic-bezier(0.3, 0, 0.2, 1)",
        fill: "forwards",
      },
    ),
  );
}

/** Ring, pictogram bubble and progress dots of the tour. */
export function TourMarks({ view }: { view: TourView }) {
  const { t } = useTranslation();
  const { ring, bubble, dots, skip } = view;
  const pad = 5;
  const X = "×";
  return (
    <>
      {skip && (
        <button
          type="button"
          className="pb-tour-skip"
          aria-label={t("popsicle.bar.tourSkip")}
          style={{
            left: skip.box.left,
            top: skip.box.top,
            width: skip.box.width,
            height: skip.box.height,
          }}
          onClick={skip.onSkip}
        >
          {X}
        </button>
      )}
      {ring && (
        <span
          key={`${ring.kind}-${ring.box.left}-${ring.loud ?? 0}`}
          className="pb-tour-ring"
          data-kind={ring.kind}
          data-loud={ring.loud ? "true" : undefined}
          aria-hidden="true"
          style={{
            left: ring.box.left - pad,
            top: ring.box.top - pad,
            width: ring.box.width + pad * 2,
            height: ring.box.height + pad * 2,
          }}
        >
          {ring.kind === "hold" && (
            <svg viewBox="0 0 100 100" preserveAspectRatio="none">
              <rect
                x="2"
                y="2"
                width="96"
                height="96"
                rx="24"
                pathLength="100"
              />
            </svg>
          )}
        </span>
      )}
      {bubble && (
        <span
          key={bubble.kind}
          className="pb-bubble"
          aria-hidden="true"
          style={{ left: bubble.x }}
        >
          <Pictogram kind={bubble.kind} />
          {dots && (
            <span className="pb-dots">
              {Array.from({ length: dots.count }, (_, i) => (
                <i key={i} data-on={i === dots.current} />
              ))}
            </span>
          )}
        </span>
      )}
    </>
  );
}

/** What each key does, drawn: before (a) turning into after (b). */
function Pictogram({ kind }: { kind: PicKind }) {
  const messy = (
    <g className="pic-a">
      <path d="M5 6c5-2 9 2 14 0s9-2 13 0 8 1 12-1" />
      <path d="M5 12.5c4 2 10-2 15 0s7 1 11-1" />
      <path d="M5 19c6-2 10 2 16 0s10-1 14 1 5 0 8-1" />
    </g>
  );
  switch (kind) {
    case "bullets":
      return (
        <svg className="pb-pic" viewBox="0 0 50 24">
          {messy}
          <g className="pic-b">
            <circle cx="8" cy="5" r="2" />
            <circle cx="8" cy="12" r="2" />
            <circle cx="8" cy="19" r="2" />
            <path d="M14 5h26M14 12h20M14 19h24" />
          </g>
        </svg>
      );
    case "map":
      return (
        <svg className="pb-pic" viewBox="0 0 50 24">
          {messy}
          <g className="pic-b">
            <path d="M25 12L11 5M25 12l14-7M25 12v8" />
            <circle cx="25" cy="12" r="3.6" />
            <circle cx="10" cy="5" r="2.4" />
            <circle cx="40" cy="5" r="2.4" />
            <circle cx="25" cy="20.5" r="2.4" />
          </g>
        </svg>
      );
    case "clean":
      return (
        <svg className="pb-pic" viewBox="0 0 50 24">
          {messy}
          <g className="pic-b">
            <path d="M6 6h38M6 12h38M6 18h26" />
          </g>
        </svg>
      );
    case "summary":
      return (
        <svg className="pb-pic" viewBox="0 0 50 24">
          <g className="pic-a">
            <path d="M5 4h40M5 9h40M5 14h40M5 19h34" />
          </g>
          <g className="pic-b">
            <path d="M12 12h26" strokeWidth="3.4" />
          </g>
        </svg>
      );
    case "notes":
      return (
        <svg className="pb-pic" viewBox="0 0 50 24">
          <rect
            className="pic-sheet"
            x="15"
            y="1.5"
            width="20"
            height="21"
            rx="2.5"
          />
          <path className="pic-line pic-l1" d="M19 7h12" />
          <path className="pic-line pic-l2" d="M19 12h12" />
          <path className="pic-line pic-l3" d="M19 17h8" />
        </svg>
      );
    case "hold":
      return (
        <svg className="pb-pic" viewBox="0 0 50 24">
          <g className="pic-key">
            <rect x="15" y="5" width="18" height="15" rx="4" />
          </g>
          <circle
            className="pic-press"
            cx="24"
            cy="12.5"
            r="9.5"
            pathLength="100"
          />
          <g className="pic-x">
            <circle cx="15" cy="5" r="3.6" />
            <path d="M13.5 3.5l3 3M16.5 3.5l-3 3" />
          </g>
          <path
            className="pic-arrows"
            d="M38 12.5h8m-2.5-2.5 2.5 2.5-2.5 2.5M12 12.5H4m2.5-2.5L4 12.5l2.5 2.5"
          />
        </svg>
      );
    case "dictate":
      return (
        <svg className="pb-pic" viewBox="0 0 50 24">
          <rect className="pic-mic" x="21" y="2" width="8" height="13" rx="4" />
          <path
            className="pic-mic"
            d="M17.5 11a7.5 7.5 0 0 0 15 0M25 18.5V22"
          />
          <path
            className="pic-wave pic-w1"
            d="M36 8a6 6 0 0 1 0 8M14 8a6 6 0 0 0 0 8"
          />
          <path
            className="pic-wave pic-w2"
            d="M40 5a10 10 0 0 1 0 14M10 5a10 10 0 0 0 0 14"
          />
        </svg>
      );
  }
}
