import { usePref } from "@/popsicle/prefs";

/*
 * How big the Freezer is, and Popsicle in it, chosen in Settings → Bar and
 * look → Mascot: kept in popsicle.json, live in every window. Rust reads
 * "freezerSize" to size the room (popsicle/freezer.rs, `size_scale`).
 */

export type FreezerSize = "small" | "medium" | "large";
export const FREEZER_SIZES: FreezerSize[] = ["small", "medium", "large"];
/** Popsicle in the rooms: medium is a little smaller than it was; small,
 *  the default (Paolo, 23 Nov: too big for the room). */
export const POPSICLE_SCALE: Record<FreezerSize, number> = {
  small: 0.7,
  medium: 0.85,
  large: 1,
};

export const ROOM_KEY = "freezerSize";
export const POPSICLE_KEY = "freezerPopsicleSize";

/** What each size starts at: Popsicle small, the room medium. */
const DEFAULT: Record<string, FreezerSize> = {
  [ROOM_KEY]: "medium",
  [POPSICLE_KEY]: "small",
};

const clean = (v: unknown, key: string): FreezerSize =>
  FREEZER_SIZES.includes(v as FreezerSize) ? (v as FreezerSize) : DEFAULT[key];

/** One of the two sizes, live, and a way to change it. */
export function useFreezerSize(
  key: typeof ROOM_KEY | typeof POPSICLE_KEY,
): [FreezerSize, (size: FreezerSize) => void] {
  return usePref(key, (v) => clean(v, key));
}
