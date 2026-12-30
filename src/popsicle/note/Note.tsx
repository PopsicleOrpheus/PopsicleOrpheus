import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import {
  Bookmark,
  Copy,
  History,
  Languages,
  List,
  MessagesSquare,
  Network,
  Pencil,
  Plus,
  RefreshCw,
  ScrollText,
  Sparkles,
  X,
} from "lucide-react";
import {
  commands,
  type HistoryEntry,
  type NoteStyle,
  type RecordingStateEvent,
} from "@/bindings";
import { Mascot } from "@/popsicle/bar/icons";
import { WordsPanel } from "./Words";
import {
  applyAppearance,
  resolveColors,
  showsOnWhite,
  useSystemDark,
  watchAppearance,
} from "@/popsicle/bar/appearance";
import {
  EMPTY_DRAFT,
  displayTitle,
  loadDraft,
  loadTabs,
  newTabId,
  saveDraft,
  saveTabs,
  deleteNote,
  saveNote,
  watchDraft,
  type NoteDraft,
  type NoteTab,
} from "./store";
import { TRANSLATE_LANGUAGES, useNotePrefs } from "@/popsicle/bar/buttons";
import { playPress } from "@/popsicle/bar/sound";
import { prefs } from "@/popsicle/prefs";

/** A status line message; `undo` adds an "Undo" link after it. */
interface Status {
  text: string;
  undo?: boolean;
  tone?: "ok" | "error";
}

const STATUS_MS = 4000;

interface KeyProps {
  label: string;
  hint?: string;
  accent?: boolean;
  active?: boolean;
  disabled?: boolean;
  /** It opens a menu: whether that's open now. */
  menuOpen?: boolean;
  onPress: () => void;
  onHint: (hint: string | null) => void;
  children: ReactNode;
}

/** A small 3D key, like the bar's, on paper. */
function Key({
  label,
  hint,
  accent,
  active,
  disabled,
  menuOpen,
  onPress,
  onHint,
  children,
}: KeyProps) {
  return (
    <button
      type="button"
      className="pn-key"
      data-accent={accent}
      data-active={active}
      disabled={disabled}
      aria-haspopup={menuOpen === undefined ? undefined : "menu"}
      aria-expanded={menuOpen}
      aria-label={label}
      title={label}
      onPointerEnter={() => onHint(hint ?? label)}
      onPointerLeave={() => onHint(null)}
      onClick={() => {
        playPress(
          menuOpen === undefined ? "default" : menuOpen ? "shrink" : "grow",
        );
        onPress();
      }}
    >
      <span className="pn-key-face">{children}</span>
    </button>
  );
}

const ICON = { size: 16, strokeWidth: 2 } as const;

/** Autosave after this long without typing. */
const AUTOSAVE_MS = 900;

/**
 * Whether `next` is a rewrite of `prev` rather than an edit: less than a
 * third of the old text is still there at the start and end. Short notes
 * never count, so small fixes don't spawn new notes.
 */
function looksRewritten(prev: string, next: string): boolean {
  if (prev.trim().length < 20) return false;
  let start = 0;
  while (
    start < prev.length &&
    start < next.length &&
    prev[start] === next[start]
  )
    start++;
  let end = 0;
  while (
    end < prev.length - start &&
    end < next.length - start &&
    prev[prev.length - 1 - end] === next[next.length - 1 - end]
  )
    end++;
  return (start + end) / prev.length < 0.3;
}

/** When an entry was dictated, short: "14:05" today, else "12 Mar". */
function when(timestamp: number, language: string) {
  const date = new Date(timestamp * 1000);
  const today = new Date().toDateString() === date.toDateString();
  return today
    ? date.toLocaleTimeString(language, { hour: "2-digit", minute: "2-digit" })
    : date.toLocaleDateString(language, { day: "numeric", month: "short" });
}

/**
 * The notepad: a blank page under the bar. Dictations are written in here
 * while it is open; the keys at the bottom reorganize the text, copy it,
 * bring in a past dictation and save it to Saved notes.
 */
/**
 * Resting on the bar, as wide as it (popsicle/notepad.rs,
 * docs/mockups/note-larghe.html A): flat at the bottom, sitting on the pill.
 * Off when there's no room over the bar or it's the mini bar: then the
 * page floats as before.
 */
function useNoteDock() {
  useEffect(() => {
    const apply = (d: { docked: boolean; slot: number }) => {
      const root = document.documentElement;
      if (d.docked) root.dataset.dock = "bar";
      else delete root.dataset.dock;
      root.style.setProperty("--pn-slot", `${d.slot}px`);
    };
    invoke<{ docked: boolean; slot: number }>("popsicle_note_dock")
      .then(apply)
      .catch(() => {});
    const stop = listen<{ docked: boolean; slot: number }>(
      "popsicle-note-dock",
      ({ payload }) => apply(payload),
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
}

/** The bar's colors, for the keys and the mascot on the page. */
function useBarColors() {
  const systemDark = useSystemDark();
  useEffect(() => {
    const stop = watchAppearance((a) => {
      applyAppearance(a, systemDark);
      // Popsicle: the page takes the bar's style (note.css), or stays the
      // white sheet. Glass follows macOS light/dark like the bar's.
      const noteStyle = !a.noteFollowsBar
        ? "paper"
        : a.style === "glass" && a.glassAdaptive && systemDark
          ? "glass-dark"
          : a.style;
      document.documentElement.dataset.noteStyle = noteStyle;
      const darkPage = noteStyle === "glass-dark";
      // The caret takes the mic's color when it shows on the page (not
      // Isola's near-white mic on white), else the text's.
      const accent = resolveColors(a, systemDark).mascotBackground;
      const visible = darkPage ? !showsOnWhite(accent) : showsOnWhite(accent);
      const root = document.documentElement.style;
      root.setProperty("--pn-caret", visible ? accent : "var(--pn-ink)");
      // The same for what must stand out on white (the words tab, its
      // buttons): the mic's colors, or the text's.
      root.setProperty("--pn-strong", visible ? accent : "var(--pn-ink)");
      root.setProperty(
        "--pn-strong-ink",
        visible ? "var(--pn-accent-ink)" : "var(--pn-paper)",
      );
      // Keys that are on (Save, the mode at work) and the thinking mascot
      // too: in the text's color when the mic's doesn't show on the page
      // (Isola's white mic on its white page).
      for (const [name, value] of [
        ["--pn-accent", "var(--pn-ink)"],
        ["--pn-accent-edge", "var(--pn-ink)"],
        ["--pn-accent-ink", "var(--pn-paper)"],
      ]) {
        if (visible) root.removeProperty(name);
        else root.setProperty(name, value);
      }
    });
    return () => {
      stop.then((s) => s());
    };
  }, [systemDark]);
}

/** Scrolls the page to the end of the text, quickly (a few frames). */
function scrollToEnd(el: HTMLTextAreaElement) {
  const from = el.scrollTop;
  const to = el.scrollHeight - el.clientHeight;
  if (to - from < 2) return;
  const start = performance.now();
  const DURATION = 160;
  const step = (now: number) => {
    const t = Math.min(1, (now - start) / DURATION);
    // Fast at first, settling at the end.
    el.scrollTop = from + (to - from) * (1 - Math.pow(1 - t, 3));
    if (t < 1) requestAnimationFrame(step);
  };
  requestAnimationFrame(step);
}

/**
 * A click on the page under the last line of text puts the caret at the
 * end, ready to go on writing (not wherever the browser guessed).
 */
function caretToEndIfBelowText(el: HTMLTextAreaElement, clientY: number) {
  if (el.selectionStart !== el.selectionEnd || !el.value) return;
  // The text's own height: measured with the box squeezed to nothing.
  const height = el.style.height;
  el.style.height = "0px";
  const textHeight = el.scrollHeight;
  el.style.height = height;
  const padding = parseFloat(getComputedStyle(el).paddingBottom) || 0;
  const y = clientY - el.getBoundingClientRect().top + el.scrollTop;
  if (y > textHeight - padding) {
    const end = el.value.length;
    el.setSelectionRange(end, end);
    scrollToEnd(el);
  }
}

/** The text's size on the page, chosen in Settings → Bar → Notepad
 * ("noteTextSize" in popsicle.json), live. */

/** `true` in popsicle.json once the notepad has said what it's for. */
const FIRST_VISIT_KEY = "notepadFirstVisit";

/** The first opening outside the guide (marked as seen then). */
async function firstVisit(): Promise<boolean> {
  try {
    const store = await prefs();
    if (await store.get<boolean>(FIRST_VISIT_KEY)) return false;
    if (await invoke<boolean>("popsicle_guide_running")) return false;
    await store.set(FIRST_VISIT_KEY, true);
    return true;
  } catch {
    return false;
  }
}

export const NOTE_TEXT_KEY = "noteTextSize";
function useNoteTextSize() {
  useEffect(() => {
    const root = document.documentElement;
    const apply = (size: number | null | undefined) => {
      if (typeof size === "number" && size >= 11 && size <= 24)
        root.style.setProperty("--pn-text-size", `${size}px`);
      else root.style.removeProperty("--pn-text-size");
    };
    let stop: (() => void) | undefined;
    let alive = true;
    prefs()
      .then(async (store) => {
        apply(await store.get<number>(NOTE_TEXT_KEY));
        const off = await store.onKeyChange<number>(NOTE_TEXT_KEY, apply);
        if (alive) stop = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
}

export default function Note() {
  const { t, i18n } = useTranslation();
  useBarColors();
  useNoteDock();
  useNoteTextSize();
  const [draft, setDraft] = useState<NoteDraft>(EMPTY_DRAFT);
  const draftRef = useRef(draft);
  draftRef.current = draft;
  /** The notes open as tabs, like a browser's. The one on the page is
   * `draft`; its entry here is only brought up to date when leaving it. */
  const [tabs, setTabs] = useState<NoteTab[]>([]);
  const tabsRef = useRef(tabs);
  tabsRef.current = tabs;
  const [activeTab, setActiveTab] = useState("");
  const activeRef = useRef(activeTab);
  activeRef.current = activeTab;
  /** Giving the note on the page a title (double click on its tab). */
  const [renaming, setRenaming] = useState(false);
  const textRef = useRef<HTMLTextAreaElement>(null);
  /** The caret / selection, kept while the page isn't focused. */
  const selection = useRef<{ start: number; end: number } | null>(null);
  /** The menu over selected text, where it shows (in the page body). */
  const [selMenu, setSelMenu] = useState<{
    x: number;
    y: number;
    below: boolean;
  } | null>(null);
  const bodyRef = useRef<HTMLDivElement>(null);
  const [busy, setBusy] = useState<NoteStyle | null>(null);
  const [hint, setHint] = useState<string | null>(null);
  const [status, setStatusState] = useState<Status | null>(null);
  const statusTimer = useRef<number | undefined>(undefined);
  const [recording, setRecording] = useState(false);
  /** What a streaming model has heard so far, while dictating. */
  const [live, setLive] = useState<{
    committed: string;
    tentative: string;
  } | null>(null);
  useEffect(() => {
    const stop = listen<{ committed: string; tentative: string }>(
      "stream-text-event",
      ({ payload }) => {
        if (payload.committed.trim() || payload.tentative.trim()) {
          setLive(payload);
        }
      },
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);
  // Each dictation starts empty; the live text goes when it's over.
  useEffect(() => {
    setLive(null);
  }, [recording]);
  const [historyOpen, setHistoryOpen] = useState(false);
  /** A call note's transcript (with times), kept off the page. */
  const [transcriptOpen, setTranscriptOpen] = useState(false);
  /** The words the model should recognize (the tab under the page). */
  const [wordsOpen, setWordsOpen] = useState(false);
  /** Traduci's menu: the language to translate into. */
  const [langsOpen, setLangsOpen] = useState(false);
  const [{ translateTo }] = useNotePrefs();
  /** The language last picked in it; until then, the one in Settings. */
  const [pickedLang, setPickedLang] = useState<string | null>(null);
  // The first time it opens (not inside the guide, which explains it): what
  // it's for, once (TODO.md «Il primo minuto», fase 3).
  const [welcome, setWelcome] = useState(false);
  const [history, setHistory] = useState<HistoryEntry[] | null>(null);
  const loaded = useRef(false);
  const pageRef = useRef<HTMLDivElement>(null);
  /** The text as last saved for the current note, to spot a rewrite. */
  const baseline = useRef("");
  /** A rewrite was saved as a new note; the old one is still there. */
  const [rewritten, setRewritten] = useState<{
    previousId: string;
    newId: string;
  } | null>(null);
  /** The Save key looks pressed for a moment after saving. */
  const [justSaved, setJustSaved] = useState(false);

  // The webview stays alive while the page is hidden: on each opening,
  // drop it in again and put the caret back.
  useEffect(() => {
    const stop = listen<boolean>("popsicle-note-open", ({ payload }) => {
      setLangsOpen(false);
      const page = pageRef.current;
      if (!payload || !page) return;
      void firstVisit().then((first) => first && setWelcome(true));
      page.style.animation = "none";
      void page.offsetWidth;
      page.style.animation = "";
      // Opened to write: the caret goes after what's already there.
      window.setTimeout(() => {
        const el = textRef.current;
        if (!el) return;
        el.focus();
        const end = el.value.length;
        el.setSelectionRange(end, end);
        selection.current = { start: end, end };
        scrollToEnd(el);
      }, 30);
    });
    // The guide on the bar, at «your words»: the panel to add them.
    const words = listen("popsicle-note-words", () => {
      setWelcome(false);
      setLangsOpen(false);
      setWordsOpen(true);
    });
    return () => {
      stop.then((s) => s());
      words.then((s) => s());
    };
  }, []);

  const setStatus = useCallback((next: Status | null) => {
    window.clearTimeout(statusTimer.current);
    setStatusState(next);
    if (next) {
      statusTimer.current = window.setTimeout(
        () => setStatusState(null),
        next.undo ? STATUS_MS * 2 : STATUS_MS,
      );
    }
  }, []);

  // The tabs and the draft survive closing the page and quitting the app.
  // Settings opens a saved note by writing the draft: it gets a tab.
  useEffect(() => {
    Promise.all([loadDraft(), loadTabs()]).then(([d, saved]) => {
      let list = saved?.list ?? [];
      let active = saved?.active ?? "";
      // The draft is what was on the page; Settings may have written it
      // while the notepad was closed, then the page's tab has its own copy.
      let current: NoteDraft = d;
      const fromSettings = d.origin === "settings" && list.length > 0;
      if (!list.length) {
        active = newTabId();
        list = [{ ...d, origin: undefined, tab: active }];
      } else if (fromSettings) {
        current = list.find((t) => t.tab === active) ?? d;
      }
      loaded.current = true;
      setTabs(list);
      setActiveTab(active);
      baseline.current = current.id && !current.dirty ? current.text : "";
      setDraft({ ...current, origin: undefined });
      if (fromSettings) window.setTimeout(() => void openTab(d), 50);
    });
    const stop = watchDraft((d) => {
      if (d.origin !== "settings" || !loaded.current) return;
      void openTab({ ...d, origin: undefined });
    });
    return () => {
      stop.then((s) => s());
    };
    // openTab only uses refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!loaded.current) return;
    const timer = window.setTimeout(
      () => saveDraft({ ...draft, origin: "note" }).catch(() => {}),
      300,
    );
    return () => window.clearTimeout(timer);
  }, [draft]);

  useEffect(() => {
    if (!loaded.current || !activeTab) return;
    const timer = window.setTimeout(() => {
      const list = tabs.map((t) =>
        t.tab === activeTab ? { ...draft, origin: undefined, tab: t.tab } : t,
      );
      saveTabs({ list, active: activeTab }).catch(() => {});
    }, 300);
    return () => window.clearTimeout(timer);
  }, [tabs, activeTab, draft]);

  const update = (patch: Partial<NoteDraft>) =>
    setDraft((d) => ({ ...d, ...patch, dirty: true }));

  /**
   * Saves the page to Saved notes. Editing keeps the same note; a rewrite
   * (or text written after emptying the page) becomes a new note, so the
   * old one is never overwritten without asking.
   */
  const saving = useRef<Promise<unknown>>(Promise.resolve());
  // The latest saveNow (it reads `t` and `setStatus` of this render).
  const saveNowRef = useRef<() => Promise<NoteDraft | null>>(async () => null);
  const autosave = useCallback((): Promise<NoteDraft | null> => {
    // One at a time: a save starting while a new note's first one was still
    // writing had no id yet, and saved the note a second time.
    const run = saving.current.then(() => saveNowRef.current());
    saving.current = run.catch(() => undefined);
    return run;
  }, []);
  const saveNow = async (): Promise<NoteDraft | null> => {
    const d = draftRef.current;
    const tab = activeRef.current;
    if (!d.text.trim()) {
      // Emptied: whatever comes next is a new note; the saved one stays.
      if (d.id) setDraft((cur) => ({ ...cur, id: null, dirty: false }));
      baseline.current = "";
      return null;
    }
    const rewrite = !!d.id && looksRewritten(baseline.current, d.text);
    try {
      const note = await saveNote(rewrite ? { ...d, id: null } : d);
      if (rewrite && d.id) setRewritten({ previousId: d.id, newId: note.id });
      baseline.current = d.text;
      // The next save (queued behind this one) runs before React renders
      // again: it has to see the id now, or it makes a new note again.
      if (activeRef.current === tab) {
        draftRef.current = { ...draftRef.current, id: note.id };
      }
      setDraft((cur) => ({
        ...cur,
        id: note.id,
        dirty: cur.text !== d.text || cur.title !== d.title,
      }));
      return { ...d, id: note.id, dirty: false };
    } catch {
      setStatus({ text: t("popsicle.note.saveFailed"), tone: "error" });
      return null;
    }
  };
  saveNowRef.current = saveNow;

  /** Puts a tab's note on the page. */
  const activate = (tab: string, d: NoteDraft) => {
    baseline.current = d.id && !d.dirty ? d.text : "";
    setRewritten(null);
    selection.current = null;
    setRenaming(false);
    setActiveTab(tab);
    setDraft({ id: d.id, title: d.title, text: d.text, dirty: d.dirty });
    setStatus(null);
    // Back to writing, after what's there.
    window.setTimeout(() => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      const end = el.value.length;
      el.setSelectionRange(end, end);
      selection.current = { start: end, end };
      el.scrollTop = el.scrollHeight;
    }, 0);
  };

  /** Before leaving the page's tab: saved, and its entry up to date. */
  const keepCurrent = async (): Promise<NoteTab> => {
    const tab = activeRef.current;
    let d = draftRef.current;
    if (d.dirty) d = (await autosave()) ?? draftRef.current;
    const kept: NoteTab = { ...d, origin: undefined, tab };
    setTabs((list) => list.map((t) => (t.tab === tab ? kept : t)));
    return kept;
  };

  /**
   * A note in a tab: its own tab if it's open already, the page if that's
   * an empty new note, else a new tab after the page's.
   */
  const openTab = async (d: NoteDraft) => {
    const kept = await keepCurrent();
    if (d.id && d.id === kept.id) return;
    const open = d.id ? tabsRef.current.find((t) => t.id === d.id) : undefined;
    if (open && open.tab !== kept.tab) {
      activate(open.tab, open);
      return;
    }
    if (!kept.text.trim() && !kept.id) {
      activate(kept.tab, d);
      return;
    }
    const tab = newTabId();
    setTabs((list) => {
      const next = [...list];
      const at = next.findIndex((t) => t.tab === kept.tab);
      next.splice(at + 1, 0, { ...d, origin: undefined, tab });
      return next;
    });
    activate(tab, d);
  };

  const switchTo = async (tab: string) => {
    if (tab === activeRef.current) return;
    playPress("toggle");
    await keepCurrent();
    const target = tabsRef.current.find((t) => t.tab === tab);
    if (target) activate(tab, target);
  };

  /** Closing a tab keeps its note in Saved notes. The last one leaves an
   * empty page. */
  const closeTab = async (tab: string) => {
    playPress("shrink");
    if (tab !== activeRef.current) {
      const t = tabsRef.current.find((x) => x.tab === tab);
      if (t?.dirty && t.text.trim()) await saveNote(t).catch(() => {});
      setTabs((list) => list.filter((x) => x.tab !== tab));
      return;
    }
    await keepCurrent();
    const list = tabsRef.current;
    const at = list.findIndex((x) => x.tab === tab);
    const rest = list.filter((x) => x.tab !== tab);
    if (!rest.length) {
      const fresh = newTabId();
      setTabs([{ ...EMPTY_DRAFT, tab: fresh }]);
      activate(fresh, EMPTY_DRAFT);
      return;
    }
    const next = rest[Math.min(at, rest.length - 1)];
    setTabs(rest);
    activate(next.tab, next);
  };

  useEffect(() => {
    if (!loaded.current || !draft.dirty) return;
    const timer = window.setTimeout(() => void autosave(), AUTOSAVE_MS);
    return () => window.clearTimeout(timer);
  }, [draft, autosave]);

  // A note made elsewhere (a call's transcript) opens as a new note; the
  // one on the page stays in Saved notes. Taken once the draft has loaded,
  // or the saved draft would come back over it.
  useEffect(() => {
    let alive = true;
    // Several may be waiting (a call's note and a "Note: …" said meanwhile):
    // each gets its tab, one after the other.
    let chain = Promise.resolve();
    const takeAll = async () => {
      for (;;) {
        const note = await invoke<{
          title: string;
          text: string;
          transcript: string | null;
        } | null>("popsicle_note_take_new");
        if (!note || !alive) return;
        await openTab({
          ...EMPTY_DRAFT,
          title: note.title,
          text: note.text,
          transcript: note.transcript ?? undefined,
          dirty: true,
        });
      }
    };
    const take = () => {
      if (!loaded.current) {
        window.setTimeout(() => alive && take(), 100);
        return;
      }
      chain = chain.then(takeAll).catch(() => {});
    };
    take();
    const stop = listen("popsicle-note-new", take);
    return () => {
      alive = false;
      stop.then((s) => s());
    };
    // openTab only uses refs and stable setters.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autosave]);

  /** The banner's "replace the old one": the rewrite goes over it after all. */
  const replaceOld = async () => {
    if (!rewritten) return;
    const d = draftRef.current;
    try {
      await saveNote({ ...d, id: rewritten.previousId });
      await deleteNote(rewritten.newId);
      baseline.current = d.text;
      setDraft((cur) => ({ ...cur, id: rewritten.previousId }));
      setRewritten(null);
      setStatus({ text: t("popsicle.note.replaced"), tone: "ok" });
    } catch {
      setStatus({ text: t("popsicle.note.saveFailed"), tone: "error" });
    }
  };

  /**
   * Replaces [start, end) with `text` as if typed, so ⌘Z undoes it, and
   * leaves the caret after it.
   */
  const replaceRange = useCallback(
    (start: number, end: number, text: string) => {
      const el = textRef.current;
      if (!el) return;
      el.focus();
      el.setSelectionRange(start, end);
      if (!document.execCommand("insertText", false, text)) {
        const value = el.value;
        const next = value.slice(0, start) + text + value.slice(end);
        setDraft((d) => ({ ...d, text: next, dirty: true }));
      }
      const caret = start + text.length;
      selection.current = { start: caret, end: caret };
    },
    [],
  );

  /** Writes a dictation (or a past one) at the caret, or at the end. */
  const insert = useCallback(
    (text: string) => {
      const value = textRef.current?.value ?? draftRef.current.text;
      const clean = text.trim();
      if (!clean) return;
      const sel = selection.current;
      if (sel) {
        const before = value.slice(0, sel.start);
        const pad = before && !/\s$/.test(before) ? " " : "";
        replaceRange(sel.start, sel.end, pad + clean);
      } else {
        const pad = value && !value.endsWith("\n") ? "\n" : "";
        replaceRange(value.length, value.length, pad + clean);
      }
    },
    [replaceRange],
  );

  useEffect(() => {
    const stops = [
      listen<string>("popsicle-note-dictation", ({ payload }) =>
        insert(payload),
      ),
      listen<RecordingStateEvent>("recording-state-event", ({ payload }) =>
        setRecording(payload.phase === "started" || payload.phase === "locked"),
      ),
    ];
    return () => {
      stops.forEach((p) => p.then((s) => s()));
    };
  }, [insert]);

  const remember = () => {
    const el = textRef.current;
    if (el)
      selection.current = { start: el.selectionStart, end: el.selectionEnd };
  };

  /**
   * After a selection with the mouse (or shift + arrows), a small menu over
   * it: copy just that part, or reorganize just that part.
   */
  const showSelMenu = (at?: { clientX: number; clientY: number }) => {
    remember();
    const el = textRef.current;
    const body = bodyRef.current;
    if (!el || !body || el.selectionEnd <= el.selectionStart) {
      setSelMenu(null);
      return;
    }
    const box = body.getBoundingClientRect();
    // Where the mouse let go, else the top of the page; kept inside it
    // (the menu is about 270px wide and sits above the point, or below it
    // near the top).
    const half = Math.min(140, box.width / 2);
    const x = Math.min(
      Math.max(at ? at.clientX - box.left : box.width / 2, half),
      box.width - half,
    );
    const y = at ? at.clientY - box.top : 8;
    setSelMenu({ x, y, below: y < 48 });
  };

  const copySelection = async () => {
    const el = textRef.current;
    const sel = selection.current;
    if (!el || !sel || sel.end <= sel.start) return;
    try {
      await navigator.clipboard.writeText(el.value.slice(sel.start, sel.end));
      setStatus({ text: t("popsicle.note.selectionCopied"), tone: "ok" });
    } catch {
      setStatus({ text: t("popsicle.note.copyFailed"), tone: "error" });
    }
    setSelMenu(null);
  };

  // ---- the keys ----

  /**
   * The last reorganization, for "do it differently": what was asked, on
   * which text, and where its result sits. Gone once that text is edited.
   */
  const last = useRef<{
    style: NoteStyle;
    source: string;
    start: number;
    result: string;
    variant: number;
    partial: boolean;
    language: string | null;
  } | null>(null);
  const lastStillThere = () => {
    const l = last.current;
    const value = textRef.current?.value ?? "";
    return !!l && value.slice(l.start, l.start + l.result.length) === l.result;
  };

  /** `picked`: Traduci's language, from its menu. */
  const reshape = async (
    style: NoteStyle,
    again = false,
    picked: string | null = null,
  ) => {
    const el = textRef.current;
    if (!el || busy) return;
    const prev = again && lastStillThere() ? last.current : null;
    if (again && !prev) return;
    const sel = selection.current;
    const partial = prev ? prev.partial : !!(sel && sel.end > sel.start);
    const start = prev ? prev.start : partial && sel ? sel.start : 0;
    const end = prev
      ? prev.start + prev.result.length
      : partial && sel
        ? sel.end
        : el.value.length;
    // Again: from the same original text, not from the last result.
    const source = prev ? prev.source : el.value.slice(start, end);
    if (!source.trim()) {
      setStatus({ text: t("popsicle.note.nothing") });
      return;
    }
    const variant = prev ? prev.variant + 1 : 0;
    const language = prev ? prev.language : picked;
    // The model takes seconds, and the user may move to another tab: the
    // result goes back to this one, where this text still is.
    const fromTab = activeRef.current;
    const expected = prev ? prev.result : source;
    setBusy(style);
    setStatus(null);
    const result = await commands.popsicleNoteReshape(
      source,
      style,
      variant || null,
      language,
    );
    setBusy(null);
    if (result.status === "error") {
      setStatus({ text: t("popsicle.note.reshapeFailed"), tone: "error" });
      return;
    }
    if (activeRef.current !== fromTab) {
      const other = tabsRef.current.find((x) => x.tab === fromTab);
      if (!other || other.text.slice(start, end) !== expected) {
        setStatus({ text: t("popsicle.note.reshapeLost"), tone: "error" });
        return;
      }
      setTabs((list) =>
        list.map((x) =>
          x.tab === fromTab
            ? {
                ...x,
                text: x.text.slice(0, start) + result.data + x.text.slice(end),
                dirty: true,
              }
            : x,
        ),
      );
      last.current = null;
      setStatus({
        text: t("popsicle.note.reshapedElsewhere", {
          title: other.title.trim() || t("popsicle.note.untitled"),
        }),
        tone: "ok",
      });
      return;
    }
    if ((textRef.current?.value ?? "").slice(start, end) !== expected) {
      setStatus({ text: t("popsicle.note.reshapeLost"), tone: "error" });
      return;
    }
    replaceRange(start, end, result.data);
    last.current = {
      style,
      source,
      start,
      result: result.data,
      variant,
      partial,
      language,
    };
    setStatus({
      text: t(
        partial ? "popsicle.note.reshapedPart" : "popsicle.note.reshaped",
      ),
      undo: true,
      tone: "ok",
    });
  };

  /** A reorganizing key: right away, except Traduci, which first asks into
   * which language. */
  const pressReshape = (style: NoteStyle) => {
    if (style !== "translate") {
      void reshape(style);
      return;
    }
    if (langsOpen) {
      setLangsOpen(false);
      return;
    }
    if (!draftRef.current.text.trim()) {
      setStatus({ text: t("popsicle.note.nothing") });
      return;
    }
    setHistoryOpen(false);
    setTranscriptOpen(false);
    setWordsOpen(false);
    setLangsOpen(true);
  };

  const translateInto = (code: string) => {
    setLangsOpen(false);
    setPickedLang(code);
    void reshape("translate", false, code);
  };

  // The menu is about the text as it was: typing, a dictation or another
  // tab closes it.
  useEffect(() => {
    setLangsOpen(false);
  }, [activeTab, draft.text]);

  const undo = () => {
    textRef.current?.focus();
    document.execCommand("undo");
    setStatus(null);
  };

  const copy = async () => {
    const text = draftRef.current.text.trim();
    if (!text) {
      setStatus({ text: t("popsicle.note.nothing") });
      return;
    }
    try {
      await navigator.clipboard.writeText(text);
      setStatus({ text: t("popsicle.note.copied"), tone: "ok" });
    } catch {
      setStatus({ text: t("popsicle.note.copyFailed"), tone: "error" });
    }
  };

  const save = async () => {
    if (!draftRef.current.text.trim()) {
      setStatus({ text: t("popsicle.note.nothing") });
      return;
    }
    if (await autosave()) {
      setJustSaved(true);
      window.setTimeout(() => setJustSaved(false), 600);
      setStatus({ text: t("popsicle.note.saved"), tone: "ok" });
    }
  };

  // A new tab; the current note stays in its tab (and in Saved notes).
  const startNew = () => openTab({ ...EMPTY_DRAFT });

  const toggleHistory = () => {
    const next = !historyOpen;
    setHistoryOpen(next);
    setWordsOpen(false);
    setTranscriptOpen(false);
    if (next) {
      setHistory(null);
      commands.getHistoryEntries(null, 25).then((r) => {
        setHistory(r.status === "ok" ? r.data.entries : []);
      });
    }
  };

  // Another tab: its own transcript, if any, starts closed.
  useEffect(() => {
    setTranscriptOpen(false);
  }, [activeTab]);

  const toggleTranscript = () => {
    playPress(transcriptOpen ? "shrink" : "grow");
    setTranscriptOpen(!transcriptOpen);
    setHistoryOpen(false);
    setWordsOpen(false);
  };

  const copyTranscript = async () => {
    try {
      await navigator.clipboard.writeText(draftRef.current.transcript ?? "");
      setStatus({ text: t("popsicle.note.copied"), tone: "ok" });
    } catch {
      setStatus({ text: t("popsicle.note.copyFailed"), tone: "error" });
    }
  };

  /** The transcript at the end of the page, under its heading, a blank
   * line apart. */
  const insertTranscript = () => {
    const lines = draftRef.current.transcript?.trim();
    setTranscriptOpen(false);
    if (!lines) return;
    const value = textRef.current?.value ?? draftRef.current.text;
    const gap = !value.trim()
      ? ""
      : value.endsWith("\n\n")
        ? ""
        : value.endsWith("\n")
          ? "\n"
          : "\n\n";
    replaceRange(
      value.length,
      value.length,
      `${gap}${t("popsicle.note.transcript.title")}:\n${lines}`,
    );
  };

  /**
   * A past dictation goes in where the caret is, or opens as a new note
   * (the one on the page is kept in Saved notes, as with "New note").
   */
  const pickHistory = async (entry: HistoryEntry, as: "insert" | "new") => {
    setHistoryOpen(false);
    const text = (entry.post_processed_text ?? entry.transcription_text).trim();
    if (as === "insert") {
      insert(text);
      return;
    }
    await openTab({ ...EMPTY_DRAFT, text, dirty: true });
  };

  const close = () => invoke("popsicle_note_set_open", { open: false });

  // The selection menu goes away at the first click anywhere outside it.
  useEffect(() => {
    if (!selMenu) return;
    const away = (e: PointerEvent) => {
      if (!(e.target as Element | null)?.closest(".pn-selmenu")) {
        setSelMenu(null);
      }
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [selMenu]);

  // So does the languages' menu. Its own key closes it by itself.
  useEffect(() => {
    if (!langsOpen) return;
    const away = (e: PointerEvent) => {
      const el = e.target as Element | null;
      if (!el?.closest('.pn-langs, .pn-key[aria-haspopup="menu"]')) {
        setLangsOpen(false);
      }
    };
    document.addEventListener("pointerdown", away, true);
    return () => document.removeEventListener("pointerdown", away, true);
  }, [langsOpen]);

  // esc: closes what's on top (the selection menu, the history), else the
  // notepad itself. ctrl+option+n also opens and closes it from anywhere.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      // ctrl+tab / ctrl+shift+tab: the next or previous tab.
      if (e.key === "Tab" && e.ctrlKey) {
        e.preventDefault();
        const list = tabsRef.current;
        const at = list.findIndex((x) => x.tab === activeRef.current);
        const step = e.shiftKey ? -1 : 1;
        const next = list[(at + step + list.length) % list.length];
        if (next) void switchTo(next.tab);
        return;
      }
      if (e.key !== "Escape") return;
      e.preventDefault();
      if (selMenu) setSelMenu(null);
      else if (langsOpen) setLangsOpen(false);
      else if (historyOpen) setHistoryOpen(false);
      else if (transcriptOpen) setTranscriptOpen(false);
      else if (wordsOpen) setWordsOpen(false);
      else {
        void close();
      }
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  });
  // Typing by hand: take the keyboard from the app behind (dictating doesn't).
  const takeKeyboard = () => {
    invoke("popsicle_note_take_keyboard").catch(() => {});
  };

  const words = draft.text.trim() ? draft.text.trim().split(/\s+/).length : 0;
  // Re-render on every edit (draft), so this follows the text.
  const againReady = lastStillThere();
  const reshapeKeys: { style: NoteStyle; icon: ReactNode }[] = [
    { style: "bullets", icon: <List {...ICON} /> },
    { style: "map", icon: <Network {...ICON} /> },
    { style: "clean", icon: <Sparkles {...ICON} /> },
    { style: "summary", icon: <ScrollText {...ICON} /> },
    { style: "translate", icon: <Languages {...ICON} /> },
  ];

  let line: ReactNode;
  if (busy) {
    line = (
      <span className="pn-busy">{t(`popsicle.note.working.${busy}`)}</span>
    );
  } else if (hint) {
    line = hint;
  } else if (status) {
    line = (
      <span data-tone={status.tone}>
        {status.text}
        {status.undo && (
          <button type="button" className="pn-link" onClick={undo}>
            {t("popsicle.note.undo")}
          </button>
        )}
      </span>
    );
  } else if (recording && live) {
    // The end of what's been heard: settled words, then the lighter ones
    // the model may still change.
    const all = live.committed.trimStart() + live.tentative;
    const cut = Math.max(0, all.length - 70);
    const committed = live.committed.trimStart();
    line = (
      <span className="pn-rec pn-live">
        {cut > 0 && "…"}
        {committed.slice(Math.min(cut, committed.length))}
        <span className="pn-live-tentative">
          {live.tentative.slice(Math.max(0, cut - committed.length))}
        </span>
      </span>
    );
  } else if (recording) {
    line = <span className="pn-rec">{t("popsicle.note.listening")}</span>;
  } else {
    line = (
      <>
        {t("popsicle.note.words", { count: words })}
        {words > 0 &&
          ` · ${t(draft.dirty ? "popsicle.note.saving" : "popsicle.note.autosaved")}`}
      </>
    );
  }

  // The words the model should recognize: a tab peeking out from under the
  // page (the sheet), or a key in the tabs' row (built out of the bar). Both are drawn; note.css shows the right one.
  const wordsTab = (inRow: boolean) => (
    <button
      type="button"
      className={inRow ? "pn-wordstab pn-wordskey" : "pn-wordstab"}
      aria-label={t("popsicle.note.words.title")}
      title={t("popsicle.note.words.title")}
      aria-expanded={wordsOpen}
      onClick={() => {
        playPress(wordsOpen ? "shrink" : "grow");
        setHistoryOpen(false);
        setTranscriptOpen(false);
        setWordsOpen(!wordsOpen);
      }}
    >
      {t("popsicle.note.words.tab")}
    </button>
  );

  return (
    <div className="pn-root">
      {wordsTab(false)}
      <div className="pn-page" ref={pageRef} data-busy={busy !== null}>
        {/* The open notes as tabs, like a browser's: the page's tab flows
          into the page; the pencil next to its title (or a double click on
          the tab) gives the note a title. */}
        <header
          className="pn-tabs"
          // Its free space (not a tab or a key) moves page and bar
          // together, like a window's title bar (popsicle/carry.rs).
          onPointerDown={(event) => {
            const free =
              event.target === event.currentTarget ||
              (event.target as HTMLElement).classList.contains("pn-tablist");
            if (event.button !== 0 || !free) return;
            event.preventDefault();
            invoke("popsicle_carry").catch(() => {});
          }}
        >
          <div
            className="pn-tablist"
            role="tablist"
            aria-label={t("popsicle.note.tabs")}
          >
            {tabs.map((tab) => {
              const on = tab.tab === activeTab;
              const label =
                displayTitle(on ? draft : tab) || t("popsicle.note.newTab");
              return (
                <div
                  key={tab.tab}
                  className="pn-tab"
                  data-on={on}
                  role="tab"
                  aria-selected={on}
                  title={label}
                  onClick={() => void switchTo(tab.tab)}
                  onDoubleClick={() => {
                    if (!on) return;
                    setRenaming(true);
                    takeKeyboard();
                  }}
                  onPointerEnter={() =>
                    on && !renaming && setHint(t("popsicle.note.renameHint"))
                  }
                  onPointerLeave={() => setHint(null)}
                >
                  {on && renaming ? (
                    <input
                      className="pn-tab-name"
                      autoFocus
                      value={draft.title}
                      placeholder={
                        displayTitle({ title: "", text: draft.text }) ||
                        t("popsicle.note.untitled")
                      }
                      onChange={(e) => update({ title: e.target.value })}
                      onBlur={() => setRenaming(false)}
                      onKeyDown={(e) => {
                        if (e.key === "Enter" || e.key === "Escape") {
                          e.preventDefault();
                          e.stopPropagation();
                          setRenaming(false);
                          textRef.current?.focus();
                        }
                      }}
                      spellCheck={false}
                    />
                  ) : (
                    <span className="pn-tab-label">{label}</span>
                  )}
                  {/* The open note's title (the double click, nobody
                    guesses). Pressed again: done. */}
                  {on && (
                    <button
                      type="button"
                      className="pn-tab-pen"
                      aria-label={t("popsicle.note.rename")}
                      title={t("popsicle.note.rename")}
                      aria-pressed={renaming}
                      // The title field keeps the focus until the click decides.
                      onMouseDown={(e) => e.preventDefault()}
                      onDoubleClick={(e) => e.stopPropagation()}
                      onClick={(e) => {
                        e.stopPropagation();
                        playPress("default");
                        if (renaming) {
                          setRenaming(false);
                          textRef.current?.focus();
                        } else {
                          setRenaming(true);
                          takeKeyboard();
                        }
                      }}
                    >
                      <Pencil size={11} strokeWidth={2.4} />
                    </button>
                  )}
                  <button
                    type="button"
                    className="pn-tab-x"
                    aria-label={t("popsicle.note.closeTab")}
                    title={t("popsicle.note.closeTab")}
                    onClick={(e) => {
                      e.stopPropagation();
                      void closeTab(tab.tab);
                    }}
                  >
                    <X size={12} strokeWidth={2.6} />
                  </button>
                  {on && (
                    <>
                      <span className="pn-tab-flare" data-side="l" />
                      <span className="pn-tab-flare" data-side="r" />
                    </>
                  )}
                </div>
              );
            })}
            <button
              type="button"
              className="pn-icon pn-tab-new"
              aria-label={t("popsicle.note.new")}
              title={t("popsicle.note.new")}
              onClick={() => {
                playPress("grow");
                void startNew();
              }}
            >
              <Plus size={16} strokeWidth={2.4} />
            </button>
          </div>
          {wordsTab(true)}
          <button
            type="button"
            className="pn-icon"
            aria-label={t("popsicle.note.close")}
            title={t("popsicle.note.close")}
            onClick={() => {
              // The bar plays the closing sound (it sees the notepad close).
              close();
            }}
          >
            <X size={17} strokeWidth={2.4} />
          </button>
        </header>

        <div className="pn-body" ref={bodyRef}>
          <textarea
            ref={textRef}
            className="pn-text"
            value={draft.text}
            placeholder={t("popsicle.note.placeholder")}
            onChange={(e) => {
              setSelMenu(null);
              update({ text: e.target.value });
            }}
            onPointerDown={() => setSelMenu(null)}
            // After the click, not during it: bringing Popsicle forward in
            // the middle of a click could lose the mouse's release, and the
            // page then kept selecting as the mouse moved.
            onPointerUp={(e) => {
              caretToEndIfBelowText(e.currentTarget, e.clientY);
              takeKeyboard();
            }}
            onSelect={() => {
              remember();
              // The selection went away (a click, an arrow key): so does
              // its menu.
              const el = textRef.current;
              if (el && el.selectionStart === el.selectionEnd) setSelMenu(null);
            }}
            onKeyUp={(e) => {
              if (e.shiftKey || e.key === "Shift") showSelMenu();
              else {
                remember();
                setSelMenu(null);
              }
            }}
            onMouseUp={(e) => {
              // Read the selection once the click is done: a click inside
              // a selection (all of it, after a triple click) only clears
              // it after the mouse is released, so reading it right away
              // found it still there and brought the menu back.
              const at = { clientX: e.clientX, clientY: e.clientY };
              window.setTimeout(() => showSelMenu(at), 0);
            }}
            onScroll={() => setSelMenu(null)}
            onBlur={remember}
            readOnly={busy !== null}
          />
          {selMenu && !busy && (
            <div
              className="pn-selmenu"
              role="menu"
              data-below={selMenu.below}
              style={{ left: selMenu.x, top: selMenu.y }}
              // Keep the text selected while a menu item is pressed.
              onPointerDown={(e) => e.preventDefault()}
            >
              <button type="button" role="menuitem" onClick={copySelection}>
                <Copy size={14} strokeWidth={2.3} />
                {t("popsicle.note.copySelection")}
              </button>
              <span className="pn-selmenu-sep" aria-hidden="true" />
              {reshapeKeys.map(({ style, icon }) => (
                <button
                  key={style}
                  type="button"
                  role="menuitem"
                  title={t(`popsicle.note.keys.${style}`)}
                  aria-label={t(`popsicle.note.keys.${style}`)}
                  aria-haspopup={style === "translate" ? "menu" : undefined}
                  onClick={() => {
                    setSelMenu(null);
                    pressReshape(style);
                  }}
                >
                  {icon}
                </button>
              ))}
            </div>
          )}
          {busy && (
            <div className="pn-thinking" aria-hidden="true">
              <Mascot />
            </div>
          )}
          {welcome && !wordsOpen && !langsOpen && (
            <div className="pn-pop pn-welcome" role="dialog">
              <div className="pn-pop-head">
                <span>{t("popsicle.note.welcome.title")}</span>
                <button
                  type="button"
                  className="pn-pop-x"
                  aria-label={t("popsicle.note.welcome.ok")}
                  title={t("popsicle.note.welcome.ok")}
                  onClick={() => {
                    playPress("shrink");
                    setWelcome(false);
                  }}
                >
                  <X size={14} strokeWidth={2.6} />
                </button>
              </div>
              <ul className="pn-welcome-list">
                <li>{t("popsicle.note.welcome.ideas")}</li>
                <li>{t("popsicle.note.welcome.here")}</li>
                <li>{t("popsicle.note.welcome.keys")}</li>
                <li>{t("popsicle.note.welcome.saved")}</li>
              </ul>
              <button
                type="button"
                className="pn-welcome-ok"
                onClick={() => {
                  playPress("default");
                  setWelcome(false);
                }}
              >
                {t("popsicle.note.welcome.ok")}
              </button>
            </div>
          )}
          {wordsOpen && (
            <WordsPanel
              sound={(kind) => {
                playPress(kind);
              }}
              onClose={() => setWordsOpen(false)}
            />
          )}
          {transcriptOpen && draft.transcript && (
            <div className="pn-pop pn-transcript" role="dialog">
              <div className="pn-pop-head">
                <span>{t("popsicle.note.transcript.title")}</span>
                <span className="pn-pick">
                  <button
                    type="button"
                    onClick={() => {
                      playPress("default");
                      void copyTranscript();
                    }}
                  >
                    {t("popsicle.note.transcript.copy")}
                  </button>
                  <button
                    type="button"
                    title={t("popsicle.note.transcript.insertHint")}
                    onClick={() => {
                      playPress("default");
                      insertTranscript();
                    }}
                  >
                    {t("popsicle.note.transcript.insert")}
                  </button>
                </span>
              </div>
              <ul>
                {draft.transcript
                  .split("\n")
                  .filter((line) => line.trim())
                  .map((line, i) => {
                    // "[01:05] Altri: …": when, who, what.
                    const m = /^\[([\d:]+)\]\s*([^:]+):\s*(.*)$/.exec(line);
                    return (
                      <li key={i}>
                        <span className="pn-when">{m?.[1] ?? ""}</span>
                        <span className="pn-said">
                          {m && <b>{m[2]}</b>} {m ? m[3] : line}
                        </span>
                      </li>
                    );
                  })}
              </ul>
            </div>
          )}
          {langsOpen && !busy && (
            <div
              className="pn-pop pn-langs"
              role="menu"
              aria-label={t("popsicle.note.translateInto")}
              // Keep the text selected while a language is pressed.
              onMouseDown={(e) => e.preventDefault()}
            >
              <div className="pn-pop-head">
                {t("popsicle.note.translateInto")}
              </div>
              <div className="pn-langs-list">
                {TRANSLATE_LANGUAGES.map((code) => (
                  <button
                    key={code}
                    type="button"
                    role="menuitemradio"
                    aria-checked={code === (pickedLang ?? translateTo ?? "en")}
                    onClick={() => {
                      playPress("default");
                      translateInto(code);
                    }}
                  >
                    {t(`popsicle.languages.${code}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {historyOpen && (
            <div className="pn-pop" role="dialog">
              <div className="pn-pop-head">
                {t("popsicle.note.historyTitle")}
              </div>
              {history === null ? (
                <p className="pn-pop-empty">{t("popsicle.note.loading")}</p>
              ) : history.filter((e) => e.transcription_text.trim()).length ===
                0 ? (
                <p className="pn-pop-empty">{t("popsicle.note.noHistory")}</p>
              ) : (
                <ul>
                  {history
                    .filter((e) => e.transcription_text.trim())
                    .map((entry) => (
                      <li key={entry.id}>
                        <span className="pn-when">
                          {when(entry.timestamp, i18n.language)}
                        </span>
                        <span className="pn-snippet">
                          {entry.post_processed_text ??
                            entry.transcription_text}
                        </span>
                        <span className="pn-pick">
                          <button
                            type="button"
                            title={t("popsicle.note.historyInsertHint")}
                            onClick={() => {
                              playPress("default");
                              void pickHistory(entry, "insert");
                            }}
                          >
                            {t("popsicle.note.historyInsert")}
                          </button>
                          <button
                            type="button"
                            title={t("popsicle.note.historyNewHint")}
                            onClick={() => {
                              playPress("default");
                              void pickHistory(entry, "new");
                            }}
                          >
                            {t("popsicle.note.historyNew")}
                          </button>
                        </span>
                      </li>
                    ))}
                </ul>
              )}
            </div>
          )}
        </div>

        {rewritten && (
          <div className="pn-banner" role="status">
            <span>{t("popsicle.note.rewritten")}</span>
            <button type="button" className="pn-link" onClick={replaceOld}>
              {t("popsicle.note.replaceOld")}
            </button>
            <button
              type="button"
              className="pn-link"
              onClick={() =>
                invoke("popsicle_open_section", {
                  section: "archive/notes",
                }).catch(() => {})
              }
            >
              {t("popsicle.note.seeOld")}
            </button>
            <button
              type="button"
              className="pn-banner-x"
              aria-label={t("popsicle.note.close")}
              onClick={() => setRewritten(null)}
            >
              <X size={13} strokeWidth={2.4} />
            </button>
          </div>
        )}

        <footer className="pn-foot">
          <div className="pn-status" aria-live="polite">
            {line}
          </div>
          <div className="pn-keys">
            <div
              className="pn-group"
              aria-label={t("popsicle.note.reorganize")}
            >
              {reshapeKeys.map(({ style, icon }) => (
                <Key
                  key={style}
                  label={t(`popsicle.note.keys.${style}`)}
                  hint={t(`popsicle.note.hints.${style}`)}
                  active={busy === style}
                  disabled={busy !== null}
                  menuOpen={style === "translate" ? langsOpen : undefined}
                  onPress={() => pressReshape(style)}
                  onHint={setHint}
                >
                  {icon}
                </Key>
              ))}
              {/* Do the last reorganization again, worded differently. */}
              <Key
                label={t("popsicle.note.keys.again")}
                hint={t("popsicle.note.hints.again")}
                accent={!busy && againReady}
                disabled={busy !== null || !againReady}
                onPress={() =>
                  last.current && reshape(last.current.style, true)
                }
                onHint={setHint}
              >
                <RefreshCw {...ICON} />
              </Key>
            </div>
            <span className="pn-sep" aria-hidden="true" />
            <div className="pn-group">
              {draft.transcript && (
                <Key
                  label={t("popsicle.note.keys.transcript")}
                  hint={t("popsicle.note.hints.transcript")}
                  active={transcriptOpen}
                  onPress={toggleTranscript}
                  onHint={setHint}
                >
                  <MessagesSquare {...ICON} />
                </Key>
              )}
              <Key
                label={t("popsicle.note.keys.history")}
                hint={t("popsicle.note.hints.history")}
                active={historyOpen}
                disabled={busy !== null}
                onPress={toggleHistory}
                onHint={setHint}
              >
                <History {...ICON} />
              </Key>
              <Key
                label={t("popsicle.note.keys.copy")}
                onPress={copy}
                onHint={setHint}
              >
                <Copy {...ICON} />
              </Key>
              <Key
                label={t("popsicle.note.keys.save")}
                hint={t("popsicle.note.hints.save")}
                active={justSaved}
                disabled={busy !== null}
                onPress={save}
                onHint={setHint}
              >
                <Bookmark {...ICON} />
              </Key>
            </div>
          </div>
        </footer>
      </div>
    </div>
  );
}
