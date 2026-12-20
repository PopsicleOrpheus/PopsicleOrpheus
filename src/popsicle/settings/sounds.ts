import { useEffect, useState } from "react";
import { playPress } from "../bar/sound";
import { watchAppearance } from "../bar/appearance";

/** What makes a sound when clicked; text fields don't. */
const CLICKABLE =
  'button, a[href], label, select, input[type="checkbox"], input[type="radio"], [role="switch"], [role="radio"], [role="tab"], [role="option"]';

/** A label's click reaches its checkbox too: one sound, not two. */
const REPEAT_MS = 80;

/**
 * The bar's click sounds in Settings too (off with the bar's own sounds,
 * Settings → Bar): switches and checkboxes play the bar's toggle, every
 * other key, link and section its press.
 */
export function useSettingsSounds(enabled: boolean): void {
  const [soundOn, setSoundOn] = useState(true);
  useEffect(() => {
    const stop = watchAppearance((a) => setSoundOn(a.sound));
    return () => {
      stop.then((s) => s());
    };
  }, []);

  useEffect(() => {
    if (!enabled || !soundOn) return;
    let last = 0;
    const onClick = (event: MouseEvent) => {
      const target = event.target;
      if (!(target instanceof Element)) return;
      const el = target.closest(CLICKABLE);
      if (!el || el.matches(":disabled") || el.closest("[aria-disabled=true]"))
        return;
      const now = performance.now();
      if (now - last < REPEAT_MS) return;
      last = now;
      const toggles = el.matches(
        'label, input[type="checkbox"], [role="switch"]',
      );
      playPress(toggles ? "toggle" : "default");
    };
    document.addEventListener("click", onClick, true);
    return () => document.removeEventListener("click", onClick, true);
  }, [enabled, soundOn]);
}
