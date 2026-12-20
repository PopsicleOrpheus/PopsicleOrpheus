import { useEffect, useRef } from "react";
import { Languages, List, Settings } from "lucide-react";
import type { DemoKey } from "./demoLines";
import "./demobar.css";

/*
 * Onboarding's demo laptop shows Popsicle's bar (Handy's pill before), with
 * a plain mic with a face: the guide mascot is already on the page. The
 * pointer picks a key (Translate, Bullet points), which lights up; while you
 * speak the mic turns red and the keys give way to your voice's level, with
 * what you say in a bubble above; then three dots while it writes.
 */

export type DemoBarState = "hidden" | "rec" | "work";

const BARS = 9;
const STILL_BARS = [5, 9, 14, 18, 12, 16, 10, 7, 4];

export function DemoBar({
  state,
  still,
  lit,
  said,
}: {
  state: DemoBarState;
  still: boolean;
  /** The key picked for this take, lit. */
  lit: DemoKey | null;
  /** What's being said, shown while recording. */
  said: { text: string; lang: string } | null;
}) {
  const bars = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const set = (h: (i: number) => number) =>
      bars.current.forEach((b, i) => b && (b.style.height = `${h(i)}px`));
    if (state !== "rec") return set(() => 3);
    if (still) return set((i) => STILL_BARS[i]);
    const t0 = performance.now();
    let raf = 0;
    const loop = (now: number) => {
      const s = (now - t0) / 1000;
      const syllable = Math.max(
        0,
        Math.sin(s * 9.1) * 0.5 +
          Math.sin(s * 3.7 + 1) * 0.35 +
          (Math.random() - 0.3) * 0.35,
      );
      const level = Math.min(1, 0.12 + syllable * 0.95);
      set((i) => {
        const shape = 0.35 + 0.65 * Math.sin(((i + 0.5) / BARS) * Math.PI);
        return Math.max(3, level * shape * (0.65 + Math.random() * 0.35) * 18);
      });
      raf = requestAnimationFrame(loop);
    };
    raf = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(raf);
  }, [state, still]);

  return (
    <div className="db-wrap">
      <span
        className="db-said"
        data-on={(state !== "hidden" && !!said) || undefined}
        lang={said?.lang}
        dir="auto"
      >
        {said?.text}
      </span>
      <div className="db" data-state={state} aria-hidden="true">
        <span className="db-mic">
          <MicFace />
        </span>
        <span className="db-stage">
          <span className="db-layer db-keys">
            <span
              className="db-key"
              data-k="bullets"
              data-lit={lit === "bullets" || undefined}
            >
              <List strokeWidth={2.4} />
            </span>
            <span
              className="db-key"
              data-k="translate"
              data-lit={lit === "translate" || undefined}
            >
              <Languages strokeWidth={2.2} />
            </span>
            <span className="db-key">
              <Settings strokeWidth={2.2} />
            </span>
          </span>
          <span className="db-layer db-level">
            {Array.from({ length: BARS }, (_, i) => (
              <i
                key={i}
                ref={(el) => {
                  bars.current[i] = el;
                }}
              />
            ))}
          </span>
          <span className="db-layer db-dots">
            <i />
            <i />
            <i />
          </span>
        </span>
      </div>
    </div>
  );
}

/** A plain mic with two eyes and a smile, white on the mic key. */
function MicFace() {
  return (
    <svg viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <rect
        x="7.5"
        y="2.5"
        width="9"
        height="13"
        rx="4.5"
        stroke="currentColor"
        strokeWidth="2"
      />
      <circle cx="10.6" cy="7.8" r="1" fill="currentColor" />
      <circle cx="13.4" cy="7.8" r="1" fill="currentColor" />
      <path
        d="M10.4 10.6q1.6 1.4 3.2 0"
        stroke="currentColor"
        strokeWidth="1.4"
        strokeLinecap="round"
      />
      <path
        d="M5 11.5a7 7 0 0 0 14 0M12 18.5v3"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
      />
    </svg>
  );
}
