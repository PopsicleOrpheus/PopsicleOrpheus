import { useSyncExternalStore } from "react";
import { emit } from "@tauri-apps/api/event";
import { platform } from "@tauri-apps/plugin-os";
import {
  checkAccessibilityPermission,
  checkMicrophonePermission,
  requestMicrophonePermission,
} from "tauri-plugin-macos-permissions-api";
import { commands } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import { useModelStore } from "@/stores/modelStore";
import { useSettingsStore } from "@/stores/settingsStore";

/*
 * Is Popsicle ready? Shared by the Popsicle page (HomeSettings.tsx) and the
 * mascot's key over every page (SectionKeys.tsx): macOS's permissions, read
 * every couple of seconds by one timer for the whole window while someone
 * looks; the voice model; the chosen microphone; the shortcut to dictate.
 */

export interface Permissions {
  accessibility: boolean | null;
  microphone: boolean | null;
}

const isMac = platform() === "macos";
let permissions: Permissions = isMac
  ? { accessibility: null, microphone: null }
  : { accessibility: true, microphone: true };
const watchers = new Set<() => void>();
let timer: number | undefined;
let wasMissing = false;

async function read() {
  try {
    const [accessibility, microphone] = await Promise.all([
      checkAccessibilityPermission(),
      checkMicrophonePermission(),
    ]);
    // Just granted: input and shortcuts start without a relaunch.
    if (accessibility && wasMissing) {
      commands.initializeEnigo().catch(() => {});
      commands.initializeShortcuts().catch(() => {});
    }
    wasMissing = !accessibility;
    if (
      accessibility !== permissions.accessibility ||
      microphone !== permissions.microphone
    ) {
      permissions = { accessibility, microphone };
      watchers.forEach((w) => w());
    }
  } catch {
    // Unknown: not shown as a problem.
    if (permissions.accessibility === null) {
      permissions = { accessibility: true, microphone: true };
      watchers.forEach((w) => w());
    }
  }
}

/** Checked every 2 s only while Settings show: closed, they're only hidden,
 * and went on asking (G/C, 1 Dec). Shown again, checked at once. */
function follow() {
  const want = isMac && watchers.size > 0 && !document.hidden;
  if (want && timer === undefined) {
    void read();
    timer = window.setInterval(read, 2000);
  } else if (!want && timer !== undefined) {
    window.clearInterval(timer);
    timer = undefined;
  }
}

function subscribe(watch: () => void) {
  watchers.add(watch);
  if (watchers.size === 1)
    document.addEventListener("visibilitychange", follow);
  follow();
  return () => {
    watchers.delete(watch);
    if (!watchers.size)
      document.removeEventListener("visibilitychange", follow);
    follow();
  };
}

export function usePermissions(): Permissions {
  return useSyncExternalStore(subscribe, () => permissions);
}

/** Asks for the microphone; asked before, macOS won't ask again: its
 * Privacy pane opens instead. */
export async function askMicrophone() {
  try {
    await requestMicrophonePermission();
    if (!(await checkMicrophonePermission())) {
      await commands.openMicrophonePrivacySettings();
    }
  } catch {
    commands.openMicrophonePrivacySettings().catch(() => {});
  }
}

/** Opens another place in Settings (App listens), lighting up the row
 * titled `row` there, if given. */
export function goTo(place: string, row?: string) {
  const where = row ? `${place}#~${encodeURIComponent(row)}` : place;
  emit("popsicle-show-section", where).catch(() => {});
}

/** The first thing to fix, in the order it matters; "ready" when none. */
export type Trouble =
  | "checking"
  | "micPermission"
  | "accessibility"
  | "model"
  | "micGone"
  | "noShortcut"
  | "ready";

export interface Readiness {
  trouble: Trouble;
  permissions: Permissions;
  /** The voice model's name, when one is chosen. */
  modelName?: string;
  modelReady: boolean;
  /** The chosen microphone ("Default" for the Mac's own). */
  microphone: string;
  micIsDefault: boolean;
  micGone: boolean;
  /** The shortcut to dictate, as stored ("option+space"); "" when off. */
  binding: string;
}

export function useReadiness(): Readiness {
  const perms = usePermissions();
  const { getSetting } = useSettings();
  const models = useModelStore((s) => s.models);
  const currentModel = useModelStore((s) => s.currentModel);
  const audioDevices = useSettingsStore((s) => s.audioDevices);

  const model = models.find((m) => m.id === currentModel);
  const modelReady = Boolean(model?.is_downloaded);
  // Still there? ("Default" always is.)
  const microphone = getSetting("selected_microphone") || "Default";
  const micIsDefault = microphone === "Default" || microphone === "default";
  const micGone =
    !micIsDefault &&
    audioDevices.length > 1 &&
    !audioDevices.some((d) => d.name === microphone);
  const binding = getSetting("bindings")?.transcribe?.current_binding ?? "";

  const trouble: Trouble =
    perms.accessibility === null || perms.microphone === null
      ? "checking"
      : !perms.microphone
        ? "micPermission"
        : !perms.accessibility
          ? "accessibility"
          : !modelReady
            ? "model"
            : micGone
              ? "micGone"
              : !binding
                ? "noShortcut"
                : "ready";

  return {
    trouble,
    permissions: perms,
    modelName: model?.name,
    modelReady,
    microphone,
    micIsDefault,
    micGone,
    binding,
  };
}
