import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type PointerEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { BadgeIcon, ChevronIcon, Mascot } from "./icons";
import {
  ALL_BUTTONS,
  isNoteButton,
  opensGroup,
  useBarButtons,
  useKeyMotion,
  useNoteMode,
  type BarButtonId,
} from "./buttons";
import { pruneOldNotes, useNoteOpen } from "../note/store";
import { BarIcon } from "./assets";
import { LineIcon, MicFace } from "./line-icons";
import {
  MoodMark,
  TourMarks,
  useBarIntro,
  useMascotMood,
  type Gesture,
} from "./mascot";
import { useMicGesture } from "./micgesture";
import {
  MascotCape,
  MascotHat,
  fitHat,
  Snowfall,
  useHatUnlocks,
  season,
  anniversary,
  SeasonEffectView,
  SurpriseView,
  useSurprise,
  CHEER_EVENT,
  type Prize,
  useMascotExtras,
} from "./extras";
import { playPress } from "./sound";
import { guidePart, useGuideLock, useGuideRing } from "./guideRing";
import {
  applyAppearance,
  DEFAULT_APPEARANCE,
  glassTint,
  isDark,
  resolveColors,
  useSystemDark,
  watchAppearance,
  type BarAppearance,
} from "./appearance";
import {
  useRecordingPhase,
  useVoiceLevel,
  useCallView,
  useMiniSetting,
  useBarStatus,
  useFreezer,
  useInSettingsFrame,
  useInNoteFrame,
  useRewardsInfo,
} from "./barState";
import { RecordingClock, LiveText, BarButton, lift, BUTTONS } from "./BarKeys";
import { prefs } from "@/popsicle/prefs";

/** How long the bubble tells about a new hat or look. */
const PRIZE_MS = 7000;
/** How long the bubble says the Freezer has no room to open. */
const FREEZER_NO_ROOM_MS = 4500;

/** The day the anniversary was last celebrated. */
const ANNIVERSARY_KEY = "anniversaryShown";
/** The seasons seen on the bar, for the Freezer's album. */
const SEASONS_SEEN_KEY = "seasonsSeen";

/** Must cover the longest mini animation in bar.css (pb-hop / pb-spat). */
const EAT_MS = 380;
const SPIT_MS = 450;

/** Must match pb-to-buddy / pb-from-buddy in bar.css. */
const BUDDY_OUT_MS = 280;
const BUDDY_BACK_MS = 460;

/**
 * Hold a key this long, still, and the bar lifts: its edge lights up and it
 * follows the pointer (docs/mockups/spostare-avatar.html, A). Edit mode
 * (moving and removing keys) is a right-click now (E).
 */
const LONG_PRESS_MS = 330;
/** A press that travels this far is not a long press. */
const LONG_PRESS_SLOP = 8;
/** Past this, a press in edit mode drags the button. */
const DRAG_SLOP = 4;
/** Must match pb-poof in bar.css. */
const REMOVE_MS = 160;
/** Keys taken away or added in Settings → Buttons: slower, to be seen. */
const SETTINGS_OUT_MS = 520;
const SETTINGS_IN_MS = 760;
/** Edit mode ends by itself once the pointer has been away this long. */
const EDIT_IDLE_MS = 2500;
/** While the bar grows or shrinks, keep the mic still for this long. */
const ANCHOR_MS = 500;
/** The cancel mark on the mic (a symbol, not words). */
const CROSS = "✕";

/** A press on a button: maybe a long press, maybe a drag in edit mode. */
interface Press {
  id: BarButtonId;
  pointerId: number;
  el: HTMLElement;
  startX: number;
  startY: number;
  timer?: number;
  /** Held long enough: it's picked up, a move drags it. */
  picked: boolean;
  dragging: boolean;
}

/** A button being dragged: where it came from, where it would land. */
interface Drag {
  id: BarButtonId;
  dx: number;
  from: number;
  to: number;
  /** Distance between two neighbouring buttons. */
  pitch: number;
}

const move = <T,>(list: T[], from: number, to: number) => {
  const next = [...list];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
};

/** The bar going into its Freezer key, and coming back out of it. */
const FZ_SUCK_MS = 280;
const FZ_BACK_MS = 420;
/** The longest the bar waits, hidden, for the Freezer's film. */
const FZ_FILM_WAIT_MS = 3000;
type FzFilm = "suck" | "hidden" | "back" | null;
/** The gear's turn as Settings open or close (bar.css, pb-gear-turn). */
const GEAR_TURN_MS = 520;

/** How often old notes are looked for (they go after NOTE_DAYS). */
const PRUNE_EVERY_MS = 6 * 60 * 60 * 1000;

export default function Bar() {
  // The bar is always there: it clears out old notes, at start and then
  // every few hours (note/store.ts).
  useEffect(() => {
    const prune = () => void pruneOldNotes().catch(() => {});
    prune();
    const timer = window.setInterval(prune, PRUNE_EVERY_MS);
    return () => window.clearInterval(timer);
  }, []);
  const { t } = useTranslation();
  const phase = useRecordingPhase();

  // With a model that transcribes as you speak, the words so far show
  // above the bar while recording (Handy's own overlay gets the same).
  const [live, setLive] = useState<{
    committed: string;
    tentative: string;
  } | null>(null);
  useEffect(() => {
    const stop = listen<{ committed: string; tentative: string }>(
      "stream-text-event",
      ({ payload }) => {
        if (payload.committed.trim() || payload.tentative.trim()) {
          setLive(payload);
        }
      },
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  // A new dictation starts empty; the text goes once it's been pasted.
  useEffect(() => {
    if (phase === "recording" || phase === "idle") setLive(null);
  }, [phase]);
  useVoiceLevel(phase);
  const { collapsed, side, near, glass } = useBarStatus();
  const rootRef = useRef<HTMLDivElement>(null);
  // The guide on the bar rings the keys it talks about (guide.rs).
  useGuideRing(rootRef);
  // While a step of the guide waits for one thing, the other keys are held.
  const guideLock = useGuideLock();
  const pillRef = useRef<HTMLDivElement>(null);
  const tabRef = useRef<HTMLButtonElement>(null);
  const restRef = useRef<HTMLDivElement>(null);
  const [mini, setMini] = useMiniSetting();
  const [miniAnim, setMiniAnim] = useState<"eat" | "spit" | null>(null);
  const [buttons, saveButtons] = useBarButtons();
  // The bar's own edit mode animates its own changes; the others (from
  // Settings → Buttons) are animated where the list changes, below.
  const localEdit = useRef(false);
  const setButtons = useCallback(
    (next: BarButtonId[]) => {
      localEdit.current = true;
      saveButtons(next);
    },
    [saveButtons],
  );
  const [noteMode, setNoteMode] = useNoteMode();
  const [noteOpen, setNoteOpen] = useNoteOpen();
  // The notepad's sound plays here, when it really opens or closes, however
  // it was done (this tab, its ✕, esc, the shortcut): the bar is always on
  // screen, while the notepad cut its own sound short as it hid, and the
  // tab used to guess from a state that could be stale.
  const notepadWas = useRef<boolean | null>(null);
  useEffect(() => {
    if (notepadWas.current !== null && notepadWas.current !== noteOpen) {
      playPress(noteOpen ? "noteOpen" : "noteClose");
    }
    notepadWas.current = noteOpen;
  }, [noteOpen]);
  const noteTabRef = useRef<HTMLButtonElement>(null);
  // The notepad tab shows while the pointer is on the bar (and while the
  // notepad is open); it lingers a moment so the pointer can reach it.
  const [barHover, setBarHover] = useState(false);
  const hoverTimer = useRef<number | undefined>(undefined);
  const showTab = () => {
    window.clearTimeout(hoverTimer.current);
    if (!barHover) setBarHover(true);
  };
  // Rust watches the pointer (the webview gets no hover while another app
  // is active) and says when it comes onto the bar and leaves it.
  useEffect(() => {
    const stops = [
      listen("popsicle-bar-pointer-in", () => {
        window.clearTimeout(hoverTimer.current);
        setBarHover(true);
      }),
      listen("popsicle-bar-pointer-out", () => {
        window.clearTimeout(hoverTimer.current);
        hoverTimer.current = window.setTimeout(() => setBarHover(false), 500);
      }),
    ];
    return () => {
      window.clearTimeout(hoverTimer.current);
      stops.forEach((p) => p.then((s) => s()));
    };
  }, []);
  // Calls (popsicle/calls): the question, the recording, the result.
  const call = useCallView();
  // The Freezer (popsicle/freezer.rs): open, the mascot has jumped off the
  // mic into it ("away"); closed again, it jumps back on ("back").
  // The way in (freezer/film.ts): the whole bar goes into the Freezer key,
  // stays hidden while a little freezer born there opens into the room,
  // and comes back out of the key into the room's base; closing, the same
  // backwards. "suck": going in; "hidden": the film; "back": coming out.
  const [fzFilm, setFzFilm] = useState<FzFilm>(null);
  // Going in as the Freezer closes: it keeps the Freezer's look meanwhile.
  const [fzClosing, setFzClosing] = useState(false);
  // The gear rising over the bar: Settings grow out of it, or go back in.
  const [gearRise, setGearRise] = useState(false);
  const freezerEnterRef = useRef(false);
  freezerEnterRef.current = fzFilm !== null;
  const fzFilmRef = useRef<FzFilm>(null);
  fzFilmRef.current = fzFilm;
  const [freezerOpen, freezerState, inFreezer] = useFreezer(freezerEnterRef);
  const inSettings = useInSettingsFrame();
  // Held by Settings' slab, the bar isn't picked up or moved on its own
  // (Settings and bar move together from the top of their sheet).
  const inSettingsRef = useRef(inSettings);
  inSettingsRef.current = inSettings;
  // In the Freezer's base the bar isn't picked up either: bar and Freezer
  // move together from the room's top (freezer/Freezer.tsx, carry.rs).
  const inFreezerRef = useRef(inFreezer);
  inFreezerRef.current = inFreezer;

  // ---- into the Freezer key and back out (freezer/film.ts) ----
  const fzAnims = useRef<Animation[]>([]);
  const fzThen = useRef<(() => void) | null>(null);
  /** Everything on the bar but the Freezer key slides into the key and
   * shrinks away, the pill closing round the key; or back out of it. */
  const fzMove = useCallback((into: boolean, ms: number) => {
    fzAnims.current.forEach((a) => a.cancel());
    fzAnims.current = [];
    const root = rootRef.current;
    const key = root?.querySelector<HTMLElement>('.pb-slot[data-id="freezer"]');
    const pill = root?.querySelector<HTMLElement>(".pb-pill");
    if (!root || !key || !pill) return;
    const k = key.getBoundingClientRect();
    const p = pill.getBoundingClientRect();
    const kx = k.left + k.width / 2;
    const ky = k.top + k.height / 2;
    const opts: KeyframeAnimationOptions = {
      duration: ms,
      easing: into
        ? "cubic-bezier(0.55, 0, 0.85, 0.4)"
        : "cubic-bezier(0.2, 0.9, 0.3, 1)",
      fill: into ? "forwards" : "backwards",
    };
    const parts = pill.querySelectorAll<HTMLElement>(
      ':scope > :not(.pb-rest), .pb-rest > :not([data-id="freezer"])',
    );
    for (const el of parts) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      const css = getComputedStyle(el);
      // From and to where it is now, however it shows (some are hidden).
      const here = {
        translate: css.translate === "none" ? "0px 0px" : css.translate,
        scale: css.scale === "none" ? "1" : css.scale,
        opacity: css.opacity,
      };
      const gone = {
        translate: `${kx - (r.left + r.width / 2)}px ${ky - (r.top + r.height / 2)}px`,
        scale: "0.2",
        opacity: "0",
      };
      fzAnims.current.push(
        el.animate(into ? [here, gone] : [gone, here], opts),
      );
    }
    const radius = getComputedStyle(pill).borderTopLeftRadius || "0px";
    const whole = `inset(0px 0px 0px 0px round ${radius})`;
    const onKey = `inset(${k.top - p.top}px ${p.right - k.right}px ${p.bottom - k.bottom}px ${k.left - p.left}px round ${k.height / 2}px)`;
    fzAnims.current.push(
      pill.animate(
        into
          ? [{ clipPath: whole }, { clipPath: onKey }]
          : [{ clipPath: onKey }, { clipPath: whole }],
        opts,
      ),
    );
  }, []);
  // Each step of the way: going in (then hidden), coming out (then done).
  useLayoutEffect(() => {
    if (fzFilm === "suck") {
      fzMove(true, FZ_SUCK_MS);
      const id = window.setTimeout(() => {
        setFzFilm("hidden");
        const then = fzThen.current;
        fzThen.current = null;
        then?.();
      }, FZ_SUCK_MS);
      return () => window.clearTimeout(id);
    }
    if (fzFilm === "hidden") {
      // The film never said it was done: out anyway.
      const id = window.setTimeout(() => {
        setFzClosing(false);
        setFzFilm("back");
      }, FZ_FILM_WAIT_MS);
      return () => window.clearTimeout(id);
    }
    if (fzFilm === "back") {
      setFzClosing(false);
      fzMove(false, FZ_BACK_MS);
      const id = window.setTimeout(() => {
        fzAnims.current.forEach((a) => a.cancel());
        fzAnims.current = [];
        setFzFilm(null);
      }, FZ_BACK_MS);
      return () => window.clearTimeout(id);
    }
    fzAnims.current.forEach((a) => a.cancel());
    fzAnims.current = [];
  }, [fzFilm, fzMove]);
  // Opened or closed (the key, the ✕, Settings → Rewards, the shortcut):
  // the bar goes into the key while the film plays.
  const wasOpen = useRef(false);
  useLayoutEffect(() => {
    const was = wasOpen.current;
    wasOpen.current = freezerOpen;
    if (freezerOpen === was) return;
    if (!freezerOpen) setFzClosing(true);
    if (fzFilmRef.current === null || fzFilmRef.current === "back")
      setFzFilm("suck");
  }, [freezerOpen]);
  // The film is done: out of the key, into the room's base or onto the
  // screen again.
  useEffect(() => {
    const out = () => {
      if (fzFilmRef.current !== "hidden") return;
      setFzClosing(false);
      setFzFilm("back");
    };
    const stops = [
      listen("popsicle-freezer-inside", out),
      listen("popsicle-freezer-outside", out),
    ];
    return () => {
      stops.forEach((p) => p.then((s) => s()));
    };
  }, []);
  useEffect(() => {
    if (!inSettings) return;
    onBackground.current = false;
    rootRef.current?.removeAttribute("data-bg-hover");
    rootRef.current?.removeAttribute("data-carried");
  }, [inSettings]);
  const inNote = useInNoteFrame();
  const rewardsInfo = useRewardsInfo();
  // A day of use unlocked a hat or a look: the bubble says so for a while.
  const [prize, setPrize] = useState<Prize | null>(null);
  useEffect(() => {
    if (!prize) return;
    const id = window.setTimeout(() => setPrize(null), PRIZE_MS);
    return () => window.clearTimeout(id);
  }, [prize]);
  // The Freezer didn't open: no room above the bar to take it in.
  const [freezerNoRoom, setFreezerNoRoom] = useState(false);
  useEffect(() => {
    if (!freezerNoRoom) return;
    const id = window.setTimeout(
      () => setFreezerNoRoom(false),
      FREEZER_NO_ROOM_MS,
    );
    return () => window.clearTimeout(id);
  }, [freezerNoRoom]);
  useEffect(() => {
    const stop = listen("popsicle-freezer-no-room", () => {
      setFreezerNoRoom(true);
      // It didn't open after all: the bar comes back out of its key.
      if (fzFilmRef.current === "hidden") {
        setFzClosing(false);
        setFzFilm("back");
      }
    });
    return () => {
      stop.then((s) => s());
    };
  }, []);
  // The webview gets no mouse moves while another app is active; Rust sends
  // the pointer position instead. From it: which button pops out.
  const pointerButton = useRef<HTMLElement | null>(null);
  // The pointer on the bar's free background (not a key): the bar's edge
  // lights up (data-bg-hover).
  const onBackground = useRef(false);
  const markBackground = useCallback((el: Element | null) => {
    // The pill's free background, and the few points around it where the
    // bar already takes clicks (its edge): both move it.
    const bg =
      !!el &&
      !inSettingsRef.current &&
      !inFreezerRef.current &&
      (el === pillRef.current ||
        el === restRef.current ||
        el === rootRef.current);
    if (bg === onBackground.current) return;
    onBackground.current = bg;
    rootRef.current?.toggleAttribute("data-bg-hover", bg);
  }, []);
  const pointerHand = useRef(false);
  useEffect(() => {
    const clear = () => {
      pointerButton.current?.removeAttribute("data-ptr");
      pointerButton.current = null;
    };
    const stops = [
      listen<{ x: number; y: number }>(
        "popsicle-bar-pointer-at",
        ({ payload }) => {
          const el = document.elementFromPoint(payload.x, payload.y);
          const button = el?.closest<HTMLElement>(".pb-btn") ?? null;
          // The hand on anything pressable: Rust draws it (the bar is never
          // the active app, so WebKit's cursor doesn't show).
          const hand =
            !!el?.closest("button:not(:disabled)") &&
            !el.closest("[data-guide-off]");
          if (hand !== pointerHand.current) {
            pointerHand.current = hand;
            invoke("popsicle_bar_hand", { hand }).catch(() => {});
          }
          if (button !== pointerButton.current) {
            pointerButton.current?.removeAttribute("data-ptr");
            button?.setAttribute("data-ptr", "true");
            pointerButton.current = button;
          }
          markBackground(el);
        },
      ),
      listen("popsicle-bar-pointer-out", () => {
        clear();
        markBackground(null);
        if (pointerHand.current) {
          pointerHand.current = false;
          invoke("popsicle_bar_hand", { hand: false }).catch(() => {});
        }
      }),
    ];
    return () => {
      clear();
      stops.forEach((s) => s.then((stop) => stop()));
    };
  }, [markBackground]);

  // Edit mode, like the iPhone home screen: buttons jiggle, show an ×, can
  // be dragged to a new place; the missing ones wait at the end with a +.
  const [editing, setEditing] = useState(false);
  const editingRef = useRef(false);
  const [drag, setDragState] = useState<Drag | null>(null);
  // Mirrors of state for pointer handlers, which outlive a render.
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  };
  const buttonsRef = useRef(buttons);
  buttonsRef.current = buttons;
  /** Just dropped: slides from where it was let go into its new place. */
  const [settle, setSettle] = useState<{ id: BarButtonId; dx: number } | null>(
    null,
  );
  const [leaving, setLeaving] = useState<BarButtonId | null>(null);
  const [arrived, setArrived] = useState<BarButtonId | null>(null);
  const press = useRef<Press | null>(null);
  // While the bar shrinks or grows, the window keeps its left edge (the mic)
  // until this time (performance.now()).
  const anchorUntil = useRef(0);
  const sound = useRef(DEFAULT_APPEARANCE.sound);
  const [appearance, setAppearance] =
    useState<BarAppearance>(DEFAULT_APPEARANCE);
  const systemDark = useSystemDark();

  const holdAnchor = useCallback((ms = ANCHOR_MS) => {
    anchorUntil.current = Math.max(anchorUntil.current, performance.now() + ms);
  }, []);

  // Keys taken away or added in Settings → Buttons: on the bar too they
  // pop in, or puff away (kept a moment where they were).
  const motion = useKeyMotion(buttons, {
    outMs: SETTINGS_OUT_MS,
    inMs: SETTINGS_IN_MS,
    skip: localEdit,
    onMove: (ms) => holdAnchor(ANCHOR_MS + ms),
  });
  const shownButtons = motion.shown;

  // The bubble (what's being said, a prize, no room for the Freezer) sits
  // centered over the bar, slid sideways when needed to stay inside the
  // window (the mini bar keeps room for it on its right, see bar.css).
  const tipRef = useRef<HTMLDivElement>(null);
  const reportLayout = useRef<(() => void) | null>(null);

  useLayoutEffect(() => {
    const root = rootRef.current;
    const pill = pillRef.current;
    const el = tipRef.current;
    if (!(live || prize || freezerNoRoom) || !root || !pill || !el) return;
    const r = root.getBoundingClientRect();
    const p = pill.getBoundingClientRect();
    const width = el.getBoundingClientRect().width;
    const center = p.left + p.width / 2 - r.left;
    const left = Math.max(4, Math.min(center - width / 2, r.width - 4 - width));
    // The bubble lives inside the pill: its left is from the pill's edge.
    el.style.left = `${Math.round(left - (p.left - r.left))}px`;
  }, [live, mini, prize, freezerNoRoom]);

  useEffect(() => {
    const stop = watchAppearance(setAppearance);
    return () => {
      stop.then((s) => s());
    };
  }, []);

  // Re-applied when the settings change and, for the adaptive flavor, when
  // macOS switches between light and dark mode.
  useEffect(() => {
    sound.current = appearance.sound;
    applyAppearance(appearance, systemDark);
    // Only the "glass" style sits on the native glass; the others are opaque.
    invoke("popsicle_bar_set_glass", {
      enabled: appearance.style === "glass",
    }).catch(() => {});
    invoke("popsicle_bar_glass_tint", glassTint(appearance, systemDark)).catch(
      () => {},
    );
  }, [appearance, systemDark]);

  const tone = isDark(resolveColors(appearance, systemDark).barColor)
    ? "dark"
    : "light";

  // The window wraps the bar exactly. Report our size and where the pill sits
  // (the rest is shadow margin that clicks pass through) whenever it changes.
  useEffect(() => {
    const root = rootRef.current;
    const pill = pillRef.current;
    if (!root || !pill) return;
    const report = () => {
      // (Also called by hand when the clickable areas change.)
      // Shrunk into the mic for Popsicle on the screen (or popping back
      // out), the pill measures a fifth of itself: sent to Rust, that was
      // all the bar that took clicks once back, until it was hidden and
      // shown again. Measured when it's whole (the buddy effect below).
      if (root.dataset.buddy) return;
      const r = root.getBoundingClientRect();
      // Where the pill sits in the bar's own box, its transforms left out.
      // Measured on screen, a pill caught moving (hidden in its tab, still
      // 18 points to the side) told Rust it sat 18 points off; Rust kept
      // that until the bar changed size again, and put the notepad and the
      // clicks there (28 Dec, after a call).
      let x = 0;
      let y = 0;
      let el: HTMLElement | null = pill;
      while (el && el !== root) {
        x += el.offsetLeft;
        y += el.offsetTop;
        el = el.offsetParent as HTMLElement | null;
      }
      const p =
        el === root
          ? {
              left: x,
              top: y,
              width: pill.offsetWidth,
              height: pill.offsetHeight,
            }
          : (() => {
              const b = pill.getBoundingClientRect();
              return {
                left: b.left - r.left,
                top: b.top - r.top,
                width: b.width,
                height: b.height,
              };
            })();
      const layout = {
        width: Math.ceil(r.width),
        height: Math.ceil(r.height),
        insetTop: p.top,
        insetRight: Math.max(0, r.width - p.left - p.width),
        insetBottom: Math.max(0, r.height - p.top - p.height),
        insetLeft: p.left,
        tabHeight: tabRef.current?.offsetHeight ?? 0,
        anchorLeft:
          editingRef.current || performance.now() < anchorUntil.current,
        // Nothing hangs under the pill any more: the notepad key is in it.
        hitBottom: 0,
      };
      invoke("popsicle_bar_layout", { layout }).catch(() => {});
      center(layout.anchorLeft);
    };
    // The window follows a few frames late: until it does, the bar that got
    // wider (the mic pressed: pause, stop and cancel arrive) spilled out on
    // the right and then jumped left. Kept centered on the window meanwhile,
    // it grows from both sides; the window catches up around it.
    let anchored = false;
    const center = (anchorLeft = anchored) => {
      anchored = anchorLeft;
      const off =
        anchorLeft || root.dataset.collapsed === "true"
          ? 0
          : (window.innerWidth - root.offsetWidth) / 2;
      const want = Math.abs(off) >= 0.5 ? `${off}px 0` : "";
      if (root.style.translate !== want) root.style.translate = want;
    };
    const onResize = () => center();
    window.addEventListener("resize", onResize);
    const observer = new ResizeObserver(report);
    observer.observe(root);
    observer.observe(pill);
    reportLayout.current = report;
    // A shift left behind is put right within a second: after a call the
    // bar was once drawn 180 points to the right of its window, cut off by
    // it, until it changed size again.
    const check = window.setInterval(() => {
      const was = parseFloat(root.style.translate) || 0;
      center();
      const now = parseFloat(root.style.translate) || 0;
      if (Math.abs(now - was) > 20) {
        invoke("popsicle_log_error", {
          message: `bar re-centered from ${was} to ${now} (window ${window.innerWidth}, bar ${root.offsetWidth})`,
        }).catch(() => {});
      }
    }, 1000);
    return () => {
      observer.disconnect();
      window.removeEventListener("resize", onResize);
      window.clearInterval(check);
    };
  }, []);
  // At rest the width of the other buttons is set here: 0 in mini mode,
  // natural otherwise. During an animation toggleMini drives it.
  useLayoutEffect(() => {
    const rest = restRef.current;
    if (rest && !miniAnim) rest.style.width = mini ? "0px" : "";
  }, [mini, miniAnim]);

  const startEditing = useCallback(() => {
    if (editingRef.current) return;
    editingRef.current = true;
    setEditing(true);
    invoke("popsicle_bar_haptic").catch(() => {});
  }, []);

  const stopEditing = useCallback(() => {
    if (!editingRef.current) return;
    holdAnchor();
    editingRef.current = false;
    window.clearTimeout(press.current?.timer);
    press.current = null;
    dragRef.current = null;
    setEditing(false);
    setDragState(null);
  }, [holdAnchor]);

  // Edit mode ends on its own: when a dictation starts, or when the pointer
  // has been away from the bar for a while.
  useEffect(() => {
    if (phase === "recording" || collapsed) stopEditing();
  }, [phase, collapsed, stopEditing]);

  const idleTimer = useRef<number | undefined>(undefined);
  useEffect(() => {
    if (!editing) return;
    const stop = listen("popsicle-bar-pointer-out", () => {
      // A drag that leaves the bar is dropped where it is.
      finishPress();
      window.clearTimeout(idleTimer.current);
      idleTimer.current = window.setTimeout(stopEditing, EDIT_IDLE_MS);
    });
    return () => {
      window.clearTimeout(idleTimer.current);
      stop.then((s) => s());
    };
    // finishPress works on refs, so the first render's copy is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [editing, stopEditing]);

  // The left key: the bar goes away and Popsicle takes its place on the
  // screen's bottom edge (popsicle/buddy.rs, src/popsicle/buddy/). The bar
  // shrinks into its mic first; it pops back out when Popsicle hands over.
  const [buddy, setBuddy] = useState<"out" | "back" | null>(null);
  const toBuddy = () => {
    stopEditing();
    playPress("shrink");
    setBuddy("out");
    window.setTimeout(() => {
      invoke("popsicle_buddy_show").catch(() => setBuddy(null));
    }, BUDDY_OUT_MS);
  };
  useEffect(() => {
    let done: number | undefined;
    const stop = listen("popsicle-bar-back", () => {
      setBuddy("back");
      window.clearTimeout(done);
      done = window.setTimeout(() => setBuddy(null), BUDDY_BACK_MS);
    });
    return () => {
      window.clearTimeout(done);
      stop.then((s) => s());
    };
  }, []);
  // Whole again: what it measures now is what takes clicks (report skips
  // the shrunk pill).
  useEffect(() => {
    if (buddy === null) reportLayout.current?.();
  }, [buddy]);
  // Back out of the tab, under the notepad or out of a call, the bar may
  // keep its size: measured again anyway, once it has settled.
  useEffect(() => {
    const id = window.setTimeout(() => reportLayout.current?.(), 400);
    return () => window.clearTimeout(id);
  }, [collapsed, inNote, call.kind]);

  // Mini mode: the mic hops up, the other buttons slide under it and get
  // eaten (or spat back out). Each button gets the distance to the mic, and
  // the row's width animates so the bar (and its glass) shrinks with them.
  const toggleMini = () => {
    stopEditing();
    const rest = restRef.current;
    const mic = pillRef.current?.querySelector(".pb-mic");
    if (miniAnim || !rest || !mic) return;
    playPress(mini ? "grow" : "shrink");
    const shrinking = !mini;
    const m = mic.getBoundingClientRect();
    // Shrinking, the row's left margin closes too and carries the buttons
    // with it; aim that much further right so they end under the mic.
    const shift = shrinking
      ? parseFloat(getComputedStyle(rest).marginLeft) || 0
      : 0;
    const micX = m.left + m.width / 2 + shift;
    for (const child of Array.from(rest.children) as HTMLElement[]) {
      const b = child.getBoundingClientRect();
      child.style.setProperty(
        "--pb-eat-dx",
        `${Math.round(micX - (b.left + b.width / 2))}px`,
      );
    }
    const duration = shrinking ? EAT_MS : SPIT_MS;
    holdAnchor(duration + 100);
    rest.style.width = "";
    const natural = rest.getBoundingClientRect().width;
    rest.style.width = shrinking ? `${natural}px` : "0px";
    void rest.offsetWidth; // start the transition from here
    setMiniAnim(shrinking ? "eat" : "spit");
    setMini(shrinking);
    requestAnimationFrame(() => {
      rest.style.width = shrinking ? "0px" : `${natural}px`;
    });
    window.setTimeout(() => setMiniAnim(null), duration);
  };

  // The bar follows the pointer until it's let go (Rust says when:
  // popsicle-bar-dropped); its edge lights up meanwhile. From a key held
  // still (fromKey) it pops up a little and gives a tick, so you feel it's
  // been picked up and won't be pressed.
  const liftBar = useCallback((fromKey = true) => {
    if (inSettingsRef.current || inFreezerRef.current) return;
    lift.on = true;
    rootRef.current?.setAttribute("data-carried", fromKey ? "key" : "bg");
    if (fromKey) invoke("popsicle_bar_haptic").catch(() => {});
    invoke("popsicle_bar_start_drag").catch(() => {});
  }, []);
  useEffect(() => {
    const stop = listen("popsicle-bar-dropped", () => {
      if (lift.on) lift.droppedAt = performance.now();
      lift.on = false;
      rootRef.current?.removeAttribute("data-carried");
    });
    // A new press means the last lift is long over (in case Rust missed it).
    const fresh = () => {
      if (!lift.on) return;
      lift.on = false;
      rootRef.current?.removeAttribute("data-carried");
    };
    window.addEventListener("pointerdown", fresh, true);
    return () => {
      stop.then((s) => s());
      window.removeEventListener("pointerdown", fresh, true);
    };
  }, []);

  // Dragging the bar's background (not a button), or its edge just outside
  // the pill, moves it anywhere on screen.
  const startDrag = (event: PointerEvent<HTMLDivElement>) => {
    const onBackground =
      event.target === pillRef.current ||
      event.target === restRef.current ||
      event.target === rootRef.current;
    if (event.button === 0 && onBackground) liftBar(false);
  };

  const click = useCallback(
    (variant: Parameters<typeof playPress>[0], action: () => void) => {
      playPress(variant);
      action();
    },
    [],
  );

  const toggleRecording = () => {
    stopEditing();
    click(phase === "recording" ? "stop" : "start", () => {
      invoke("popsicle_toggle_recording").catch(() => {});
    });
  };

  // ‖ while recording: pause, then resume into the same recording.
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const stop = listen<boolean>("popsicle-recording-paused", ({ payload }) =>
      setPaused(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  useEffect(() => {
    if (phase !== "recording") setPaused(false);
  }, [phase]);
  // No voice while paused: the mascot's mouth closes.
  useEffect(() => {
    if (paused) document.documentElement.style.setProperty("--pb-voice", "0");
  }, [paused]);
  // ✕ while recording: throw the dictation away (Handy's cancel, like esc).
  const cancelRecording = () => {
    click("default", () => {
      invoke("cancel_operation").catch(() => {});
    });
  };
  const togglePause = () => {
    click("toggle", () => {
      invoke("popsicle_recording_toggle_pause").catch(() => {});
    });
  };
  // The pause and stop keys appear next to the mic and widen the bar: it
  // grows from both sides, staying centered where it is (18 nov, Paolo; it
  // used to keep the mic in place and grow to the right).

  const run = (id: BarButtonId) => {
    // In edit mode a tap does nothing, as on the iPhone.
    if (editingRef.current) return;
    if (id === "call") {
      click(call.kind === "recording" ? "stop" : "start", () => {
        invoke("popsicle_call_toggle").catch(() => {});
      });
      return;
    }
    if (id === "freezer") {
      // No click: the film has its own sound (freezer/film.ts, sweep).
      if (freezerOpen) {
        invoke("popsicle_freezer_set_open", { open: false }).catch(() => {});
      } else {
        void enterFreezer();
      }
      return;
    }
    if (isNoteButton(id)) {
      // One mode at a time; pressing the one that's on turns it off.
      click("toggle", () => setNoteMode(noteMode === id ? "plain" : id));
      // Pulisci on: its tone comes down from the top for a moment.
      if (id === "clean" && noteMode !== "clean") {
        invoke("popsicle_tone_banner").catch(() => {});
      }
      return;
    }
    click("default", () => {
      if (id === "folder") {
        invoke("open_recordings_folder").catch(() => {});
      } else if (id === "history") {
        invoke("popsicle_open_section", { section: "archive/history" }).catch(
          () => {},
        );
      } else {
        // The gear opens Settings, and closes them when they're open.
        toggleSettings();
      }
    });
  };

  /**
   * Settings out of the gear: the gear turns in its place while the bar
   * widens into Settings (closing, the other way). Rust gets where the gear
   * is. With the gear not on the bar, they just toggle.
   */
  const toggleSettings = () => {
    const root = rootRef.current;
    const key = root?.querySelector<HTMLElement>(
      '.pb-slot[data-id="settings"]',
    );
    if (!root || !key) {
      invoke("popsicle_toggle_settings").catch(() => {});
      return;
    }
    const k = key.getBoundingClientRect();
    setGearRise(true);
    invoke("popsicle_toggle_settings", {
      originX: k.left + k.width / 2,
      originY: k.top + k.height / 2,
    }).catch(() => {});
    window.setTimeout(() => setGearRise(false), GEAR_TURN_MS);
  };

  /**
   * Into the Freezer from its key: the whole bar goes into the key, then
   * Rust opens the Freezer, whose film starts from the key (film.ts).
   */
  const enterFreezer = async () => {
    const root = rootRef.current;
    const key = root?.querySelector<HTMLElement>('.pb-slot[data-id="freezer"]');
    if (fzFilmRef.current !== null) return;
    if (!root || !key) {
      invoke("popsicle_freezer_set_open", { open: true }).catch(() => {});
      return;
    }
    // The room opens above the bar and takes it in: with no room there (a
    // bar near the top of the screen) it doesn't open, and says why.
    const fits = await invoke<boolean>("popsicle_freezer_fits").catch(
      () => true,
    );
    if (!fits) {
      setFreezerNoRoom(true);
      return;
    }
    setFreezerNoRoom(false);
    const k = key.getBoundingClientRect();
    fzThen.current = () => {
      invoke("popsicle_freezer_set_open", {
        open: true,
        originX: k.left + k.width / 2,
        originY: k.top + k.height / 2,
      }).catch(() => {});
    };
    setFzFilm("suck");
  };

  // ---- long press, drag to reorder ----

  /** Where each button sits on the bar, to know where a drag lands. */
  const measurePitch = () => {
    const slots = restRef.current?.querySelectorAll<HTMLElement>(
      ".pb-slot:not(.pb-ghost)",
    );
    if (!slots || slots.length < 2) return 1;
    const a = slots[0].getBoundingClientRect();
    const b = slots[1].getBoundingClientRect();
    return Math.max(1, b.left - a.left);
  };

  const onSlotPointerDown = (
    id: BarButtonId,
    event: PointerEvent<HTMLDivElement>,
  ) => {
    if (event.button !== 0 || leaving) return;
    const p: Press = {
      id,
      pointerId: event.pointerId,
      el: event.currentTarget,
      startX: event.clientX,
      startY: event.clientY,
      picked: editingRef.current,
      dragging: false,
    };
    // Held still, a key picks the bar up (not while Settings hold it).
    if (!editingRef.current && !inSettingsRef.current) {
      p.timer = window.setTimeout(() => {
        press.current = null;
        liftBar();
      }, LONG_PRESS_MS);
    }
    press.current = p;
  };

  const onSlotPointerMove = (event: PointerEvent<HTMLDivElement>) => {
    const p = press.current;
    if (!p || p.pointerId !== event.pointerId) return;
    const dx = event.clientX - p.startX;
    const dy = event.clientY - p.startY;
    if (!p.picked) {
      if (Math.hypot(dx, dy) > LONG_PRESS_SLOP) {
        window.clearTimeout(p.timer);
        press.current = null;
      }
      return;
    }
    if (!p.dragging) {
      if (Math.abs(dx) < DRAG_SLOP) return;
      p.dragging = true;
      try {
        p.el.setPointerCapture(p.pointerId);
      } catch {
        // already captured
      }
    }
    const d = dragRef.current;
    const list = buttonsRef.current;
    const from = d?.from ?? list.indexOf(p.id);
    const pitch = d?.pitch ?? measurePitch();
    const to = Math.min(
      list.length - 1,
      Math.max(0, from + Math.round(dx / pitch)),
    );
    setDrag({ id: p.id, dx, from, to, pitch });
  };

  /** Drops a dragged button in its new place (or just ends the press). */
  const finishPress = () => {
    const p = press.current;
    press.current = null;
    if (p) window.clearTimeout(p.timer);
    const d = dragRef.current;
    if (!d) return;
    if (d.to !== d.from) {
      setButtons(move(buttonsRef.current, d.from, d.to));
      setSettle({ id: d.id, dx: d.dx - (d.to - d.from) * d.pitch });
    } else if (d.dx) {
      setSettle({ id: d.id, dx: d.dx });
    }
    setDrag(null);
  };

  // A dropped button starts where it was let go, then glides home.
  useLayoutEffect(() => {
    if (!settle) return;
    const frame = requestAnimationFrame(() =>
      requestAnimationFrame(() => setSettle(null)),
    );
    return () => cancelAnimationFrame(frame);
  }, [settle]);

  const remove = (id: BarButtonId) => {
    if (leaving) return;
    playPress("default");
    holdAnchor();
    setLeaving(id);
    if (isNoteButton(id) && noteMode === id) setNoteMode("plain");
    window.setTimeout(() => {
      holdAnchor();
      setButtons(buttonsRef.current.filter((b) => b !== id));
      setLeaving(null);
    }, REMOVE_MS);
  };

  const add = (id: BarButtonId) => {
    playPress("default");
    holdAnchor();
    setButtons([...buttonsRef.current, id]);
    setArrived(id);
    window.setTimeout(() => setArrived(null), 420);
  };

  const missing = ALL_BUTTONS.filter((id) => !buttons.includes(id));

  /** How far a button is pushed aside to make room for the dragged one. */
  const shiftOf = (id: BarButtonId, index: number): number => {
    if (settle?.id === id) return settle.dx;
    if (!drag) return 0;
    if (drag.id === id) return drag.dx;
    if (drag.from < drag.to && index > drag.from && index <= drag.to)
      return -drag.pitch;
    if (drag.to < drag.from && index >= drag.to && index < drag.from)
      return drag.pitch;
    return 0;
  };

  const cartoon = appearance.style === "cartoon";
  // The app's opening (popsicle/intro.rs) plays first: the bar opens after.
  // Held until Rust says whether one is playing.
  const [introHeld, setIntroHeld] = useState(true);
  // Out of the fridge's puddle, the bar is already there: its own opening
  // (the mic hopping onto the keys) would only repeat it. Once.
  const afterFilm = useRef(false);
  useEffect(() => {
    invoke<boolean>("popsicle_intro_running")
      .then((running) => {
        if (!running) setIntroHeld(false);
      })
      .catch(() => setIntroHeld(false));
    const stops = [
      listen("popsicle-intro-start", () => setIntroHeld(true)),
      listen<boolean>("popsicle-intro-done", (e) => {
        afterFilm.current = e.payload === true;
        setIntroHeld(false);
      }),
    ];
    return () => {
      stops.forEach((s) => s.then((stop) => stop()));
    };
  }, []);
  // The mascot's life (mascot.tsx): it builds the bar when it opens (the
  // first time, as a wordless tour), reacts, has moods, follows the pointer.
  const tourView = useBarIntro({
    rootRef,
    restRef,
    // Held while the app's opening plays (popsicle/intro.rs): the bar's own
    // opening comes right after it, out of the puddle.
    open: !collapsed && !introHeld,
    skipOnce: () => {
      const skip = afterFilm.current;
      afterFilm.current = false;
      return skip;
    },
    ready: !mini && phase === "idle",
    editing,
    enabled: appearance.moods,
    soundOn: () => sound.current,
    holdAnchor,
    exitEdit: stopEditing,
  });
  // Gestures learned with the rewards (docs/PREMI.md): a dance after long
  // dictations, a somersault now and then, a whistle when left alone, a
  // wave when you come back.
  const [{ days: usedDays }] = useMascotExtras();
  const gestures = new Set<Gesture>();
  if (rewardsInfo.won.has("words_5k")) gestures.add("dance");
  if (rewardsInfo.won.has("saved_1h")) gestures.add("flip");
  if (usedDays >= 30) gestures.add("whistle");
  if (usedDays >= 60) gestures.add("wave");
  const mood = useMascotMood({
    phase,
    paused,
    enabled: appearance.moods,
    rootRef,
    gestures,
  });
  // The mic by touch: tap, hold to talk, drag off the bar to cancel.
  const consumeMicClick = useMicGesture({
    rootRef,
    phase,
    sound: () => sound.current,
  });
  // Rewards: hats unlocked by days of use, and the season's touches.
  const [extras] = useMascotExtras();
  const now = season();
  const seasonal = extras.seasonal && appearance.moods;
  // The anniversary of the first day of use: a cake on the head, confetti.
  const years = anniversary(rewardsInfo.firstLaunch);
  const seasonHat = years > 0 ? "cake" : now.hat;
  const effect = years > 0 ? "confetti" : now.effect;
  const hat = seasonal && seasonHat ? seasonHat : extras.hat;
  // The hat fits the head drawn on the mic, measured (extras.tsx, fitHat):
  // again when the look, the hat or the bar's size changes.
  useLayoutEffect(() => {
    const face = () =>
      rootRef.current?.querySelector<HTMLElement>(".pb-mic .pb-face") ?? null;
    fitHat(face());
    const later = window.setTimeout(() => fitHat(face()), 450);
    return () => window.clearTimeout(later);
  }, [
    hat,
    appearance.style,
    appearance.micFace,
    appearance.scale,
    mini,
    phase,
  ]);
  // A surprise now and then (one a day at most), not while dictating.
  const surprise = useSurprise(appearance.moods);
  // Each season seen goes into the Freezer's album (freezer/album.tsx).
  const seasonKey =
    years > 0
      ? "anniversary"
      : (
          {
            party: "newyear",
            santa: "christmas",
            witch: "halloween",
            mask: "carnival",
            flowers: "spring",
            shades: "summer",
          } as Record<string, string>
        )[now.hat ?? ""];
  useEffect(() => {
    if (!seasonal || !seasonKey) return;
    prefs()
      .then(async (store) => {
        const seen = (await store.get<string[]>(SEASONS_SEEN_KEY)) ?? [];
        if (!seen.includes(seasonKey))
          await store.set(SEASONS_SEEN_KEY, [...seen, seasonKey]);
      })
      .catch(() => {});
  }, [seasonal, seasonKey]);
  // Happy anniversary, said once that day.
  useEffect(() => {
    if (years <= 0 || !appearance.moods) return;
    const day = new Date().toDateString();
    prefs()
      .then(async (store) => {
        if ((await store.get(ANNIVERSARY_KEY)) === day) return;
        await store.set(ANNIVERSARY_KEY, day);
        setPrize({ kind: "anniversary", years });
        window.dispatchEvent(new Event(CHEER_EVENT));
      })
      .catch(() => {});
  }, [years, appearance.moods]);
  // A new day of use (counted in Rust) that unlocks a hat: on it goes.
  useHatUnlocks(extras.days, appearance.moods, setPrize);
  // A trophy (popsicle/rewards.rs, one party a day): the bubble says which,
  // the mascot cheers.
  useEffect(() => {
    const stop = listen<{ id: string; count: number }>(
      "popsicle-reward",
      ({ payload }) => {
        setPrize({ kind: "trophy", id: payload.id, count: payload.count });
        playPress("grow");
        window.dispatchEvent(new Event(CHEER_EVENT));
      },
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);

  return (
    <div
      ref={rootRef}
      className="pb-root"
      onPointerDown={(e) => {
        if (e.target === e.currentTarget) startDrag(e);
      }}
      // The guide's steps: a key it isn't about does nothing, and says so.
      onPointerDownCapture={(e) => {
        if (e.button === 0) guideLock.hold(e);
      }}
      onClickCapture={(e) => {
        if (guidePart(e.target as Element)) guideLock.hold(e);
      }}
      // Right-click: edit mode (move, add and remove keys).
      onContextMenu={(e) => {
        e.preventDefault();
        if (collapsed || phase !== "idle" || guideLock.locked) return;
        if (editingRef.current) stopEditing();
        else startEditing();
      }}
      data-collapsed={collapsed}
      data-side={side}
      data-glass={glass && appearance.style === "glass"}
      data-style={appearance.style}
      data-depth={appearance.depth}
      data-face={appearance.micFace}
      data-adaptive={appearance.adaptive}
      data-tone={tone}
      data-near={near}
      data-phase={phase}
      data-paused={paused}
      data-call-rec={call.kind === "recording"}
      data-mini={mini}
      data-freezer={
        (fzFilm === null
          ? freezerState
          : fzClosing || (fzFilm === "back" && freezerOpen)
            ? "gone"
            : null) ?? undefined
      }
      data-fz-film={fzFilm ?? undefined}
      data-gear-rise={gearRise}
      data-in-freezer={inFreezer || fzClosing}
      data-in-settings={inSettings}
      data-note-attached={inNote}
      data-mini-anim={miniAnim ?? undefined}
      data-buddy={buddy ?? undefined}
      data-editing={editing}
      data-settling={settle !== null}
      data-note={noteMode}
      data-notepad={noteOpen}
      data-bar-hover={barHover}
      data-mood={mood ?? undefined}
      data-surprise={phase === "idle" ? (surprise ?? undefined) : undefined}
      onPointerEnter={() => {
        window.clearTimeout(idleTimer.current);
        showTab();
      }}
      onPointerMove={(e) => {
        showTab();
        if (e.target === e.currentTarget) markBackground(e.target as Element);
      }}
    >
      <div
        ref={pillRef}
        className="pb-pill"
        aria-hidden={collapsed}
        onPointerDown={startDrag}
        onPointerMove={(e) => markBackground(e.target as Element)}
        // With ⌥ held, a press anywhere on the bar moves it, keys too.
        onPointerDownCapture={(e) => {
          if (e.altKey && e.button === 0) {
            e.stopPropagation();
            e.preventDefault();
            liftBar(false);
          }
        }}
        onPointerLeave={() => markBackground(null)}
      >
        {/* While recording the bar's edge breathes with the voice. */}
        <span className="pb-voice-ring" aria-hidden="true" />
        {seasonal && now.snow && (
          <span className="pb-snowcap" aria-hidden="true" />
        )}
        <button
          type="button"
          className="pb-minibtn"
          aria-label={mini ? t("popsicle.bar.full") : t("popsicle.bar.mini")}
          data-guide-off={guideLock.off("out") || undefined}
          onClick={mini ? toggleMini : toBuddy}
          onPointerDown={(e) => e.stopPropagation()}
        >
          <BarIcon
            name={mini ? "full" : "mini"}
            fallback={<ChevronIcon direction={mini ? "right" : "left"} />}
            className="pb-arrow-icon"
          />
        </button>
        <span className="pb-grille" aria-hidden="true">
          {Array.from({ length: 12 }, (_, i) => (
            <i key={i} />
          ))}
        </span>
        <BarButton
          label={
            phase === "recording"
              ? t("popsicle.bar.micStop")
              : t("popsicle.bar.mic")
          }
          className="pb-mic"
          onPress={() => {
            // The pointer already acted (micgesture.ts); the keyboard
            // still toggles.
            if (!consumeMicClick()) toggleRecording();
          }}
        >
          <MascotCape kind={hat} />
          {cartoon ? (
            <BarIcon name="mic" fallback={<Mascot />} className="pb-mascot" />
          ) : appearance.micFace ? (
            <BarIcon name="mic-face" fallback={<MicFace />} />
          ) : (
            <BarIcon name="mic" fallback={<LineIcon name="mic" />} />
          )}
          {hat && <MascotHat kind={hat} />}
          {surprise === "flower" && phase === "idle" && (
            <SurpriseView kind="flower" />
          )}
          <MoodMark mood={mood} />
          {/* Dragged far enough off the bar: letting go cancels. */}
          <span className="pb-cancel-mark" aria-hidden="true">
            {CROSS}
          </span>
          <RecordingClock phase={phase} paused={paused} />
        </BarButton>
        {/* While recording: pause / resume and stop, next to the mic. */}
        <div className="pb-recctl" aria-hidden={phase !== "recording"}>
          <BarButton
            label={paused ? t("popsicle.bar.resume") : t("popsicle.bar.pause")}
            className="pb-recbtn pb-pausebtn"
            on={paused}
            onPress={togglePause}
          >
            <LineIcon name={paused ? "resume" : "pause"} />
          </BarButton>
          <BarButton
            label={t("popsicle.bar.stop")}
            className="pb-recbtn pb-stopbtn"
            onPress={toggleRecording}
          >
            <LineIcon name="stop" />
          </BarButton>
          <BarButton
            label={t("popsicle.bar.cancel")}
            className="pb-recbtn pb-cancelbtn"
            onPress={cancelRecording}
          >
            <LineIcon name="cancel" />
          </BarButton>
        </div>
        <div className="pb-rest" ref={restRef} aria-hidden={mini}>
          {shownButtons.map((id, index) => {
            const info = BUTTONS[id];
            const going = motion.going.has(id);
            const coming = motion.arriving.has(id);
            const label = t(info.label);
            const name = t(`popsicle.buttons.items.${id}.name`);
            const shift = shiftOf(id, index);
            return (
              <div
                key={id}
                className="pb-slot"
                data-id={id}
                // The keys that open something come after the text
                // keys, set apart (bar.css).
                data-opens-group={opensGroup(shownButtons, index) || undefined}
                data-lifted={drag?.id === id}
                data-guide-off={guideLock.off(id) || undefined}
                data-leaving={leaving === id || going}
                data-arrived={arrived === id || coming}
                data-from-settings={going || coming}
                aria-hidden={going || undefined}
                style={{
                  translate: shift ? `${shift}px 0` : undefined,
                  // Each button jiggles a little out of step.
                  animationDelay: editing
                    ? `${(index % 3) * -90}ms`
                    : undefined,
                }}
                onPointerDown={(e) => onSlotPointerDown(id, e)}
                onPointerMove={onSlotPointerMove}
                onPointerUp={finishPress}
                onPointerCancel={finishPress}
              >
                <BarButton
                  label={label}
                  on={
                    id === "call"
                      ? call.kind === "recording"
                      : id === "freezer"
                        ? freezerOpen
                        : isNoteButton(id) && noteMode === id
                  }
                  editing={editing}
                  name={name}
                  onPress={() => run(id)}
                >
                  <BarIcon
                    name={info.asset}
                    fallback={cartoon ? info.filled : info.icon}
                  />
                </BarButton>
                {/* Added or taken away in Settings: a ring and sparks as
                    it pops in, a puff as it goes. */}
                {(going || coming) && (
                  <span
                    className="pb-keyburst"
                    data-kind={going ? "out" : "in"}
                    aria-hidden="true"
                  >
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                    <i />
                  </span>
                )}
                {editing && (
                  <button
                    type="button"
                    className="pb-badge pb-badge-remove"
                    aria-label={t("popsicle.bar.remove", { name })}
                    title={t("popsicle.bar.remove", { name })}
                    onPointerDown={(e) => e.stopPropagation()}
                    onClick={() => remove(id)}
                  >
                    <BadgeIcon kind="remove" />
                  </button>
                )}
              </div>
            );
          })}
          {/* The notepad: the one key with its name written on it, after
              the others and before the arrow that hides the bar. */}
          <button
            ref={noteTabRef}
            type="button"
            className="pb-notetab"
            data-on={noteOpen}
            data-guide-off={guideLock.off("note") || undefined}
            aria-pressed={noteOpen}
            aria-label={
              noteOpen ? t("popsicle.bar.noteClose") : t("popsicle.bar.note")
            }
            onPointerDown={(e) => e.stopPropagation()}
            onClick={() => {
              stopEditing();
              setNoteOpen(!noteOpen);
            }}
          >
            <span className="pb-notetab-face">
              <svg
                className="pb-icon pb-line"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d="M7 3h7l4 4v13a1 1 0 0 1-1 1H7a1 1 0 0 1-1-1V4a1 1 0 0 1 1-1z M14 3v4h4 M9 12h6 M9 16h4" />
              </svg>
              <span className="pb-notetab-label">
                {t("popsicle.bar.noteShort")}
              </span>
            </span>
          </button>
          {/* Edit mode: the buttons that aren't on the bar, ready to add. */}
          {editing &&
            missing.map((id) => {
              const info = BUTTONS[id];
              const label = t("popsicle.bar.add", {
                name: t(`popsicle.buttons.items.${id}.name`),
              });
              return (
                <button
                  key={`ghost-${id}`}
                  type="button"
                  className="pb-slot pb-ghost"
                  aria-label={label}
                  title={label}
                  onClick={() => add(id)}
                >
                  <span className="pb-face">
                    <BarIcon
                      name={info.asset}
                      fallback={cartoon ? info.filled : info.icon}
                    />
                  </span>
                  <span className="pb-badge pb-badge-add" aria-hidden="true">
                    <BadgeIcon kind="add" />
                  </span>
                </button>
              );
            })}
          {editing && (
            <button
              type="button"
              className="pb-done"
              aria-label={t("popsicle.bar.done")}
              title={t("popsicle.bar.done")}
              onClick={() => {
                playPress("toggle");
                stopEditing();
              }}
            >
              <BadgeIcon kind="done" />
            </button>
          )}
        </div>
        <span className="pb-brand" aria-hidden="true">
          {t("popsicle.bar.brand")}
        </span>
        <button
          type="button"
          className="pb-handle"
          aria-label={t("popsicle.bar.collapse")}
          data-guide-off={guideLock.off("hide") || undefined}
          onPointerDown={(e) => e.stopPropagation()}
          onClick={() => {
            playPress("shrink");
            invoke("popsicle_bar_set_collapsed", { collapsed: true }).catch(
              () => {},
            );
          }}
        >
          <BarIcon
            name="collapse"
            fallback={<ChevronIcon direction="right" />}
            className="pb-arrow-icon"
          />
        </button>
        <div
          ref={tipRef}
          className="pb-tip"
          role="status"
          data-show={live !== null || !!prize || freezerNoRoom}
          data-live={live !== null}
        >
          {live ? (
            <LiveText live={live} max={mini ? 40 : 90} />
          ) : freezerNoRoom ? (
            <span className="pb-tip-text">
              {t(
                mini
                  ? "popsicle.tips.short.freezerNoRoom"
                  : "popsicle.tips.freezerNoRoom",
              )}
            </span>
          ) : prize ? (
            <span className="pb-tip-text">
              {prize.kind === "trophy"
                ? prize.id === "year"
                  ? t("popsicle.tips.yearReady")
                  : prize.id === "diary"
                    ? t(
                        mini
                          ? "popsicle.tips.short.diaryReady"
                          : "popsicle.tips.diaryReady",
                      )
                    : prize.id === "welcome"
                      ? t("popsicle.tips.rewardsWelcome", {
                          count: prize.count,
                        })
                      : mini
                        ? t("popsicle.tips.short.trophy")
                        : prize.count > 1
                          ? t("popsicle.tips.trophyMore", {
                              name: t(
                                `popsicle.rewards.trophies.${prize.id}.name`,
                              ),
                              count: prize.count - 1,
                            })
                          : t("popsicle.tips.trophy", {
                              name: t(
                                `popsicle.rewards.trophies.${prize.id}.name`,
                              ),
                            })
                : prize.kind === "anniversary"
                  ? t("popsicle.tips.anniversary", { count: prize.years })
                  : prize.kind === "look"
                    ? t(
                        mini
                          ? "popsicle.tips.short.lookUnlocked"
                          : "popsicle.tips.lookUnlocked",
                        {
                          name: t(`popsicle.appearance.looks.${prize.id}`),
                        },
                      )
                    : t("popsicle.tips.hatUnlocked", {
                        name: t(`popsicle.settings.extras.hat.${prize.id}`),
                      })}
            </span>
          ) : null}
        </div>
      </div>

      <div className="pb-tabstrip">
        <button
          ref={tabRef}
          type="button"
          className="pb-tab"
          aria-hidden={!collapsed}
          tabIndex={collapsed ? 0 : -1}
          aria-label={t("popsicle.bar.expand")}
          title={t("popsicle.bar.expand")}
          onClick={() => {
            playPress("grow");
            invoke("popsicle_bar_set_collapsed", {
              collapsed: false,
            }).catch(() => {});
          }}
        >
          {/* At rest a grip, under the pointer the arrow, recording (a
              dictation or a call) a red dot. */}
          <span className="pb-tab-grip" aria-hidden="true">
            <i />
            <i />
            <i />
          </span>
          <BarIcon
            name="expand"
            fallback={
              <ChevronIcon direction={side === "right" ? "left" : "right"} />
            }
            className="pb-chevron"
          />
          <span className="pb-tab-rec" aria-hidden="true" />
        </button>
      </div>
      <TourMarks view={tourView} />
      {seasonal && now.snow && <Snowfall />}
      {seasonal && effect && <SeasonEffectView kind={effect} />}
      {(surprise === "butterfly" || surprise === "rainbow") &&
        phase === "idle" && <SurpriseView kind={surprise} />}
    </div>
  );
}
