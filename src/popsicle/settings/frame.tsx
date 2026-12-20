import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { commands, type FrameView, type ResizeEdge } from "@/bindings";
import "./frame.css";

/** The frame's edges that resize Settings, and its two top corners. */
const EDGES: ResizeEdge[] = ["left", "right", "top", "topLeft", "topRight"];

/**
 * Over the bar, one slab (docs/mockups/impostazioni-carta.html, Lastra):
 * the bar widens to Settings' width and the sheet rises out of it. These
 * are the sheet's top corners; the bar keeps its own at the bottom.
 */
const SHEET_RADIUS = 26;
/** Opening: the bar widens over this long... */
const WIDEN_MS = 320;
/** ...and the sheet starts rising this much later, on a spring. */
const RISE_DELAY_MS = 50;
const OPEN_SLAB_MS = 700;
/** Closing: the sheet sinks, and the bar narrows over its last part. */
const SINK_FROM_MS = 40;
const SINK_MS = 270;
const NARROW_FROM_MS = 160;
const NARROW_MS = 260;
/** Keep under FRAME_CLOSE in settings_window.rs (it hides after). */
const CLOSE_SLAB_MS = 420;

const clamp01 = (x: number) => Math.max(0, Math.min(1, x));
const outCubic = (x: number) => 1 - Math.pow(1 - x, 3);
const inOutCubic = (x: number) =>
  x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
/** A damped spring (t in seconds): a few points past the end (they must
 * fit in the window's margin, FRAME_MARGIN), settled in ~0.5 s. */
function spring(t: number, zeta = 0.85, w = 14): number {
  const wd = w * Math.sqrt(1 - zeta * zeta);
  return (
    1 -
    Math.exp(-zeta * w * t) *
      (Math.cos(wd * t) + ((zeta * w) / wd) * Math.sin(wd * t))
  );
}

/**
 * Settings in their frame over the bar, as Rust places them
 * (popsicle/settings_window.rs): null when they show as a window of
 * their own.
 */
export function useSettingsFrame(): FrameView | null {
  const [frame, setFrame] = useState<FrameView | null>(null);
  useEffect(() => {
    // A page that (re)loads while framed: there at once, no growing.
    commands.popsicleSettingsFrame().then(
      (f) => {
        if (f) setFrame({ ...f, animate: false });
      },
      () => {},
    );
    const stops = [
      listen<FrameView>("popsicle-settings-frame", ({ payload }) =>
        setFrame(payload),
      ),
      listen("popsicle-settings-frame-off", () => setFrame(null)),
    ];
    return () => {
      stops.forEach((p) => p.then((s) => s()));
    };
  }, []);
  const framed = frame !== null;
  // On the bar the page is paper (bar-look.css, "Carta").
  useEffect(() => {
    const root = document.documentElement;
    if (framed) {
      root.dataset.framed = "true";
      root.dataset.paper = "true";
    } else {
      delete root.dataset.framed;
      delete root.dataset.paper;
    }
  }, [framed]);
  return frame;
}

/** The bar's own corner radius, by style: a pill for Isola and Vetro. */
function barRadius(bezel: number): number {
  const style = document.documentElement.dataset.frameStyle;
  return style === "island" || style === "glass" || !style ? bezel / 2 : 14;
}

/**
 * The slab over the bar: the bar (`bezel` tall, at the bottom), widened to
 * Settings' width, and the sheet resting on it. It grows from the pill:
 * the bar widens while the sheet rises out of it, always exactly as wide
 * as the bar, the top corners handed over from the bar to the sheet; it
 * closes the same way back. Drawn frame by frame, so the two never part.
 */
function useSlab(frame: FrameView) {
  const box = useRef<HTMLDivElement>(null);
  const sheet = useRef<HTMLDivElement>(null);
  const inner = useRef<HTMLDivElement>(null);
  const bar = useRef<HTMLDivElement>(null);
  const run = useRef(0);

  useLayoutEffect(() => {
    const el = box.current;
    const s = sheet.current;
    const i = inner.current;
    const b = bar.current;
    if (!el || !s || !i || !b) return;
    const fullW = el.clientWidth;
    const sheetH = el.clientHeight - frame.bezel;
    const barR = barRadius(frame.bezel);
    const from = { left: frame.barLeft, right: frame.barLeft + frame.barWidth };
    i.style.width = `${fullW}px`;
    i.style.height = `${sheetH}px`;

    // k: how wide (0 the pill, 1 Settings' width); h: the sheet's height.
    const shape = (k: number, h: number) => {
      const left = from.left * (1 - k);
      const right = from.right + (fullW - from.right) * k;
      const height = Math.max(0, h);
      for (const part of [s, b]) {
        part.style.left = `${left}px`;
        part.style.width = `${right - left}px`;
      }
      s.style.height = `${height}px`;
      i.style.left = `${-left}px`;
      const top = Math.min(SHEET_RADIUS, height);
      const barTop = Math.max(0, barR - height);
      s.style.borderRadius = `${top}px ${top}px 0 0`;
      b.style.borderRadius = `${barTop}px ${barTop}px ${barR}px ${barR}px`;
    };

    const id = ++run.current;
    const reduce = window.matchMedia(
      "(prefers-reduced-motion: reduce)",
    ).matches;
    if (!frame.animate || reduce) {
      if (frame.open) shape(1, sheetH);
      else shape(0, 0);
      return;
    }
    const ms = frame.open ? OPEN_SLAB_MS : CLOSE_SLAB_MS;
    const frameAt = frame.open
      ? (t: number) =>
          shape(
            outCubic(clamp01(t / WIDEN_MS)),
            t < RISE_DELAY_MS ? 0 : sheetH * spring((t - RISE_DELAY_MS) / 1000),
          )
      : (t: number) =>
          shape(
            1 - inOutCubic(clamp01((t - NARROW_FROM_MS) / NARROW_MS)),
            sheetH * (1 - inOutCubic(clamp01((t - SINK_FROM_MS) / SINK_MS))),
          );
    frameAt(0);
    const t0 = performance.now();
    const step = (now: number) => {
      if (run.current !== id) return;
      const t = now - t0;
      if (t >= ms) {
        // Exactly in place at the end (the spring may be a point off).
        if (frame.open) shape(1, sheetH);
        else shape(0, 0);
        return;
      }
      frameAt(t);
      requestAnimationFrame(step);
    };
    requestAnimationFrame(step);
  }, [frame]);

  return { box, sheet, inner, bar };
}

/** The grip on top: bar and Settings move together (popsicle/carry.rs). */
function Grip() {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      className="ps-frame-grip"
      aria-label={t("popsicle.carry")}
      title={t("popsicle.carry")}
      onPointerDown={(event) => {
        if (event.button !== 0) return;
        event.preventDefault();
        commands.popsicleCarry().catch(() => {});
      }}
    >
      <i />
      <i />
      <i />
    </button>
  );
}

/**
 * Over the bar: one slab, the bar widened at the bottom and the sheet of
 * paper on it, with the sections' keys at its top.
 */
function Slab({
  frame,
  keys,
  children,
}: {
  frame: FrameView;
  keys?: ReactNode;
  children: ReactNode;
}) {
  const { t } = useTranslation();
  const { box, sheet, inner, bar } = useSlab(frame);
  return (
    <div
      ref={box}
      className="ps-slab"
      data-open={frame.open}
      style={{
        inset: `${frame.marginTop}px ${frame.marginRight}px ${frame.marginBottom}px ${frame.marginLeft}px`,
      }}
    >
      <div ref={bar} className="ps-slab-bar" style={{ height: frame.bezel }} />
      <div
        ref={sheet}
        className="ps-slab-sheet"
        style={{ bottom: frame.bezel }}
      >
        <div ref={inner} className="ps-slab-in">
          {keys}
          <div className="ps-frame-screen">{children}</div>
        </div>
      </div>
      {frame.open && <Grip />}
      {/* Its edges make Settings smaller or bigger (popsicle/resize.rs). */}
      {frame.open &&
        EDGES.map((edge) => (
          <span
            key={edge}
            className="ps-frame-edge"
            data-edge={edge}
            title={t("popsicle.resize")}
            style={{
              bottom:
                edge === "left" || edge === "right"
                  ? frame.bezel + 18
                  : undefined,
            }}
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              commands.popsicleSettingsResize(edge).catch(() => {});
            }}
            onDoubleClick={() => {
              commands.popsicleSettingsResetSize().catch(() => {});
            }}
          />
        ))}
    </div>
  );
}

/** Settings out of the gear: over the bar, one slab with it. */
export function SettingsFrame({
  frame,
  keys,
  children,
}: {
  frame: FrameView;
  /** The sections' keys (SectionKeys.tsx). */
  keys?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Slab frame={frame} keys={keys}>
      {children}
    </Slab>
  );
}
