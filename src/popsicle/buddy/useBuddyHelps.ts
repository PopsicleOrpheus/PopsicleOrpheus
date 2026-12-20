import { usePref } from "@/popsicle/prefs";

/*
 * "Popsicle si arrabbia se scrivi a mano" (Settings → Bar and look →
 * Mascot): Popsicle on the screen gets grumpy while you type by hand
 * (popsicle/habits.rs) and says how much dictating would have saved. On by
 * default; kept in popsicle.json ("buddyHelps"), live in every window.
 */

const KEY = "buddyHelps";

const isOn = (stored: unknown) => stored !== false;

export function useBuddyHelps(): [boolean, (on: boolean) => void] {
  return usePref(KEY, isOn);
}
