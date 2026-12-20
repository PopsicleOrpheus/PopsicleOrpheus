import { useEffect, useState } from "react";
import { type Store } from "@tauri-apps/plugin-store";
import { prefs } from "@/popsicle/prefs";

/**
 * Everything the user can customize about the bar. Darker shades (button
 * lips, borders) are derived in CSS with color-mix, so only base colors are
 * stored.
 */
export interface BarAppearance {
  barColor: string;
  buttonColor: string;
  iconColor: string;
  mascotColor: string;
  mascotBackground: string;
  /** 0.7 – 1.5, multiplies every dimension of the bar. */
  scale: number;
  sound: boolean;
  /**
   * "Adaptive" flavor: ignores the colors above and follows macOS instead,
   * dark bar in light mode and light bar in dark mode, with a strong outline
   * that stands out on any background.
   */
  adaptive: boolean;
  /**
   * The bar's look (see bar.css): "island" black island, "glass" light
   * macOS-style glass, "hardware" ivory keys and an orange button,
   * "playful" chunky colored keys, "cartoon" the first Popsicle look:
   * Duolingo-style 3D keys with a glossy streak and the mascot on the mic.
   */
  style: BarStyle;
  /**
   * Glass style only: follow macOS light/dark (light glass with dark icons,
   * or dark glass with light ones) instead of the colors above.
   */
  glassAdaptive: boolean;
  /**
   * Eyes and a mouth on the mic, drawn in each style's line look (Cartoon 3D
   * always has its mascot). Off: the plain mic icon.
   */
  micFace: boolean;
  /**
   * "slab": the bar has thickness, its side showing underneath like a slab
   * of plastic or metal (bar.css, data-depth). "flat": as it always was.
   */
  depth: BarDepth;
  /**
   * The mascot reacts and has moods: nods, a puzzled "?", sweat, a cheer,
   * asleep after an hour, eyes on the pointer (bar/mascot.tsx).
   */
  moods: boolean;
  /**
   * The notepad takes the bar's style (dark page for Isola, glass, ivory…);
   * off: the white sheet whatever the bar (note/note.css).
   */
  noteFollowsBar: boolean;
  /**
   * The settings window takes the bar's style and colors (black Isola,
   * glass, ivory keys…); off: Popsicle's own light or dark look.
   */
  settingsFollowBar: boolean;
  /**
   * The recording pill at the top of the screen: "bar" takes the bar's
   * style and colors; a style takes that style with its own colors
   * (overlay/pill-styles.css).
   */
  pillStyle: PillStyle;
}

/** How thick the bar looks. */
export type BarDepth = "flat" | "slab";

/** The recording pill's look: like the bar, or one of the styles. */
export type PillStyle = "bar" | BarStyle;

export type BarStyle = "island" | "glass" | "hardware" | "playful" | "cartoon";
export const BAR_STYLES: BarStyle[] = [
  "island",
  "glass",
  "hardware",
  "playful",
  "cartoon",
];

/** Each style's own colors, applied when it is picked; the user can then change them. */
export const STYLE_COLORS: Record<BarStyle, BarColors> = {
  // A very dark grey, softer than black (Paolo, 17 Nov).
  island: {
    barColor: "#1e1e1e",
    buttonColor: "#ffffff",
    iconColor: "#f5f5f7",
    mascotColor: "#1e1e1e",
    mascotBackground: "#f5f5f7",
  },
  glass: {
    barColor: "#fafafc",
    buttonColor: "#000000",
    iconColor: "#1d1d1f",
    mascotColor: "#ffffff",
    // A soft matte ink, not blue and not pitch black: the mic and the
    // notepad key (Paolo, 18 Nov).
    mascotBackground: "#3a3a3e",
  },
  hardware: {
    barColor: "#ebe8e0",
    buttonColor: "#f4f2ec",
    iconColor: "#2b2b2b",
    mascotColor: "#ffffff",
    mascotBackground: "#ff5a1f",
  },
  playful: {
    barColor: "#ffffff",
    buttonColor: "#ffffff",
    iconColor: "#4a4a4a",
    mascotColor: "#ffffff",
    mascotBackground: "#ef3e44",
  },
  // The old "Nero" flavor the cartoon look shipped with, but the mic in
  // the logo's blue so it stands apart from the other keys.
  cartoon: {
    barColor: "#0f1013",
    buttonColor: "#26282e",
    iconColor: "#eceef2",
    mascotColor: "#ffffff",
    mascotBackground: "#2f7bff",
  },
};

/** Out of the box: the "Isola" style with its own colors. */
export const DEFAULT_APPEARANCE: BarAppearance = {
  barColor: "#1e1e1e",
  buttonColor: "#ffffff",
  iconColor: "#f5f5f7",
  mascotColor: "#1e1e1e",
  mascotBackground: "#f5f5f7",
  scale: 1,
  sound: true,
  adaptive: false,
  style: "island",
  glassAdaptive: true,
  micFace: false,
  depth: "flat",
  moods: true,
  noteFollowsBar: true,
  settingsFollowBar: true,
  pillStyle: "bar",
};

/** The adaptive glass, by macOS appearance. */
export const GLASS_COLORS: { light: BarColors; dark: BarColors } = {
  light: {
    barColor: "#fafafc",
    // On glass, "buttons" is the tint of a hovered key.
    buttonColor: "#000000",
    iconColor: "#1d1d1f",
    mascotColor: "#ffffff",
    mascotBackground: "#3a3a3e",
  },
  // On dark glass the ink turns to paper.
  dark: {
    barColor: "#1c1c1e",
    buttonColor: "#ffffff",
    iconColor: "#f5f5f7",
    mascotColor: "#1c1c1e",
    mascotBackground: "#f5f5f7",
  },
};

export type BarColors = Pick<
  BarAppearance,
  "barColor" | "buttonColor" | "iconColor" | "mascotColor" | "mascotBackground"
>;

export const COLOR_KEYS: (keyof BarColors)[] = [
  "barColor",
  "buttonColor",
  "iconColor",
  "mascotColor",
  "mascotBackground",
];

/** The adaptive flavor's colors, by macOS appearance. */
export const ADAPTIVE_COLORS: { light: BarColors; dark: BarColors } = {
  // Light mode, light windows: a deep dark bar with bright buttons.
  light: {
    barColor: "#0b0c10",
    buttonColor: "#2c3039",
    iconColor: "#ffffff",
    mascotColor: "#ffffff",
    mascotBackground: "#2f7bff",
  },
  // Dark mode, dark windows: a near-white bar with crisp dark icons.
  dark: {
    barColor: "#f9fafc",
    buttonColor: "#ffffff",
    iconColor: "#16181d",
    mascotColor: "#ffffff",
    mascotBackground: "#2f7bff",
  },
};

/** The colors actually drawn: the adaptive set for this appearance, or the user's. */
export function resolveColors(
  a: BarAppearance,
  systemDark: boolean,
): BarColors {
  if (a.style === "glass" && a.glassAdaptive)
    return systemDark ? GLASS_COLORS.dark : GLASS_COLORS.light;
  if (a.adaptive)
    return systemDark ? ADAPTIVE_COLORS.dark : ADAPTIVE_COLORS.light;
  return {
    barColor: a.barColor,
    buttonColor: a.buttonColor,
    iconColor: a.iconColor,
    mascotColor: a.mascotColor,
    mascotBackground: a.mascotBackground,
  };
}

/** Tracks macOS light/dark mode (webviews follow the system appearance). */
export function useSystemDark(): boolean {
  const query = "(prefers-color-scheme: dark)";
  const [dark, setDark] = useState(() => window.matchMedia(query).matches);
  useEffect(() => {
    const media = window.matchMedia(query);
    const onChange = () => setDark(media.matches);
    onChange();
    media.addEventListener("change", onChange);
    return () => media.removeEventListener("change", onChange);
  }, []);
  return dark;
}

// ---------- color math for derived shades ----------

type Rgb = [number, number, number];

function parseHex(hex: string): Rgb | null {
  const m = /^#?([0-9a-f]{6})$/i.exec(hex.trim());
  if (!m) return null;
  const v = parseInt(m[1], 16);
  return [(v >> 16) & 0xff, (v >> 8) & 0xff, v & 0xff];
}

function toHex([r, g, b]: Rgb): string {
  return `#${[r, g, b]
    .map((c) =>
      Math.round(Math.min(255, Math.max(0, c)))
        .toString(16)
        .padStart(2, "0"),
    )
    .join("")}`;
}

/** `amount` of `to` mixed into `from`, in sRGB. */
function mix(from: Rgb, to: Rgb, amount: number): Rgb {
  return [0, 1, 2].map((i) => from[i] + (to[i] - from[i]) * amount) as Rgb;
}

/** WCAG relative luminance, 0 (black) – 1 (white). */
function luminance([r, g, b]: Rgb): number {
  const lin = (c: number) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
  };
  return 0.2126 * lin(r) + 0.7152 * lin(g) + 0.0722 * lin(b);
}

export function isDark(hex: string): boolean {
  const rgb = parseHex(hex);
  return rgb ? luminance(rgb) < 0.18 : false;
}

/** Whether this color stands out on white paper (about 3:1 or more). */
export function showsOnWhite(hex: string): boolean {
  const rgb = parseHex(hex);
  return rgb ? luminance(rgb) < 0.3 : false;
}

/**
 * Border and 3D lip of a button with this face. Colored and light faces get
 * a darker lip; near-black faces a lighter one, or it would vanish into a
 * dark bar.
 */
function edgeOf(hex: string): string {
  const rgb = parseHex(hex);
  if (!rgb) return hex;
  return luminance(rgb) < 0.1
    ? toHex(mix(rgb, [255, 255, 255], 0.28))
    : toHex(mix(rgb, [0, 0, 0], 0.36));
}

/** How strongly the native glass takes the bar color. */
export function glassTint(
  a: BarAppearance,
  systemDark: boolean,
): { color: string; alpha: number } {
  if (a.style === "glass") {
    // Fairly opaque, so whatever is behind the bar (a dark photo under the
    // light glass, a white page under the dark one) doesn't swallow the
    // icons; it still bends what is behind it.
    return {
      color: resolveColors(a, systemDark).barColor,
      alpha: a.glassAdaptive ? 0.78 : 0.7,
    };
  }
  return {
    color: resolveColors(a, systemDark).barColor,
    // Adaptive: far more opaque, so the bar always reads against the
    // background, while still bending what is behind it. Light bars are
    // fairly opaque too ("metallic white"); dark ones stay see-through.
    alpha: a.adaptive
      ? 0.5
      : isDark(resolveColors(a, systemDark).barColor)
        ? 0.35
        : 0.6,
  };
}

const STORE_KEY = "barAppearance";

/** Saves the appearance; the bar picks it up live through the store. */
export async function saveAppearance(a: BarAppearance): Promise<void> {
  const store = await prefs();
  await store.set(STORE_KEY, { ...a, scale: clampScale(a.scale) });
}

function clampScale(scale: unknown): number {
  const n = typeof scale === "number" && Number.isFinite(scale) ? scale : 1;
  return Math.min(1.5, Math.max(0.7, n));
}

/** Isola's colors before 17 Nov: absolute black, now a very dark grey. */
const OLD_ISLAND_BLACK = "#0b0b0c";

function normalize(value: Partial<BarAppearance> | undefined): BarAppearance {
  const merged = { ...DEFAULT_APPEARANCE, ...(value ?? {}) };
  // Vetro still on yesterday's pitch-black ink: the softer one.
  if (
    merged.style === "glass" &&
    merged.mascotBackground.toLowerCase() === "#232323"
  ) {
    merged.mascotBackground = STYLE_COLORS.glass.mascotBackground;
  }
  // Isola still on the old black (never recolored by hand): the new grey.
  if (
    merged.style === "island" &&
    merged.barColor.toLowerCase() === OLD_ISLAND_BLACK
  ) {
    merged.barColor = STYLE_COLORS.island.barColor;
    if (merged.mascotColor.toLowerCase() === OLD_ISLAND_BLACK) {
      merged.mascotColor = STYLE_COLORS.island.mascotColor;
    }
  }
  return {
    ...merged,
    scale: clampScale(merged.scale),
    // The four styles replaced the adaptive flavor.
    adaptive: false,
    style: BAR_STYLES.includes(merged.style) ? merged.style : "island",
    glassAdaptive: merged.glassAdaptive !== false,
    micFace: merged.micFace === true,
    depth: merged.depth === "slab" ? "slab" : "flat",
    moods: merged.moods !== false,
    noteFollowsBar: merged.noteFollowsBar !== false,
    settingsFollowBar: merged.settingsFollowBar !== false,
    pillStyle: BAR_STYLES.includes(merged.pillStyle as BarStyle)
      ? merged.pillStyle
      : "bar",
  };
}

export function applyAppearance(
  a: BarAppearance,
  systemDark: boolean,
  root = document.documentElement,
) {
  const c = resolveColors(a, systemDark);
  root.style.setProperty("--pb-bar", c.barColor);
  root.style.setProperty("--pb-button", c.buttonColor);
  root.style.setProperty("--pb-button-edge", edgeOf(c.buttonColor));
  root.style.setProperty("--pb-icon", c.iconColor);
  root.style.setProperty("--pb-mascot", c.mascotColor);
  root.style.setProperty("--pb-mascot-bg", c.mascotBackground);
  root.style.setProperty("--pb-mascot-edge", edgeOf(c.mascotBackground));
  root.style.setProperty("--pb-s", String(a.scale));
}

/**
 * Loads the saved appearance and calls `onChange` now and whenever it changes
 * (e.g. from the settings window). Falls back to the defaults if the store is
 * unavailable, so the bar always renders.
 */
export async function watchAppearance(
  onChange: (a: BarAppearance) => void,
): Promise<() => void> {
  let store: Store;
  try {
    store = await prefs();
  } catch {
    onChange(DEFAULT_APPEARANCE);
    return () => {};
  }
  onChange(normalize(await store.get<Partial<BarAppearance>>(STORE_KEY)));
  return store.onKeyChange<Partial<BarAppearance>>(STORE_KEY, (value) =>
    onChange(normalize(value)),
  );
}
