import { useCallback, useEffect, useState } from "react";
import { SLOT_OF, WEAR_KEY, cleanWear, type WearId } from "./wear";
import { prefs } from "@/popsicle/prefs";

/*
 * What Popsicle wears, on the bar and on the screen alike (wear.ts): one
 * thing per place, chosen in the Freezer's wardrobe (Wardrobe3D.tsx), kept
 * in popsicle.json ("buddyWear") and live in every window that shows it.
 * The bar used to keep its own hat ("mascotHat"): the first time, that's
 * what it wears.
 */

const OLD_HAT_KEY = "mascotHat";

export function useBuddyWear(): [WearId[], (items: WearId[]) => void] {
  const [wear, setWear] = useState<WearId[]>([]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    prefs()
      .then(async (store) => {
        if (!alive) return;
        let saved = await store.get(WEAR_KEY);
        if (saved === undefined || saved === null) {
          const old = await store.get(OLD_HAT_KEY);
          saved = typeof old === "string" && old in SLOT_OF ? [old] : [];
          await store.set(WEAR_KEY, saved);
        }
        setWear(cleanWear(saved));
        const off = await store.onKeyChange(WEAR_KEY, (v) =>
          setWear(cleanWear(v)),
        );
        if (alive) stop = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
  const choose = useCallback((items: WearId[]) => {
    const next = cleanWear(items);
    setWear(next);
    prefs()
      .then((store) => store.set(WEAR_KEY, next))
      .catch(() => {});
  }, []);
  return [wear, choose];
}

/** Puts `id` on, from outside React (a hat unlocked by a day of use). */
export async function wearNow(id: WearId): Promise<void> {
  const store = await prefs();
  const now = cleanWear(await store.get(WEAR_KEY));
  await store.set(WEAR_KEY, [
    ...now.filter((w) => SLOT_OF[w] !== SLOT_OF[id]),
    id,
  ]);
}
