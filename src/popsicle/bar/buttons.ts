import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { type Store } from "@tauri-apps/plugin-store";
import { prefs as popsicleStore } from "@/popsicle/prefs";

/**
 * The buttons a user can put on the bar, right of the mic (which is always
 * there). The order on the bar is the user's; it's saved in the same store
 * as the look, so the bar and Settings → Buttons stay in sync.
 */
export type BarButtonId =
  | "bullets"
  | "map"
  | "clean"
  | "summary"
  | "translate"
  | "folder"
  | "history"
  | "settings"
  | "call"
  | "freezer";

/** Every button, in the order Settings lists the ones not on the bar. */
export const ALL_BUTTONS: BarButtonId[] = [
  "bullets",
  "map",
  "clean",
  "summary",
  "translate",
  "settings",
  "history",
  "folder",
  "call",
  "freezer",
];

/** Out of the box: Bullets, Clean up and Translate, settings and the
 * Freezer (TODO.md «Il primo minuto», fase 4). */
export const DEFAULT_BUTTONS: BarButtonId[] = [
  "bullets",
  "clean",
  "translate",
  "settings",
  "freezer",
];

/** Without a text model the text keys can't work: fewer of them. Bullets
 * stays when the Mac has Apple Intelligence to do it. */
export const keysWithoutTextModel = (appleIntelligence: boolean) =>
  (appleIntelligence
    ? ["bullets", "settings", "freezer"]
    : ["settings", "freezer"]) as BarButtonId[];

/** Set once the Freezer key was added to a bar set up before it existed. */
const FREEZER_KEY_ADDED = "barFreezerKeyAdded";

const STORE_KEY = "barButtons";

function normalize(value: unknown): BarButtonId[] {
  if (!Array.isArray(value)) return DEFAULT_BUTTONS;
  const seen = new Set<BarButtonId>();
  for (const id of value) {
    if (ALL_BUTTONS.includes(id as BarButtonId)) seen.add(id as BarButtonId);
  }
  return grouped([...seen]);
}

/**
 * The bar's two groups, always in this order: first the keys that choose
 * how the next dictation comes out (next to the mic), then the ones that
 * open something (settings, the Freezer, the folder…). Inside each group
 * the order is the user's; a key dragged into the other group goes back to
 * its own.
 */
export function grouped(buttons: BarButtonId[]): BarButtonId[] {
  const text = (id: BarButtonId) =>
    (NOTE_BUTTONS as readonly string[]).includes(id);
  return [...buttons.filter(text), ...buttons.filter((id) => !text(id))];
}

/** Whether `id` is the first of the second group (it gets a separator). */
export const opensGroup = (buttons: BarButtonId[], index: number) =>
  index > 0 &&
  !(NOTE_BUTTONS as readonly string[]).includes(buttons[index]) &&
  (NOTE_BUTTONS as readonly string[]).includes(buttons[index - 1]);

export async function saveButtons(buttons: BarButtonId[]): Promise<void> {
  const store = await popsicleStore();
  await store.set(STORE_KEY, normalize(buttons));
}

async function watchButtons(
  onChange: (buttons: BarButtonId[]) => void,
): Promise<() => void> {
  let store: Store;
  try {
    store = await popsicleStore();
  } catch {
    onChange(DEFAULT_BUTTONS);
    return () => {};
  }
  let buttons = normalize(await store.get(STORE_KEY));
  // A bar set up before the Freezer gets its key once, at the end (it can
  // be taken away like any other).
  if (!(await store.get<boolean>(FREEZER_KEY_ADDED))) {
    await store.set(FREEZER_KEY_ADDED, true);
    if (!buttons.includes("freezer")) {
      buttons = [...buttons, "freezer"];
      await store.set(STORE_KEY, buttons);
    }
  }
  onChange(buttons);
  return store.onKeyChange(STORE_KEY, (value) => onChange(normalize(value)));
}

/** The buttons on the bar, live, and a setter that saves them. */
export function useBarButtons(): [
  BarButtonId[],
  (buttons: BarButtonId[]) => void,
] {
  const [buttons, setButtons] = useState<BarButtonId[]>(DEFAULT_BUTTONS);
  useEffect(() => {
    const stop = watchButtons(setButtons);
    return () => {
      stop.then((s) => s());
    };
  }, []);
  const save = useCallback((wanted: BarButtonId[]) => {
    const next = grouped(wanted);
    setButtons(next);
    saveButtons(next).catch(() => {});
    // The bar made your own: a first-time trophy (popsicle/rewards.rs).
    invoke("popsicle_reward_first", { id: "keys" }).catch(() => {});
  }, []);
  return [buttons, save];
}

/** Mirrors `NoteMode` in src-tauri/src/popsicle/notes.rs. */
export type NoteMode =
  | "plain"
  | "bullets"
  | "map"
  | "clean"
  | "summary"
  | "translate";

/** The buttons that choose how the next dictation comes out (one at a time). */
const NOTE_BUTTONS = [
  "bullets",
  "map",
  "clean",
  "summary",
  "translate",
] as const;

export const isNoteButton = (
  id: BarButtonId,
): id is (typeof NOTE_BUTTONS)[number] =>
  (NOTE_BUTTONS as readonly string[]).includes(id);

/**
 * How the next dictation comes out. Rust owns it (it applies it, and turns
 * it off once the dictation is done); this follows it.
 */
export function useNoteMode(): [NoteMode, (mode: NoteMode) => void] {
  const [mode, setMode] = useState<NoteMode>("plain");
  useEffect(() => {
    invoke<NoteMode>("popsicle_note_mode").then(setMode, () => {});
    const stop = listen<NoteMode>("popsicle-note-mode", ({ payload }) =>
      setMode(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  const change = useCallback((next: NoteMode) => {
    setMode(next);
    invoke("popsicle_set_note_mode", { mode: next }).catch(() => {});
  }, []);
  return [mode, change];
}

/**
 * The mode kept on for every dictation ("Sempre"), or null. Turning that
 * mode off by hand unpins it (Rust, notes.rs).
 */
export function usePinnedMode(): [
  NoteMode | null,
  (mode: NoteMode | null) => void,
] {
  const [pinned, setPinned] = useState<NoteMode | null>(null);
  useEffect(() => {
    invoke<NoteMode | null>("popsicle_note_pinned").then(setPinned, () => {});
    const stop = listen<NoteMode | null>(
      "popsicle-note-pinned",
      ({ payload }) => setPinned(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  const change = useCallback((next: NoteMode | null) => {
    setPinned(next);
    invoke("popsicle_set_note_pinned", { mode: next }).catch(() => {});
  }, []);
  return [pinned, change];
}

/** Pulisci's register: the three dots on its key. */
export type CleanTone = "formal" | "normal" | "friendly";
export const TONES: CleanTone[] = ["formal", "normal", "friendly"];

/** What Traduci can write in (names under popsicle.languages). */
export const TRANSLATE_LANGUAGES = [
  "en",
  "it",
  "fr",
  "es",
  "de",
  "pt",
  "nl",
  "zh",
  "ja",
];

const TONE_KEY = "cleanTone";
const TRANSLATE_KEY = "translateTo";

export interface NotePrefs {
  tone: CleanTone;
  /** null: Rust's default (English, or Italian for an English Popsicle). */
  translateTo: string | null;
}

/**
 * Pulisci's tone and Traduci's language, shared by the bar, the notepad and
 * Settings; Rust reads the same keys when it writes (notes.rs).
 */
export function useNotePrefs(): [
  NotePrefs,
  (patch: Partial<NotePrefs>) => void,
] {
  const [prefs, setPrefs] = useState<NotePrefs>({
    tone: "normal",
    translateTo: null,
  });
  useEffect(() => {
    const stops: (() => void)[] = [];
    let alive = true;
    const tone = (v: unknown): CleanTone =>
      TONES.includes(v as CleanTone) ? (v as CleanTone) : "normal";
    const lang = (v: unknown) =>
      typeof v === "string" && TRANSLATE_LANGUAGES.includes(v) ? v : null;
    popsicleStore()
      .then(async (store) => {
        if (!alive) return;
        setPrefs({
          tone: tone(await store.get(TONE_KEY)),
          translateTo: lang(await store.get(TRANSLATE_KEY)),
        });
        stops.push(
          await store.onKeyChange(TONE_KEY, (v) =>
            setPrefs((p) => ({ ...p, tone: tone(v) })),
          ),
          await store.onKeyChange(TRANSLATE_KEY, (v) =>
            setPrefs((p) => ({ ...p, translateTo: lang(v) })),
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
  const update = useCallback((patch: Partial<NotePrefs>) => {
    setPrefs((p) => ({ ...p, ...patch }));
    popsicleStore()
      .then(async (store) => {
        if (patch.tone) await store.set(TONE_KEY, patch.tone);
        if (patch.translateTo)
          await store.set(TRANSLATE_KEY, patch.translateTo);
      })
      .catch(() => {});
  }, []);
  return [prefs, update];
}

/**
 * Keys coming and going with a show (the bar, and the preview in Settings
 * → Buttons): the keys to draw, with the ones taken away kept a moment
 * where they were, while they go; and the ones just added. The saved keys
 * arriving at start never show; a change made while `skip` is set (then
 * reset) doesn't either. `onMove` runs when the row is about to change
 * width.
 */
export function useKeyMotion(
  buttons: BarButtonId[],
  {
    outMs,
    inMs,
    skip,
    onMove,
  }: {
    outMs: number;
    inMs: number;
    skip?: { current: boolean };
    onMove?: (ms: number) => void;
  },
): {
  shown: BarButtonId[];
  arriving: ReadonlySet<BarButtonId>;
  going: ReadonlySet<BarButtonId>;
} {
  const [gone, setGone] = useState<{ id: BarButtonId; index: number }[]>([]);
  const [came, setCame] = useState<BarButtonId[]>([]);
  const seen = useRef(buttons);
  const loaded = useRef(false);
  const moved = useRef(onMove);
  moved.current = onMove;
  useEffect(() => {
    const prev = seen.current;
    if (prev === buttons) return;
    seen.current = buttons;
    if (!loaded.current) {
      loaded.current = true;
      return;
    }
    if (skip?.current) {
      skip.current = false;
      return;
    }
    const added = buttons.filter((id) => !prev.includes(id));
    const removed = prev.flatMap((id, index) =>
      buttons.includes(id) ? [] : [{ id, index }],
    );
    if (added.length === 0 && removed.length === 0) return;
    moved.current?.(Math.max(inMs, outMs));
    const out = removed.map((g) => g.id);
    setGone((g) => [
      ...g.filter((x) => !added.includes(x.id) && !out.includes(x.id)),
      ...removed,
    ]);
    if (removed.length > 0) {
      window.setTimeout(() => {
        moved.current?.(0);
        setGone((g) => g.filter((x) => !out.includes(x.id)));
      }, outMs);
    }
    if (added.length > 0) {
      setCame((c) => [...c.filter((id) => !added.includes(id)), ...added]);
      window.setTimeout(
        () => setCame((c) => c.filter((id) => !added.includes(id))),
        inMs,
      );
    }
  }, [buttons, inMs, outMs, skip]);
  const shown = useMemo(() => {
    const list = [...buttons];
    for (const g of [...gone].sort((a, b) => a.index - b.index)) {
      if (!list.includes(g.id)) {
        list.splice(Math.min(g.index, list.length), 0, g.id);
      }
    }
    return list;
  }, [buttons, gone]);
  const going = useMemo(
    () => new Set(shown.filter((id) => !buttons.includes(id))),
    [shown, buttons],
  );
  const arriving = useMemo(() => new Set(came), [came]);
  return { shown, arriving, going };
}
