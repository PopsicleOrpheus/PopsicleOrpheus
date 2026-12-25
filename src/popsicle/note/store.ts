import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { load, type Store } from "@tauri-apps/plugin-store";

/**
 * Notes live in the app's data folder (`popsicle-notes.json`): the saved
 * ones, and the draft the notepad is showing, so nothing is lost when it
 * closes or the app quits. Shared by the notepad and Settings → Saved notes.
 */
const FILE = "popsicle-notes.json";
const NOTES_KEY = "notes";
const DRAFT_KEY = "draft";
/** The notes open as tabs in the notepad, and which one is on the page. */
const TABS_KEY = "tabs";
/** Settings → Saved notes: keep every note, instead of letting old ones go. */
const KEEP_KEY = "keepNotes";

/** A note nobody has changed for this long goes (unless kept or open). */
export const NOTE_DAYS = 30;
const DAY_MS = 24 * 60 * 60 * 1000;

export interface SavedNote {
  id: string;
  title: string;
  text: string;
  createdAt: number;
  updatedAt: number;
  /** Its Markdown copy in ~/Documents/PopsicleOrpheus/Notes (file name). */
  file?: string;
  /** A call's transcript with times, kept apart from the text. */
  transcript?: string;
}

export interface NoteDraft {
  /** The saved note it is a copy of, if any. */
  id: string | null;
  title: string;
  text: string;
  /** Changed since it was last saved (or opened). */
  dirty: boolean;
  /** Which window wrote it, so a window ignores its own echo. */
  origin?: "note" | "settings";
  /** A call's transcript with times (the Transcript key shows it). */
  transcript?: string;
}

/** A tab of the notepad: a note being worked on, saved or not yet. */
export interface NoteTab extends NoteDraft {
  tab: string;
}

/** The notepad's tabs. The one on the page lives in the draft (DRAFT_KEY). */
export interface NoteTabs {
  list: NoteTab[];
  active: string;
}

export const EMPTY_DRAFT: NoteDraft = {
  id: null,
  title: "",
  text: "",
  dirty: false,
};

const open = () => load(FILE, { autoSave: true, defaults: {} });

function normalizeNotes(value: unknown): SavedNote[] {
  if (!Array.isArray(value)) return [];
  return value.filter(
    (n): n is SavedNote =>
      !!n &&
      typeof n.id === "string" &&
      typeof n.text === "string" &&
      typeof n.title === "string",
  );
}

function normalizeDraft(value: unknown): NoteDraft {
  if (!value || typeof value !== "object") return EMPTY_DRAFT;
  const d = value as Partial<NoteDraft>;
  return {
    id: typeof d.id === "string" ? d.id : null,
    title: typeof d.title === "string" ? d.title : "",
    text: typeof d.text === "string" ? d.text : "",
    dirty: d.dirty === true,
    origin: d.origin,
    transcript: typeof d.transcript === "string" ? d.transcript : undefined,
  };
}

function normalizeTabs(value: unknown): NoteTabs | null {
  if (!value || typeof value !== "object") return null;
  const v = value as { list?: unknown; active?: unknown };
  if (!Array.isArray(v.list)) return null;
  const list: NoteTab[] = v.list
    .filter(
      (t): t is { tab: string } =>
        !!t && typeof t === "object" && typeof t.tab === "string",
    )
    .map((t) => ({ ...normalizeDraft(t), origin: undefined, tab: t.tab }));
  if (!list.length) return null;
  const active =
    typeof v.active === "string" && list.some((t) => t.tab === v.active)
      ? v.active
      : list[0].tab;
  return { list, active };
}

export const newTabId = () => crypto.randomUUID();

export async function loadTabs(): Promise<NoteTabs | null> {
  try {
    return normalizeTabs(await (await open()).get(TABS_KEY));
  } catch {
    return null;
  }
}

export async function saveTabs(tabs: NoteTabs): Promise<void> {
  await (await open()).set(TABS_KEY, tabs);
}

/** A note's title, or its first line when it has none. */
export function displayTitle(note: { title: string; text: string }) {
  const title = note.title.trim();
  if (title) return title;
  const line = note.text.trim().split("\n")[0] ?? "";
  return line.length > 60 ? `${line.slice(0, 57)}…` : line;
}

export async function loadDraft(): Promise<NoteDraft> {
  try {
    return normalizeDraft(await (await open()).get(DRAFT_KEY));
  } catch {
    return EMPTY_DRAFT;
  }
}

export async function saveDraft(draft: NoteDraft): Promise<void> {
  await (await open()).set(DRAFT_KEY, draft);
}

export async function watchDraft(
  onChange: (draft: NoteDraft) => void,
): Promise<() => void> {
  let store: Store;
  try {
    store = await open();
  } catch {
    return () => {};
  }
  return store.onKeyChange(DRAFT_KEY, (value) =>
    onChange(normalizeDraft(value)),
  );
}

/**
 * Changes to the list of notes, one at a time in this window: each reads the
 * list and writes it back, and two at once wrote back what the other had
 * just changed (a note lost, or a new note saved twice). Other windows'
 * changes can still land between the read and the write; each job reads
 * the list right before writing it, so that gap is two calls short.
 */
let listQueue: Promise<unknown> = Promise.resolve();
function inTurn<T>(job: () => Promise<T>): Promise<T> {
  const run = listQueue.then(job, job);
  listQueue = run.catch(() => undefined);
  return run;
}

/** Saves the draft as a note (a new one, or over the one it came from). */
export function saveNote(draft: NoteDraft): Promise<SavedNote> {
  return inTurn(() => saveNoteNow(draft));
}

async function saveNoteNow(draft: NoteDraft): Promise<SavedNote> {
  const store = await open();
  const notes = normalizeNotes(await store.get(NOTES_KEY));
  const now = Date.now();
  const existing = draft.id ? notes.find((n) => n.id === draft.id) : undefined;
  const note: SavedNote = {
    id: existing?.id ?? crypto.randomUUID(),
    title: draft.title.trim(),
    text: draft.text,
    createdAt: existing?.createdAt ?? now,
    updatedAt: now,
    file: existing?.file,
    transcript: draft.transcript ?? existing?.transcript,
  };
  // Also as a Markdown file in Documents, renamed when the title changes.
  // The app's copy is what counts: a failure here doesn't stop the save.
  try {
    note.file = await invoke<string>("popsicle_note_write_md", {
      title: note.title,
      text: note.text,
      createdAt: note.createdAt,
      previous: note.file ?? null,
    });
  } catch (e) {
    console.warn("Popsicle: couldn't write the note's Markdown copy", e);
  }
  // The list as it is now (the Markdown copy took a moment).
  const latest = normalizeNotes(await store.get(NOTES_KEY));
  const rest = latest.filter((n) => n.id !== note.id);
  await store.set(NOTES_KEY, [note, ...rest]);
  return note;
}

export function deleteNote(id: string): Promise<void> {
  return inTurn(async () => {
    const store = await open();
    const notes = normalizeNotes(await store.get(NOTES_KEY));
    await store.set(
      NOTES_KEY,
      notes.filter((n) => n.id !== id),
    );
  });
}

/** Every saved note goes (Settings → Saved notes → Delete all). Their
 * Markdown copies in Documents stay. */
export function deleteAllNotes(): Promise<void> {
  return inTurn(async () => {
    await (await open()).set(NOTES_KEY, []);
  });
}

/**
 * Notes nobody has changed for NOTE_DAYS go, unless every note is kept
 * (Settings) or it's open in the notepad. Their Markdown copies in
 * Documents stay. Returns how many went.
 */
export function pruneOldNotes(now = Date.now()): Promise<number> {
  return inTurn(() => pruneNow(now));
}

async function pruneNow(now: number): Promise<number> {
  const store = await open();
  if ((await store.get(KEEP_KEY)) === true) return 0;
  const openIds = new Set<string>();
  const draft = normalizeDraft(await store.get(DRAFT_KEY));
  if (draft.id) openIds.add(draft.id);
  for (const tab of normalizeTabs(await store.get(TABS_KEY))?.list ?? []) {
    if (tab.id) openIds.add(tab.id);
  }
  const cutoff = now - NOTE_DAYS * DAY_MS;
  // Read last, right before it's written back.
  const notes = normalizeNotes(await store.get(NOTES_KEY));
  const kept = notes.filter(
    (n) => openIds.has(n.id) || !(n.updatedAt < cutoff),
  );
  if (kept.length === notes.length) return 0;
  await store.set(NOTES_KEY, kept);
  return notes.length - kept.length;
}

/** Keep every note forever (Settings → Saved notes), live. */
export function useKeepNotes(): [boolean, (keep: boolean) => void] {
  const [keep, setKeep] = useState(false);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    open()
      .then(async (store) => {
        if (!alive) return;
        setKeep((await store.get(KEEP_KEY)) === true);
        stop = await store.onKeyChange(KEEP_KEY, (value) =>
          setKeep(value === true),
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
  const change = useCallback((next: boolean) => {
    setKeep(next);
    open()
      .then((store) => store.set(KEEP_KEY, next))
      .catch(() => {});
  }, []);
  return [keep, change];
}

/** The saved notes, newest first, live. */
export function useSavedNotes(): SavedNote[] {
  const [notes, setNotes] = useState<SavedNote[]>([]);
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    open()
      .then(async (store) => {
        if (!alive) return;
        setNotes(normalizeNotes(await store.get(NOTES_KEY)));
        stop = await store.onKeyChange(NOTES_KEY, (value) =>
          setNotes(normalizeNotes(value)),
        );
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
  return [...notes].sort((a, b) => b.updatedAt - a.updatedAt);
}

/** Whether the notepad is open; Rust owns it. */
export function useNoteOpen(): [boolean, (open: boolean) => void] {
  const [isOpen, setIsOpen] = useState(false);
  useEffect(() => {
    invoke<boolean>("popsicle_note_is_open").then(setIsOpen, () => {});
    const stop = listen<boolean>("popsicle-note-open", ({ payload }) =>
      setIsOpen(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  const change = useCallback((next: boolean) => {
    setIsOpen(next);
    invoke("popsicle_note_set_open", { open: next }).catch(() => {});
  }, []);
  return [isOpen, change];
}
