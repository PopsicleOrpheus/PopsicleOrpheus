import { rng, type Time, type Version } from "./scenes";

/*
 * What moves over the rooms' pictures (24 Nov): the string lights breathe,
 * the fire flickers, it snows outside the cabin, the aurora sways, the sea
 * glints, stars and city windows come and go, the record turns while the
 * music plays, and a lamp switched off goes dark. Plain elements over the
 * picture (life.css), moved only by opacity and transform, so the graphics
 * card does it and the picture under them is never drawn again.
 *
 * Positions are in the pictures' pixels (1536 × 1024), as in scenes.ts; the
 * lights' were found in the pictures themselves.
 */

type Pt = [number, number];
/** x, y, half its width, half its height. */
type Oval = [number, number, number, number];
/** x0, y0, x1, y1. */
type Box = [number, number, number, number];

const PW = 1536;
const PH = 1024;
const px = (x: number) => `${((x / PW) * 100).toFixed(3)}%`;
const py = (y: number) => `${((y / PH) * 100).toFixed(3)}%`;
/** Where something of this size goes, its middle on (x, y). */
const at = (x: number, y: number, w: number, h: number) =>
  `left:${px(x - w / 2)};top:${py(y - h / 2)};width:${px(w)};height:${py(h)}`;
const boxed = ([x0, y0, x1, y1]: Box) =>
  `left:${px(x0)};top:${py(y0)};width:${px(x1 - x0)};height:${py(y1 - y0)}`;

/* ---------------- what each picture has ---------------- */

/** The string lights: the same string in every room drawn from A, and from
 * B; the igloo and the rewards room have theirs. */
const STRING: Record<Version, Pt[]> = {
  A: [
    [60, 73],
    [154, 100],
    [307, 101],
    [419, 108],
    [503, 116],
    [628, 108],
    [695, 93],
    [776, 116],
    [847, 105],
    [961, 117],
    [1086, 102],
    [1197, 116],
    [1242, 109],
    [1315, 90],
    [1393, 102],
    [1472, 74],
  ],
  B: [
    [66, 71],
    [308, 95],
    [404, 104],
    [510, 109],
    [608, 81],
    [679, 92],
    [754, 110],
    [844, 99],
    [944, 94],
    [1002, 97],
    [1122, 110],
    [1206, 109],
    [1287, 91],
    [1376, 105],
    [1464, 70],
  ],
};

const LIGHTS: Record<string, Record<Version, Pt[]>> = {
  sea: STRING,
  cabin: STRING,
  studio: STRING,
  igloo: {
    A: [
      [52, 40],
      [125, 81],
      [210, 90],
      [313, 97],
      [416, 101],
      [511, 108],
      [613, 87],
      [730, 103],
      [786, 87],
      [939, 96],
      [1030, 109],
      [1121, 111],
      [1209, 110],
      [1300, 88],
      [1393, 101],
      [1475, 64],
    ],
    B: [
      [64, 87],
      [162, 121],
      [270, 132],
      [374, 123],
      [481, 101],
      [602, 81],
      [718, 56],
      [863, 78],
      [998, 96],
      [1116, 122],
      [1238, 134],
      [1350, 122],
      [1467, 85],
    ],
  },
  rewards: {
    A: [
      [192, 101],
      [255, 112],
      [335, 121],
      [425, 97],
      [519, 113],
      [640, 109],
      [734, 105],
      [839, 121],
      [927, 113],
      [1034, 113],
      [1124, 97],
      [1212, 120],
      [1289, 112],
      [1355, 102],
    ],
    B: [
      [233, 100],
      [332, 85],
      [428, 105],
      [531, 100],
      [627, 85],
      [695, 106],
      [814, 109],
      [902, 88],
      [1045, 85],
      [1116, 105],
      [1212, 104],
      [1310, 94],
    ],
  },
};

/** The platter, seen from the side. */
const PLATTER: Record<string, Record<Version, Oval>> = {
  sea: { A: [297, 570, 50, 12], B: [303, 567, 52, 12] },
  city: { A: [1234, 373, 50, 13], B: [1284, 369, 50, 13] },
  cyber: { A: [304, 569, 56, 12], B: [300, 566, 52, 12] },
  studio: { A: [299, 570, 50, 12], B: [303, 567, 52, 12] },
  cabin: { A: [409, 561, 56, 13], B: [391, 568, 52, 13] },
  igloo: { A: [254, 563, 48, 12], B: [268, 554, 50, 12] },
  space: { A: [283, 484, 64, 14], B: [312, 549, 50, 13] },
};

/** The fire's mouth, or the heater's. */
const FIRE: Record<string, Record<Version, Oval>> = {
  cabin: { A: [208, 600, 46, 62], B: [205, 606, 50, 60] },
  igloo: { A: [444, 678, 40, 52], B: [281, 698, 44, 46] },
};

/** The window's panes it snows behind. */
const SNOW: Record<Version, Box[]> = {
  A: [
    [503, 203, 580, 552],
    [600, 203, 1040, 552],
    [1064, 203, 1092, 552],
  ],
  B: [
    [503, 184, 576, 552],
    [596, 184, 1031, 552],
    [1050, 184, 1086, 552],
  ],
};

/** The igloo's round window. */
const AURORA: Record<Version, Oval> = {
  A: [761, 352, 277, 206],
  B: [762, 370, 270, 235],
};

/** The moon's (or the sun's) path on the water. */
const WATER: Record<Version, Box> = {
  A: [740, 482, 975, 548],
  B: [730, 468, 950, 548],
};

/** Night skies: where stars may come and go. */
const STARS: Record<string, Record<Version, Box[]>> = {
  sea: {
    A: [
      [700, 210, 800, 400],
      [890, 210, 960, 400],
    ],
    B: [
      [700, 195, 790, 330],
      [880, 195, 950, 380],
    ],
  },
  space: { A: [[600, 130, 960, 330]], B: [[620, 200, 930, 320]] },
  rewards: { A: [[975, 165, 1090, 235]], B: [[915, 150, 1040, 230]] },
};

/** City windows at dusk and night. */
const CITY: Record<Version, { windows: Box; beacon: Pt; tv: Oval }> = {
  A: {
    windows: [340, 430, 820, 560],
    beacon: [660, 281],
    tv: [1076, 506, 52, 44],
  },
  B: {
    windows: [490, 430, 950, 550],
    beacon: [793, 275],
    tv: [1156, 510, 58, 44],
  },
};

/** Screens and neon that breathe. */
const GLOWS: Record<string, Record<Version, [Oval, string][]>> = {
  cyber: {
    A: [
      [[1183, 516, 100, 54], "90,120,255"],
      [[421, 550, 22, 66], "255,110,230"],
      [[311, 392, 32, 32], "255,200,120"],
    ],
    B: [
      [[1219, 484, 96, 62], "120,100,255"],
      [[430, 534, 22, 70], "255,110,230"],
      [[347, 256, 36, 36], "255,215,150"],
    ],
  },
  games: {
    A: [
      [[430, 470, 70, 60], "90,220,255"],
      [[163, 450, 90, 90], "255,120,220"],
    ],
    B: [
      [[450, 480, 70, 60], "90,220,255"],
      [[160, 450, 90, 90], "255,120,220"],
    ],
  },
  rewards: {
    A: [[[942, 500, 120, 150], "255,200,110"]],
    B: [[[955, 530, 130, 170], "255,200,110"]],
  },
  studio: {
    A: [[[792, 395, 90, 70], "255,225,150"]],
    B: [[[820, 366, 90, 70], "255,225,150"]],
  },
};

/** Where each cozy room's lamp shines from (its shade, its flame, its
 * neon) and in what colour. Not here: the middle of its box's top part, in
 * the room's own colour (LAMP_RGB). */
const LAMP: Record<string, Record<Version, [Oval, string][]>> = {
  sea: {
    A: [[[1143, 526, 62, 34], "255,168,72"]],
    B: [[[1158, 521, 62, 35], "255,168,72"]],
  },
  city: {
    A: [
      [[1078, 230, 52, 75], "255,70,190"],
      [[1243, 200, 52, 54], "255,150,60"],
    ],
    B: [
      [[1111, 224, 44, 68], "255,80,180"],
      [[1271, 197, 51, 55], "255,160,90"],
    ],
  },
};
const LAMP_RGB: Record<string, string> = {
  studio: "255,200,130",
  cabin: "255,170,80",
  igloo: "255,170,80",
  cyber: "255,80,220",
  space: "255,214,160",
};

/** The servers' lights (cyberpunk). */
const LEDS: Record<Version, Box> = {
  A: [132, 360, 190, 670],
  B: [142, 385, 188, 705],
};

/* ---------------- drawn ---------------- */

const glowing = (
  [x, y, rx, ry]: Oval,
  rgb: string,
  cls: string,
  style = "",
  much = 0.5,
) =>
  `<i class="${cls}" style="${at(x, y, rx * 2, ry * 2)};background:radial-gradient(closest-side,rgba(${rgb},${much}),rgba(${rgb},${(much * 0.4).toFixed(2)}) 55%,rgba(${rgb},0));${style}"></i>`;

function lights(points: Pt[], r: () => number) {
  return points
    .map(([x, y]) =>
      glowing(
        [x, y, 30, 30],
        "255,214,140",
        "lf-bulb",
        `animation-duration:${(3.2 + r() * 3.4).toFixed(2)}s;animation-delay:-${(r() * 6).toFixed(2)}s`,
        0.85,
      ),
    )
    .join("");
}

function fire(o: Oval, r: () => number) {
  const [x, y, rx, ry] = o;
  const sparks = [0, 1, 2, 3, 4]
    .map(
      () =>
        `<i class="lf-spark" style="${at(x + (r() - 0.5) * rx * 1.2, y + ry * 0.5, 4, 4)};animation-duration:${(1.5 + r() * 1.6).toFixed(2)}s;animation-delay:-${(r() * 3).toFixed(2)}s;--dx:${((r() - 0.5) * 26).toFixed(0)}px"></i>`,
    )
    .join("");
  return (
    glowing([x, y, rx * 3.6, ry * 3], "255,140,50", "lf-fire slow", "", 0.34) +
    glowing([x, y + ry * 0.2, rx * 1.1, ry * 1.1], "255,190,90", "lf-fire") +
    sparks
  );
}

function snow(panes: Box[]) {
  return panes
    .map(
      (b) =>
        `<span class="lf-pane" style="${boxed(b)}"><i class="lf-snow"></i><i class="lf-snow near"></i></span>`,
    )
    .join("");
}

function aurora([x, y, rx, ry]: Oval, r: () => number) {
  const bands = [
    ["86,255,170", 0.2, 0.2, 0.42, 9],
    ["120,255,190", 0.52, 0.34, 0.4, 12],
    ["190,110,255", 0.36, 0.02, 0.5, 14],
  ] as const;
  return `<span class="lf-sky" style="${at(x, y, rx * 2, ry * 2)}">${bands
    .map(
      ([rgb, left, top, width, dur]) =>
        `<i class="lf-aurora" style="left:${left * 100}%;top:${top * 100}%;width:${width * 100}%;background:linear-gradient(90deg,rgba(${rgb},0),rgba(${rgb},.5) 30%,rgba(${rgb},.16) 50%,rgba(${rgb},.42) 72%,rgba(${rgb},0));animation-duration:${dur}s;animation-delay:-${(r() * 9).toFixed(1)}s"></i>`,
    )
    .join("")}</span>`;
}

function dots(
  boxes: Box[],
  n: number,
  cls: string,
  size: number,
  r: () => number,
  slow = 1,
) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const [x0, y0, x1, y1] = boxes[i % boxes.length];
    const x = x0 + r() * (x1 - x0);
    const y = y0 + r() * (y1 - y0);
    const k = size * (0.7 + r() * 0.6);
    s += `<i class="${cls}" style="${at(x, y, k, k)};animation-duration:${((2.4 + r() * 4) * slow).toFixed(2)}s;animation-delay:-${(r() * 8).toFixed(2)}s"></i>`;
  }
  return s;
}

/** Glints: short, flat, and wider the nearer (the lower) they are. */
function glints([x0, y0, x1, y1]: Box, n: number, r: () => number) {
  let s = "";
  for (let i = 0; i < n; i++) {
    const k = r();
    const mid = (x0 + x1) / 2;
    const x = mid + (r() - 0.5) * (x1 - x0) * (0.35 + k * 0.65);
    const w = 12 + k * 26 * r() + 4;
    s += `<i class="lf-glint" style="${at(x, y0 + k * (y1 - y0), w, 2.6)};animation-duration:${(1.6 + r() * 2.6).toFixed(2)}s;animation-delay:-${(r() * 4).toFixed(2)}s"></i>`;
  }
  return s;
}

function platter([x, y, rx, ry]: Oval) {
  // A round disc, squashed as the platter is seen, turning inside.
  return `<span class="lf-platter" style="${at(x, y, rx * 2, rx * 2)};transform:scaleY(${(ry / rx).toFixed(3)})"><i></i></span>`;
}

/**
 * The lamp's light. Lit in the picture: a halo around it while it's on, and
 * dark where it shone (the room a touch darker) once it's off. Unlit in the
 * picture (by day): its light, once it's switched on: the shade or the neon
 * glowing, its halo on the wall, the light it throws down, and the room a
 * little warmer. Screened over the picture, as light adds up.
 */
function lampLight(room: string, version: Version, lamp: Box, lit: boolean) {
  const [x0, y0, x1, y1] = lamp;
  const w = x1 - x0;
  const h = y1 - y0;
  const from: [Oval, string][] = LAMP[room]?.[version] ?? [
    [
      [(x0 + x1) / 2, y0 + h * 0.38, w * 0.42, h * 0.26],
      LAMP_RGB[room] ?? "255,206,140",
    ],
  ];
  let s = "";
  for (const [[x, y, rx, ry], rgb] of from) {
    if (!lit) {
      s += glowing([x, y, rx * 1.2, ry * 1.25], rgb, "lf-lamp", "", 0.85);
      s += glowing(
        [x, y, rx * 0.8, ry * 0.7],
        "255,246,226",
        "lf-lamp",
        "",
        0.7,
      );
    }
    s += glowing(
      [x, y, rx * 3.6, ry * 4],
      rgb,
      "lf-lamp",
      "",
      lit ? 0.4 : 0.85,
    );
  }
  if (!lit) {
    const [[x, y, rx, ry], rgb] = from[0];
    // Down from a shade: a pool on what it stands on.
    if (room === "sea")
      s += glowing(
        [x, y + ry * 2.6, rx * 2.2, ry * 1.6],
        rgb,
        "lf-lamp",
        "",
        0.75,
      );
    s += `<i class="lf-lamp lf-wash" style="left:0;top:0;width:100%;height:100%;background:radial-gradient(circle at ${px(x)} ${py(y)},rgba(${rgb},0.8),rgba(${rgb},0.3) 35%,rgba(${rgb},0) 75%)"></i>`;
  } else {
    const cx = (x0 + x1) / 2;
    const cy = (y0 + y1) / 2;
    s += `<span class="lf-off"></span>`;
    s += glowing([cx, cy, w * 1.5, h * 1.35], "18,10,28", "lf-unlit", "", 0.78);
  }
  return s;
}

/** Everything that moves in a cozy room, over its picture. */
export function cozyLife(
  room: string,
  version: Version,
  time: Time,
  lamp: Box,
  /** The lamp is lit in the picture. */
  lit: boolean,
): string {
  const r = rng(room.length * 131 + (version === "A" ? 7 : 19));
  let s = "";
  if (LIGHTS[room]) s += lights(LIGHTS[room][version], r);
  if (room === "cabin") s += snow(SNOW[version]);
  if (room === "igloo") s += aurora(AURORA[version], r);
  if (room === "sea") s += glints(WATER[version], 18, r);
  if (STARS[room] && time === "night")
    s += dots(STARS[room][version], 14, "lf-star", 5, r);
  if (room === "city") {
    const c = CITY[version];
    if (time !== "day") {
      s += dots([c.windows], 18, "lf-window", 5, r, 3);
      s += `<i class="lf-beacon" style="${at(c.beacon[0], c.beacon[1], 22, 22)}"></i>`;
    }
    s += glowing(c.tv, "150,220,255", "lf-tv", "", 0.4);
  }
  if (room === "cyber") s += dots([LEDS[version]], 16, "lf-led", 6, r, 0.5);
  if (room === "studio")
    s += dots([[430, 520, 1100, 900]], 12, "lf-dust", 5, r, 3);
  for (const [o, rgb] of GLOWS[room]?.[version] ?? [])
    s += glowing(o, rgb, "lf-breath", "", 0.36);
  if (FIRE[room]) s += fire(FIRE[room][version], r);
  if (PLATTER[room]) s += platter(PLATTER[room][version]);
  s += lampLight(room, version, lamp, lit);
  return s;
}

/** Everything that moves in the rewards room and the games room. */
export function sideLife(kind: "rewards" | "games", version: Version): string {
  const r = rng(kind.length * 57 + (version === "A" ? 3 : 11));
  let s = "";
  if (LIGHTS[kind]) s += lights(LIGHTS[kind][version], r);
  if (STARS[kind]) s += dots(STARS[kind][version], 8, "lf-star", 4, r);
  for (const [o, rgb] of GLOWS[kind]?.[version] ?? [])
    s += glowing(o, rgb, "lf-breath", "", 0.3);
  return s;
}
