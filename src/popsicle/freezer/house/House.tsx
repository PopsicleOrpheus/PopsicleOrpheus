import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { listen } from "@tauri-apps/api/event";
import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import {
  Armchair,
  ChevronLeft,
  ChevronRight,
  Gamepad2,
  ListMusic,
  Lock,
  MessageCircle,
  Pause,
  Play,
  SkipBack,
  SkipForward,
  Snowflake,
} from "lucide-react";
import {
  FEET,
  HEAD,
  Popsicle,
  makeRenderer,
  type Pose,
} from "@/popsicle/brand/popsicle3d";
import { look3d } from "@/popsicle/brand/popsicle3dLooks";
import { PopsicleFx, type SeasonFx } from "@/popsicle/brand/popsicle3dFx";
import { SLOT_OF, type WearId } from "@/popsicle/brand/wear";
import type { BrandId } from "@/popsicle/brand/themes";
import type { SoundKind } from "@/popsicle/bar/sound";
import { cozyAudio } from "../cozy/lofi";
import { PLAYLISTS } from "../cozy/playlists";
import {
  DX,
  DY,
  H,
  PIC_RATIO,
  RH,
  RW,
  SCENES,
  W,
  drawSide,
  type Drawn,
  type Room,
  type Scene,
  type Time,
  setPopsicleScale,
} from "./scenes";
import { setLabels } from "./labels";
import {
  POPSICLE_KEY,
  POPSICLE_SCALE,
  useFreezerSize,
} from "../useFreezerSize";
import "./house.css";
import "./life.css";
import { prefs } from "@/popsicle/prefs";

/*
 * The Freezer as a little house (docs/mockups, 21 Nov): three rooms side by
 * side, the games room on the left, the cozy room in the middle, the
 * rewards room on the right, drawn in layers in a lo-fi mood (scenes.ts,
 * rooms.ts). The app's 3D Popsicle lives in it: in the cozy room it sits
 * with its back to us, headphones on, looking out of the window, lit by the
 * room's colors; touched, it turns, crouches and hops off its seat; touching
 * the seat, it hops back. To another room it hops through the door and the
 * view slides across. The things answer a touch: the record player, the
 * window, the lamp, the mug here; in the rewards room Popsicle hops to the
 * thing and the Freezer opens it (`onOpen`); in the games room, the arcade.
 */

type RoomId = "games" | "cozy" | "rewards";
const ORDER: RoomId[] = ["games", "cozy", "rewards"];
// Each room's sheet is RW wide (scenes.ts); its points go from -DX to
// W + DX, so a room's place in the strip is where its middle starts.
const offset = (id: RoomId) => ORDER.indexOf(id) * RW;
/** The room at x in the strip (where Popsicle is, as it crosses a door). */
const roomAt = (x: number): RoomId =>
  ORDER[Math.max(0, Math.min(ORDER.length - 1, Math.floor((x + DX) / RW)))];
const TALL = FEET + HEAD;
const BPM = 72;
const ROOM_KEY = "freezerRoom";

const BACK = Math.PI - 0.35;
const FRONT = 0.25;
const RIGHT = 0.95;
const LEFT = -0.75;

/** An album photo playing again on Popsicle: a hat and what happens round. */
const REPLAY: Record<string, { hat?: WearId; fx?: SeasonFx; party?: boolean }> =
  {
    newyear: { hat: "party", fx: "fireworks" },
    carnival: { hat: "mask", fx: "confetti" },
    spring: { hat: "flowers", fx: "bee" },
    summer: { hat: "shades", fx: "melt" },
    halloween: { hat: "witch", fx: "bats" },
    christmas: { hat: "santa", fx: "snow" },
    anniversary: { hat: "cake", fx: "confetti" },
    flower: { party: true },
    sneeze: { party: true },
    butterfly: { party: true },
    rainbow: { party: true },
  };

/** The rooms to pick, each with its versions (A, B) together. */
function groupsOf(scenes: Scene[]): Scene[][] {
  const groups = new Map<string, Scene[]>();
  for (const s of scenes)
    groups.set(s.group, [...(groups.get(s.group) ?? []), s]);
  return [...groups.values()];
}

function autoTime(): Time {
  const h = new Date().getHours();
  if (h >= 7 && h < 17) return "day";
  if (h >= 17 && h < 20) return "sunset";
  return "night";
}

export interface HouseProps {
  /** The Freezer is open: the house lives (closed, it rests). */
  active: boolean;
  look: BrandId;
  /** What Popsicle wears (headphones go on where the ears are free). */
  wear: WearId[];
  days: number;
  won: ReadonlySet<string>;
  sound: (kind: SoundKind) => void;
  /** A thing in the rewards room, reached: the Freezer opens it; a text
   * back is said by Popsicle instead (the porthole, the jar). */
  onOpen: (thing: string) => string | void;
  onGames: () => void;
  onChat: () => void;
  /** Another room (what's open over this one closes). */
  onRoom?: () => void;
  /** The Room menu is open. */
  picker: boolean;
  onPicker: (open: boolean) => void;
  /** The guide: every thing in the room says what it is, right on it. */
  guide: boolean;
  onGuide: (on: boolean) => void;
  /** An album photo playing again (album.tsx ids). */
  replay: string | null;
  /** The pointer is still or away: the keys step aside (Freezer.tsx). */
  idle?: boolean;
  /** A thing seen up close covers the room (blurred): Popsicle isn't
   * drawn again meanwhile. */
  still?: boolean;
  /** Bumped as you come in (freezer/film.ts): sitting with its back to
   * you, Popsicle turns round, waves, and turns back to its window. */
  greet?: number;
  /** Something for Popsicle to say for a while (the first visit), anew
   * each time `n` changes. */
  intro?: { text: string; n: number } | null;
}

export function House(props: HouseProps) {
  const { t } = useTranslation();
  const wrapRef = useRef<HTMLDivElement>(null);
  const stageRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLDivElement>(null);
  const frontRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);
  const tagRef = useRef<HTMLDivElement>(null);
  const [sceneId, setSceneId] = useState("sea");
  const [time, setTime] = useState<Time>(autoTime());
  const [where, setWhere] = useState<RoomId>("cozy");
  const { picker, onPicker: setPicker, guide } = props;
  const [music, setMusic] = useState(cozyAudio.sound.music);
  const [volume, setVolume] = useState(cozyAudio.sound.volume);
  const [rain, setRain] = useState(cozyAudio.sound.rain);
  // The playlist and the track playing (cozy/playlists.ts).
  const [playlist, setPlaylist] = useState(cozyAudio.sound.playlist);
  const [track, setTrack] = useState(cozyAudio.current);
  const [lists, setLists] = useState(false);
  const latest = useRef(props);
  latest.current = props;
  // The engine (the loop below) and what the rest of the page asks of it.
  const engine = useRef<{
    goTo: (id: RoomId, then?: () => void) => void;
    standUp: (then?: () => void) => void;
    redraw: () => void;
    replay: (id: string | null) => void;
    greet: () => void;
    dress: () => void;
    reset: () => void;
    /** Popsicle says it, in its bubble. */
    say: (text: string) => void;
    /** …for `ms`. */
    tell: (text: string, ms: number) => void;
  } | null>(null);

  // The room chosen, kept; the time of day, checked now and then.
  useEffect(() => {
    prefs()
      .then(async (store) => {
        const v = await store.get<string>(ROOM_KEY);
        if (v && SCENES.some((s) => s.id === v)) setSceneId(v);
      })
      .catch(() => {});
    const id = window.setInterval(() => setTime(autoTime()), 5 * 60 * 1000);
    return () => window.clearInterval(id);
  }, []);
  /** Rain and the fire belong to the room they were turned on in: in
   * another (where the window may not be touchable, or there's no fire)
   * or with the Freezer closed there'd be no way to turn them off. The
   * music plays on: its key is always there. */
  const quietRoom = () => {
    if (cozyAudio.sound.rain || cozyAudio.sound.fire)
      cozyAudio.set({ rain: false, fire: false });
  };
  const chooseScene = (id: string) => {
    props.sound("toggle");
    if (id !== sceneId) quietRoom();
    // The menu stays: you see the room change over it.
    setSceneId(id);
    prefs()
      .then((store) => store.set(ROOM_KEY, id))
      .catch(() => {});
  };
  useEffect(
    () =>
      cozyAudio.subscribe((s) => {
        setMusic(s.music);
        setVolume(s.volume);
        setRain(s.rain);
        setPlaylist(s.playlist);
        setTrack(cozyAudio.current);
      }),
    [],
  );

  const unlocked = (u?: { days?: number; trophy?: string }) =>
    !u || (u.trophy ? props.won.has(u.trophy) : props.days >= (u.days ?? 0));
  const unlockText = (u?: { days?: number; trophy?: string }) =>
    !u
      ? t("popsicle.house.free")
      : u.trophy
        ? t("popsicle.house.wonTrophy", {
            name: t(`popsicle.rewards.trophies.${u.trophy}.name`),
          })
        : t("popsicle.house.wonDays", { count: u.days });

  // The labels the drawings use, then the rooms drawn.
  const labels = {
    windowSea: t("popsicle.house.things.windowSea"),
    windowRain: t("popsicle.house.things.windowRain"),
    lamp: t("popsicle.house.things.lamp"),
    neonSign: t("popsicle.house.things.neonSign"),
    neonLamp: t("popsicle.house.things.neonLamp"),
    mug: t("popsicle.house.things.mug"),
    tv: t("popsicle.house.things.tv"),
    monitor: t("popsicle.house.things.monitor"),
    record: t("popsicle.house.things.record"),
    armchair: t("popsicle.house.things.armchair"),
    blanket: t("popsicle.house.things.blanket"),
    chair: t("popsicle.house.things.chair"),
    guide: t("popsicle.house.things.guide"),
    wardrobe: t("popsicle.house.things.wardrobe"),
    gallery: t("popsicle.house.things.gallery"),
    album: t("popsicle.house.things.album"),
    porthole: t("popsicle.house.things.porthole"),
    cabinet: t("popsicle.house.things.cabinet"),
    sounds: t("popsicle.house.things.sounds"),
    diary: t("popsicle.house.things.diary"),
    jar: t("popsicle.house.things.jar"),
    arcade: t("popsicle.house.things.arcade"),
    fireplace: t("popsicle.house.things.fireplace"),
    heater: t("popsicle.house.things.heater"),
    lantern: t("popsicle.house.things.lantern"),
    deskLamp: t("popsicle.house.things.deskLamp"),
    claw: t("popsicle.house.things.claw"),
    arcadeSoon: t("popsicle.house.things.arcadeSoon"),
  };
  const labelKey = JSON.stringify(labels);
  const words = useRef({
    touchMe: "",
    popsicle: "",
    hello: "",
    talk: "",
    cocoa: "",
    soon: "",
    gamesLater: "",
    chatLater: "",
  });
  words.current = {
    touchMe: t("popsicle.house.touchMe"),
    popsicle: t("popsicle.house.popsicle"),
    hello: t("popsicle.house.hello"),
    talk: t("popsicle.house.talk"),
    cocoa: t("popsicle.house.cocoa"),
    soon: t("popsicle.house.soonGame"),
    gamesLater: t("popsicle.house.gamesLater"),
    chatLater: t("popsicle.house.chatLater"),
  };

  /* ---------------- the engine ---------------- */

  useEffect(() => {
    const wrap = wrapRef.current;
    const stage = stageRef.current;
    const worldBack = backRef.current;
    const worldFront = frontRef.current;
    const canvas = canvasRef.current;
    const bubble = bubbleRef.current;
    const tag = tagRef.current;
    if (
      !wrap ||
      !stage ||
      !worldBack ||
      !worldFront ||
      !canvas ||
      !bubble ||
      !tag
    )
      return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = makeRenderer(canvas);
    } catch {
      return;
    }
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    const scene = new THREE.Scene();
    const pm = new THREE.PMREMGenerator(renderer);
    scene.environment = pm.fromScene(
      new RoomEnvironment(renderer),
      0.04,
    ).texture;
    // The whole sheet of a room, in its drawings' points (scenes.ts).
    const cam = new THREE.OrthographicCamera(-DX, W + DX, DY, -H, -3000, 3000);
    cam.position.z = 1500;
    // Facing the window, what lights its outline comes from behind it; the
    // room lights it from our side.
    const rim = new THREE.DirectionalLight(0xffffff, 2);
    rim.position.set(-2, 3, -6);
    const rim2 = new THREE.DirectionalLight(0xffffff, 1);
    rim2.position.set(5, 2, -5);
    const fill = new THREE.DirectionalLight(0xffffff, 0.6);
    fill.position.set(1, 3, 6);
    const hemi = new THREE.HemisphereLight(0xffffff, 0x222244, 0.5);
    scene.add(rim, rim2, fill, hemi);

    const pop = new Popsicle();
    scene.add(pop.root);
    const fx = new PopsicleFx();
    pop.center.add(fx.group);

    const sc = document.createElement("canvas");
    sc.width = sc.height = 64;
    const g2 = sc.getContext("2d");
    if (g2) {
      const grd = g2.createRadialGradient(32, 32, 0, 32, 32, 32);
      grd.addColorStop(0, "rgba(5,0,20,.5)");
      grd.addColorStop(1, "rgba(5,0,20,0)");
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
    shadow.position.z = -1000;
    scene.add(shadow);

    const rooms = {} as Record<RoomId, Drawn & Partial<Room>>;
    let lampOn = true;
    let litRoom: RoomId = "cozy";
    const light = (id: RoomId = litRoom) => {
      litRoom = id;
      const l = rooms[id].light;
      const lamp = id === "cozy" ? lampOn : true;
      rim.color.set(l.rim);
      rim.intensity = l.rimI;
      rim2.color.set(l.rim2);
      rim2.intensity = l.rim2I * (lamp ? 1 : 0.55);
      fill.color.set(l.fill);
      fill.intensity = l.fillI * (lamp ? 1 : 0.55);
      hemi.color.set(l.sky);
      hemi.groundColor.set(l.ground);
    };

    /* ---- Popsicle's place and its moves ---- */
    const P = {
      x: 0,
      feet: 0,
      ground: 0,
      rot: BACK,
      sitting: true,
      room: "cozy" as RoomId,
      squash: 0,
      pose: "idle" as Pose,
    };
    interface Step {
      dur: number;
      start?: () => void;
      update?: (e: number) => void;
      end?: () => void;
      t?: number;
    }
    let queue: Step[] = [];
    let speed = 1;
    let poseUntil = 0;
    let heldPose: Pose = "idle";
    const busy = () => queue.length > 0;
    const poseFor = (p: Pose, ms: number) => {
      heldPose = p;
      poseUntil = performance.now() + ms;
    };
    const ease = (x: number) => x * x * (3 - 2 * x);
    const lerp = (a: number, b: number, k: number) => a + (b - a) * k;
    const call = (fn: () => void): Step => ({ dur: 0, end: fn });
    const turnTo = (rot: number, dur = 0.3): Step => {
      let from = 0;
      return {
        dur,
        start: () => (from = P.rot),
        update: (e) => (P.rot = lerp(from, rot, ease(e))),
      };
    };
    const crouch = (dur = 0.14, depth = 0.13): Step => ({
      dur,
      update: (e) => (P.squash = Math.sin(Math.PI * e) * depth),
      end: () => (P.squash = 0),
    });
    const hop = (
      x: number,
      feet: number,
      height: number,
      dur: number,
      land: number,
      rot?: number,
    ): Step => {
      let fx0 = 0;
      let ff = 0;
      let fr = 0;
      return {
        dur,
        start: () => {
          fx0 = P.x;
          ff = P.feet;
          fr = P.rot;
          P.pose = "happy";
        },
        update: (e) => {
          const k = ease(e);
          P.x = lerp(fx0, x, k);
          P.ground = lerp(ff, feet, k);
          // Up in the first 40%, down a little slower.
          const up =
            e < 0.4
              ? Math.sin((e / 0.4) * (Math.PI / 2))
              : Math.cos(((e - 0.4) / 0.6) * (Math.PI / 2));
          P.feet = P.ground - height * up;
          if (rot !== undefined)
            P.rot = lerp(fr, rot, ease(Math.min(1, e * 1.3)));
        },
        end: () => {
          P.feet = feet;
          P.ground = feet;
          if (land) pop.land(land);
        },
      };
    };
    // Hops of about 150 points along the floor.
    const hops = (fromX: number, x: number, feet: number): Step[] => {
      const out: Step[] = [];
      const n = Math.max(1, Math.round(Math.abs(x - fromX) / 150));
      for (let i = 1; i <= n; i++)
        out.push(hop(lerp(fromX, x, i / n), feet, 20, 0.22, 0.22));
      return out;
    };

    const talk = (html: string, ms = 3600) => {
      bubble.innerHTML = html;
      bubble.hidden = false;
      window.clearTimeout(Number(bubble.dataset.t));
      if (ms)
        bubble.dataset.t = String(
          window.setTimeout(() => (bubble.hidden = true), ms),
        );
    };
    // The chat comes with v2 (Paolo, 29 Nov): Popsicle says so instead of
    // asking for a chat (`hello` and "Let's talk" stay for then).
    const hello = () => talk(words.current.chatLater, 4200);

    const standUp = (then?: () => void) => {
      if (!P.sitting || busy()) return;
      const c = rooms.cozy;
      queue.push(
        turnTo(FRONT, 0.32),
        call(() => (P.pose = "happy")),
        crouch(0.14),
        hop(offset("cozy") + c.stand.x, c.stand.feet, 100, 0.56, 0.7),
        call(() => {
          P.sitting = false;
          if (then) then();
          else {
            poseFor("wave", 1500);
            window.setTimeout(() => !busy() && hello(), 700);
          }
        }),
      );
    };
    const sitDown = () => {
      if (P.sitting || busy() || P.room !== "cozy") return;
      const c = rooms.cozy;
      const sx = offset("cozy") + c.seat.x;
      bubble.hidden = true;
      queue.push(
        turnTo(P.x > sx ? LEFT : RIGHT, 0.18),
        call(() => (P.pose = "happy")),
        crouch(0.12),
        hop(sx, c.seat.feet, 90, 0.56, 0, BACK),
        {
          dur: 0.3,
          update: (e) => (P.feet = c.seat.feet + Math.sin(Math.PI * e) * 9),
          end: () => (P.feet = c.seat.feet),
        },
        call(() => {
          P.sitting = true;
          P.pose = "idle";
        }),
      );
    };

    const view = { x: offset("cozy"), from: 0, to: 0, t: 1 };
    const panTo = (id: RoomId) => {
      view.from = view.x;
      view.to = offset(id);
      view.t = 0;
    };

    const goTo = (target: RoomId, then?: () => void) => {
      if (busy() || target === P.room) return;
      bubble.hidden = true;
      setPicker(false);
      const go = () => {
        const dir = ORDER.indexOf(target) > ORDER.indexOf(P.room) ? 1 : -1;
        const edge = offset(P.room) + (dir > 0 ? W + DX - 30 : -DX + 30);
        const dest = rooms[target];
        const destX = offset(target) + dest.stand.x;
        queue.push(
          turnTo(dir > 0 ? RIGHT : LEFT, 0.2),
          ...hops(P.x, edge, rooms[P.room].stand.feet),
          call(() => panTo(target)),
          ...hops(edge, destX, dest.stand.feet),
          call(() => {
            P.room = target;
            setWhere(target);
          }),
          turnTo(FRONT, 0.25),
          call(() => {
            poseFor("wave", 1300);
            then?.();
          }),
        );
      };
      if (P.sitting) standUp(() => window.setTimeout(go, 0));
      else go();
    };

    const visit = (spot: number, then: () => void) => {
      if (busy()) return;
      bubble.hidden = true;
      const x = offset(P.room) + spot;
      queue.push(
        turnTo(x > P.x ? RIGHT : LEFT, 0.18),
        ...hops(P.x, x, rooms[P.room].stand.feet),
        turnTo(FRONT, 0.22),
        call(() => {
          poseFor("happy", 1000);
          then();
        }),
      );
    };

    /* ---- drawing the rooms ---- */
    let stageW = 1;
    let stageH = 1;
    let stageL = 0;
    let stageT = 0;
    const fit = () => {
      // The stage is 16:10 and the rooms' pictures, as wide as it, are 3:2:
      // a little taller, past its top and bottom (scenes.ts). They cover the
      // room's area, their middle on its middle (measured on the stage
      // alone, a dark strip showed over them, 24 Nov).
      // Its layout size, not getBoundingClientRect: while the room grows
      // out of its key (a scale) that one is the shrunken size, and a fit
      // made then stayed small (Giacomo, 22 nov).
      const r = { width: wrap.clientWidth, height: wrap.clientHeight };
      if (!r.width || !r.height) return;
      stageW = Math.max(r.width, r.height * PIC_RATIO);
      stageH = stageW / (RW / RH);
      stageL = (r.width - stageW) / 2;
      stageT = (r.height - stageH) / 2;
      stage.style.width = `${stageW}px`;
      stage.style.height = `${stageH}px`;
      stage.style.left = `${stageL}px`;
      stage.style.top = `${stageT}px`;
      renderer.setSize(stageW, stageH, false);
    };
    const ro = new ResizeObserver(fit);
    ro.observe(wrap);
    fit();

    let drawnScene = "";
    let drawnKey = "";
    // The rooms' pictures already decoded; while new ones are, frost covers
    // the room (a picture appearing in pieces, or a moment empty, showed),
    // and melts away once they're all ready.
    const ready = new Set<string>();
    let waiting = 0;
    let frostTimer = 0;
    const whenReady = (html: string) => {
      const urls = [...html.matchAll(/href="([^"]+\.avif)"/g)]
        .map((m) => m[1])
        .filter((u) => !ready.has(u));
      if (!urls.length) return;
      const id = ++waiting;
      // Only if they take a moment: from the cache there's nothing to hide.
      window.clearTimeout(frostTimer);
      frostTimer = window.setTimeout(() => {
        if (id === waiting) wrap.dataset.loading = "true";
      }, 90);
      Promise.all(
        urls.map((u) => {
          const im = new Image();
          im.src = u;
          return im
            .decode()
            .then(() => ready.add(u))
            .catch(() => {});
        }),
      ).then(() => {
        if (id !== waiting) return;
        window.clearTimeout(frostTimer);
        delete wrap.dataset.loading;
      });
    };

    const redraw = () => {
      // Opening the Freezer again draws nothing new (it was a stutter as the
      // door swung open): only a new room, time or language.
      const key = `${sceneRef.current}|${timeRef.current}|${labelKeyRef.current}|${popKRef.current}`;
      if (key === drawnKey) return;
      drawnKey = key;
      setLabels(JSON.parse(labelKeyRef.current));
      setPopsicleScale(popKRef.current);
      const s = SCENES.find((x) => x.id === sceneRef.current) ?? SCENES[0];
      const tm = timeRef.current;
      const tt = s.times.includes(tm) ? tm : s.times[s.times.length - 1];
      rooms.cozy = s.draw(tt);
      // Either side, the same version as the cozy room chosen.
      rooms.rewards = drawSide("rewards", s.version);
      rooms.games = drawSide("games", s.version);
      const svg = (id: RoomId, html: string) =>
        `<svg class="hs-room" data-room="${id}" viewBox="${-DX} ${-DY} ${RW} ${RH}" preserveAspectRatio="xMidYMid slice" style="left:${ORDER.indexOf(id) * (100 / 3)}%">${html}</svg>`;
      const backHtml = ORDER.map((id) => svg(id, rooms[id].back)).join("");
      whenReady(backHtml + ORDER.map((id) => rooms[id].front).join(""));
      worldBack.innerHTML =
        backHtml +
        ORDER.map(
          (id) =>
            `<div class="hs-room hs-life" data-room="${id}" style="left:${ORDER.indexOf(id) * (100 / 3)}%"><div class="hs-lifepic">${rooms[id].life}</div></div>`,
        ).join("");
      worldFront.innerHTML = ORDER.map((id) => svg(id, rooms[id].front)).join(
        "",
      );
      stage.style.background = rooms.cozy.bg;
      if (drawnScene !== s.id) lampOn = rooms.cozy.lamp;
      drawnScene = s.id;
      stage.dataset.lamp = lampOn ? "on" : "off";
      light();
      if (P.sitting) {
        P.x = offset("cozy") + rooms.cozy.seat.x;
        P.feet = rooms.cozy.seat.feet;
        P.ground = P.feet;
      } else if (!busy()) {
        // Standing, in a room drawn anew (another room picked, another
        // version): at its standing place there, on its floor. Left where
        // it was, it could be in front of the new armchair at the old
        // room's height, in the air (Giacomo, 23 Nov).
        P.x = offset(P.room) + rooms[P.room].stand.x;
        P.feet = rooms[P.room].stand.feet;
        P.ground = P.feet;
      }
    };

    const dress = () => {
      const p = latest.current;
      pop.setLook(look3d(p.look));
      // Headphones on in the house, where the ears are free.
      const ears = p.wear.some((w) => SLOT_OF[w] === "ears");
      const extra = replayRef.current
        ? REPLAY[replayRef.current]?.hat
        : undefined;
      const base = ears ? p.wear : [...p.wear, "headphones" as WearId];
      const withExtra = extra
        ? [...base.filter((w) => SLOT_OF[w] !== SLOT_OF[extra]), extra]
        : base;
      pop.wear(withExtra);
    };

    const replay = (id: string | null) => {
      replayRef.current = id;
      dress();
      const r = id ? REPLAY[id] : undefined;
      fx.setSeason(r?.fx ?? null);
      if (r?.party || r?.fx) {
        fx.celebrate();
        poseFor("cheer", 2600);
      }
    };

    const reset = () => {
      // Measured again on every opening, whatever happened while closed.
      fit();
      queue = [];
      speed = 1;
      P.sitting = true;
      P.room = "cozy";
      P.rot = BACK;
      P.squash = 0;
      view.x = offset("cozy");
      view.t = 1;
      setWhere("cozy");
      bubble.hidden = true;
      redraw();
      P.x = offset("cozy") + rooms.cozy.seat.x;
      P.feet = rooms.cozy.seat.feet;
      P.ground = P.feet;
      light("cozy");
    };

    // You come in: it gets up on its knees in the armchair, looks round
    // over the back of it and waves, then sits back down to its window.
    const greet = () => {
      if (!P.sitting || busy() || P.room !== "cozy") return;
      const seat = rooms.cozy.seat;
      const up = seat.feet - TALL * seat.scale * 0.3;
      const turn = (rot: number, feet: number, dur: number): Step => {
        let r0 = 0;
        let f0 = 0;
        return {
          dur,
          start: () => {
            r0 = P.rot;
            f0 = P.feet;
          },
          update: (e) => {
            P.rot = lerp(r0, rot, ease(e));
            P.feet = lerp(f0, feet, ease(e));
          },
        };
      };
      queue.push(
        call(() => (P.pose = "happy")),
        turn(FRONT, up, 0.4),
        { dur: 1.5, start: () => (P.pose = "wave") },
        call(() => (P.pose = "idle")),
        turn(BACK, seat.feet, 0.55),
      );
    };

    const say = (text: string) => talk(text, 3400);
    engine.current = {
      goTo,
      standUp,
      redraw,
      replay,
      dress,
      reset,
      greet,
      say,
      tell: talk,
    };
    redraw();
    dress();
    // Every pose drawn once now, while the Freezer is closed: the first
    // time a pose (its arms, its mouth) showed, the graphics card had to
    // get it ready, and the first hop stuttered.
    for (const p of [
      "idle",
      "happy",
      "wave",
      "fall",
      "cheer",
      "talk",
      "sleep",
      "dangle",
    ] as Pose[]) {
      pop.pose = p;
      pop.update(0.001);
      renderer.compile(scene, cam);
    }
    fx.celebrate();
    fx.update(0.001);
    renderer.compile(scene, cam);
    renderer.render(scene, cam);
    fx.update(10);
    pop.pose = "idle";
    pop.update(0.001);
    P.x = offset("cozy") + rooms.cozy.seat.x;
    P.feet = rooms.cozy.seat.feet;
    P.ground = P.feet;

    /* ---- pointer ---- */
    const par = { x: 0, y: 0, tx: 0, ty: 0 };
    let pointer = { x: W / 2, y: H / 2 };
    /** When the pointer last moved over the room (the eyes follow it). */
    let moved = 0;
    let lookAt: { x: number; y: number } | null = null;
    const stagePoint = (e: { clientX: number; clientY: number }) => {
      const r = stage.getBoundingClientRect();
      return {
        x: ((e.clientX - r.left) / r.width) * RW - DX,
        y: ((e.clientY - r.top) / r.height) * RH - DY,
      };
    };
    const onPopsicle = (e: { clientX: number; clientY: number }) => {
      const p = stagePoint(e);
      const S = rooms[roomAt(P.x)].seat.scale;
      const x = P.x - view.x;
      const top = P.feet - TALL * S;
      const bottom = P.sitting ? P.feet - S * 0.95 : P.feet;
      return Math.abs(p.x - x) < S * 0.62 && p.y > top - 8 && p.y < bottom;
    };
    /** The pointer is here, over `el`: the thing under it lights up and
     * says what it is. */
    const hover = (at: { clientX: number; clientY: number }, el: Element) => {
      const r = stage.getBoundingClientRect();
      par.tx = ((at.clientX - r.left) / r.width - 0.5) * 2;
      par.ty = ((at.clientY - r.top) / r.height - 0.5) * 2;
      pointer = stagePoint(at);
      moved = performance.now();
      const onPop = onPopsicle(at);
      const th = onPop ? null : el.closest(".thing");
      stage
        .querySelectorAll(".thing.hot")
        .forEach((x) => x !== th && x.classList.remove("hot"));
      const label =
        th && !(th.getAttribute("data-thing") === "seat" && P.sitting)
          ? th.getAttribute("data-label")
          : onPop
            ? P.sitting
              ? words.current.touchMe
              : words.current.popsicle
            : null;
      if (th && label) th.classList.add("hot");
      if (label) {
        const w = wrap.getBoundingClientRect();
        if (tag.textContent !== label) tag.textContent = label;
        tag.hidden = false;
        // Whole, near the sides too.
        const half = tag.offsetWidth / 2 + 8;
        const x = Math.max(half, Math.min(w.width - half, at.clientX - w.left));
        tag.style.left = `${x}px`;
        tag.style.top = `${Math.max(34, at.clientY - w.top - 18)}px`;
      } else tag.hidden = true;
      stage.style.cursor = label ? "pointer" : "";
    };
    const onMove = (e: PointerEvent) => hover(e, e.target as Element);
    const onLeave = () => {
      par.tx = 0;
      par.ty = 0;
      tag.hidden = true;
      stage.style.cursor = "";
      stage
        .querySelectorAll(".thing.hot")
        .forEach((x) => x.classList.remove("hot"));
    };
    // The page hears no moves unless the Freezer has the keyboard, and a
    // click gives it back to the app in front (Freezer.tsx): Rust says where
    // the pointer is, always. Without it the names came and went (24 Nov).
    const told = listen<{ x: number; y: number } | null>(
      "popsicle-freezer-pointer",
      ({ payload }) => {
        const el = payload && document.elementFromPoint(payload.x, payload.y);
        if (payload && el && stage.contains(el))
          hover({ clientX: payload.x, clientY: payload.y }, el);
        else onLeave();
      },
    );
    const onClick = (e: MouseEvent) => {
      const props = latest.current;
      if (busy()) {
        speed = 4;
        return;
      }
      if (onPopsicle(e)) {
        if (P.sitting) {
          props.sound("toggle");
          standUp();
        } else {
          poseFor("happy", 1200);
          hello();
        }
        return;
      }
      const th = (e.target as Element).closest?.(".thing");
      if (!th) return;
      const id = th.getAttribute("data-thing") ?? "";
      const room = (th.closest("svg") as SVGElement | null)?.dataset.room as
        | RoomId
        | undefined;
      if (!P.sitting) {
        lookAt = stagePoint(e);
        window.setTimeout(() => (lookAt = null), 1500);
      }
      props.sound("default");
      // The games come with v2 (Giacomo, 29 Nov): the TV says so.
      if (id === "screen") return talk(words.current.gamesLater, 3400);
      if (id === "guide") return props.onGuide(true);
      if (id === "seat") return sitDown();
      if (id === "record") {
        cozyAudio.set({ music: !cozyAudio.sound.music });
        return;
      }
      if (id === "window") {
        cozyAudio.set({ rain: !cozyAudio.sound.rain });
        return;
      }
      // The fireplace or the heater: its crackle.
      if (id === "fire") {
        cozyAudio.set({ fire: !cozyAudio.sound.fire });
        return;
      }
      if (id === "lamp") {
        lampOn = !lampOn;
        stage.dataset.lamp = lampOn ? "on" : "off";
        light("cozy");
        return;
      }
      if (id === "mug") {
        stage.dataset.puff = "1";
        window.setTimeout(() => delete stage.dataset.puff, 1600);
        if (!P.sitting) talk(words.current.cocoa, 2200);
        return;
      }
      if (room && room !== "cozy") {
        const spot = rooms[room].spots?.[id];
        if (spot === undefined) return;
        visit(spot, () => {
          if (id === "arcade") latest.current.onGames();
          else if (id === "claw" || id === "arcadeSoon")
            talk(words.current.soon, 2600);
          else {
            const said = latest.current.onOpen(id);
            if (said) talk(said, 4200);
          }
        });
      }
    };
    const onBubble = (e: MouseEvent) => {
      const act = (e.target as Element)
        .closest?.("[data-act]")
        ?.getAttribute("data-act");
      if (act === "chat") {
        bubble.hidden = true;
        latest.current.onChat();
      }
    };
    stage.addEventListener("pointermove", onMove);
    stage.addEventListener("pointerleave", onLeave);
    stage.addEventListener("click", onClick);
    bubble.addEventListener("click", onBubble);

    /* ---- the loop ---- */
    let raf = 0;
    let last = performance.now();
    /** When Popsicle was last drawn. */
    let drawn = 0;
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const raw = Math.max(0, (now - last) / 1000);
      last = Math.max(last, now);
      if (!latest.current.active) return;
      // Moves follow real time; springs take small steps.
      const dt = Math.min(0.05, raw);
      const dtMove = Math.min(0.25, raw);

      if (queue.length) {
        const s = queue[0];
        if (s.t === undefined) {
          s.t = 0;
          s.start?.();
        }
        s.t += dtMove * speed;
        const e = s.dur ? Math.min(1, s.t / s.dur) : 1;
        s.update?.(e);
        if (e >= 1) {
          s.end?.();
          queue.shift();
          if (!queue.length) speed = 1;
        }
      }

      if (view.t < 1) {
        view.t = Math.min(1, view.t + (dtMove * speed) / 0.9);
        const k =
          view.t < 0.5 ? 4 * view.t ** 3 : 1 - (-2 * view.t + 2) ** 3 / 2;
        view.x = lerp(view.from, view.to, k);
        const near = ORDER.reduce((a, b) =>
          Math.abs(offset(b) - view.x) < Math.abs(offset(a) - view.x) ? b : a,
        );
        if (near !== litRoom) light(near);
      }
      const pct = -(view.x / (3 * RW)) * 100;
      worldBack.style.transform = `translateX(${pct}%)`;
      worldFront.style.transform = `translateX(${pct}%)`;
      // Only the rooms in view are drawn.
      for (const svg of stage.querySelectorAll<HTMLElement>(".hs-room")) {
        const seen =
          Math.abs(offset(svg.dataset.room as RoomId) - view.x) < RW - 1;
        const want = seen ? "" : "none";
        if (svg.style.display !== want) svg.style.display = want;
      }

      // The blankets lie over Popsicle only while it's in them.
      const seat = rooms.cozy.seat;
      const sits =
        Math.abs(P.x - offset("cozy") - seat.x) < 40 && P.feet > seat.feet - 30
          ? "1"
          : "0";
      if (stage.dataset.sits !== sits) stage.dataset.sits = sits;

      const k = 1 - Math.exp(-dt * 4);
      par.x += (par.tx - par.x) * k;
      par.y += (par.ty - par.y) * k;
      const shift = reduce ? 0 : 1;
      stage
        .querySelectorAll<SVGGElement>(".hs-room:not([style*='none']) .layer")
        .forEach((g) => {
          const d = Number(g.dataset.depth) * shift;
          g.setAttribute(
            "transform",
            `translate(${(-par.x * d * 60).toFixed(2)} ${(-par.y * d * 30).toFixed(2)})`,
          );
        });

      // Its size is its room's (bigger in the pictures, whose armchair is
      // near); in a room made of one picture nothing moves with the
      // pointer, Popsicle neither.
      const here = rooms[roomAt(P.x)];
      const S = here.seat.scale;
      const popDepth = here.flat ? 0 : 0.42;
      pop.root.rotation.y = P.rot;
      const playing = cozyAudio.sound.music;
      const beat = (now / 1000) * (BPM / 60) * Math.PI;
      const nodding = playing && P.sitting && !busy();
      const nod = nodding ? Math.abs(Math.sin(beat)) : 0;
      pop.swing.rotation.z = nodding ? 0.035 * Math.sin(beat) : 0;
      pop.root.scale.set(S * (1 + P.squash * 0.6), S * (1 - P.squash), S);
      const px = P.x - view.x - par.x * popDepth * 60;
      const py = P.feet - nod * 3 - par.y * popDepth * 30;
      pop.root.position.set(px, -py, 0);
      if (!busy()) P.pose = now < poseUntil ? heldPose : "idle";
      pop.pose = P.pose;
      const facing = Math.cos(P.rot - FRONT) > 0.3;
      const target = lookAt ?? pointer;
      const headY = P.feet - TALL * S * 0.7;
      pop.look = facing
        ? {
            x: Math.max(-1, Math.min(1, (target.x - (P.x - view.x)) / 260)),
            y: Math.max(-1, Math.min(1, -(target.y - headY) / 220)),
          }
        : { x: 0, y: 0 };
      pop.update(Math.min(0.1, raw) * speed);
      fx.update(dt);
      const sh = P.sitting
        ? 0
        : Math.max(0.3, 1 - Math.max(0, P.ground - P.feet) / 160);
      shadow.position.set(px, -(P.ground - 2 - par.y * popDepth * 30), -1000);
      shadow.scale.set(S * 1.3 * sh, S * 0.22 * sh, 1);
      // Every frame while something moves (a hop, the view sliding, the
      // pointer, a blink, music, a burst); sitting still it only breathes,
      // ten frames a second. Drawn 60–120 times a second always, it kept
      // the Mac warm (G, 1 Dec); under a thing seen up close, not at all.
      const lively =
        queue.length > 0 ||
        view.t < 1 ||
        Math.abs(par.tx - par.x) + Math.abs(par.ty - par.y) > 0.004 ||
        now - moved < 400 ||
        now < poseUntil ||
        nodding ||
        pop.lively ||
        pop.blinking ||
        fx.bursting ||
        !bubble.hidden;
      const gap = lively ? 0 : fx.ambient ? 80 : 100;
      if (!latest.current.still && now - drawn >= gap) {
        renderer.render(scene, cam);
        drawn = now;
      }

      if (!bubble.hidden) {
        const top = P.feet - TALL * S;
        // Over Popsicle, but inside the room: a long line went past its
        // edge with Popsicle standing on one side. The tail stays on it.
        const at = stageL + ((px + DX) / RW) * stageW;
        const half = bubble.offsetWidth / 2;
        const x = Math.min(
          Math.max(at, half + 8),
          Math.max(half + 8, wrap.clientWidth - half - 8),
        );
        bubble.style.left = `${x}px`;
        bubble.style.setProperty("--tail", `${half + at - x}px`);
        bubble.style.top = `${stageT + ((top - 14 + DY) / RH) * stageH}px`;
      }
    };
    raf = requestAnimationFrame(frame);

    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      told.then((stop) => stop());
      stage.removeEventListener("pointermove", onMove);
      stage.removeEventListener("pointerleave", onLeave);
      stage.removeEventListener("click", onClick);
      bubble.removeEventListener("click", onBubble);
      renderer.dispose();
      engine.current = null;
    };
    // Reads refs and stable setters only: the first copy is enough.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // What the engine reads from React, kept current.
  const sceneRef = useRef(sceneId);
  sceneRef.current = sceneId;
  const timeRef = useRef(time);
  timeRef.current = time;
  const labelKeyRef = useRef(labelKey);
  labelKeyRef.current = labelKey;
  // How big Popsicle is in the rooms (Settings → Mascot).
  const [popSize] = useFreezerSize(POPSICLE_KEY);
  const popKRef = useRef(POPSICLE_SCALE[popSize]);
  popKRef.current = POPSICLE_SCALE[popSize];
  const replayRef = useRef<string | null>(null);

  useEffect(() => engine.current?.redraw(), [sceneId, time, labelKey, popSize]);
  useEffect(() => engine.current?.dress(), [props.look, props.wear]);
  useEffect(() => engine.current?.replay(props.replay), [props.replay]);
  useEffect(() => {
    if (props.greet) engine.current?.greet();
  }, [props.greet]);
  useEffect(() => {
    if (props.intro) engine.current?.tell(props.intro.text, 9000);
    // Said again only when it's a new one.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [props.intro?.n]);
  // Opening the Freezer: back in the cozy room, sitting.
  useEffect(() => {
    if (props.active) engine.current?.reset();
    else quietRoom();
  }, [props.active]);

  // The Room menu opens on the room you're in.
  const stripRef = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!picker) return;
    const strip = stripRef.current;
    const on = strip?.querySelector<HTMLElement>("[aria-current=true]");
    if (strip && on)
      strip.scrollLeft =
        on.offsetLeft - (strip.clientWidth - on.offsetWidth) / 2;
  }, [picker]);

  // The guide: where each thing of this room is, and what it does (the
  // second half of its label, "Wardrobe: clothes and hats").
  const [spots, setSpots] = useState<
    { id: string; label: string; x: number; y: number }[]
  >([]);
  useEffect(() => {
    const wrap = wrapRef.current;
    const stage = stageRef.current;
    if (!guide || !wrap || !stage) return setSpots([]);
    const w = wrap.getBoundingClientRect();
    const seen = new Set<string>();
    const list: { id: string; label: string; x: number; y: number }[] = [];
    stage
      .querySelectorAll<SVGGElement>(`[data-room="${where}"] .thing`)
      .forEach((g) => {
        const id = g.dataset.thing ?? "";
        const box = (
          g.querySelector(".hit") ?? g.querySelector("image")
        )?.getBoundingClientRect();
        if (!box || seen.has(id) || id === "guide") return;
        seen.add(id);
        const full = g.dataset.label ?? "";
        const says = full.split(": ")[1] ?? full;
        list.push({
          id,
          label: says[0].toUpperCase() + says.slice(1),
          x: box.x + box.width / 2 - w.x,
          y: Math.min(
            w.height - 30,
            Math.max(46, box.y + box.height / 2 - w.y),
          ),
        });
      });
    // None over another: one that would lie on another moves down.
    const wide = (label: string) => label.length * 6.6 + 26;
    const placed: typeof list = [];
    // The arrows' names are out too, from the sides.
    wrap.querySelectorAll<HTMLElement>(".hs-go").forEach((go) => {
      const box = go.getBoundingClientRect();
      const label = `${go.textContent ?? ""}   `;
      const half = wide(label) / 2 + 12;
      placed.push({
        id: "arrow",
        label,
        x: go.dataset.side === "left" ? half : w.width - half,
        y: box.y + box.height / 2 - w.y,
      });
    });
    const arrows = placed.length;
    for (const spot of list.sort((a, b) => a.y - b.y)) {
      const half = wide(spot.label) / 2 + 8;
      spot.x = Math.max(half, Math.min(w.width - half, spot.x));
      for (let tries = 0; tries < 12; tries++) {
        const on = placed.find(
          (o) =>
            Math.abs(o.y - spot.y) < 30 &&
            Math.abs(o.x - spot.x) < (wide(o.label) + wide(spot.label)) / 2 + 4,
        );
        if (!on) break;
        spot.y = on.y + 31;
      }
      placed.push(spot);
    }
    setSpots(placed.slice(arrows));
  }, [guide, where, sceneId]);

  // In another room, what was open over this one closes.
  useEffect(() => {
    latest.current.onRoom?.();
  }, [where]);

  const k = (key: string) => t(`popsicle.house.keys.${key}`);
  return (
    <div
      className="hs-wrap"
      ref={wrapRef}
      data-idle={!!props.idle && !picker && !guide}
      data-guide={guide || undefined}
      data-music={music ? "on" : "off"}
      data-rain={rain ? "on" : "off"}
    >
      <div className="hs-stage" ref={stageRef}>
        <div className="hs-world" ref={backRef} aria-hidden="true" />
        <canvas ref={canvasRef} aria-label={t("popsicle.house.popsicle")} />
        <div className="hs-world hs-front" ref={frontRef} aria-hidden="true" />
      </div>
      {/* While the room's pictures load: frost, melting away once ready. */}
      <div className="hs-frost" aria-hidden="true">
        <Snowflake strokeWidth={1.8} />
      </div>

      {/* Few keys and quiet (Paolo, 22 Nov: too many keys in the middle):
          a round arrow by each door, its name only under the pointer; two
          round keys bottom right (the room, a chat); the music a round key
          whose volume opens under the pointer. All of them step aside
          while the pointer is still or away (`idle`). */}
      {/* The games come with v2 (Giacomo, 29 Nov): their door says
          "coming soon", always, and doesn't open; the games room stays
          in the code for then. */}
      {where === "cozy" && (
        <button
          type="button"
          className="hs-go"
          data-side="left"
          data-soon=""
          onClick={() => engine.current?.say(words.current.gamesLater)}
        >
          <Gamepad2 strokeWidth={2.2} aria-hidden="true" />
          <span>{k("games")}</span>
          <em>{k("soon")}</em>
        </button>
      )}
      {where === "rewards" && (
        <button
          type="button"
          className="hs-go"
          data-side="left"
          onClick={() => engine.current?.goTo("cozy")}
        >
          <ChevronLeft strokeWidth={2.6} aria-hidden="true" />
          <span>{k("back")}</span>
        </button>
      )}
      {where !== "rewards" && (
        <button
          type="button"
          className="hs-go"
          data-side="right"
          onClick={() =>
            engine.current?.goTo(where === "games" ? "cozy" : "rewards")
          }
        >
          <span>{where === "games" ? k("back") : k("rewards")}</span>
          <ChevronRight strokeWidth={2.6} aria-hidden="true" />
        </button>
      )}
      {where === "cozy" && (
        <nav className="hs-keys">
          <button
            type="button"
            className="hs-round"
            aria-label={k("room")}
            data-tip={k("room")}
            aria-pressed={picker}
            onClick={() => setPicker(!picker)}
          >
            <Armchair strokeWidth={2.2} aria-hidden="true" />
          </button>
          {/* The chat comes with v2 (Paolo, 29 Nov), like the games: its
              key says "coming soon" and Popsicle says when; the chat stays
              in the code for then (cozy/Chat.tsx, popsicle/companion.rs). */}
          <button
            type="button"
            className="hs-round"
            data-soon=""
            aria-label={`${k("talk")} · ${k("soon")}`}
            data-tip={`${k("talk")} · ${k("soon")}`}
            onClick={() => engine.current?.say(words.current.chatLater)}
          >
            <MessageCircle strokeWidth={2.2} aria-hidden="true" />
          </button>
        </nav>
      )}

      {/* The music: a round play key; under the pointer the playlist and
          the track, back and next, the volume; the playlists to pick from
          their key (cozy/playlists.ts, lofi.ts). */}
      <div className="hs-music" data-on={music} data-open={lists || undefined}>
        <button
          type="button"
          className="hs-round"
          aria-pressed={music}
          aria-label={t("popsicle.cozy.music")}
          onClick={() => cozyAudio.set({ music: !music })}
        >
          {music ? <Pause strokeWidth={2.6} /> : <Play strokeWidth={2.6} />}
        </button>
        <span className="hs-music-more">
          <button
            type="button"
            className="hs-music-key"
            aria-label={t("popsicle.house.music.back")}
            onClick={() => cozyAudio.skip(-1)}
          >
            <SkipBack strokeWidth={2.4} />
          </button>
          <button
            type="button"
            className="hs-music-key"
            aria-label={t("popsicle.house.music.next")}
            onClick={() => cozyAudio.skip(1)}
          >
            <SkipForward strokeWidth={2.4} />
          </button>
          <span className="hs-music-now">
            <b>{track.title}</b>
            <small>
              {t(`popsicle.house.music.lists.${playlist}`)} · {track.artist}
            </small>
          </span>
          <button
            type="button"
            className="hs-music-key"
            aria-label={t("popsicle.house.music.pick")}
            aria-pressed={lists}
            onClick={() => setLists((v) => !v)}
          >
            <ListMusic strokeWidth={2.4} />
          </button>
          <input
            type="range"
            min={0}
            max={1}
            step={0.05}
            value={volume}
            aria-label={t("popsicle.cozy.volume")}
            onChange={(e) => cozyAudio.set({ volume: Number(e.target.value) })}
          />
        </span>
        {lists && (
          <ul
            className="hs-music-lists"
            aria-label={t("popsicle.house.music.pick")}
          >
            {PLAYLISTS.map((p) => (
              <li key={p.id}>
                <button
                  type="button"
                  aria-pressed={p.id === playlist}
                  onClick={() => {
                    props.sound("toggle");
                    cozyAudio.choose(p.id);
                    setLists(false);
                  }}
                >
                  <b>{t(`popsicle.house.music.lists.${p.id}`)}</b>
                  <small>
                    {t("popsicle.house.music.tracks", {
                      count: p.tracks.length,
                    })}
                  </small>
                </button>
              </li>
            ))}
          </ul>
        )}
      </div>

      {guide && (
        <div
          className="hs-guide"
          aria-label={k("guide")}
          onClick={() => props.onGuide(false)}
        >
          {spots.map((spot) => (
            <span
              key={spot.id}
              style={{ left: `${spot.x}px`, top: `${spot.y}px` }}
            >
              {spot.label}
            </span>
          ))}
        </div>
      )}

      <div className="hs-bubble" ref={bubbleRef} hidden />
      <div className="hs-tag" ref={tagRef} hidden />

      {/* The rooms, a strip of pictures along the bottom; a click on the room
          over it closes it. */}
      {picker && where === "cozy" && (
        <div
          className="hs-picker-out"
          aria-hidden="true"
          onClick={() => setPicker(false)}
        />
      )}
      {picker && where === "cozy" && (
        <section className="hs-picker" aria-label={t("popsicle.house.pick")}>
          <div
            className="hs-rooms"
            ref={stripRef}
            onWheel={(e) => {
              // A mouse's wheel too.
              if (Math.abs(e.deltaY) > Math.abs(e.deltaX))
                e.currentTarget.scrollLeft += e.deltaY;
            }}
          >
            {groupsOf(SCENES).map((versions) => {
              const first = versions[0];
              const open = unlocked(first.unlock);
              const on = versions.find((v) => v.id === sceneId);
              const shown = on ?? first;
              return (
                <div
                  key={first.group}
                  className="hs-room-card"
                  data-locked={!open}
                  aria-current={!!on}
                >
                  <button
                    type="button"
                    className="hs-room-pic"
                    aria-label={t(`popsicle.house.rooms.${first.group}`)}
                    aria-pressed={!!on}
                    disabled={!open}
                    onClick={() => chooseScene(shown.id)}
                    style={{
                      background: `center / cover url("${shown.thumb}")`,
                    }}
                  >
                    {!open && <Lock strokeWidth={2.4} aria-hidden="true" />}
                  </button>
                  <b>{t(`popsicle.house.rooms.${first.group}`)}</b>
                  {open ? (
                    <span className="hs-versions">
                      {versions.map((v) => (
                        <button
                          key={v.id}
                          type="button"
                          aria-pressed={v.id === sceneId}
                          aria-label={`${t(`popsicle.house.rooms.${v.group}`)} ${v.version}`}
                          onClick={() => chooseScene(v.id)}
                        >
                          {v.version}
                        </button>
                      ))}
                    </span>
                  ) : (
                    <small>{unlockText(first.unlock)}</small>
                  )}
                </div>
              );
            })}
          </div>
        </section>
      )}
    </div>
  );
}
