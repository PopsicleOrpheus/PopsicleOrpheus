import { getCurrentWindow } from "@tauri-apps/api/window";
import { commands } from "@/bindings";

/*
 * Open in their frame, Settings live in the bar's own Space: it doesn't
 * slide when you swipe between Spaces, and it's drawn over every other
 * window, dialogs included. While a dialog is up Settings step back among
 * the regular Spaces, so it shows over them (popsicle/settings_window.rs,
 * `aside`). A new dialog opened from Settings goes through one of these.
 */

const aside = (on: boolean) =>
  commands.popsicleSettingsAside(on).catch(() => {});

/** A dialog of ours (a file to pick, a question): aside until it's done. */
export async function withDialog<T>(show: () => Promise<T>): Promise<T> {
  await aside(true);
  try {
    return await show();
  } finally {
    void aside(false);
  }
}

// Still in front this long after asking: macOS showed nothing.
const NOTHING_SHOWN_MS = 1500;

/** macOS asks in a window of its own (a permission), or opens System
 * Settings, and the call doesn't wait for the answer: aside until Settings
 * are in front again. */
export async function asideUntilBack(ask: () => Promise<unknown>) {
  await aside(true);
  let left = false;
  let done = false;
  const back = () => {
    if (done) return;
    done = true;
    unlisten.then((off) => off()).catch(() => {});
    void aside(false);
  };
  const unlisten = getCurrentWindow().onFocusChanged(({ payload }) => {
    if (!payload) left = true;
    else if (left) back();
  });
  window.setTimeout(() => {
    if (!left && document.hasFocus()) back();
  }, NOTHING_SHOWN_MS);
  try {
    await ask();
  } catch {
    back();
  }
}
