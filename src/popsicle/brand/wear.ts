/*
 * What Popsicle wears, without the 3D: the things, their places (one thing
 * per place) and the order they're chosen in. Shared by the bar (its hat on
 * the mic key, bar/extras.tsx) and the 3D Popsicle (popsicle3dWear.ts), so
 * one choice dresses both; light, so the bar doesn't load three.js.
 */

export type Slot = "head" | "face" | "ears" | "neck" | "around";

export type WearId =
  | "cap"
  | "party"
  | "crown"
  | "headphones"
  | "shades"
  | "scarf"
  | "laurel"
  | "batEars"
  | "galaxyRing"
  // The bar's other hats (popsicle3dHats.ts).
  | "bat"
  | "hero"
  | "bolt"
  | "beret"
  | "antenna"
  | "pencil"
  | "operator"
  | "goggles"
  | "nightcap"
  | "quill"
  // The seasons'.
  | "santa"
  | "witch"
  | "mask"
  | "flowers"
  | "cake";

export const SLOT_OF: Record<WearId, Slot> = {
  cap: "head",
  party: "head",
  crown: "head",
  laurel: "head",
  batEars: "head",
  headphones: "ears",
  shades: "face",
  scarf: "neck",
  galaxyRing: "around",
  bat: "head",
  hero: "head",
  bolt: "head",
  beret: "head",
  antenna: "head",
  pencil: "ears",
  operator: "ears",
  goggles: "face",
  nightcap: "head",
  quill: "head",
  santa: "head",
  witch: "head",
  mask: "face",
  flowers: "head",
  cake: "head",
};

/** The ones to choose (the others come with a look). */
export const WARDROBE: WearId[] = [
  "cap",
  "party",
  "crown",
  "beret",
  "nightcap",
  "quill",
  "antenna",
  "bat",
  "hero",
  "bolt",
  "shades",
  "goggles",
  "headphones",
  "operator",
  "pencil",
  "scarf",
];

/** What the seasons bring (bar/extras.tsx `season`). */
export const SEASONAL: WearId[] = ["santa", "witch", "mask", "flowers", "cake"];

const ON_THE_BAR: WearId[] = [
  "cap",
  "party",
  "headphones",
  "crown",
  "bat",
  "hero",
  "bolt",
  "beret",
  "antenna",
  "pencil",
  "operator",
  "goggles",
  "nightcap",
  "shades",
  "quill",
];

/** The one the bar's mic key wears from `wear`: what's on its head, or
 * else the first thing it has as a hat (shades, headphones…); the scarf
 * isn't one. */
export function barHatOf(wear: WearId[]): WearId | null {
  const hats = wear.filter((w) => ON_THE_BAR.includes(w));
  return hats.find((w) => SLOT_OF[w] === "head") ?? hats[0] ?? null;
}

/** `wear` with `id` put on (whatever was in its place comes off). */
export function putOn(wear: WearId[], id: WearId): WearId[] {
  return [...wear.filter((w) => SLOT_OF[w] !== SLOT_OF[id]), id];
}

/** What it has on with the season's thing (`season`), which goes on only
 * where nothing was chosen. */
export function withSeason(wear: WearId[], season: WearId | null): WearId[] {
  if (!season || wear.some((w) => SLOT_OF[w] === SLOT_OF[season])) return wear;
  return [...wear, season];
}

/** Only known things, one per place. */
export function cleanWear(value: unknown): WearId[] {
  if (!Array.isArray(value)) return [];
  const seen = new Set<string>();
  return value.filter((v): v is WearId => {
    if (typeof v !== "string" || !(v in SLOT_OF)) return false;
    const slot = SLOT_OF[v as WearId];
    if (seen.has(slot)) return false;
    seen.add(slot);
    return true;
  });
}

/** In popsicle.json. */
export const WEAR_KEY = "buddyWear";
