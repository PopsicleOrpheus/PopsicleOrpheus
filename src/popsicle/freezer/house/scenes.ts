import { lbl } from "./labels";
import { cozyLife, sideLife } from "./life";

/*
 * The Freezer's rooms, as pictures (Paolo made them in ChatGPT from the room
 * pack, 22–23 Nov; public/popsicle-assets/rooms/). Every room comes in two
 * versions, A and B, picked from the Room key: the cozy room chosen, and the
 * rewards room and the games room either side of it in the same version.
 *
 * Each picture is laid over a room's whole sheet. In the cozy rooms the seat
 * is cut out of the same picture (macOS Vision) and laid back over it, so
 * Popsicle sits in it; what's touched is boxes over the picture; rain on the
 * glass, steam, the record's notes and the lamp's glow are drawn over it.
 * Everything here is in the pictures' pixels (1536 × 1024).
 */

export type Time = "day" | "sunset" | "night";
export type Version = "A" | "B";

export interface Light {
  /** From the window, behind Popsicle: its outline lit. */
  rim: string;
  rimI: number;
  /** A second light from behind (neon), from the other side. */
  rim2: string;
  rim2I: number;
  /** The room, in front of it. */
  fill: string;
  fillI: number;
  sky: string;
  ground: string;
}

export interface Drawn {
  back: string;
  front: string;
  /** What moves over the picture (life.ts). */
  life: string;
  light: Light;
  /** Where Popsicle sits (stage points), its feet, and how big. */
  seat: { x: number; feet: number; scale: number };
  /** Where it stands once it has hopped off its seat. */
  stand: { x: number; feet: number };
  /** Lamp on to begin with. */
  lamp: boolean;
  /** The stage's backdrop behind everything (for the edges). */
  bg: string;
  /** One picture, not layers: nothing moves with the pointer, Popsicle
   * included (House.tsx). */
  flat?: boolean;
}

/** A spot in a room Popsicle hops to, for a thing (stage x). */
export type Spots = Record<string, number>;

export interface Room extends Drawn {
  spots: Spots;
}

export interface Scene {
  id: string;
  /** The room it's a version of (its name in the picker). */
  group: string;
  version: Version;
  times: Time[];
  draw: (time: Time) => Drawn;
  /** How it's won (free without). */
  unlock?: { days?: number; trophy?: string };
  /** A picture of it for the picker. */
  thumb: string;
}

/** The drawings' points (the stage is laid out in these). */
export const W = 960;
export const H = 600;

/* Each room's sheet is wider than its middle: 160 more each side, 200 more
 * above, 16:10 like the stage (House.tsx). The rooms' points go from -DX to
 * W + DX and from -DY to H. */
export const DX = 160;
export const DY = 200;
export const RW = W + 2 * DX;
export const RH = H + DY;

/* ---------------- helpers ---------------- */

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Steam rising from a mug at (x, y). */
const steam = (x: number, y: number, color: string) =>
  [0, 1, 2]
    .map(
      (i) =>
        `<path class="steam" style="animation-delay:${i * 1.1}s" d="M${x + (i - 1) * 6} ${y} q -7 -12 0 -22 q 7 -10 0 -22" fill="none" stroke="${color}" stroke-width="2.4" stroke-linecap="round" opacity="0"/>`,
    )
    .join("");

/** Something in the room to touch: lit on hover, its name in a tag. */
const thing = (id: string, label: string, inner: string) =>
  `<g class="thing" data-thing="${id}" data-label="${label}">${inner}</g>`;

/** Rain falling past a window. */
function rainOver(
  r: () => number,
  x0: number,
  y0: number,
  x1: number,
  y1: number,
  color: string,
  n: number,
) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const rx = x0 + r() * (x1 - x0 + 60);
    const ry = y0 + r() * (y1 - y0);
    s += `<path class="rain" style="animation-delay:-${(r() * 1.2).toFixed(2)}s;animation-duration:${(0.7 + r() * 0.6).toFixed(2)}s" d="M${rx.toFixed(0)} ${ry.toFixed(0)} l -6 22" stroke="${color}" stroke-width="1.1" opacity="${(0.2 + r() * 0.35).toFixed(2)}"/>`;
  }
  return s;
}

/* ---------------- the pictures on a room's sheet ---------------- */

const PIC_W = 1536;
const PIC_H = 1024;
export const PIC_RATIO = PIC_W / PIC_H;
/** Laid as wide as the sheet, its middle on the sheet's: 3:2 on 16:10, a
 * little of its top and bottom is cut. */
const PIC_K = RW / PIC_W;
const PIC_TOP = -DY - (PIC_H * PIC_K - RH) / 2;
const picX = (x: number) => -DX + x * PIC_K;
const picY = (y: number) => PIC_TOP + y * PIC_K;
/** x0, y0, x1, y1, in the picture's pixels. */
type Box = [number, number, number, number];
const ROOMS_URL = "/popsicle-assets/rooms";
/** Popsicle in the pictures: their seat is near, so it's big. */
const COZY_SCALE = 160;
/** In the rewards room and the games room, a little further back. */
const SIDE_SCALE = 150;
/** Popsicle's height in its own units (popsicle3d.ts, FEET + HEAD). */
const POP_TALL = 2.17;
/** How big Popsicle is in the Freezer (Settings → Bar and look → Mascot,
 *  "freezerPopsicleSize"; useFreezerSize.ts): times the sizes above. */
let popK = 1;
export function setPopsicleScale(k: number) {
  popK = k;
}

/** A box to touch over the picture, lit under the pointer. */
const hit = ([x0, y0, x1, y1]: Box) =>
  `<rect class="hit" x="${picX(x0).toFixed(1)}" y="${picY(y0).toFixed(1)}" width="${((x1 - x0) * PIC_K).toFixed(1)}" height="${((y1 - y0) * PIC_K).toFixed(1)}" rx="14"/>`;

const picture = (name: string) =>
  `<image href="${ROOMS_URL}/${name}.avif" x="${-DX}" y="${PIC_TOP.toFixed(2)}" width="${RW}" height="${(PIC_H * PIC_K).toFixed(2)}" preserveAspectRatio="none"/>`;

const middle = ([x0, , x1]: Box) => (x0 + x1) / 2;

/* ---------------- the lights each room throws on Popsicle ---------------- */

const L = (
  rim: string,
  rimI: number,
  rim2: string,
  rim2I: number,
  fill: string,
  fillI: number,
  sky: string,
  ground: string,
): Light => ({ rim, rimI, rim2, rim2I, fill, fillI, sky, ground });

const LIGHTS = {
  seaDay: L(
    "#fff1d6",
    2.4,
    "#bfe4ff",
    0.8,
    "#ffffff",
    1.1,
    "#ffffff",
    "#c8a27a",
  ),
  seaSunset: L(
    "#ffa56b",
    3.4,
    "#ff6f9a",
    1.2,
    "#6b52c8",
    0.55,
    "#ff9f7c",
    "#24163a",
  ),
  seaNight: L(
    "#b4c6ff",
    2.3,
    "#ffc87a",
    1.3,
    "#40448f",
    0.5,
    "#5a6aa8",
    "#0b0b22",
  ),
  cityDay: L(
    "#e8eeff",
    2.2,
    "#cfe2ff",
    0.8,
    "#ffffff",
    1.05,
    "#ffffff",
    "#9a92c8",
  ),
  citySunset: L(
    "#ffae7a",
    3,
    "#ff7fbf",
    1,
    "#7a5ab8",
    0.6,
    "#ff9f8a",
    "#2a1d48",
  ),
  cityNight: L(
    "#93b4ff",
    2.4,
    "#ff6fd8",
    1.6,
    "#5b4aa0",
    0.5,
    "#6a5ad8",
    "#11102e",
  ),
  cyber: L(
    "#ff3fbf",
    3.2,
    "#2fe8ff",
    2.6,
    "#3a1f6a",
    0.55,
    "#9b5cff",
    "#0a0618",
  ),
  studio: L("#ffc98a", 2.8, "#ffe0b0", 1, "#c9a3e0", 0.8, "#ffd9a0", "#5a3a26"),
  cabinDay: L(
    "#fff1d6",
    2.4,
    "#ffb070",
    1.2,
    "#ffffff",
    1,
    "#ffffff",
    "#a0703f",
  ),
  cabinNight: L(
    "#b4c6ff",
    2,
    "#ff9a4a",
    2.2,
    "#7a4a3a",
    0.6,
    "#ffb070",
    "#2a160c",
  ),
  igloo: L(
    "#9fffd0",
    2.6,
    "#ffb070",
    1.6,
    "#8a7ad8",
    0.7,
    "#c9b8ff",
    "#2a2440",
  ),
  space: L(
    "#8fc0ff",
    2.6,
    "#ffc87a",
    1.4,
    "#e8d8c8",
    0.7,
    "#ffe0c0",
    "#5a3a26",
  ),
  rewards: L(
    "#ffcf8a",
    2.2,
    "#ffb070",
    1.2,
    "#b08ad8",
    0.75,
    "#ffd9a0",
    "#3a2219",
  ),
  games: L(
    "#ff3fbf",
    2.6,
    "#2fe8ff",
    2.2,
    "#5a3aa0",
    0.7,
    "#9b5cff",
    "#0a0618",
  ),
};

/* ---------------- the cozy rooms ---------------- */

interface Cozy {
  /** The seat cut out (`room-…-front.avif`): where it goes (x, y, w, h);
   * none for the bed, which is all in the picture. */
  front?: [number, number, number, number];
  /** Popsicle sitting: its middle, and where the backrest's top is (or,
   * on the bed, where its feet rest). */
  seat: { x: number; top?: number; feet?: number };
  /** What to touch to sit down again on the bed. */
  seatBox?: Box;
  /** On the bed: the part of the picture in front of Popsicle (the duvet),
   * laid over it with a soft top edge, so it sits in the blankets instead
   * of standing on them, whole (Giacomo, 23 Nov: it looked afloat). */
  sink?: Box;
  /** Where Popsicle stands, off its seat (its feet). */
  stand: [number, number];
  /** The window, when touching it plays rain (with rain on its glass). */
  window?: Box;
  rainy?: boolean;
  record: Box;
  lamp: Box;
  lampLabel?: string;
  /** The fireplace or the heater: its crackle. */
  fire?: Box;
  fireLabel?: string;
  /** A screen that opens the games. */
  screen?: Box;
  screenLabel?: string;
  mug: Box;
}

const COZY: Record<string, Record<Version, Cozy>> = {
  sea: {
    A: {
      front: [468, 604, 571, 420],
      seat: { x: 753, top: 604 },
      stand: [1190, 905],
      window: [500, 180, 1088, 580],
      record: [225, 478, 400, 612],
      lamp: [1080, 488, 1205, 640],
      mug: [1072, 600, 1128, 648],
    },
    B: {
      front: [459, 592, 610, 432],
      seat: { x: 764, top: 592 },
      stand: [1190, 905],
      window: [500, 178, 1092, 570],
      record: [232, 470, 405, 612],
      lamp: [1095, 480, 1220, 642],
      mug: [1072, 618, 1136, 654],
    },
  },
  city: {
    A: {
      seat: { x: 640, feet: 1060 },
      seatBox: [150, 800, 1300, 1024],
      sink: [110, 850, 1310, 1024],
      stand: [1340, 950],
      window: [315, 195, 865, 605],
      rainy: true,
      record: [1160, 285, 1330, 405],
      lamp: [1010, 160, 1300, 305],
      lampLabel: "neonSign",
      screen: [995, 450, 1175, 570],
      screenLabel: "tv",
      mug: [1015, 800, 1130, 885],
    },
    B: {
      seat: { x: 640, feet: 1060 },
      seatBox: [160, 820, 1290, 1024],
      sink: [120, 860, 1300, 1024],
      stand: [1340, 950],
      window: [395, 170, 985, 590],
      rainy: true,
      record: [1220, 290, 1360, 400],
      lamp: [1030, 135, 1325, 305],
      lampLabel: "neonSign",
      screen: [1000, 455, 1250, 575],
      screenLabel: "tv",
      mug: [1036, 788, 1154, 872],
    },
  },
  cyber: {
    A: {
      front: [476, 565, 548, 459],
      seat: { x: 750, top: 565 },
      stand: [1190, 905],
      window: [400, 170, 1160, 575],
      rainy: true,
      record: [235, 485, 390, 615],
      lamp: [395, 490, 440, 610],
      lampLabel: "neonLamp",
      screen: [1080, 460, 1285, 575],
      screenLabel: "monitor",
      mug: [1020, 572, 1062, 616],
    },
    B: {
      front: [504, 581, 526, 443],
      seat: { x: 767, top: 581 },
      stand: [1190, 905],
      window: [470, 165, 1135, 580],
      rainy: true,
      record: [230, 475, 396, 614],
      lamp: [406, 462, 452, 612],
      lampLabel: "neonLamp",
      screen: [1120, 420, 1320, 560],
      screenLabel: "monitor",
      mug: [1042, 562, 1098, 607],
    },
  },
  studio: {
    A: {
      front: [467, 589, 572, 435],
      seat: { x: 753, top: 589 },
      stand: [1180, 905],
      record: [230, 480, 385, 605],
      lamp: [1135, 392, 1275, 488],
      lampLabel: "deskLamp",
      mug: [1086, 568, 1142, 612],
    },
    B: {
      front: [453, 589, 592, 435],
      seat: { x: 749, top: 589 },
      stand: [1180, 905],
      record: [230, 475, 405, 610],
      lamp: [1185, 392, 1272, 492],
      lampLabel: "deskLamp",
      mug: [1162, 552, 1226, 612],
    },
  },
  cabin: {
    A: {
      front: [465, 594, 576, 430],
      seat: { x: 753, top: 594 },
      stand: [1190, 905],
      record: [335, 505, 490, 605],
      lamp: [1102, 512, 1178, 642],
      lampLabel: "lantern",
      fire: [120, 260, 325, 720],
      fireLabel: "fireplace",
      mug: [1195, 558, 1268, 628],
    },
    B: {
      front: [444, 584, 625, 440],
      seat: { x: 757, top: 584 },
      stand: [1190, 905],
      record: [322, 520, 488, 612],
      lamp: [1128, 540, 1218, 648],
      lampLabel: "lantern",
      fire: [110, 400, 330, 760],
      fireLabel: "fireplace",
      mug: [1058, 588, 1138, 648],
    },
  },
  igloo: {
    A: {
      front: [441, 598, 607, 426],
      seat: { x: 745, top: 598 },
      stand: [1190, 905],
      record: [110, 465, 355, 600],
      lamp: [1052, 512, 1140, 670],
      lampLabel: "lantern",
      fire: [388, 625, 472, 762],
      fireLabel: "heater",
      mug: [1152, 578, 1238, 672],
    },
    B: {
      front: [424, 599, 632, 425],
      seat: { x: 740, top: 599 },
      stand: [1190, 905],
      record: [188, 462, 348, 600],
      lamp: [1112, 482, 1202, 652],
      lampLabel: "lantern",
      fire: [218, 622, 338, 742],
      fireLabel: "heater",
      mug: [1042, 592, 1102, 652],
    },
  },
  space: {
    A: {
      front: [447, 591, 613, 433],
      seat: { x: 753, top: 591 },
      stand: [1190, 905],
      record: [180, 330, 400, 548],
      lamp: [1068, 458, 1212, 642],
      mug: [1062, 588, 1126, 648],
    },
    B: {
      front: [444, 588, 627, 436],
      seat: { x: 757, top: 588 },
      stand: [1190, 905],
      record: [215, 430, 470, 620],
      lamp: [1062, 478, 1228, 648],
      mug: [1052, 582, 1122, 642],
    },
  },
};

/** The lamp is lit in the picture (some are by day too). */
export const lampLit = (room: string, time: Time) =>
  time !== "day" || room === "studio" || room === "cabin";

function drawCozy(
  room: string,
  version: Version,
  time: Time,
  light: Light,
  steamColor: string,
): Drawn {
  const c = COZY[room][version];
  const name = `room-${room}-${time}-${version}`;
  const tag = `${room}${version}`;
  const [rx0, ry0, rx1] = c.record;
  const [mx0, my0, mx1] = c.mug;
  let defs = "<defs>";
  let rain = "";
  if (c.window && c.rainy) {
    const [wx0, wy0, wx1, wy1] = c.window;
    defs += `<clipPath id="glass${tag}"><rect x="${picX(wx0)}" y="${picY(wy0)}" width="${(wx1 - wx0) * PIC_K}" height="${(wy1 - wy0) * PIC_K}"/></clipPath>`;
    rain = `<g class="rainy" clip-path="url(#glass${tag})">${rainOver(rng(13), picX(wx0), picY(wy0), picX(wx1), picY(wy1), "#dfeaff", 110)}</g>`;
  }
  defs += "</defs>";
  const notes = `<g class="notes">${["♪", "♫", "♪"].map((n, i) => `<text class="note" style="animation-delay:${i * 0.8}s" x="${(picX((rx0 + rx1) / 2) - 8 + i * 12).toFixed(0)}" y="${picY(ry0).toFixed(0)}" font-size="18" fill="#ffd58a">${n}</text>`).join("")}</g>`;
  const back =
    defs +
    picture(name) +
    rain +
    (c.window
      ? thing(
          "window",
          lbl(room === "sea" ? "windowSea" : "windowRain"),
          hit(c.window),
        )
      : "") +
    thing("record", lbl("record"), `${hit(c.record)}${notes}`) +
    thing("lamp", lbl(c.lampLabel ?? "lamp"), hit(c.lamp)) +
    (c.fire
      ? thing("fire", lbl(c.fireLabel ?? "fireplace"), hit(c.fire))
      : "") +
    (c.screen
      ? thing("screen", lbl(c.screenLabel ?? "tv"), hit(c.screen))
      : "") +
    thing(
      "mug",
      lbl("mug"),
      `${hit(c.mug)}${steam(picX((mx0 + mx1) / 2 - 4), picY(my0) - 2, steamColor)}`,
    );
  const label = lbl(
    room === "city" ? "blanket" : room === "cyber" ? "chair" : "armchair",
  );
  let front = "";
  if (c.front) {
    const [fx, fy, fw, fh] = c.front;
    front = thing(
      "seat",
      label,
      `<image href="${ROOMS_URL}/${name}-front.avif" x="${picX(fx).toFixed(2)}" y="${picY(fy).toFixed(2)}" width="${(fw * PIC_K).toFixed(2)}" height="${(fh * PIC_K).toFixed(2)}"/>`,
    );
  } else if (c.seat && c.sink) {
    // The bed is all in the picture: its front part, cut from the same
    // picture, goes back over Popsicle, fading in at its top edge. A mask
    // doesn't trim clicks, so the picture itself takes none: only the
    // bed's box does (else every click in the room landed on the bed).
    const [sx0, sy0, sx1, sy1] = c.sink;
    const id = `sink${tag}`;
    const fade = 26;
    front = thing(
      "seat",
      label,
      `<defs><linearGradient id="${id}G" x1="0" y1="0" x2="0" y2="1"><stop offset="0" stop-color="#fff" stop-opacity="0"/><stop offset="${(fade / ((sy1 - sy0) * PIC_K)).toFixed(3)}" stop-color="#fff"/></linearGradient><mask id="${id}" maskUnits="userSpaceOnUse" x="${picX(sx0)}" y="${picY(sy0)}" width="${(sx1 - sx0) * PIC_K}" height="${(sy1 - sy0) * PIC_K}"><rect x="${picX(sx0)}" y="${picY(sy0)}" width="${(sx1 - sx0) * PIC_K}" height="${(sy1 - sy0) * PIC_K}" fill="url(#${id}G)"/></mask></defs><g class="sink" mask="url(#${id})" pointer-events="none">${picture(name)}</g>${hit(c.seatBox ?? c.sink)}`,
    );
  } else if (c.seatBox) {
    front = thing("seat", label, hit(c.seatBox));
  }
  // The seat is in front of the room: what lies on it (the mug on the
  // bed) would be under its box and take no clicks, so it's touchable
  // again over it.
  const seatHit: Box | undefined =
    c.seatBox ??
    c.sink ??
    (c.front && [
      c.front[0],
      c.front[1],
      c.front[0] + c.front[2],
      c.front[1] + c.front[3],
    ]);
  if (front && seatHit) {
    const over = (b: Box) =>
      b[0] < seatHit[2] &&
      b[2] > seatHit[0] &&
      b[1] < seatHit[3] &&
      b[3] > seatHit[1];
    if (over(c.mug)) front += thing("mug", lbl("mug"), hit(c.mug));
    if (over(c.record)) front += thing("record", lbl("record"), hit(c.record));
  }
  // Popsicle in its seat: its head and shoulders over the backrest; on the
  // bed, sitting on it.
  const scale = COZY_SCALE * popK;
  const tall = POP_TALL * scale;
  const feet =
    c.seat.top !== undefined
      ? picY(c.seat.top) + tall * 0.6
      : picY(c.seat.feet ?? 900);
  const [tx, ty] = c.stand;
  return {
    back,
    front,
    life: cozyLife(room, version, time, c.lamp, lampLit(room, time)),
    light,
    seat: { x: picX(c.seat.x), feet, scale },
    stand: { x: picX(tx), feet: picY(ty) },
    lamp: lampLit(room, time),
    bg: light.ground,
    flat: true,
  };
}

/* ---------------- the rewards room and the games room ---------------- */

interface Side {
  things: { id: string; label: string; boxes: Box[] }[];
  /** Where Popsicle stands in the room (its feet). */
  stand: [number, number];
}

const SIDES: Record<"rewards" | "games", Record<Version, Side>> = {
  rewards: {
    A: {
      stand: [768, 890],
      things: [
        {
          id: "wardrobe",
          label: "wardrobe",
          boxes: [
            [240, 245, 480, 712],
            [463, 308, 567, 706],
          ],
        },
        { id: "gallery", label: "gallery", boxes: [[525, 183, 910, 312]] },
        { id: "album", label: "album", boxes: [[586, 343, 798, 487]] },
        { id: "porthole", label: "porthole", boxes: [[938, 138, 1127, 327]] },
        { id: "diary", label: "diary", boxes: [[610, 525, 685, 568]] },
        { id: "jar", label: "jar", boxes: [[715, 478, 785, 567]] },
        { id: "cabinet", label: "cabinet", boxes: [[822, 338, 1063, 688]] },
        { id: "sounds", label: "sounds", boxes: [[1066, 443, 1346, 712]] },
        // In front of the wardrobe: last, so its clicks are its own.
        { id: "guide", label: "guide", boxes: [[126, 500, 242, 735]] },
      ],
    },
    B: {
      stand: [768, 900],
      things: [
        {
          id: "wardrobe",
          label: "wardrobe",
          boxes: [
            [180, 223, 407, 752],
            [408, 333, 522, 747],
          ],
        },
        { id: "gallery", label: "gallery", boxes: [[483, 166, 832, 294]] },
        { id: "album", label: "album", boxes: [[550, 340, 794, 497]] },
        { id: "porthole", label: "porthole", boxes: [[873, 118, 1082, 327]] },
        { id: "diary", label: "diary", boxes: [[583, 566, 690, 612]] },
        { id: "jar", label: "jar", boxes: [[694, 502, 757, 606]] },
        { id: "cabinet", label: "cabinet", boxes: [[821, 343, 1089, 747]] },
        { id: "sounds", label: "sounds", boxes: [[1091, 443, 1354, 747]] },
        { id: "guide", label: "guide", boxes: [[78, 578, 228, 838]] },
      ],
    },
  },
  games: {
    A: {
      stand: [768, 890],
      things: [
        { id: "claw", label: "claw", boxes: [[33, 278, 292, 752]] },
        { id: "arcade", label: "arcade", boxes: [[313, 318, 547, 752]] },
        {
          id: "arcadeSoon",
          label: "arcadeSoon",
          boxes: [[603, 318, 812, 752]],
        },
      ],
    },
    B: {
      stand: [768, 900],
      things: [
        { id: "claw", label: "claw", boxes: [[28, 263, 294, 777]] },
        { id: "arcade", label: "arcade", boxes: [[328, 333, 572, 777]] },
        {
          id: "arcadeSoon",
          label: "arcadeSoon",
          boxes: [[623, 333, 847, 777]],
        },
      ],
    },
  },
};

export function drawSide(kind: "rewards" | "games", version: Version): Room {
  const side = SIDES[kind][version];
  const back =
    picture(`room-${kind}-${version}`) +
    side.things
      .map((t) => thing(t.id, lbl(t.label), t.boxes.map(hit).join("")))
      .join("");
  // Popsicle hops in front of the thing touched (its first box's middle).
  const spots: Spots = {};
  for (const t of side.things) spots[t.id] = picX(middle(t.boxes[0]));
  const [sx, sy] = side.stand;
  const feet = picY(sy);
  const light = kind === "rewards" ? LIGHTS.rewards : LIGHTS.games;
  return {
    back,
    front: "",
    life: sideLife(kind, version),
    light,
    seat: { x: picX(sx), feet, scale: SIDE_SCALE * popK },
    stand: { x: picX(sx), feet },
    lamp: true,
    bg: light.ground,
    flat: true,
    spots,
  };
}

/* ---------------- the cozy rooms to pick ---------------- */

type Group = "sea" | "city" | "cyber" | "studio" | "cabin" | "igloo" | "space";

const GROUPS: {
  id: Group;
  times: Time[];
  unlock?: { days?: number; trophy?: string };
  light: (time: Time) => Light;
  steam: (time: Time) => string;
}[] = [
  {
    id: "sea",
    times: ["day", "sunset", "night"],
    light: (t) =>
      t === "day"
        ? LIGHTS.seaDay
        : t === "sunset"
          ? LIGHTS.seaSunset
          : LIGHTS.seaNight,
    steam: (t) => (t === "day" ? "#ffffff" : "#ffcf8a"),
  },
  {
    id: "city",
    times: ["day", "sunset", "night"],
    light: (t) =>
      t === "day"
        ? LIGHTS.cityDay
        : t === "sunset"
          ? LIGHTS.citySunset
          : LIGHTS.cityNight,
    steam: () => "#ffffff",
  },
  {
    id: "studio",
    times: ["day"],
    light: () => LIGHTS.studio,
    steam: () => "#ffffff",
  },
  {
    id: "cabin",
    times: ["day", "night"],
    unlock: { days: 14 },
    light: (t) => (t === "day" ? LIGHTS.cabinDay : LIGHTS.cabinNight),
    steam: () => "#ffffff",
  },
  {
    id: "igloo",
    times: ["night"],
    unlock: { days: 30 },
    light: () => LIGHTS.igloo,
    steam: () => "#ffffff",
  },
  {
    id: "cyber",
    times: ["night"],
    unlock: { days: 60 },
    light: () => LIGHTS.cyber,
    steam: () => "#a9dcff",
  },
  {
    id: "space",
    times: ["night"],
    unlock: { trophy: "words_250k" },
    light: () => LIGHTS.space,
    steam: () => "#ffffff",
  },
];

/** The id a room's version is kept under ("sea" and "seaBlue" were the
 * first two, and stay as they are). */
const sceneId = (group: Group, version: Version) =>
  version === "A" ? group : group === "sea" ? "seaBlue" : `${group}B`;

export const SCENES: Scene[] = GROUPS.flatMap((g) =>
  (["A", "B"] as Version[]).map((version) => ({
    id: sceneId(g.id, version),
    group: g.id,
    version,
    times: g.times,
    unlock: g.unlock,
    thumb: `${ROOMS_URL}/room-${g.id}-${g.times.includes("sunset") ? "sunset" : g.times[0]}-${version}.avif`,
    draw: (time: Time) =>
      drawCozy(g.id, version, time, g.light(time), g.steam(time)),
  })),
);
