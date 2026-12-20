import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type RefObject,
  type SyntheticEvent,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { pressSwallowed } from "./BarKeys";

/** The guide's names for the bar's parts that aren't keys of the row. */
const PARTS: Record<string, string> = {
  mic: ".pb-mic",
  note: ".pb-notetab",
  out: ".pb-minibtn",
  hide: ".pb-handle",
};

/**
 * The guide on the bar (popsicle/guide.rs) rings the keys it talks about,
 * pulsing when it waits for one to be pressed. Set on the elements as they
 * are (bar.css draws it); none to take it away.
 */
export function useGuideRing(rootRef: RefObject<HTMLElement | null>) {
  useEffect(() => {
    const off = listen<{ targets: string[]; pulse: boolean }>(
      "popsicle-guide-ring",
      (e) => {
        const root = rootRef.current;
        if (!root) return;
        root
          .querySelectorAll("[data-guide-ring]")
          .forEach((n) => n.removeAttribute("data-guide-ring"));
        for (const target of e.payload.targets) {
          const el = root.querySelector<HTMLElement>(
            PARTS[target] ?? `.pb-slot[data-id="${CSS.escape(target)}"]`,
          );
          el?.setAttribute("data-guide-ring", e.payload.pulse ? "pulse" : "on");
        }
      },
    );
    return () => {
      off.then((f) => f());
    };
  }, [rootRef]);
}

/** Which part of the bar an element belongs to, by the guide's names. */
export function guidePart(el: Element | null): string | null {
  // The mic, its pause / stop / cancel, and the tab that brings the bar
  // back are never held: dictating harms nothing, and a hidden bar must
  // come back.
  if (!el || el.closest(".pb-recctl, .pb-mic, .pb-tab")) return null;
  const slot = el.closest<HTMLElement>(".pb-slot");
  if (slot) return slot.dataset.id ?? null;
  if (el.closest(".pb-notetab")) return "note";
  if (el.closest(".pb-minibtn")) return "out";
  if (el.closest(".pb-handle")) return "hide";
  return el.closest("button") ? "other" : null;
}

/**
 * While a step of the guide waits for one thing, only the bar's parts it
 * allows can be pressed (guide.rs, `allows`): the others are dimmed, and a
 * press on one is held, and the bubble says one step at a time. `off(part)`
 * says whether a part is held now; `hold(event)` stops a press on one.
 */
export function useGuideLock() {
  const [parts, setParts] = useState<string[] | null>(null);
  const ref = useRef<string[] | null>(null);
  useEffect(() => {
    const apply = (next: string[] | null) => {
      ref.current = next;
      setParts(next);
    };
    invoke<string[] | null>("popsicle_guide_locked")
      .then(apply)
      .catch(() => {});
    const off = listen<string[] | null>("popsicle-guide-lock", (e) =>
      apply(e.payload),
    );
    return () => {
      off.then((f) => f());
    };
  }, []);
  const off = useCallback(
    (part: string) =>
      !!parts &&
      !parts.includes(part) &&
      // Moving the bar: every key can lift it.
      !(parts.includes("lift") && !["note", "out", "hide"].includes(part)),
    [parts],
  );
  /** A press held on its way down: its click is held quietly. */
  const heldDown = useRef(false);
  /**
   * For the bar's capture handlers (pointer down and click): true when the
   * press was held. With "lift" allowed (the step that moves the bar), a
   * key's press goes down, so holding it lifts the bar, but its click is
   * held.
   */
  const hold = useCallback((e: SyntheticEvent) => {
    const allowed = ref.current;
    const down = e.type === "pointerdown";
    const quiet = !down && heldDown.current;
    if (down) heldDown.current = false;
    // ⌥ held: a press anywhere moves the bar, which is never held.
    if (!allowed || (e as unknown as { altKey?: boolean }).altKey) return false;
    const part = guidePart(e.target as Element);
    if (!part || allowed.includes(part)) return false;
    const key = !!(e.target as Element).closest(".pb-slot");
    if (down && key && allowed.includes("lift")) return false;
    // A click after the bar was lifted from this key is the drop.
    if (!down && key && pressSwallowed()) return false;
    e.stopPropagation();
    e.preventDefault();
    if (down) heldDown.current = true;
    if (quiet) return true;
    const el = (e.target as Element).closest<HTMLElement>(
      ".pb-slot, .pb-notetab, .pb-minibtn, .pb-handle, button",
    );
    if (el) {
      el.removeAttribute("data-guide-shake");
      void el.offsetWidth;
      el.setAttribute("data-guide-shake", "");
      window.setTimeout(() => el.removeAttribute("data-guide-shake"), 400);
    }
    invoke("popsicle_guide_nudge", { part }).catch(() => {});
    return true;
  }, []);
  const locked = parts !== null;
  return { locked, off, hold };
}
