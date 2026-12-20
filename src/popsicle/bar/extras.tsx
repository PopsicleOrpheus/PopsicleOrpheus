import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { invoke } from "@tauri-apps/api/core";
import { BRANDS, type BrandId } from "@/popsicle/brand/themes";
import { barHatOf, putOn } from "@/popsicle/brand/wear";
import { useBuddyWear, wearNow } from "@/popsicle/brand/useBuddyWear";
import { prefs } from "@/popsicle/prefs";

/*
 * Little rewards for using Popsicle every day: hats for the mascot that
 * unlock with the days it has been used (a day counts once something was
 * dictated), and seasonal touches that come by themselves (snow and a Santa
 * hat in December, a witch's hat around Halloween). Chosen in
 * Settings → Bar; drawn on the mic in every style.
 */

export type HatId =
  | "cap"
  | "party"
  | "headphones"
  | "crown"
  | "bat"
  | "hero"
  | "bolt"
  // Costumes that come with a trophy (docs/PREMI.md).
  | "beret"
  | "antenna"
  | "pencil"
  | "operator"
  | "goggles"
  | "nightcap"
  | "shades"
  | "quill";
export type SeasonalHat = "santa" | "witch" | "mask" | "flowers" | "cake";
export type AnyHat = HatId | SeasonalHat;

/** A hat and what it takes: days of use, or a trophy (rewards.rs). */
export interface Hat {
  id: HatId;
  days?: number;
  trophy?: string;
}

/** Each hat and what it takes. */
export const HATS: Hat[] = [
  { id: "cap", days: 3 },
  { id: "party", days: 7 },
  { id: "headphones", days: 14 },
  { id: "crown", days: 30 },
  // Superheroes (original drawings): pointed ears and a cape, a star tiara
  // and a red cape, a winged helmet with a bolt.
  { id: "bat", days: 45 },
  { id: "hero", days: 60 },
  { id: "bolt", days: 90 },
  // Costumes for a feature tried, a milestone, a secret.
  { id: "beret", trophy: "translate" },
  { id: "antenna", trophy: "wake" },
  { id: "pencil", trophy: "notepad" },
  { id: "operator", trophy: "call" },
  { id: "goggles", trophy: "local_model" },
  { id: "nightcap", trophy: "night_owl" },
  { id: "shades", trophy: "saved_1d" },
  { id: "quill", trophy: "words_250k" },
];

/** Whether a hat can be worn: its days are reached, or its trophy won. */
export function hatUnlocked(
  hat: Hat,
  days: number,
  won: ReadonlySet<string>,
): boolean {
  if (hat.trophy) return won.has(hat.trophy);
  return days >= (hat.days ?? 0);
}

/** What the season adds over the bar. */
export type SeasonEffect = "fireworks" | "confetti" | "bee" | "melt";

/** Easter Sunday (Gregorian), for Carnival. */
function easter(year: number): Date {
  const a = year % 19;
  const b = Math.floor(year / 100);
  const c = year % 100;
  const d = Math.floor(b / 4);
  const e = b % 4;
  const f = Math.floor((b + 8) / 25);
  const g = Math.floor((b - f + 1) / 3);
  const h = (19 * a + b - d - g + 15) % 30;
  const i = Math.floor(c / 4);
  const k = c % 4;
  const l = (32 + 2 * e + 2 * i - h - k) % 7;
  const m = Math.floor((a + 11 * h + 22 * l) / 451);
  const month = Math.floor((h + l - 7 * m + 114) / 31);
  const day = ((h + l - 7 * m + 114) % 31) + 1;
  return new Date(year, month - 1, day);
}

const DAY_MS = 24 * 60 * 60 * 1000;

/** Full years since the first day of use, on its anniversary (else 0). */
export function anniversary(
  firstLaunch: string | null | undefined,
  now = new Date(),
): number {
  if (!firstLaunch) return 0;
  const [y, m, d] = firstLaunch.split("-").map(Number);
  if (!y || !m || !d) return 0;
  if (now.getMonth() + 1 !== m || now.getDate() !== d) return 0;
  return Math.max(0, now.getFullYear() - y);
}

const DAYS_KEY = "usageDays";
/**
 * In the builds Paolo and Giacomo run, everything shows as won
 * (rewards.rs, `all_unlocked`): days of use count this many at least, so
 * every hat and look is there to try.
 */
const ALL_DAYS = 400;
const allUnlocked: Promise<boolean> = invoke<boolean>(
  "popsicle_all_unlocked",
).catch(() => false);
const SEASONAL_KEY = "seasonalDecor";
/** Asks the mascot for a cheer (mascot.tsx listens). */
export const CHEER_EVENT = "popsicle-mascot-cheer";

/** What the season brings today: a hat, snow, something over the bar. */
export function season(now = new Date()): {
  hat: AnyHat | null;
  snow: boolean;
  effect: SeasonEffect | null;
} {
  const month = now.getMonth();
  const date = now.getDate();
  // New Year's Eve and Day: a party hat and fireworks.
  if ((month === 11 && date === 31) || (month === 0 && date === 1))
    return { hat: "party", snow: month === 11, effect: "fireworks" };
  if (month === 11) return { hat: "santa", snow: true, effect: null };
  if (month === 9 && date >= 24)
    return { hat: "witch", snow: false, effect: null };
  // Carnival: from Fat Thursday to Shrove Tuesday.
  const today = new Date(now.getFullYear(), month, date).getTime();
  const e = easter(now.getFullYear()).getTime();
  if (today >= e - 52 * DAY_MS && today <= e - 47 * DAY_MS)
    return { hat: "mask", snow: false, effect: "confetti" };
  // Spring: a crown of flowers and a bee.
  if ((month === 2 && date >= 21) || month === 3)
    return { hat: "flowers", snow: false, effect: "bee" };
  // Summer: sunglasses, and the popsicle melts a little.
  if (month === 6 || month === 7)
    return { hat: "shades", snow: false, effect: "melt" };
  return { hat: null, snow: false, effect: null };
}

export interface MascotExtras {
  /** Days Popsicle has been used. */
  days: number;
  hat: HatId | null;
  seasonal: boolean;
}

/** The extras, live (the bar and Settings share them). The hat is the one
 * of what Popsicle wears (brand/wear.ts) that goes on the bar. */
export function useMascotExtras(): [
  MascotExtras,
  (patch: Partial<Pick<MascotExtras, "hat" | "seasonal">>) => void,
] {
  const [wear, setWear] = useBuddyWear();
  // Seasons and surprises are off until you turn them on (Paolo, 1 Dec:
  // not for someone who just downloaded the app).
  const [extras, setExtras] = useState<Omit<MascotExtras, "hat">>({
    days: 0,
    seasonal: false,
  });
  useEffect(() => {
    const stops: (() => void)[] = [];
    let alive = true;
    let all = false;
    const days = (v: unknown) =>
      Math.max(Array.isArray(v) ? v.length : 0, all ? ALL_DAYS : 0);
    prefs()
      .then(async (store) => {
        all = await allUnlocked;
        if (!alive) return;
        setExtras({
          days: days(await store.get(DAYS_KEY)),
          seasonal: (await store.get(SEASONAL_KEY)) === true,
        });
        stops.push(
          await store.onKeyChange(DAYS_KEY, (v) =>
            setExtras((e) => ({ ...e, days: days(v) })),
          ),
          await store.onKeyChange(SEASONAL_KEY, (v) =>
            setExtras((e) => ({ ...e, seasonal: v === true })),
          ),
        );
        if (!alive) stops.forEach((s) => s());
      })
      .catch(() => {});
    return () => {
      alive = false;
      stops.forEach((s) => s());
    };
  }, []);
  const hat = barHatOf(wear) as HatId | null;
  const update = useCallback(
    (patch: Partial<Pick<MascotExtras, "hat" | "seasonal">>) => {
      if ("hat" in patch) {
        const now = barHatOf(wear);
        const off = now ? wear.filter((w) => w !== now) : wear;
        setWear(patch.hat ? putOn(off, patch.hat) : off);
      }
      if ("seasonal" in patch) {
        setExtras((e) => ({ ...e, seasonal: patch.seasonal ?? false }));
        prefs()
          .then((store) => store.set(SEASONAL_KEY, patch.seasonal))
          .catch(() => {});
      }
    },
    [wear, setWear],
  );
  return [{ ...extras, hat }, update];
}

/**
 * Days of use are counted by Popsicle itself (popsicle/usage.rs) on every
 * dictation. The bar calls this when the count goes up: a day that unlocks a
 * hat puts it on, a look is offered; the bar says so and the mascot cheers.
 */
export function useHatUnlocks(
  days: number,
  enabled: boolean,
  /** Says what came with today (a bubble over the bar). */
  onUnlock?: (prize: Prize) => void,
): void {
  const before = useRef<number | null>(null);
  const announce = useRef(onUnlock);
  announce.current = onUnlock;
  useEffect(() => {
    // 0 is also what the bar has before the count is read from disk: not
    // where we start, or the first real reading (7, 14…) would look like a
    // new day, putting the hat back on and announcing it at every launch.
    // No hat or look comes with day 1, so a real 0 lost as a start is fine.
    if (days <= 0) return;
    const was = before.current;
    before.current = days;
    // The first reading is where we start, not a new day.
    if (was === null || days <= was) return;
    const hat = HATS.find((h) => h.days === days);
    // A look is only offered: it changes the whole app, so it's not put on.
    const look = BRANDS.find((b) => b.unlockDays === days);
    if (hat && enabled) {
      wearNow(hat.id).catch(() => {});
      announce.current?.({ kind: "hat", id: hat.id });
    }
    if (look) announce.current?.({ kind: "look", id: look.id });
    if ((hat || look) && enabled) window.dispatchEvent(new Event(CHEER_EVENT));
  }, [days, enabled]);
}

/** Something unlocked: by a day of use, or a trophy (popsicle/rewards.rs;
 * "welcome" is the trophies found in History, `count` of them). */
export type Prize =
  | { kind: "hat"; id: HatId }
  | { kind: "look"; id: BrandId }
  | { kind: "trophy"; id: string; count: number }
  /** The day of the first use came round again: `years` together. */
  | { kind: "anniversary"; years: number };

/**
 * Where the head on the mic key is, from the layout (not the screen): the
 * drawing is centered on the key's face at its CSS size, and the head's box
 * in each drawing is known. The head and the mascot sway, blink, bounce and
 * the key moves on hover: a hat placed from what's on screen at that moment
 * came out askew. Hats are sized and placed from it (bar.css, .pb-hat), so
 * they fit in every style, size and shape of key. Call it when the key's
 * look changes.
 */
export function fitHat(face: HTMLElement | null) {
  const icon = face?.querySelector<SVGSVGElement>("svg.pb-icon, svg.pb-mascot");
  if (!face || !icon || face.offsetWidth === 0) return;
  const css = getComputedStyle(icon);
  const iw = parseFloat(css.width);
  const ih = parseFloat(css.height);
  if (!iw || !ih) return;
  // The head's box in the drawing's own units: [x, y, w, h] of a view box
  // `units` wide (with half the line where it has one).
  const [units, box] = icon.classList.contains("pb-mascot")
    ? [64, [20.5, 8, 23, 36]]
    : icon.classList.contains("pb-micface")
      ? [24, [6.1, 0.9, 11.8, 15.2]]
      : [24, [8.1, 2.1, 7.8, 12]];
  const u = iw / units;
  const left = (face.offsetWidth - iw) / 2;
  const top = (face.offsetHeight - ih) / 2;
  face.style.setProperty(
    "--pb-head-x",
    `${left + (box[0] + box[2] / 2) * u}px`,
  );
  face.style.setProperty("--pb-head-y", `${top + box[1] * u}px`);
  face.style.setProperty("--pb-head-w", `${box[2] * u}px`);
  face.style.setProperty("--pb-head-h", `${box[3] * u}px`);
}

/** A hat drawn over the mic's head, cartoon style (dark outline). */
export function MascotHat({ kind }: { kind: AnyHat }) {
  return (
    <svg
      className="pb-hat"
      data-kind={kind}
      viewBox="0 0 28 20"
      aria-hidden="true"
    >
      {HAT_DRAWINGS[kind]}
    </svg>
  );
}

const INK = "#1d2740";

const HAT_DRAWINGS: Record<AnyHat, ReactNode> = {
  cap: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      <path d="M6 17a8 7.5 0 0 1 16 0z" fill="#2f7bff" />
      <path d="M18 16.2h7.5a1.6 1.6 0 0 1 0 3.2H17z" fill="#1f5fd1" />
      <circle cx="14" cy="9.4" r="1.4" fill="#ffffff" />
    </g>
  ),
  party: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      <path d="M14 2.5 20 18H8z" fill="#ff6fa8" />
      <path d="M11.3 11.5h5.4M9.6 15.5h8.8" stroke="#ffe066" strokeWidth="2" />
      <circle cx="14" cy="2.6" r="2" fill="#ffd23f" />
    </g>
  ),
  headphones: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      <path
        d="M5 15V12a9 9 0 0 1 18 0v3"
        fill="none"
        stroke={INK}
        strokeWidth="2.6"
      />
      <rect x="2.6" y="11.5" width="5" height="7.5" rx="2.2" fill="#ff5a5f" />
      <rect x="20.4" y="11.5" width="5" height="7.5" rx="2.2" fill="#ff5a5f" />
    </g>
  ),
  crown: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      <path d="M5 18 4 7l5.5 4.5L14 4l4.5 7.5L24 7l-1 11z" fill="#ffc531" />
      <circle cx="14" cy="13.5" r="1.6" fill="#ff5a5f" />
      <circle cx="9" cy="14.5" r="1.1" fill="#2f7bff" />
      <circle cx="19" cy="14.5" r="1.1" fill="#2fb35a" />
    </g>
  ),
  bat: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* A cowl over the top of the head, two pointed ears. */}
      <path
        d="M4.5 18.5c0-4 1.6-7.4 4-9.4L8.6 3l4 4.6h2.8L19.4 3l.1 6.1c2.4 2 4 5.4 4 9.4z"
        fill="#2b2d42"
      />
      <path
        d="M10 13.4h8"
        stroke="#ffc531"
        strokeWidth="1.6"
        strokeLinecap="round"
      />
    </g>
  ),
  hero: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* A golden tiara with a red star. */}
      <path
        d="M4 18.6 5 13c3-2.2 6-3.2 9-3.2s6 1 9 3.2l1 5.6z"
        fill="#ffc531"
      />
      <path
        d="m14 9.6 1.4 2.9 3.2.4-2.3 2.2.6 3.1-2.9-1.5-2.9 1.5.6-3.1-2.3-2.2 3.2-.4z"
        fill="#e5383b"
      />
    </g>
  ),
  bolt: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* A helmet with little wings and a bolt. */}
      <path d="M6 18.6a8 8.5 0 0 1 16 0z" fill="#e5383b" />
      <path d="M6.3 14.5 1.5 11.8l1 3.6-1.6 1.4 5 .9z" fill="#ffffff" />
      <path d="m21.7 14.5 4.8-2.7-1 3.6 1.6 1.4-5 .9z" fill="#ffffff" />
      <path
        d="m15.2 9.2-3.4 5h2.6l-1.6 4.4 4.4-5.8h-2.7l1.6-3.6z"
        fill="#ffd23f"
      />
    </g>
  ),
  beret: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* A French beret, a little tilted, with its stalk. */}
      <path
        d="M4 16.5c0-3.8 4.6-6.8 10.6-6.8 5.6 0 9.6 2.6 9.6 5.4 0 1.6-1.4 2.6-3.4 2.6H7.2C5.4 17.7 4 17.4 4 16.5z"
        fill="#d1343e"
      />
      <path d="M14.6 9.8 15 6.6" strokeWidth="1.8" strokeLinecap="round" />
      <path d="M6.5 17.3h15" stroke="#1d2740" strokeWidth="1.4" />
    </g>
  ),
  antenna: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* A headband with a springy antenna and a glowing ball. */}
      <path
        d="M5 18.4a9 6 0 0 1 18 0"
        fill="none"
        strokeWidth="2.4"
        stroke="#7a8296"
      />
      <path
        d="M14 13c-1.6-1.4 1.6-2.4 0-3.8s1.6-2.4 0-3.8"
        fill="none"
        strokeLinecap="round"
      />
      <circle cx="14" cy="3.4" r="2.4" fill="#ff5a5f" />
      <circle cx="13.2" cy="2.7" r=".7" fill="#ffffff" stroke="none" />
    </g>
  ),
  pencil: (
    <g stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
      {/* A pencil resting over the head, as if behind an ear. */}
      <path d="M4 15.5 21 9l2.4 2.6-17 6.5z" fill="#ffc531" />
      <path d="M21 9l3.8-1.2-1.4 3.8z" fill="#f1d3a6" />
      <path d="M24.8 7.8 23.4 11.6" strokeWidth="1" />
      <path d="M4 15.5 6.4 18.1 4.2 18.9 2.6 16.1z" fill="#ff8fb8" />
    </g>
  ),
  operator: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* A switchboard headset: one cup, a mic on a boom. */}
      <path
        d="M5 15V12a9 9 0 0 1 18 0v3"
        fill="none"
        stroke={INK}
        strokeWidth="2.4"
      />
      <rect x="2.6" y="11.5" width="5" height="7.5" rx="2.2" fill="#2f7bff" />
      <path d="M5 19c2 2.6 6 1.6 8 .6" fill="none" strokeLinecap="round" />
      <circle cx="13.8" cy="19.4" r="1.6" fill="#1d2740" />
    </g>
  ),
  goggles: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* Lab goggles pushed up on the forehead. */}
      <path d="M3 15.2h22" stroke="#4a4f63" strokeWidth="2.2" />
      <rect x="5" y="10.5" width="8" height="7" rx="3" fill="#9fe3ff" />
      <rect x="15" y="10.5" width="8" height="7" rx="3" fill="#9fe3ff" />
      <path d="M13 13.5h2" strokeWidth="1.6" />
      <path
        d="M7 12.4l2.4-.8M17 12.4l2.4-.8"
        stroke="#ffffff"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </g>
  ),
  nightcap: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* A droopy nightcap with stripes and a pompom. */}
      <path
        d="M5 17.2C5.6 10 9.6 4.5 16 4.5c3.6 0 6 2.2 6.6 6.4-1.8-1.6-3.6-1.8-5 0-1 1.4-1.4 3.6-1.6 6.3z"
        fill="#6c8cff"
      />
      <path
        d="M9.4 9.4 14 12.6M12.6 5.6l3.8 3"
        stroke="#ffffff"
        strokeWidth="1.3"
      />
      <circle cx="22.6" cy="11.6" r="2.3" fill="#ffffff" />
      <rect x="4" y="15.6" width="14" height="3.6" rx="1.8" fill="#ffffff" />
    </g>
  ),
  shades: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      {/* Sunglasses pushed up on the head. */}
      <path d="M3 13.6h22" stroke="#ff9f1c" strokeWidth="2" />
      <path
        d="M4.6 12.6h8.4l-.8 4.4a2.6 2.6 0 0 1-2.6 2H7.4a2.6 2.6 0 0 1-2.6-2z"
        fill="#1d2740"
      />
      <path
        d="M15 12.6h8.4l-.2 4.4a2.6 2.6 0 0 1-2.6 2h-2.2a2.6 2.6 0 0 1-2.6-2z"
        fill="#1d2740"
      />
      <path
        d="M6.6 14.4l2-.4M17 14.4l2-.4"
        stroke="#9fe3ff"
        strokeWidth="1.2"
        strokeLinecap="round"
      />
    </g>
  ),
  quill: (
    <g stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
      {/* A writer's quill tucked in a band. */}
      <path d="M4.5 18.2h19" stroke="#8a5cd1" strokeWidth="2.4" />
      <path
        d="M16 18.4C15 11 17 5 23.6 1.4 23 8 21 13.6 16 18.4z"
        fill="#ffffff"
      />
      <path d="M16 18.4c2-5.2 4.4-10 7.6-17" fill="none" strokeWidth="1" />
    </g>
  ),
  mask: (
    <g stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
      {/* A Carnival mask, pushed up, with a feather. */}
      <path
        d="M3.5 14c2.6-2.6 6.4-2.8 8.6-.6.9.9 2.9.9 3.8 0 2.2-2.2 6-2 8.6.6-1 3.4-4 5.2-7 4.2-1.4-.4-2.4-1.6-3.5-1.6s-2.1 1.2-3.5 1.6c-3 1-6-.8-7-4.2z"
        fill="#c03dd6"
      />
      <ellipse cx="9" cy="15.4" rx="2.2" ry="1.3" fill="#ffffff" />
      <ellipse cx="19" cy="15.4" rx="2.2" ry="1.3" fill="#ffffff" />
      <path
        d="M22.8 12.6C24 8 26 5 27.4 3.4 26.6 8 25.4 11 24 13z"
        fill="#ffc531"
      />
    </g>
  ),
  flowers: (
    <g stroke={INK} strokeWidth="1.1" strokeLinejoin="round">
      {/* A crown of daisies. */}
      <path
        d="M3.5 17.4c3-1.6 6.6-2.4 10.5-2.4s7.5.8 10.5 2.4"
        fill="none"
        stroke="#5fae47"
        strokeWidth="2"
      />
      {[
        [6, 14.6, "#ffffff"],
        [11, 12.8, "#ff8fb8"],
        [17, 12.8, "#ffffff"],
        [22, 14.6, "#ffd23f"],
      ].map(([x, y, c]) => (
        <g key={x as number}>
          <circle
            cx={x as number}
            cy={y as number}
            r="2.6"
            fill={c as string}
          />
          <circle
            cx={x as number}
            cy={y as number}
            r="1"
            fill="#ffb31a"
            stroke="none"
          />
        </g>
      ))}
    </g>
  ),
  cake: (
    <g stroke={INK} strokeWidth="1.3" strokeLinejoin="round">
      {/* A little birthday cake, candles lit. */}
      <rect x="6" y="11" width="16" height="7.6" rx="2" fill="#ffd6e6" />
      <path
        d="M6 13.6c2 1.4 4 1.4 5.4 0s3.6-1.4 5.2 0 3.6 1.4 5.4 0"
        fill="none"
        stroke="#ff6fa8"
        strokeWidth="1.4"
      />
      {[10, 14, 18].map((x) => (
        <g key={x}>
          <path d={`M${x} 11V7`} stroke="#6c8cff" strokeWidth="1.6" />
          <path
            className="pb-flame"
            d={`M${x} 6.6c-1-1.2-.6-2.4 0-3.4.6 1 1 2.2 0 3.4z`}
            fill="#ffb31a"
            strokeWidth=".8"
          />
        </g>
      ))}
    </g>
  ),
  santa: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      <path
        d="M6 16c.5-7 4.5-12.5 11-12.5 3 0 5.5 2 6 5.5l-3-.6c-1 2.6-1.5 5-1.5 7.6z"
        fill="#e5383b"
      />
      <rect x="4.5" y="14.8" width="16" height="4.4" rx="2.2" fill="#ffffff" />
      <circle cx="23.2" cy="9.4" r="2.4" fill="#ffffff" />
    </g>
  ),
  witch: (
    <g stroke={INK} strokeWidth="1.4" strokeLinejoin="round">
      <ellipse cx="14" cy="17.2" rx="12.5" ry="2.4" fill="#3b2a5c" />
      <path d="M8.5 16.5 13 2.5c.4-1 1.6-.9 1.8.1l3.7 13.9z" fill="#3b2a5c" />
      <path d="M9.2 13.8h9.4" stroke="#ff9f1c" strokeWidth="2.2" />
    </g>
  ),
};

/** Hats that come with a cape, and its color. */
const CAPES: Partial<Record<AnyHat, { fill: string; lining: string }>> = {
  bat: { fill: "#2b2d42", lining: "#6a4cf0" },
  hero: { fill: "#e5383b", lining: "#a11d2a" },
};

/**
 * The cape behind the mascot (with the hats that have one): from its
 * shoulders down, waving a little. Drawn before the mic so it sits behind.
 */
export function MascotCape({ kind }: { kind: AnyHat | null }) {
  const cape = kind ? CAPES[kind] : undefined;
  if (!cape) return null;
  return (
    <svg className="pb-cape" viewBox="0 0 30 22" aria-hidden="true">
      <path
        d="M9 1.5h12c3 6 6.5 12 8 19-3.2-1.6-5.4.6-7.4-.8-2 1.4-4.4-.6-6.6.6-2.2-1.2-4.6.8-6.6-.6-2 1.4-4.2-.8-7.4.8 1.5-7 5-13 8-19z"
        fill={cape.fill}
        stroke={INK}
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M11 2.5c-1.6 5-3 10.5-3.4 16.6M19 2.5c1.6 5 3 10.5 3.4 16.6"
        fill="none"
        stroke={cape.lining}
        strokeWidth="1"
        strokeLinecap="round"
        opacity=".7"
      />
    </svg>
  );
}

/** Snow over the bar (December), and a little snow on its top edge. */
export function Snowfall() {
  return (
    <span className="pb-snow" aria-hidden="true">
      {FLAKES.map((f, i) => (
        <i
          key={i}
          style={{
            ["--x" as string]: `${f.x}%`,
            ["--size" as string]: `${f.size}px`,
            ["--dur" as string]: `${f.dur}s`,
            ["--delay" as string]: `${f.delay}s`,
            ["--drift" as string]: `${f.drift}px`,
          }}
        />
      ))}
    </span>
  );
}

/** Fixed, so the snow doesn't jump on every render. */
const FLAKES = Array.from({ length: 16 }, (_, i) => {
  const r = (n: number) => ((Math.sin(i * 12.9898 + n * 78.233) + 1) / 2) % 1;
  return {
    x: Math.round(r(1) * 100),
    size: 2 + Math.round(r(2) * 3),
    dur: 3.5 + r(3) * 3,
    delay: -r(4) * 6,
    drift: Math.round((r(5) - 0.5) * 16),
  };
});

// ---------- what the season adds over the bar ----------

/** Fixed pseudo-random numbers, so effects don't jump on every render. */
const rnd = (i: number, n: number) =>
  ((Math.sin(i * 12.9898 + n * 78.233) + 1) / 2) % 1;

const CONFETTI_COLORS = ["#ff5a5f", "#ffc531", "#2f7bff", "#2fb35a", "#c03dd6"];

/**
 * Fireworks above the bar (New Year), confetti falling (Carnival, the
 * anniversary), a bee buzzing round (spring), drops falling off the bar as
 * the popsicle melts (summer). bar.css draws them.
 */
export function SeasonEffectView({ kind }: { kind: SeasonEffect }) {
  if (kind === "fireworks") {
    return (
      <span className="pb-effect pb-fireworks" aria-hidden="true">
        {[0, 1, 2].map((i) => (
          <span
            key={i}
            className="pb-burst-fw"
            style={{
              ["--x" as string]: `${18 + i * 32}%`,
              ["--delay" as string]: `${i * 0.9}s`,
              ["--c" as string]: CONFETTI_COLORS[i + 1],
            }}
          >
            {Array.from({ length: 8 }, (_, k) => (
              <i key={k} style={{ ["--a" as string]: `${k * 45}deg` }} />
            ))}
          </span>
        ))}
      </span>
    );
  }
  if (kind === "confetti") {
    return (
      <span className="pb-effect pb-confetti" aria-hidden="true">
        {Array.from({ length: 18 }, (_, i) => (
          <i
            key={i}
            style={{
              ["--x" as string]: `${Math.round(rnd(i, 1) * 100)}%`,
              ["--c" as string]: CONFETTI_COLORS[i % CONFETTI_COLORS.length],
              ["--dur" as string]: `${3 + rnd(i, 2) * 2.5}s`,
              ["--delay" as string]: `${-rnd(i, 3) * 5}s`,
              ["--spin" as string]: `${Math.round(rnd(i, 4) * 720 - 360)}deg`,
            }}
          />
        ))}
      </span>
    );
  }
  if (kind === "bee") {
    return (
      <span className="pb-effect pb-bee" aria-hidden="true">
        <svg viewBox="0 0 20 16">
          <ellipse cx="7" cy="5" rx="4" ry="3" fill="#ffffff" opacity=".85" />
          <ellipse
            cx="12"
            cy="4.5"
            rx="3.6"
            ry="2.8"
            fill="#ffffff"
            opacity=".85"
          />
          <ellipse
            cx="10"
            cy="10"
            rx="6"
            ry="4.4"
            fill="#ffc531"
            stroke="#1d2740"
            strokeWidth="1.2"
          />
          <path d="M8 6.2v7.6M11.4 6v8" stroke="#1d2740" strokeWidth="1.6" />
          <circle cx="15" cy="9" r=".9" fill="#1d2740" />
        </svg>
      </span>
    );
  }
  return (
    <span className="pb-effect pb-melt" aria-hidden="true">
      {[0, 1, 2].map((i) => (
        <i
          key={i}
          style={{
            ["--x" as string]: `${30 + i * 18 + Math.round(rnd(i, 7) * 8)}%`,
            ["--delay" as string]: `${i * 1.3}s`,
          }}
        />
      ))}
    </span>
  );
}

// ---------- surprises ----------

/** A rare little surprise on the bar (one a day at most). */
export type Surprise = "flower" | "sneeze" | "butterfly" | "rainbow";

/** What a surprise draws (the sneeze is the mascot's own, in bar.css). */
export function SurpriseView({ kind }: { kind: Surprise }) {
  if (kind === "flower") {
    return (
      <svg
        className="pb-surprise pb-flower"
        viewBox="0 0 16 22"
        aria-hidden="true"
      >
        <path
          d="M8 21V11"
          stroke="#5fae47"
          strokeWidth="1.6"
          strokeLinecap="round"
        />
        <path d="M8 16c2-2.4 4.2-2.6 5.4-2-1 2-3 2.8-5.4 2z" fill="#5fae47" />
        {[0, 72, 144, 216, 288].map((a) => (
          <ellipse
            key={a}
            cx="8"
            cy="4.2"
            rx="2.4"
            ry="3.4"
            fill="#ff8fb8"
            stroke="#1d2740"
            strokeWidth=".8"
            transform={`rotate(${a} 8 7.6)`}
          />
        ))}
        <circle
          cx="8"
          cy="7.6"
          r="2.2"
          fill="#ffd23f"
          stroke="#1d2740"
          strokeWidth=".8"
        />
      </svg>
    );
  }
  if (kind === "butterfly") {
    return (
      <span className="pb-surprise pb-butterfly" aria-hidden="true">
        <svg viewBox="0 0 22 16">
          <g className="pb-wing pb-wing-l">
            <path
              d="M11 8C7-2 0 1 1.6 6.4 0 11 6 14 11 8z"
              fill="#7b6cff"
              stroke="#1d2740"
              strokeWidth="1"
            />
          </g>
          <g className="pb-wing pb-wing-r">
            <path
              d="M11 8c4-10 11-7 9.4-1.6 1.6 4.6-4.4 7.6-9.4 1.6z"
              fill="#ff8fb8"
              stroke="#1d2740"
              strokeWidth="1"
            />
          </g>
          <path
            d="M11 3.6v9"
            stroke="#1d2740"
            strokeWidth="1.6"
            strokeLinecap="round"
          />
        </svg>
      </span>
    );
  }
  if (kind === "rainbow") {
    return (
      <svg
        className="pb-surprise pb-rainbow"
        viewBox="0 0 120 40"
        aria-hidden="true"
      >
        {["#ff5a5f", "#ff9f1c", "#ffd23f", "#2fb35a", "#2f7bff", "#7b6cff"].map(
          (c, i) => (
            <path
              key={c}
              d={`M${4 + i * 4} 40a${56 - i * 4} ${36 - i * 4} 0 0 1 ${112 - i * 8} 0`}
              fill="none"
              stroke={c}
              strokeWidth="4"
            />
          ),
        )}
      </svg>
    );
  }
  return null;
}

const SURPRISES_KEY = "mascotSurprises";
const SURPRISE_DAY_KEY = "surpriseDay";
const SURPRISES_SEEN_KEY = "surprisesSeen";
/** About one dictation in this many brings a surprise (one a day at most). */
const SURPRISE_ODDS = 18;
/** A rainbow after this many dictations in a day. */
const RAINBOW_AFTER = 20;
const SURPRISE_MS: Record<Surprise, number> = {
  flower: 9000,
  sneeze: 1600,
  butterfly: 5200,
  rainbow: 7000,
};

/**
 * Surprises, now and then after a dictation: a flower on the head, a
 * sneeze, a butterfly across the bar; a rainbow after a busy day. At most
 * one a day; the ones seen are remembered (for the Freezer's album).
 */
export function useSurprise(enabled: boolean): Surprise | null {
  const [surprise, setSurprise] = useState<Surprise | null>(null);
  const today = useRef({ day: "", dictations: 0 });
  useEffect(() => {
    if (!enabled) return;
    let timer: number | undefined;
    const stop = listen<{ outcome: string }>(
      "transcription-complete-event",
      ({ payload }) => {
        if (payload.outcome !== "typed") return;
        const day = new Date().toDateString();
        if (today.current.day !== day) today.current = { day, dictations: 0 };
        today.current.dictations += 1;
        void prefs().then(async (store) => {
          if ((await store.get(SURPRISES_KEY)) !== true) return;
          if ((await store.get(SURPRISE_DAY_KEY)) === day) return;
          const busy = today.current.dictations >= RAINBOW_AFTER;
          let kind: Surprise | null = null;
          if (busy) kind = "rainbow";
          else if (Math.random() < 1 / SURPRISE_ODDS) {
            const pick: Surprise[] = ["flower", "sneeze", "butterfly"];
            kind = pick[Math.floor(Math.random() * pick.length)];
          }
          if (!kind) return;
          await store.set(SURPRISE_DAY_KEY, day);
          const seen = (await store.get<string[]>(SURPRISES_SEEN_KEY)) ?? [];
          if (!seen.includes(kind))
            await store.set(SURPRISES_SEEN_KEY, [...seen, kind]);
          // A moment after the dictation's own nod.
          window.setTimeout(() => {
            setSurprise(kind);
            window.clearTimeout(timer);
            timer = window.setTimeout(
              () => setSurprise(null),
              SURPRISE_MS[kind!],
            );
          }, 1400);
        });
      },
    );
    return () => {
      window.clearTimeout(timer);
      stop.then((s) => s());
    };
  }, [enabled]);
  return surprise;
}

/** Surprises on or off (Settings → Rewards). */
export function useSurprisesSetting(): [boolean, (on: boolean) => void] {
  const [on, setOn] = useState(false);
  useEffect(() => {
    prefs()
      .then(async (store) => setOn((await store.get(SURPRISES_KEY)) === true))
      .catch(() => {});
  }, []);
  const set = useCallback((next: boolean) => {
    setOn(next);
    prefs()
      .then((store) => store.set(SURPRISES_KEY, next))
      .catch(() => {});
  }, []);
  return [on, set];
}
