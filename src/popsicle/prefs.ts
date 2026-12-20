import { useCallback, useEffect, useState } from "react";
import { load, type Store } from "@tauri-apps/plugin-store";

/**
 * popsicle.json: Popsicle's own settings (the bar's look, the mascot, the
 * Freezer, the notepad…), shared by every window and read by Rust too
 * (popsicle/mod.rs `stored_bool` and the like). This is the one place the
 * pages open it: each window opens it once and keeps it.
 */
export const PREFS_FILE = "popsicle.json";

let opening: Promise<Store> | null = null;

/** The store, opened once per window (saved by itself after each change). */
export function prefs(): Promise<Store> {
  if (!opening) {
    opening = load(PREFS_FILE, { autoSave: true, defaults: {} });
    // Failed (the app quitting, a test page without Tauri): try again next time.
    opening.catch(() => {
      opening = null;
    });
  }
  return opening;
}

/** One value, or undefined when it was never set (or can't be read). */
export async function readPref<T>(key: string): Promise<T | undefined> {
  try {
    return await (await prefs()).get<T>(key);
  } catch {
    return undefined;
  }
}

/** Saves one value; the other windows hear it (watchPref). */
export async function writePref(key: string, value: unknown): Promise<void> {
  try {
    await (await prefs()).set(key, value);
  } catch {
    // Nothing to do: the setting stays as it was for next time.
  }
}

/**
 * Calls `apply` with the value now and again whenever it changes, in any
 * window. Returns the way to stop listening.
 */
export async function watchPref<T>(
  key: string,
  apply: (value: T | undefined) => void,
): Promise<() => void> {
  const store = await prefs();
  const stop = await store.onKeyChange<T>(key, apply);
  apply(await store.get<T>(key));
  return stop;
}

/**
 * A setting as React state: `clean` turns whatever is stored (or nothing)
 * into a good value; the setter saves it, and every window follows.
 */
export function usePref<T>(
  key: string,
  clean: (stored: unknown) => T,
): [T, (value: T) => void] {
  const [value, setValue] = useState<T>(() => clean(undefined));
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    watchPref<unknown>(key, (stored) => {
      if (alive) setValue(clean(stored));
    })
      .then((s) => {
        if (alive) stop = s;
        else s();
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
    // `clean` is a plain function of the value: only the key matters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
  const save = useCallback(
    (next: T) => {
      setValue(next);
      void writePref(key, next);
    },
    [key],
  );
  return [value, save];
}
