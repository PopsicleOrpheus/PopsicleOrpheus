import { usePref } from "@/popsicle/prefs";

/*
 * How big Popsicle is on the screen (buddy/), chosen in Settings → Bar and
 * look → Mascot: kept in popsicle.json ("buddySize"), live in every window.
 * Rust reads the same key for its physics (popsicle/buddy.rs, `scale_of`).
 */

export type BuddySize = "small" | "medium" | "large";
export const BUDDY_SIZES: BuddySize[] = ["small", "medium", "large"];
/** How many times the medium size. Match buddy.rs `scale_of`. */
export const BUDDY_SCALE: Record<BuddySize, number> = {
  small: 0.8,
  medium: 1,
  large: 1.3,
};

const KEY = "buddySize";

const clean = (v: unknown): BuddySize =>
  BUDDY_SIZES.includes(v as BuddySize) ? (v as BuddySize) : "medium";

export function useBuddySize(): [BuddySize, (size: BuddySize) => void] {
  return usePref(KEY, clean);
}
