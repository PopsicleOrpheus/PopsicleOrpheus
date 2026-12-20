import type { ReactNode } from "react";
import type { MascotColorId } from "./mascotColor";

/*
 * The looks unlocked by days of use (themes.ts `unlockDays`) dress the
 * mascot up in their theme: the bat gets pointed ears and a cape, Orpheus a
 * laurel wreath and a lyre, the galaxy a planet's ring… Original drawings,
 * cartoon style like the logo (a dark outline), in the logo's units
 * (LOGO.width × LOGO.height, 283 × 400): `back` goes behind the picture,
 * `front` over it (and over the eyes).
 *
 * The drawing, for reference: the body's dome tops out near (118, 6), its
 * sides at x ≈ 32 and 205; the eyes at (88, 147) and (169, 133), so the
 * head leans about 10° left; the mouth 160–205; the left arm 5–45 × 185–255,
 * the right one waving 210–262 × 165–220; the body ends at y ≈ 310, the
 * stick below it.
 */

const INK = "#121316";

export interface Costume {
  back?: ReactNode;
  front?: ReactNode;
}

/** Leaves along a quadratic curve, alternating sides (the laurel). */
function leaves(
  from: [number, number],
  ctrl: [number, number],
  to: [number, number],
  count: number,
): ReactNode[] {
  const out: ReactNode[] = [];
  for (let i = 0; i < count; i++) {
    const t = (i + 0.5) / count;
    const u = 1 - t;
    const x = u * u * from[0] + 2 * u * t * ctrl[0] + t * t * to[0];
    const y = u * u * from[1] + 2 * u * t * ctrl[1] + t * t * to[1];
    // The curve's direction here, and the leaf turned off it.
    const dx = 2 * u * (ctrl[0] - from[0]) + 2 * t * (to[0] - ctrl[0]);
    const dy = 2 * u * (ctrl[1] - from[1]) + 2 * t * (to[1] - ctrl[1]);
    const angle = (Math.atan2(dy, dx) * 180) / Math.PI;
    const side = i % 2 === 0 ? -38 : 38;
    out.push(
      <ellipse
        key={i}
        cx={x}
        cy={y}
        rx={17}
        ry={7.5}
        transform={`rotate(${angle + side} ${x} ${y}) translate(${side > 0 ? 8 : -8} 0)`}
      />,
    );
  }
  return out;
}

/** A four-pointed sparkle. */
const sparkle = (x: number, y: number, r: number, key: string) => (
  <path
    key={key}
    d={`M${x} ${y - r}Q${x + r * 0.22} ${y - r * 0.22} ${x + r} ${y}Q${x + r * 0.22} ${y + r * 0.22} ${x} ${y + r}Q${x - r * 0.22} ${y + r * 0.22} ${x - r} ${y}Q${x - r * 0.22} ${y - r * 0.22} ${x} ${y - r}Z`}
  />
);

/** A watermelon seed: a dark drop with a little shine. */
const seed = (x: number, y: number, turn: number, key: string) => (
  <g key={key} transform={`rotate(${turn} ${x} ${y})`}>
    <path
      d={`M${x} ${y - 9}C${x + 6} ${y - 3} ${x + 6} ${y + 7} ${x} ${y + 8}C${x - 6} ${y + 7} ${x - 6} ${y - 3} ${x} ${y - 9}Z`}
      fill="#1a0f12"
    />
    <ellipse cx={x - 1.6} cy={y - 1} rx={1.4} ry={2.6} fill="#ffffff" />
  </g>
);

const COSTUMES: Partial<Record<MascotColorId, Costume>> = {
  // The night watcher: pointed ears and a cape with a bat-wing hem.
  bat: {
    back: (
      <g stroke={INK} strokeWidth={6} strokeLinejoin="round">
        <path
          d="M48 150C14 205 -2 268 -14 338Q8 320 30 344Q52 322 76 348Q98 324 121 351Q144 326 166 349Q189 324 211 345Q232 322 256 334C246 262 232 200 208 140Z"
          fill="#2b2f39"
        />
        <path
          d="M30 330Q50 250 70 180M210 330Q196 250 186 175"
          fill="none"
          stroke="#41475556"
          strokeWidth={4}
        />
        <path d="M52 48L30 -52L100 14Z" fill="#1a1c21" />
        <path d="M58 32L44 -24L82 12Z" fill="#3a3f4a" stroke="none" />
        <path d="M138 12L212 -58L200 52Z" fill="#1a1c21" />
        <path d="M156 12L198 -28L194 30Z" fill="#3a3f4a" stroke="none" />
      </g>
    ),
  },

  // A golden laurel wreath, and a little lyre in the left hand.
  orpheus: {
    front: (
      <g strokeLinejoin="round">
        <g fill="none" stroke="#2c4a10" strokeWidth={3.5} strokeLinecap="round">
          <path d="M34 86Q52 6 112 2M206 62Q186 -8 126 0" />
        </g>
        <g fill="#7bb33a" stroke="#2c4a10" strokeWidth={2.8}>
          {leaves([34, 86], [52, 6], [112, 2], 8)}
          {leaves([206, 62], [186, -8], [126, 0], 8)}
        </g>
        <circle
          cx={119}
          cy={2}
          r={7}
          fill="#f0c23a"
          stroke={INK}
          strokeWidth={3}
        />
        <g transform="rotate(-14 4 214) translate(4 214) scale(1.18) translate(-4 -214)">
          <path
            d="M-20 168C-38 190 -34 232 -6 246L22 246C48 232 52 190 34 168C30 190 24 208 8 210C-8 208 -16 190 -20 168Z"
            fill="#f0c23a"
            stroke={INK}
            strokeWidth={4.5}
          />
          <path
            d="M-22 172L36 172"
            stroke={INK}
            strokeWidth={5}
            strokeLinecap="round"
          />
          <path
            d="M-4 174V236M8 174V238M20 174V236"
            stroke="#fff3c4"
            strokeWidth={2}
          />
        </g>
      </g>
    ),
  },

  // A planet's ring around it, and sparkles.
  galaxy: {
    back: (
      <g transform="rotate(-12 125 222)">
        <ellipse
          cx={125}
          cy={222}
          rx={152}
          ry={32}
          fill="none"
          stroke={INK}
          strokeWidth={17}
        />
        <ellipse
          cx={125}
          cy={222}
          rx={152}
          ry={32}
          fill="none"
          stroke="#c9b6ff"
          strokeWidth={9}
        />
      </g>
    ),
    front: (
      <>
        <g transform="rotate(-12 125 222)">
          <path
            d="M-27 222A152 32 0 0 0 277 222"
            fill="none"
            stroke={INK}
            strokeWidth={17}
          />
          <path
            d="M-27 222A152 32 0 0 0 277 222"
            fill="none"
            stroke="#c9b6ff"
            strokeWidth={9}
          />
          <path
            d="M10 236A150 30 0 0 0 240 236"
            fill="none"
            stroke="#ffffff99"
            strokeWidth={2.5}
          />
        </g>
        <g fill="#fff3a0" stroke={INK} strokeWidth={3} strokeLinejoin="round">
          {sparkle(-18, 58, 15, "a")}
          {sparkle(262, 26, 12, "b")}
          {sparkle(258, 300, 14, "c")}
          {sparkle(4, 360, 10, "d")}
        </g>
      </>
    ),
  },

  // A knitted beanie with a pom-pom, for the northern nights.
  aurora: {
    front: (
      <g stroke={INK} strokeWidth={5} strokeLinejoin="round">
        <path
          d="M30 84C26 30 70 -14 120 -12C170 -10 208 24 206 62Z"
          fill="#1fbf8f"
        />
        <path
          d="M74 4Q78 40 76 72M118 -10Q122 30 122 66M162 2Q166 34 168 60"
          fill="none"
          stroke="#13866466"
          strokeWidth={4}
        />
        <path d="M24 82L210 52L214 78L28 110Z" fill="#9a6bff" />
        <path
          d="M40 96L60 84M70 92L90 80M100 88L120 76M130 83L150 71M160 78L180 66M190 73L204 65"
          stroke="#c8b0ff"
          strokeWidth={3}
          strokeLinecap="round"
        />
        <circle cx={118} cy={-24} r={19} fill="#e9fff8" />
      </g>
    ),
  },

  // Flames for hair.
  lava: {
    back: (
      <g stroke={INK} strokeWidth={5} strokeLinejoin="round">
        <path
          d="M36 70C22 30 34 0 50 -18C50 4 58 14 66 16C62 -18 80 -46 104 -58C98 -30 110 -12 120 -6C124 -34 144 -50 160 -54C152 -30 160 -10 172 -2C178 -18 190 -26 204 -30C196 -6 208 22 202 60Z"
          fill="#ff6a1a"
        />
        <path
          d="M62 40C56 20 62 6 70 -2C72 12 78 20 86 22C86 4 96 -14 110 -24C108 -6 116 8 126 12C130 -6 142 -18 152 -20C148 -4 154 10 164 16C168 6 176 0 184 -2C180 14 186 30 184 44Z"
          fill="#ffd23a"
          stroke="none"
        />
      </g>
    ),
  },

  // Sunglasses for the evening sun.
  sunset: {
    front: (
      <g
        transform="rotate(-10 129 140)"
        stroke={INK}
        strokeWidth={5}
        strokeLinejoin="round"
      >
        <path
          d="M46 118H206"
          stroke={INK}
          strokeWidth={7}
          strokeLinecap="round"
        />
        <path
          d="M56 118H122C122 150 108 166 88 166C68 166 56 150 56 118Z"
          fill="#2a1240"
        />
        <path
          d="M136 118H202C202 150 190 166 170 166C150 166 136 150 136 118Z"
          fill="#2a1240"
        />
        <path
          d="M68 128L84 128M148 128L164 128"
          stroke="#ff8fb4"
          strokeWidth={4}
          strokeLinecap="round"
        />
        <path
          d="M74 146L90 132M154 146L170 132"
          stroke="#ffffff55"
          strokeWidth={3}
          strokeLinecap="round"
        />
      </g>
    ),
  },

  // Seeds, out of the face's way.
  watermelon: {
    front: (
      <>
        {seed(72, 66, -14, "a")}
        {seed(150, 52, 10, "b")}
        {seed(112, 92, -4, "c")}
        {seed(56, 198, -20, "d")}
        {seed(78, 258, -10, "e")}
        {seed(124, 284, 6, "f")}
        {seed(168, 264, 14, "g")}
        {seed(198, 228, 18, "h")}
      </>
    ),
  },
};

/** The look's costume, if it has one. */
export function costumeOf(id: MascotColorId | null | undefined): Costume {
  return (id && COSTUMES[id]) || {};
}
