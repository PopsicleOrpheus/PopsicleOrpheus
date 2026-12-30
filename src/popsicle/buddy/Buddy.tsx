import { useEffect, useLayoutEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { getCurrentWebview } from "@tauri-apps/api/webview";
import * as THREE from "three";
import {
  commands,
  events,
  type BuddyView,
  type NoteMode,
  type NoteStyle,
  type RecordingStateEvent,
} from "@/bindings";
import { playPress } from "@/popsicle/bar/sound";
import { useBuddyHelps } from "./useBuddyHelps";
import { LineIcon, type LineIconName } from "@/popsicle/bar/line-icons";
import { look3d } from "@/popsicle/brand/popsicle3dLooks";
import { useBrand } from "@/popsicle/brand/useBrand";
import { useBuddyWear } from "@/popsicle/brand/useBuddyWear";
import { BUDDY_SCALE, useBuddySize } from "@/popsicle/brand/useBuddySize";
import { PopsicleFx, type SeasonFx } from "@/popsicle/brand/popsicle3dFx";
import { cleanWear, withSeason, type WearId } from "@/popsicle/brand/wear";
import { brandOf } from "@/popsicle/brand/themes";
import { anniversary, season, useMascotExtras } from "@/popsicle/bar/extras";
import {
  Popsicle,
  TALL,
  lightScene,
  makeRenderer,
  type Pose,
} from "@/popsicle/brand/popsicle3d";
import { prefs } from "@/popsicle/prefs";

/**
 * Popsicle on the screen (popsicle/buddy.rs), in 3D: the logo's popsicle
 * (brand/popsicle3d.ts). Rust carries its panel around (held, falling) and
 * tells how it is; this page draws it: dangling and swinging under the
 * pointer, its arms up as it falls, a squash as it lands, leaning out from
 * behind a side of the screen. Pressed and moved, it's picked up (Rust
 * follows the pointer from there); touched, it dictates like the mic, with
 * its face: listening, thinking, glad. On it, its balloon brings the bar back.
 * It hardly moves by itself: breathing, blinking, its eyes on the pointer.
 *
 * Touched, the bar's keys open in a fan around it (dictate, the modes, back
 * to the bar); while dictating, a touch stops. Fed (a file or some text
 * dragged onto it from another app, mouth open as it comes): a file is
 * transcribed into History; text gets cleaned, summarized, translated or
 * made into bullets, and goes back in place of what was dragged.
 *
 * It wears the app's look (the Freezer's paintings) and what was chosen
 * for it in the Freezer's wardrobe. The first times, three hints, one at a
 * time until each is done: touch me, carry me, feed me. Then it only speaks
 * when it has something to say.
 */

/** Its head in the panel, and its height at the medium size (points).
 * Match buddy.rs; Settings → Mascot makes it smaller or bigger. */
const BOX = 300;
const HEAD_X = 150;
const HEAD_Y = 120;
const TALL_MEDIUM = 110;
/** Clicks are its own a little around it. */
const HOT_PAD = 8;

type Act = { label: string; run: () => void };
type Say = { text: string; bar?: boolean; acts?: Act[] } | null;

/** The fan's keys, left to right. */
type KeyId =
  | "mic"
  | "bullets"
  | "map"
  | "clean"
  | "translate"
  | "summary"
  | "bar";
const KEYS: { id: KeyId; icon: LineIconName | null }[] = [
  { id: "mic", icon: "mic" },
  { id: "bullets", icon: "bullets" },
  { id: "map", icon: "map" },
  { id: "clean", icon: "clean" },
  { id: "translate", icon: "translate" },
  { id: "summary", icon: "summary" },
  { id: "bar", icon: null },
];
const KEY = 36;
/** The bar, drawn small: the key that brings it back. */
const BAR_PATH =
  "M3 12a4 4 0 0 1 4-4h10a4 4 0 0 1 0 8H7a4 4 0 0 1-4-4z M7.5 12h.01 M12 12h.01 M16.5 12h.01";

/** Its first hints, in order; how far along, in popsicle.json. */
const HINTS_KEY = "buddyHints";
const HINT_KEYS = ["touch", "carry", "feed"] as const;

/** The season's hat and what happens round it, in 3D (bar/extras.tsx
 * `season` for the bar). */
function season3d(
  on: boolean,
  firstLaunch: string | null,
  now = new Date(),
): {
  hat: WearId | null;
  fx: SeasonFx;
  /** Today is the anniversary of the first day of use: how many years. */
  years: number;
} {
  if (!on) return { hat: null, fx: null, years: 0 };
  // Its birthday with you (the first day of use, rewards.rs): a cake on
  // its head and confetti, as on the bar.
  const years = anniversary(firstLaunch, now);
  if (years > 0) return { hat: "cake", fx: "confetti", years };
  const s = season(now);
  const hat = (s.hat as WearId | null) ?? null;
  const fx: SeasonFx = s.snow
    ? "snow"
    : s.effect === "fireworks" ||
        s.effect === "confetti" ||
        s.effect === "bee" ||
        s.effect === "melt"
      ? s.effect
      : s.hat === "witch"
        ? "bats"
        : null;
  return { hat, fx, years: 0 };
}

/** The day the anniversary was last celebrated (shared with the bar). */
const ANNIVERSARY_KEY = "anniversaryShown";

/** Evenings (from 21) it yawns now and then; at night (from midnight to
 * 5) it falls asleep when left alone a while. */
const EVENING_FROM = 21;
const NIGHT_UNTIL = 5;
const YAWN_EVERY_MIN = 25;
const SLEEP_AFTER_MIN = 10;

/** What dropped text can become. */
const FEED: NoteStyle[] = ["clean", "summary", "translate", "bullets"];

export default function Buddy() {
  const { t } = useTranslation();
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const balloonRef = useRef<HTMLDivElement>(null);
  const [say, setSay] = useState<Say>(null);
  const [clip, setClip] = useState({ left: -1000, right: 1000 });
  const [bubbleX, setBubbleX] = useState(HEAD_X);
  const [tailX, setTailX] = useState(0);
  const sayTimer = useRef<number | undefined>(undefined);
  const [fan, setFan] = useState(false);
  const [mode, setMode] = useState<NoteMode>("plain");
  const [hotKey, setHotKey] = useState<KeyId | null>(null);
  const fanTimer = useRef<number | undefined>(undefined);

  // What the drawing loop reads (no re-renders for it).
  const live = useRef({
    view: null as BuddyView | null,
    pose: "peek" as Pose,
    /** A pose for a moment, then back to the one its place gives. */
    poseUntil: 0,
    ang: 0,
    angV: 0,
    lean: 0,
    lastVx: 0,
    entered: 1,
    landed: 0,
    pointer: null as { x: number; y: number } | null,
    hover: false,
    recording: false,
    active: 0,
    /** How tall it is now (points; its size from Settings). */
    tall: TALL_MEDIUM,
    /** Asleep (late at night, left alone): woken by a touch or the pointer
     * on it. */
    sleeping: false,
    /** When the pointer was last on it, or it was used. */
    lastUsed: performance.now(),
    /** On the screen (not hidden by focus mode or the bar's return). */
    shown: true,
    /** Grumpy, 0…1: you're typing by hand (habits.rs). */
    anger: 0,
    /** Draws the next frame now (the loop sleeps while nothing moves). */
    wake: () => {},
    /** Coming back: puts on the look and clothes saved now and draws it. */
    refresh: () => {},
    /** Going away: stops drawing and wipes the picture, then tells Rust it
     * can hide the panel (buddy.rs, `hide_wiped`). */
    wipe: () => {},
    /** Eating or working on something: no greetings meanwhile. */
    busy: false,
    fan: false,
  });
  const popRef = useRef<Popsicle | null>(null);
  const fxRef = useRef<PopsicleFx | null>(null);
  const [extras] = useMascotExtras();
  // The first day of use (rewards.rs), for its birthday.
  const [firstLaunch, setFirstLaunch] = useState<string | null>(null);
  useEffect(() => {
    const read = () =>
      invoke<{ firstLaunch?: string | null }>("popsicle_rewards")
        .then((r) => setFirstLaunch(r.firstLaunch ?? null))
        .catch(() => {});
    read();
    const stop = listen("popsicle-rewards-changed", read);
    return () => {
      stop.then((s) => s());
    };
  }, []);
  // The season, checked again every hour.
  const [seasonNow, setSeasonNow] = useState(() =>
    season3d(extras.seasonal, null),
  );
  const seasonRef = useRef(seasonNow);
  seasonRef.current = seasonNow;
  useEffect(() => {
    setSeasonNow(season3d(extras.seasonal, firstLaunch));
    const id = window.setInterval(
      () => setSeasonNow(season3d(extras.seasonal, firstLaunch)),
      60 * 60 * 1000,
    );
    return () => window.clearInterval(id);
  }, [extras.seasonal, firstLaunch]);
  const [brand] = useBrand();
  const [size] = useBuddySize();
  const [wear] = useBuddyWear();
  /** Which hint is next (3: all done), and whether one is showing. */
  const hintStep = useRef(3);
  const hinting = useRef(false);

  const talk = (
    text: string,
    ms = 2200,
    extra: { bar?: boolean; acts?: Act[] } = {},
  ) => {
    window.clearTimeout(sayTimer.current);
    hinting.current = false;
    setSay({ text, ...extra });
    if (ms)
      sayTimer.current = window.setTimeout(() => {
        if (!live.current.hover) setSay(null);
      }, ms);
  };
  /** A face for `ms`, then the one its place gives. */
  const act = (pose: Pose, ms: number) => {
    live.current.pose = pose;
    live.current.poseUntil = performance.now() + ms;
    stir();
  };
  /** Something happened: full speed for a moment. */
  const stir = () => {
    live.current.active = performance.now();
    live.current.wake();
  };

  /* ---- the 3D scene and its loop ---- */
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = makeRenderer(canvas);
    } catch {
      return;
    }
    renderer.setSize(BOX, BOX, false);
    const scene = new THREE.Scene();
    lightScene(scene, renderer);
    const cam = new THREE.OrthographicCamera(0, BOX, 0, -BOX, -2000, 2000);
    cam.position.z = 1000;
    const pop = new Popsicle();
    popRef.current = pop;
    const fx = new PopsicleFx();
    fxRef.current = fx;
    pop.center.add(fx.group);
    pop.root.scale.setScalar(live.current.tall / TALL);
    pop.root.rotation.y = 0.28;
    scene.add(pop.root);
    // A soft shadow under its feet, standing.
    const sc = document.createElement("canvas");
    sc.width = sc.height = 64;
    const g2 = sc.getContext("2d");
    if (g2) {
      const grd = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, "rgba(10,10,30,.42)");
      grd.addColorStop(1, "rgba(10,10,30,0)");
      g2.fillStyle = grd;
      g2.fillRect(0, 0, 64, 64);
    }
    const shadow = new THREE.Mesh(
      new THREE.PlaneGeometry(1, 1),
      new THREE.MeshBasicMaterial({
        map: new THREE.CanvasTexture(sc),
        transparent: true,
        depthWrite: false,
      }),
    );

    scene.add(shadow);

    let raf = 0;
    let timer: number | undefined;
    let last = performance.now();
    let drawn = 0;
    const L0 = live.current;
    /** The next frame: at once, or after `ms` (asleep meanwhile). */
    const schedule = (ms: number) => {
      if (!L0.shown) return;
      if (ms <= 0) raf = requestAnimationFrame(frame);
      else
        timer = window.setTimeout(() => {
          raf = requestAnimationFrame(frame);
        }, ms);
    };
    L0.wake = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      schedule(0);
    };
    // Nothing is drawn until the look and clothes saved are on: the page
    // starts in the original look and reads the chosen one from the store,
    // and the first time it showed the original for a moment (Giacomo,
    // 22 nov). `refresh` wakes it once they're on.
    let dressed = false;
    const frame = (now: number) => {
      if (!dressed) return;
      const L = live.current;
      const mode = L.view?.mode ?? "peek";
      const carried = mode === "held" || mode === "fall";
      // Asleep between frames when nothing moves: time still passes for
      // its breathing and blinks; the swing only runs frame by frame.
      const dt = Math.max(
        0,
        Math.min(carried ? 0.05 : 0.3, (now - last) / 1000),
      );
      last = Math.max(last, now);
      // The swing, held or falling, from how fast Rust moves it.
      if (carried) {
        const vx = L.view?.vx ?? 0;
        const ax = dt > 0 ? (vx - L.lastVx) / dt : 0;
        L.lastVx = vx;
        if (mode === "held")
          L.angV += (-16 * Math.sin(L.ang) - 3.2 * L.angV - ax * 0.0028) * dt;
        else L.angV += (-12 * Math.sin(L.ang) - 2.2 * L.angV - vx * 0.004) * dt;
        L.ang = Math.max(-1.25, Math.min(1.25, L.ang + L.angV * dt));
      }
      const leanTo =
        mode === "peek" ? (L.view?.side === "right" ? -0.24 : 0.24) : 0;
      L.lean += (leanTo - L.lean) * Math.min(1, dt * 8);
      // The pose: a moment's, or the one its place gives.
      if (now > L.poseUntil) {
        L.pose = carried
          ? mode === "held"
            ? "dangle"
            : "fall"
          : L.recording
            ? "talk"
            : L.sleeping
              ? "sleep"
              : L.anger > 0.15
                ? "grumpy"
                : mode === "peek"
                  ? "peek"
                  : "idle";
      }
      pop.anger = L.anger;
      pop.pose = carried ? (mode === "held" ? "dangle" : "fall") : L.pose;
      if (carried) {
        pop.setAnchor("head");
        pop.root.position.set(HEAD_X, -HEAD_Y, 0);
        pop.swing.rotation.z = L.ang;
      } else {
        pop.setAnchor("feet");
        pop.root.position.set(HEAD_X, -(HEAD_Y + L.tall), 0);
        pop.swing.rotation.z = -L.lean;
      }
      // Coming out: it pops up from nothing.
      L.entered = Math.min(1, L.entered + dt * 2.6);
      const e = L.entered;
      const pop1 = e >= 1 ? 1 : 1 - Math.pow(1 - e, 3) * Math.cos(e * 9);
      const S = L.tall / TALL;
      pop.root.scale.setScalar(S * Math.max(0.01, pop1));
      shadow.position.set(HEAD_X, -(HEAD_Y + L.tall), -900);
      shadow.scale.set(S * 1.4, S * 0.28, 1);
      // Eyes on the pointer.
      if (L.pointer && pop.pose !== "think") {
        const hx = HEAD_X + Math.sin(L.lean) * L.tall * 0.4;
        const hy = HEAD_Y + L.tall * 0.35;
        pop.look = {
          x: Math.max(-1, Math.min(1, (L.pointer.x - hx) / 260)),
          y: Math.max(-1, Math.min(1, -(L.pointer.y - hy) / 260)),
        };
      } else if (pop.pose !== "think") pop.look = { x: 0, y: 0 };
      pop.update(dt);
      fx.update(dt);
      shadow.visible = mode === "stand";
      // Full speed while something moves; with the pointer near, enough
      // for its eyes to follow it; far away it only breathes and blinks, a
      // few frames a second (a blink's frames all drawn). Hidden, nothing.
      // The season's snow or bee: a calm 12 frames a second.
      const busy =
        carried ||
        pop.lively ||
        fx.bursting ||
        e < 1 ||
        now - L.active < 1500 ||
        pop.blinking;
      const near = !!L.pointer || fx.ambient;
      if (busy || now - drawn >= (near ? 45 : 240)) {
        renderer.render(scene, cam);
        drawn = now;
      }
      schedule(busy ? 0 : near ? (fx.ambient ? 80 : 50) : 220);
    };
    // A hidden window keeps its last picture, and this page hears of a new
    // look late: going away it wipes the picture (Rust hides the panel
    // after), coming back it reads the look from the store itself.
    L0.wipe = () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      renderer.clear();
      // Once the empty picture is on screen.
      requestAnimationFrame(() =>
        requestAnimationFrame(() => {
          invoke("popsicle_buddy_wiped").catch(() => {});
        }),
      );
    };
    // What it has on now, not to put it on again (a new look recompiles).
    let lookOn = "";
    let wearOn = "";
    L0.refresh = () => {
      prefs()
        .then(async (store) => {
          // Always what's saved now: changes heard late (several, while
          // hidden) would otherwise show each in turn.
          const look = brandOf(await store.get<string>("brandTheme")).id;
          const wear = withSeason(
            cleanWear(await store.get("buddyWear")),
            seasonRef.current.hat,
          );
          if (look !== lookOn) {
            lookOn = look;
            pop.setLook(look3d(look));
          }
          const key = wear.join(",");
          if (key !== wearOn) {
            wearOn = key;
            pop.wear(wear);
          }
        })
        .catch(() => {})
        .finally(() => {
          dressed = true;
          if (!L0.shown) return;
          // Its first frame back is the start of popping out (from nothing).
          if (L0.entered < 1) pop.root.scale.setScalar((L0.tall / TALL) * 0.01);
          renderer.compile(scene, cam);
          renderer.render(scene, cam);
          drawn = performance.now();
          L0.wake();
        });
    };
    schedule(0);
    return () => {
      window.clearTimeout(timer);
      cancelAnimationFrame(raf);
      L0.wake = () => {};
      L0.wipe = () => {};
      L0.refresh = () => {};
      fxRef.current = null;
      renderer.dispose();
    };
  }, []);

  // The app's look and what it was given to wear, live.
  // (Read again from the store: see `refresh`.)
  useEffect(() => {
    live.current.refresh();
    stir();
  }, [brand.id]);
  // Its size (Settings → Mascot): drawn so, and Rust's physics too.
  useEffect(() => {
    const scale = BUDDY_SCALE[size];
    live.current.tall = TALL_MEDIUM * scale;
    invoke("popsicle_buddy_resize", { scale }).catch(() => {});
    stir();
  }, [size]);

  // What it wears, with the season's hat where nothing was chosen, and
  // the season round it.
  useEffect(() => {
    fxRef.current?.setSeason(seasonNow.fx);
    live.current.refresh();
    stir();
  }, [wear, seasonNow]);

  /* ---- its first hints ---- */
  const saveHints = (step: number) => {
    prefs()
      .then((store) => store.set(HINTS_KEY, step))
      .catch(() => {});
  };
  const showHint = () => {
    const L = live.current;
    const step = hintStep.current;
    const mode = L.view?.mode;
    if (step >= HINT_KEYS.length) return;
    if (mode === "held" || mode === "fall") return;
    if (L.recording || L.busy || L.fan) return;
    // The last one shows once, for a while.
    talk(t(`popsicle.buddy.hints.${HINT_KEYS[step]}`), step === 2 ? 5000 : 0);
    hinting.current = true;
    if (step === 2) advance(2, false);
  };
  /** Hint `from` is done: on to the next one. */
  const advance = (from: number, next = true) => {
    if (hintStep.current !== from) return;
    hintStep.current = from + 1;
    saveHints(hintStep.current);
    if (!next) return;
    if (hinting.current) {
      hinting.current = false;
      setSay(null);
    }
    window.setTimeout(showHint, 900);
  };
  useEffect(() => {
    prefs()
      .then(async (store) => {
        const v = await store.get<number>(HINTS_KEY);
        hintStep.current = typeof v === "number" ? v : 0;
        window.setTimeout(showHint, 1200);
        // The guide on the bar teaches the same: it marks them done.
        await store.onKeyChange<number>(HINTS_KEY, (next) => {
          if (typeof next !== "number" || next <= hintStep.current) return;
          hintStep.current = next;
          if (hinting.current) {
            hinting.current = false;
            setSay(null);
          }
        });
      })
      .catch(() => {});
    // Once, as the page loads.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  /* ---- what Rust says ---- */
  useEffect(() => {
    const L = live.current;
    const onView = (v: BuddyView) => {
      const was = L.view?.mode;
      if (v.mode === "held" && was !== "held") {
        advance(1, false);
        // From standing (leaning) to dangling by the head.
        L.ang = was === "fall" ? L.ang : -L.lean;
        L.angV = 0;
        L.lastVx = v.vx;
        L.poseUntil = 0;
        window.clearTimeout(sayTimer.current);
        setSay(null);
      }
      if (
        (v.mode === "stand" || v.mode === "peek") &&
        (was === "fall" || was === "held")
      ) {
        L.lean = -L.ang * 0.4;
        L.ang = 0;
        // Put down after its first carry: the last hint.
        if (hintStep.current === 2) window.setTimeout(showHint, 1300);
      }
      L.view = v;
      stir();
      setClip({ left: v.clipLeft, right: v.clipRight });
    };
    const stops = [
      listen<BuddyView>("popsicle-buddy-view", ({ payload }) =>
        onView(payload),
      ),
      listen<number>("popsicle-buddy-land", ({ payload }) => {
        popRef.current?.land(payload);
        if (payload > 0.3) playPress("shrink");
        act("happy", 1100);
      }),
      // Hidden (focus mode, the bar back) it draws nothing until shown.
      listen<boolean>("popsicle-buddy-visible", ({ payload }) => {
        L.shown = payload;
        if (payload) {
          L.entered = 0;
          L.refresh();
        } else L.wipe();
      }),
      listen("popsicle-buddy-in", () => {
        L.entered = 0;
        act("wave", 1800);
        window.setTimeout(showHint, 1000);
        invoke<BuddyView | null>("popsicle_buddy_view")
          .then((v) => v && onView(v))
          .catch(() => {});
      }),
      listen<RecordingStateEvent>("recording-state-event", ({ payload }) => {
        if (payload.phase === "started" || payload.phase === "locked") {
          L.sleeping = false;
          L.lastUsed = performance.now();
          L.recording = true;
          L.poseUntil = 0;
          talk(t("popsicle.buddy.listening"), 0);
        } else if (L.recording) {
          L.recording = false;
          if (payload.phase === "cancelled") {
            act("worried", 1200);
            setSay(null);
          } else {
            // Writing it, then glad.
            act("think", 900);
            talk("…", 900);
            window.setTimeout(() => {
              act("happy", 1300);
              talk(t("popsicle.buddy.done"), 1500);
            }, 900);
          }
        }
      }),
    ];
    // The first time, the panel is shown before this page listens: it asks.
    invoke<boolean>("popsicle_buddy_is_shown")
      .then((shown) => {
        L.shown = shown;
        if (!shown) return;
        L.entered = 0;
        return invoke<BuddyView | null>("popsicle_buddy_view").then(
          (v) => v && onView(v),
        );
      })
      .catch(() => {});
    return () => {
      stops.forEach((s) => s.then((stop) => stop()));
    };
    // Reads refs and stable setters only: the first copy is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  // Its birthday with you: once that day (if the bar hasn't said it), a
  // jump, confetti, and the wishes.
  useEffect(() => {
    const years = seasonNow.years;
    if (years <= 0) return;
    const day = new Date().toDateString();
    let gone = false;
    const timer = window.setTimeout(() => {
      prefs()
        .then(async (store) => {
          if (gone || !live.current.shown) return;
          if ((await store.get(ANNIVERSARY_KEY)) === day) return;
          await store.set(ANNIVERSARY_KEY, day);
          act("cheer", 3200);
          fxRef.current?.celebrate();
          window.setTimeout(
            () => talk(t("popsicle.tips.anniversary", { count: years }), 5000),
            2700,
          );
        })
        .catch(() => {});
    }, 2500);
    return () => {
      gone = true;
      window.clearTimeout(timer);
    };
    // Once a day: act and talk only reach refs and setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [seasonNow.years, t]);

  /* ---- it reacts: a trophy, the evening, the night, a break ---- */
  useEffect(() => {
    const L = live.current;
    /** Free to react: not carried, dictating, eating, or showing its keys. */
    const free = () => {
      const mode = L.view?.mode;
      return (
        L.shown &&
        mode !== "held" &&
        mode !== "fall" &&
        !L.recording &&
        !L.busy &&
        !L.fan
      );
    };
    const minutes = (m: number) => {
      const h = Math.floor(m / 60);
      return h
        ? t("popsicle.buddy.hoursMinutes", { h, m: m % 60 })
        : t("popsicle.buddy.minutes", { m });
    };
    const stops = [
      // A trophy (popsicle/rewards.rs; the bar is away): a jump and a turn,
      // confetti and the cup; after the jump, which one.
      listen<{ id: string; count: number }>(
        "popsicle-reward",
        ({ payload }) => {
          L.sleeping = false;
          const { id, count } = payload;
          if (id === "diary" || id === "year") {
            act("happy", 1500);
            talk(
              t(
                id === "year"
                  ? "popsicle.tips.yearReady"
                  : "popsicle.tips.diaryReady",
              ),
              4500,
            );
            return;
          }
          act("cheer", 3200);
          fxRef.current?.celebrate();
          playPress("grow");
          const text =
            id === "welcome"
              ? t("popsicle.tips.rewardsWelcome", { count })
              : count > 1
                ? t("popsicle.tips.trophyMore", {
                    name: t(`popsicle.rewards.trophies.${id}.name`),
                    count: count - 1,
                  })
                : t("popsicle.tips.trophy", {
                    name: t(`popsicle.rewards.trophies.${id}.name`),
                  });
          // Once the cup has risen and gone, so the balloon doesn't hide it.
          window.setTimeout(() => talk(text, 4500), 2700);
        },
      ),
      // An hour and a half at work (popsicle/worktime.rs): it stretches
      // and suggests a short break.
      listen<number>("popsicle-break", ({ payload }) => {
        const offer = () => {
          if (!free()) {
            window.setTimeout(offer, 60_000);
            return;
          }
          L.sleeping = false;
          act("stretch", 60_000);
          const done = (pose: Pose, said?: string) => {
            act(pose, 1200);
            if (said) talk(said, 2200);
            else setSay(null);
          };
          talk(t("popsicle.buddy.break", { time: minutes(payload) }), 60_000, {
            acts: [
              {
                label: t("popsicle.buddy.breakOk"),
                run: () => done("happy", t("popsicle.buddy.breakThanks")),
              },
              {
                label: t("popsicle.buddy.breakLater"),
                run: () => done("idle"),
              },
            ],
          });
        };
        offer();
      }),
    ];
    // Evening yawns and night sleep, checked once a minute.
    let lastYawn = 0;
    let yawnedTonight = -1;
    const tick = window.setInterval(() => {
      const now = new Date();
      const hour = now.getHours();
      const t0 = performance.now();
      if (!free()) return;
      const night = hour < NIGHT_UNTIL;
      const evening = hour >= EVENING_FROM || night;
      if (night && !L.sleeping && t0 - L.lastUsed > SLEEP_AFTER_MIN * 60_000) {
        // Yawns, then falls asleep.
        act("yawn", 2600);
        window.setTimeout(() => {
          if (free()) L.sleeping = true;
          stir();
        }, 2600);
        lastYawn = t0;
        return;
      }
      if (!night && L.sleeping) L.sleeping = false;
      const every = (YAWN_EVERY_MIN + Math.random() * 15) * 60_000;
      if (evening && !L.sleeping && t0 - lastYawn > every) {
        lastYawn = t0;
        act("yawn", 2600);
        // The first of the evening says so.
        if (yawnedTonight !== now.getDate()) {
          yawnedTonight = now.getDate();
          window.setTimeout(() => talk(t("popsicle.buddy.evening"), 2600), 900);
        }
      }
    }, 60_000);
    return () => {
      window.clearInterval(tick);
      stops.forEach((s) => s.then((stop) => stop()));
    };
    // Reads refs and stable setters only: the first copy is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  /* ---- typing by hand: it gets grumpy (popsicle/habits.rs) ---- */
  const [helps] = useBuddyHelps();
  const helpsRef = useRef(helps);
  helpsRef.current = helps;
  useEffect(() => {
    const L = live.current;
    const free = () => {
      const mode = L.view?.mode;
      return (
        L.shown &&
        mode !== "held" &&
        mode !== "fall" &&
        !L.recording &&
        !L.busy &&
        !L.fan &&
        !L.sleeping
      );
    };
    // How long, said simply: "40 secondi", "3 min".
    const span = (secs: number) =>
      secs < 60
        ? t("popsicle.buddy.typing.seconds", { count: Math.round(secs) })
        : t("popsicle.buddy.typing.minutes", { count: Math.round(secs / 60) });
    let calm: number | undefined;
    let saidAt = -Infinity;
    const stop = listen<{
      typing: boolean;
      seconds: number;
      keys: number;
      words: number;
    }>("popsicle-typing", ({ payload }) => {
      if (!helpsRef.current) return;
      const { typing, seconds, words } = payload;
      window.clearInterval(calm);
      if (typing) {
        // Grumpy at once, and more with every word: in steps (popsicle3d,
        // "grumpy"), red at 25 words, shaking at 55, steam at 80.
        L.anger = Math.min(1, 0.2 + (0.8 * words) / 100);
        stir();
        return;
      }
      // Stopped for 5 seconds: sunny again at once…
      calm = window.setInterval(() => {
        L.anger = Math.max(0, L.anger - 0.25);
        stir();
        if (!L.anger) {
          window.clearInterval(calm);
          if (free()) act("happy", 1600);
        }
      }, 100);
      // …and says how much time dictating would have saved (spoken,
      // about 130 words a minute).
      const spoken = (words / 130) * 60;
      const saved = seconds - spoken;
      const now = performance.now();
      // Every time you stop, once there's something to say (Paolo: «il
      // messaggio molte volte non esce»: it needed 20 s in a row, 10 s
      // saved, and 3 minutes since the last one).
      if (words < 5 || saved < 2 || !free() || now - saidAt < 20_000) return;
      saidAt = now;
      talk(
        t("popsicle.buddy.typing.saved", {
          words,
          typed: span(seconds),
          spoken: span(spoken),
          saved: span(saved),
        }),
        7000,
      );
    });
    return () => {
      window.clearInterval(calm);
      stop.then((s) => s());
    };
    // Reads refs and stable setters only: the first copy is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  /* ---- where it is, for clicks and the balloon ---- */
  const bounds = () => {
    const L = live.current;
    const mode = L.view?.mode ?? "peek";
    const lean = mode === "peek" || mode === "stand" ? L.lean : 0;
    const top = HEAD_Y - 6;
    const bottom = HEAD_Y + L.tall + 4;
    const shift = Math.sin(lean) * L.tall * 0.5;
    return {
      x: HEAD_X + shift - 34,
      y: top,
      w: 68,
      h: bottom - top,
    };
  };

  // The pointer, from Rust (the page gets no mouse moves while another app
  // is in front): eyes follow it; on Popsicle, its balloon.
  useEffect(() => {
    const L = live.current;
    const stops = [
      listen<[number, number]>("popsicle-buddy-pointer", ({ payload }) => {
        const [px, py] = payload;
        // Coming near: its eyes start following now, not at the next
        // sleepy frame.
        if (!L.pointer) L.wake();
        L.pointer = { x: px, y: py };
        const b = bounds();
        const balloon = balloonRef.current?.getBoundingClientRect();
        const inside =
          px >= b.x - 4 &&
          px <= b.x + b.w + 4 &&
          py >= b.y - 4 &&
          py <= b.y + b.h + 4;
        const onBalloon =
          !!balloon &&
          balloon.width > 0 &&
          px >= balloon.left - 8 &&
          px <= balloon.right + 8 &&
          py >= balloon.top - 8 &&
          py <= balloon.bottom + 8;
        const mode = L.view?.mode;
        if (mode === "held" || mode === "fall") return;
        // Over a key of the fan: its name shows.
        if (L.fan) {
          const k = fanKeys().find(
            (k) => Math.hypot(px - k.x, py - k.y) < KEY / 2 + 3,
          );
          setHotKey(k?.id ?? null);
          if (k) holdFan();
        }
        const over = inside || (L.hover && onBalloon);
        // On it: it looks glad (no balloon; "back to the bar" is in its
        // fan of keys).
        if (over) L.lastUsed = performance.now();
        // Asleep: the pointer on it wakes it up.
        if (over && L.sleeping) {
          L.sleeping = false;
          act("happy", 1100);
        }
        if (over && !L.hover) {
          L.hover = true;
          if (!L.recording && !L.busy && !L.fan) act("wave", 900);
        } else if (!over && L.hover) {
          L.hover = false;
        }
      }),
      listen("popsicle-buddy-pointer-out", () => {
        L.pointer = null;
        L.hover = false;
        closeFan();
        if (!L.recording && !L.busy && !hinting.current) setSay(null);
      }),
    ];
    return () => {
      stops.forEach((s) => s.then((stop) => stop()));
    };
    // Reads refs and stable setters only: the first copy is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  // Where clicks are Popsicle's: itself and its balloon. Told to Rust only
  // when it changes, and not at all while hidden: 8 times a second always,
  // it went on with Popsicle away (G, 1 Dec).
  const sentHot = useRef("");
  useEffect(() => {
    const id = window.setInterval(() => {
      if (!live.current.shown) {
        sentHot.current = "";
        return;
      }
      const b = bounds();
      const rects = [
        {
          x: b.x - HOT_PAD,
          y: b.y - HOT_PAD,
          w: b.w + HOT_PAD * 2,
          h: b.h + HOT_PAD * 2,
        },
      ];
      const balloon = say ? balloonRef.current?.getBoundingClientRect() : null;
      if (balloon && balloon.width > 0)
        rects.push({
          x: balloon.left - HOT_PAD,
          y: balloon.top - HOT_PAD,
          w: balloon.width + HOT_PAD * 2,
          h: balloon.height + HOT_PAD * 2,
        });
      if (fan)
        for (const k of fanKeys())
          rects.push({
            x: k.x - KEY / 2 - 4,
            y: k.y - KEY / 2 - 4,
            w: KEY + 8,
            h: KEY + 8,
          });
      const hot = JSON.stringify(rects);
      if (hot !== sentHot.current) {
        sentHot.current = hot;
        invoke("popsicle_buddy_hot", { rects }).catch(() => {});
      }
      // The balloon over its head, kept on the screen, its tail toward
      // the part of Popsicle that shows.
      const half = (balloonRef.current?.offsetWidth ?? 160) / 2;
      const lo = Math.max(half + 6, clip.left + half + 6);
      const hi = Math.min(BOX - half - 6, clip.right - half - 6);
      const seen =
        (Math.max(b.x, clip.left) + Math.min(b.x + b.w, clip.right)) / 2;
      const at = Math.max(lo, Math.min(hi, seen));
      setBubbleX(at);
      setTailX(Math.max(-half + 16, Math.min(half - 16, seen - at)));
    }, 120);
    return () => window.clearInterval(id);
  }, [say, clip, fan]);

  // Each key's name over it, kept on the part of the panel that's on the
  // screen (holding on to a side, half of it isn't): measured, as names
  // differ in length from one language to the other.
  const fanRef = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (!fan) return;
    const lo = Math.max(0, clip.left) + 4;
    const hi = Math.min(BOX, clip.right) - 4;
    fanRef.current?.querySelectorAll<HTMLElement>(".bd-key").forEach((key) => {
      const tip = key.querySelector<HTMLElement>(".bd-tip");
      if (!tip) return;
      const x = parseFloat(key.style.left);
      const w = tip.offsetWidth;
      const left = Math.max(lo, Math.min(hi - w, x - w / 2));
      tip.style.translate = `${Math.round(left - x)}px 0`;
    });
  }, [fan, clip, t]);

  /* ---- the fan of keys ---- */

  /** Where each key goes: an arc over its head, toward the screen when it
   * holds on to a side. */
  const fanKeys = () => {
    const L = live.current;
    const side = L.view?.mode === "peek" ? L.view.side : null;
    const cx = HEAD_X + Math.sin(L.lean) * L.tall * 0.3;
    const cy = HEAD_Y + 34;
    if (side) {
      // Holding on to a side its head is on the screen's edge (buddy.rs
      // `peek_head`): an arc all on the screen's side, from above its head
      // down to over its feet, so no key is cut by the edge or ends past
      // the screen's bottom (Giacomo, 22 nov).
      // A little flattened and lower, so the top key's name fits above it.
      const rx = 120;
      const ry = 100;
      const from = (-85 * Math.PI) / 180;
      const to = (35 * Math.PI) / 180;
      const flip = side === "right" ? -1 : 1;
      return KEYS.map((k, i) => {
        const a = from + ((to - from) * i) / (KEYS.length - 1);
        return {
          ...k,
          x: cx + flip * Math.cos(a) * rx,
          y: cy + 10 + Math.sin(a) * ry,
        };
      });
    }
    const mid = -Math.PI / 2;
    const span = Math.PI * 0.92;
    const r = 92;
    return KEYS.map((k, i) => {
      const a = mid - span / 2 + (span * i) / (KEYS.length - 1);
      return { ...k, x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r };
    });
  };
  /** It closes by itself a while after the pointer leaves it. */
  const holdFan = () => {
    window.clearTimeout(fanTimer.current);
    fanTimer.current = window.setTimeout(() => closeFan(), 7000);
  };
  const openFan = () => {
    advance(0, false);
    live.current.sleeping = false;
    live.current.lastUsed = performance.now();
    live.current.fan = true;
    setFan(true);
    setSay(null);
    act("happy", 700);
    commands
      .popsicleNoteMode()
      .then(setMode)
      .catch(() => {});
    holdFan();
  };
  const closeFan = () => {
    window.clearTimeout(fanTimer.current);
    const was = live.current.fan;
    live.current.fan = false;
    setFan(false);
    setHotKey(null);
    // The next hint, now that the keys are away.
    if (was) window.setTimeout(showHint, 600);
  };
  const keyName = (id: KeyId) =>
    id === "mic"
      ? t("popsicle.buddy.dictate")
      : id === "bar"
        ? t("popsicle.buddy.bar")
        : t(`popsicle.buttons.items.${id}.name`);
  const pressKey = (id: KeyId) => {
    if (id === "mic") {
      playPress("start");
      closeFan();
      invoke("popsicle_toggle_recording").catch(() => {});
      return;
    }
    if (id === "bar") {
      closeFan();
      backToBar();
      return;
    }
    playPress("toggle");
    const next: NoteMode = mode === id ? "plain" : id;
    setMode(next);
    commands.popsicleSetNoteMode(next).catch(() => {});
    closeFan();
    act(next === "plain" ? "idle" : "happy", 900);
    talk(
      next === "plain"
        ? t("popsicle.buddy.modeOff", { name: keyName(id) })
        : t("popsicle.buddy.modeOn", { name: keyName(id) }),
    );
  };

  /* ---- fed: a file or some text dropped on it ---- */
  useEffect(() => {
    const L = live.current;
    const standing = () => L.view?.mode !== "held" && L.view?.mode !== "fall";
    const done = () => {
      L.busy = false;
    };
    const failed = (text: string) => {
      act("worried", 1600);
      talk(text, 3200);
      done();
    };
    /** A file: into History, transcribed; told when it's ready. */
    const eatFiles = async (paths: string[]) => {
      const name = paths[0].split(/[\/]/).pop() ?? paths[0];
      act("think", 60_000);
      talk(t("popsicle.buddy.reading", { name }), 0);
      const ids = new Set<number>();
      for (const path of paths) {
        const result = await commands.transcribeFile(path).catch(() => null);
        if (result?.status === "ok") ids.add(result.data.id);
      }
      if (!ids.size) return failed(t("popsicle.buddy.badFile"));
      const stop = await events.historyUpdatePayload.listen(({ payload }) => {
        if (payload.action !== "updated" || !ids.has(payload.entry.id)) return;
        const text =
          payload.entry.post_processed_text || payload.entry.transcription_text;
        if (!text.trim()) return;
        stop();
        window.clearTimeout(giveUp);
        L.poseUntil = 0;
        act("happy", 1400);
        talk(t("popsicle.buddy.transcribed", { name }), 9000, {
          acts: [
            {
              label: t("popsicle.buddy.copy"),
              run: () => {
                commands.popsicleBuddyCopy(text).catch(() => {});
                talk(t("popsicle.buddy.copied"));
              },
            },
            {
              label: t("popsicle.buddy.open"),
              run: () => {
                setSay(null);
                invoke("popsicle_open_section", {
                  section: "archive/history",
                }).catch(() => {});
              },
            },
          ],
        });
        done();
      });
      // A long file: it says where it'll be, and stops waiting.
      const giveUp = window.setTimeout(() => {
        stop();
        L.poseUntil = 0;
        talk(t("popsicle.buddy.stillReading"), 4000);
        done();
      }, 120_000);
    };
    /** Text: what should it become? Then back in place of it. */
    const eatText = (text: string) => {
      act("chew", 900);
      window.setTimeout(() => {
        L.poseUntil = 0;
        talk(t("popsicle.buddy.whatToDo"), 0, {
          acts: FEED.map((style) => ({
            label: t(`popsicle.buttons.items.${style}.name`),
            run: async () => {
              act("think", 60_000);
              talk(t("popsicle.buddy.working"), 0);
              const result = await commands
                .popsicleNoteReshape(text, style, null, null)
                .catch(() => null);
              L.poseUntil = 0;
              if (result?.status !== "ok")
                return failed(t("popsicle.buddy.noModel"));
              const made = result.data;
              // Only back into the field it came from, if it still has
              // the keyboard; if not, it's just there to copy.
              const put = await commands
                .popsicleBuddyPut(made)
                .catch(() => false);
              act("happy", 1400);
              talk(
                t(put ? "popsicle.buddy.putBack" : "popsicle.buddy.notPutBack"),
                put ? 6000 : 12000,
                {
                  acts: [
                    {
                      label: t("popsicle.buddy.copy"),
                      run: () => {
                        commands.popsicleBuddyCopy(made).catch(() => {});
                        talk(t("popsicle.buddy.copied"));
                      },
                    },
                  ],
                },
              );
              done();
            },
          })),
        });
      }, 900);
    };
    const stop = getCurrentWebview().onDragDropEvent(async ({ payload }) => {
      if (!standing()) return;
      if (payload.type === "enter" || payload.type === "over") {
        if (L.busy) return;
        closeFan();
        setSay(null);
        act("hungry", 1400);
      } else if (payload.type === "leave") {
        L.poseUntil = 0;
      } else if (payload.type === "drop") {
        if (L.busy) return;
        L.busy = true;
        // Fed: no need to say it can be.
        if (hintStep.current < 3) {
          hintStep.current = 3;
          saveHints(3);
        }
        playPress("noteClose");
        if (payload.paths.length) {
          act("chew", 900);
          window.setTimeout(() => void eatFiles(payload.paths), 900);
          return;
        }
        const text = await commands.popsicleBuddyDragText().catch(() => null);
        if (!text) return failed(t("popsicle.buddy.nothing"));
        eatText(text);
      }
    });
    return () => {
      stop.then((s) => s());
    };
    // The handlers read what they need through `live` and `t`.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [t]);

  /* ---- pressed: a touch (the fan, or stop dictating) or picked up ---- */
  const press = useRef<{ x: number; y: number } | null>(null);
  const grabbed = useRef(false);
  const onDown = (e: React.PointerEvent) => {
    if (e.button !== 0) return;
    // Its moves keep coming here even off Popsicle, until it's let go.
    e.currentTarget.setPointerCapture(e.pointerId);
    press.current = { x: e.clientX, y: e.clientY };
    grabbed.current = false;
  };
  const onMove = (e: React.PointerEvent) => {
    const p = press.current;
    if (!p || grabbed.current) return;
    if (Math.hypot(e.clientX - p.x, e.clientY - p.y) < 5) return;
    grabbed.current = true;
    setSay(null);
    closeFan();
    invoke("popsicle_buddy_grab", {
      offX: HEAD_X - e.clientX,
      offY: HEAD_Y - e.clientY,
    }).catch(() => {});
  };
  const onUp = () => {
    const wasGrab = grabbed.current;
    press.current = null;
    grabbed.current = false;
    if (wasGrab) return;
    playPress();
    // Dictating: a touch stops it, like the mic.
    if (live.current.recording) {
      invoke("popsicle_toggle_recording").catch(() => {});
      return;
    }
    if (live.current.fan) closeFan();
    else openFan();
  };

  /** Its balloon: back into the bar. */
  const backToBar = () => {
    playPress("grow");
    setSay(null);
    invoke("popsicle_buddy_hide").catch(() => {});
  };

  const b = bounds();
  const clipStyle =
    clip.left > 0 || clip.right < BOX
      ? `inset(0 ${Math.max(0, BOX - clip.right)}px 0 ${Math.max(0, clip.left)}px)`
      : undefined;

  return (
    <div className="bd-root">
      <canvas
        ref={canvasRef}
        className="bd-canvas"
        width={BOX}
        height={BOX}
        style={{ clipPath: clipStyle }}
        aria-hidden="true"
      />
      <div
        className="bd-hit"
        role="button"
        aria-label={t("popsicle.buddy.label")}
        style={{ left: b.x, top: b.y, width: b.w, height: b.h }}
        onPointerDown={onDown}
        onPointerMove={onMove}
        onPointerUp={onUp}
      />
      {/* The fan: always there, small inside Popsicle while it's closed. */}
      <div ref={fanRef} className="bd-fan">
        {fanKeys().map((k, i) => (
          <button
            key={k.id}
            type="button"
            className="bd-key"
            data-open={fan}
            data-on={k.id === mode}
            data-hot={hotKey === k.id}
            // The name over the key, kept in the panel and off the screen's
            // edge: from its left near the left, from its right near the right.
            aria-label={keyName(k.id)}
            tabIndex={fan ? 0 : -1}
            style={
              {
                left: k.x,
                top: k.y,
                "--bd-from-x": `${b.x + b.w / 2 - k.x}px`,
                "--bd-from-y": `${b.y + 30 - k.y}px`,
                transitionDelay: fan ? `${i * 22}ms` : "0ms",
              } as React.CSSProperties
            }
            onClick={() => pressKey(k.id)}
          >
            {k.icon ? (
              <LineIcon name={k.icon} />
            ) : (
              <svg
                className="pb-icon pb-line"
                viewBox="0 0 24 24"
                aria-hidden="true"
              >
                <path d={BAR_PATH} />
              </svg>
            )}
            <span className="bd-tip">{keyName(k.id)}</span>
          </button>
        ))}
      </div>
      <div
        ref={balloonRef}
        className="bd-say"
        data-show={say !== null}
        role="status"
        style={
          {
            left: bubbleX,
            top: HEAD_Y - 14,
            "--bd-tail": `${tailX}px`,
            // Holding on to a side, only part of the panel is on the
            // screen: the balloon no wider than that part.
            "--bd-room": `${Math.max(120, Math.min(BOX, clip.right) - Math.max(0, clip.left) - 12)}px`,
          } as React.CSSProperties
        }
      >
        <span>{say?.text}</span>
        {(say?.bar || say?.acts) && (
          <span className="bd-acts">
            {say.acts?.map((a) => (
              <button key={a.label} type="button" onClick={a.run}>
                {a.label}
              </button>
            ))}
            {say.bar && (
              <button type="button" onClick={backToBar}>
                {t("popsicle.buddy.bar")}
              </button>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
