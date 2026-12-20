import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { ask } from "@tauri-apps/plugin-dialog";
import { Check, Copy, NotebookPen, PanelTopOpen, Trash2 } from "lucide-react";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { Input } from "@/components/ui/Input";
import { Button } from "@/components/ui/Button";
import { notify } from "@/stores/noticeStore";
import { withDialog } from "./aside";
import {
  NOTE_DAYS,
  deleteAllNotes,
  deleteNote,
  displayTitle,
  pruneOldNotes,
  saveDraft,
  useKeepNotes,
  useSavedNotes,
  type SavedNote,
} from "@/popsicle/note/store";

/**
 * Settings → Saved notes: what was saved from the notepad. A note opens back
 * in the notepad to keep working on it.
 */
export function SavedNotesSettings() {
  const { t, i18n } = useTranslation();
  const notes = useSavedNotes();
  const [keep, setKeep] = useKeepNotes();
  // Old notes go now too, not just when the bar next looks.
  useEffect(() => {
    pruneOldNotes().catch(() => {});
  }, []);
  const [query, setQuery] = useState("");
  const [expanded, setExpanded] = useState<string | null>(null);
  /** Just copied: its copy icon turns into a check for a moment. */
  const [copied, setCopied] = useState<string | null>(null);

  const q = query.trim().toLowerCase();
  const shown = q
    ? notes.filter(
        (n) =>
          n.title.toLowerCase().includes(q) || n.text.toLowerCase().includes(q),
      )
    : notes;

  const date = (ms: number) =>
    new Date(ms).toLocaleString(i18n.language, {
      day: "numeric",
      month: "short",
      year: "numeric",
      hour: "2-digit",
      minute: "2-digit",
    });

  // It opens in a tab of its own (or its tab comes forward): whatever is on
  // the page stays in its tab.
  const openInNotepad = async (note: SavedNote) => {
    await saveDraft({
      id: note.id,
      title: note.title,
      text: note.text,
      transcript: note.transcript,
      dirty: false,
      origin: "settings",
    });
    invoke("popsicle_note_set_open", { open: true }).catch(() => {});
  };

  const copy = async (note: SavedNote) => {
    try {
      await navigator.clipboard.writeText(note.text);
      setCopied(note.id);
      window.setTimeout(() => setCopied(null), 1500);
    } catch {
      notify({ title: t("popsicle.note.copyFailed") });
    }
  };

  const remove = async (note: SavedNote) => {
    const ok = await withDialog(() =>
      ask(t("popsicle.savedNotes.deleteBody"), {
        title: t("popsicle.savedNotes.deleteTitle", {
          name: displayTitle(note),
        }),
        kind: "warning",
        okLabel: t("popsicle.savedNotes.deleteOk"),
        cancelLabel: t("popsicle.note.discardCancel"),
      }),
    ).catch(() => false);
    if (ok) deleteNote(note.id).catch(() => {});
  };

  const removeAll = async () => {
    const ok = await withDialog(() =>
      ask(t("popsicle.savedNotes.cleanup.deleteAllBody"), {
        title: t("popsicle.savedNotes.cleanup.deleteAllTitle", {
          count: notes.length,
        }),
        kind: "warning",
        okLabel: t("popsicle.savedNotes.cleanup.deleteAllOk"),
        cancelLabel: t("popsicle.note.discardCancel"),
      }),
    ).catch(() => false);
    if (ok) deleteAllNotes().catch(() => {});
  };

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <div className="flex items-center gap-3 px-4">
        <Input
          className="flex-1"
          variant="compact"
          value={query}
          placeholder={t("popsicle.savedNotes.search")}
          onChange={(e) => setQuery(e.target.value)}
        />
        <Button
          variant="secondary"
          size="sm"
          onClick={() =>
            invoke("popsicle_note_set_open", { open: true }).catch(() => {})
          }
        >
          {t("popsicle.savedNotes.openNotepad")}
        </Button>
      </div>

      <SettingsGroup
        title={t("popsicle.savedNotes.title", { count: notes.length })}
      >
        {notes.length === 0 ? (
          <div className="flex flex-col items-center gap-2 px-6 py-10 text-center">
            <NotebookPen className="w-8 h-8 text-ink-3" />
            <p className="text-sm font-medium">
              {t("popsicle.savedNotes.emptyTitle")}
            </p>
            <p className="text-xs text-ink-3 max-w-sm">
              {t("popsicle.savedNotes.emptyBody")}
            </p>
          </div>
        ) : shown.length === 0 ? (
          <p className="px-4 py-4 text-sm text-ink-3">
            {t("popsicle.savedNotes.noMatch")}
          </p>
        ) : (
          shown.map((note) => {
            const open = expanded === note.id;
            return (
              <div key={note.id} className="group px-4 py-3">
                <div className="flex items-start gap-3">
                  <button
                    type="button"
                    className="flex-1 min-w-0 text-start cursor-pointer"
                    onClick={() => setExpanded(open ? null : note.id)}
                    aria-expanded={open}
                  >
                    <h3 className="text-sm font-semibold truncate">
                      {displayTitle(note) || t("popsicle.note.untitled")}
                    </h3>
                    <p className="text-xs text-ink-3">{date(note.updatedAt)}</p>
                    <p
                      className={`mt-1 text-sm text-ink-2 whitespace-pre-wrap ${
                        open ? "" : "line-clamp-2"
                      }`}
                    >
                      {note.text}
                    </p>
                  </button>
                  <div className="flex gap-1 shrink-0">
                    <button
                      type="button"
                      className="p-1.5 rounded-md text-ink-3 hover:bg-wash hover:text-text"
                      onClick={() => openInNotepad(note)}
                      title={t("popsicle.savedNotes.open")}
                      aria-label={t("popsicle.savedNotes.open")}
                    >
                      <PanelTopOpen className="w-4 h-4" />
                    </button>
                    <button
                      type="button"
                      className="p-1.5 rounded-md text-ink-3 hover:bg-wash hover:text-text"
                      onClick={() => copy(note)}
                      title={t("popsicle.note.keys.copy")}
                      aria-label={t("popsicle.note.keys.copy")}
                    >
                      {copied === note.id ? (
                        <Check className="w-4 h-4 text-green-600" />
                      ) : (
                        <Copy className="w-4 h-4" />
                      )}
                    </button>
                    <button
                      type="button"
                      className="p-1.5 rounded-md text-ink-3 hover:bg-wash hover:text-red-500"
                      onClick={() => remove(note)}
                      title={t("popsicle.savedNotes.delete")}
                      aria-label={t("popsicle.savedNotes.delete")}
                    >
                      <Trash2 className="w-4 h-4" />
                    </button>
                  </div>
                </div>
              </div>
            );
          })
        )}
      </SettingsGroup>

      <SettingsGroup title={t("popsicle.savedNotes.cleanup.title")}>
        <ToggleSwitch
          label={t("popsicle.savedNotes.cleanup.auto.title", {
            count: NOTE_DAYS,
          })}
          description={t("popsicle.savedNotes.cleanup.auto.description", {
            count: NOTE_DAYS,
          })}
          descriptionMode="inline"
          checked={!keep}
          onChange={(auto) => {
            setKeep(!auto);
            if (auto)
              window.setTimeout(() => pruneOldNotes().catch(() => {}), 50);
          }}
          grouped
        />
        <div className="px-4 py-3 flex items-center gap-3 flex-wrap">
          <p className="text-xs text-ink-3 flex-1 min-w-[16rem]">
            {t("popsicle.savedNotes.cleanup.deleteAllHint")}
          </p>
          <Button
            variant="danger-ghost"
            size="sm"
            disabled={notes.length === 0}
            onClick={removeAll}
          >
            {t("popsicle.savedNotes.cleanup.deleteAll")}
          </Button>
        </div>
      </SettingsGroup>
    </div>
  );
}
