import { useEffect, useRef } from "react";
import { createPortal } from "react-dom";
import { MascotArt, MASCOT_ASPECT } from "@/popsicle/brand/BrandArt";
import "@/popsicle/brand/mascot.css";
import { prefersReducedMotion } from "@/lib/utils/motion";
import type { OnboardingStep } from "@/components/onboarding/onboardingStore";
import "./guide.css";

/*
 * The mascot that walks you through onboarding. On Welcome it starts as the
 * logo's mascot and hops out of it; then it sits on whatever you should press
 * next, and hops along to the next screen when you do:
 * - a `[data-guide-point]` on the screen (pick a language, Allow…), if any;
 * - otherwise the screen's main button (`[data-guide-next]`): it bounces
 *   now and then when it's ready, sways while it's still greyed out.
 * On Try it, whose own mascot takes over, it hops into that one and fades.
 * It never takes clicks (pointer-events: none).
 */

/** The mascot's size in px (the logo's picture). */
const BOX_H = 52;
const BOX_W = BOX_H * MASCOT_ASPECT;
/** Where its feet (the stick's end) are in the picture: a share of its
 *  width from the left, of its height from the top. */
const FEET_X = 0.48;
const FEET_Y = 0.99;
/** The same, in px from the box's top-left corner. */
const FEET = BOX_H * FEET_Y;
const FEET_LEFT = BOX_W * FEET_X;
/** Its eyes look around by at most this much, in the picture's pixels. */
const GAZE_X = 8;
const GAZE_Y = 7;
/** How far into the button it sits (its stick rests on the top edge). */
const SINK = 5;

type Mood = "go" | "wait" | "point" | "gone";
/** Short acts over the mood: hello on arrival, a dance for each step done. */
type Act = "wave" | "dance";

interface Spot {
  x: number;
  /** Where its feet are. */
  y: number;
  scale: number;
  mood: Mood;
}

const transformOf = (s: Spot) =>
  `translate(${s.x - FEET_LEFT}px, ${s.y - FEET}px) scale(${s.scale})`;

const visible = (el: Element) => {
  const r = el.getBoundingClientRect();
  return r.width > 0 && r.height > 0;
};

/** Where the guide wants to be now, or null to stay put. */
function findSpot(step: OnboardingStep, intro: boolean): Spot | null {
  if (step === "try" || step === "done") {
    const glove = document.querySelector(".try-glove");
    if (!glove) return null;
    const r = glove.getBoundingClientRect();
    return { x: r.left + r.width / 2, y: r.bottom, scale: 1, mood: "gone" };
  }
  if (intro) {
    // Where the logo's mascot is, at its size.
    const origin = document.querySelector("[data-guide-origin]");
    if (origin) {
      const r = origin.getBoundingClientRect();
      return {
        x: r.left + r.width * FEET_X,
        y: r.top + r.height * FEET_Y,
        scale: r.height / BOX_H,
        mood: "wait",
      };
    }
  }
  const point = [...document.querySelectorAll("[data-guide-point]")].find(
    (el) => visible(el) && !(el as HTMLButtonElement).disabled,
  );
  const next = document.querySelector<HTMLButtonElement>(
    "[data-guide-next] button",
  );
  const target = point ?? (next && visible(next) ? next : null);
  if (!target) return null;
  const r = target.getBoundingClientRect();
  const mood: Mood = point
    ? "point"
    : (target as HTMLButtonElement).disabled
      ? "wait"
      : "go";
  return {
    x: r.left + Math.min(24, r.width / 2),
    y: r.top + SINK,
    scale: 1,
    mood,
  };
}

export function OnboardingGuide({ step }: { step: OnboardingStep }) {
  const outer = useRef<HTMLDivElement>(null);
  const body = useRef<HTMLDivElement>(null);
  const stepRef = useRef(step);
  stepRef.current = step;

  useEffect(() => {
    const el = outer.current;
    const inner = body.current;
    if (!el || !inner) return;
    const still = prefersReducedMotion();
    // From the logo only when onboarding opens on its first screen.
    const introUntil =
      stepRef.current === "language" && !still ? performance.now() + 1100 : 0;
    let at: Spot | null = null;
    let hopping = false;
    let last = 0;
    let raf = 0;
    let actTimer = 0;
    let waved = false;

    /** A short act over the mood (CSS: [data-act]). */
    const act = (kind: Act, ms: number) => {
      if (still) return;
      el.dataset.act = kind;
      window.clearTimeout(actTimer);
      actTimer = window.setTimeout(() => delete el.dataset.act, ms);
    };
    const dance = () => act("dance", 1300);
    // A click on it: a little dance.
    inner.addEventListener("click", dance);

    // Its eyes follow the pointer.
    const gaze = (e: PointerEvent) => {
      const r = inner.getBoundingClientRect();
      const dx = e.clientX - (r.left + r.width / 2);
      const dy = e.clientY - (r.top + r.height * 0.35);
      const d = Math.hypot(dx, dy) || 1;
      const k = Math.min(1, d / 120);
      el.style.setProperty(
        "--og-gx",
        `${((dx / d) * GAZE_X * k).toFixed(2)}px`,
      );
      el.style.setProperty(
        "--og-gy",
        `${((dy / d) * GAZE_Y * k).toFixed(2)}px`,
      );
    };
    window.addEventListener("pointermove", gaze);

    const place = (spot: Spot) => {
      el.style.transform = transformOf(spot);
      el.dataset.mood = spot.mood;
      at = spot;
    };

    const hop = (to: Spot) => {
      const from = at!;
      hopping = true;
      const peak = Math.min(from.y, to.y) - 70;
      const mid: Spot = {
        x: (from.x + to.x) / 2,
        y: peak,
        scale: (from.scale + to.scale) / 2,
        mood: to.mood,
      };
      el.dataset.mood = "hop";
      const run = el.animate(
        [
          { transform: transformOf(from) },
          { transform: transformOf(mid), offset: 0.45 },
          { transform: transformOf(to) },
        ],
        { duration: 640, easing: "cubic-bezier(0.45, 0, 0.4, 1)" },
      );
      place(to);
      el.dataset.mood = "hop";
      run.onfinish = run.oncancel = () => {
        hopping = false;
        el.dataset.mood = to.mood;
        if (to.mood === "gone") el.style.opacity = "0";
        // Hello the first time it lands, then a dance for each new screen.
        else if (!waved) {
          waved = true;
          act("wave", 1800);
        } else dance();
        // Lands with a squash.
        inner.animate(
          [
            { scale: "1.18 0.8" },
            { scale: "0.94 1.08", offset: 0.5 },
            { scale: "1 1" },
          ],
          { duration: 320, easing: "ease-out" },
        );
      };
    };

    const tick = (now: number) => {
      raf = requestAnimationFrame(tick);
      const intro = now < introUntil;
      // While it follows the logo popping in, every frame; then calmer.
      if (!intro && now - last < 120) return;
      last = now;
      if (hopping) return;
      const spot = findSpot(stepRef.current, intro);
      if (!spot) return;
      if (!at) {
        place(spot);
        el.style.opacity = spot.mood === "gone" ? "0" : "1";
        return;
      }
      // Into Try it's own mascot: it fades once it has landed there.
      if (spot.mood !== "gone") el.style.opacity = "1";
      const far = Math.hypot(spot.x - at.x, spot.y - at.y);
      if (far < 2 && spot.scale === at.scale) {
        if (spot.mood !== at.mood) {
          // Something got done: the button woke up, a permission came in.
          if (spot.mood === "go" && at.mood !== "go") dance();
          place(spot);
        }
        return;
      }
      if (intro || still || far < 40) {
        place(spot);
        if (spot.mood === "gone") el.style.opacity = "0";
      } else hop(spot);
    };
    raf = requestAnimationFrame(tick);
    return () => {
      cancelAnimationFrame(raf);
      window.clearTimeout(actTimer);
      window.removeEventListener("pointermove", gaze);
      inner.removeEventListener("click", dance);
    };
  }, []);

  // It scales and turns from its feet.
  const origin = `${FEET_X * 100}% ${FEET_Y * 100}%`;
  // In the body: on Settings' sheet ("See the welcome again") a moving
  // ancestor would make its fixed place relative to the sheet, not the window.
  return createPortal(
    <div
      ref={outer}
      className="og"
      aria-hidden="true"
      style={{ width: BOX_W, height: BOX_H, transformOrigin: origin }}
    >
      <div ref={body} className="og-body" style={{ transformOrigin: origin }}>
        <MascotArt gazeClassName="og-gaze" className="pm-logo" />
      </div>
    </div>,
    document.body,
  );
}
