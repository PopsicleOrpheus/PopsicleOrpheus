import {
  applyAppearance,
  STYLE_COLORS,
  watchAppearance,
  type BarAppearance,
} from "@/popsicle/bar/appearance";
import "./pill-styles.css";

/**
 * The recording pill takes the bar's style and colors, or a style of its own
 * (Settings → Bar), with that style's colors. Sets the --pb-* colors and
 * data-pill-style on the overlay's document (pill-styles.css), and follows
 * changes and macOS light/dark.
 */
export function startPillStyle() {
  const media = window.matchMedia("(prefers-color-scheme: dark)");
  let current: BarAppearance | null = null;
  const apply = () => {
    if (!current) return;
    const own = current.pillStyle;
    const a: BarAppearance =
      own === "bar"
        ? current
        : { ...current, ...STYLE_COLORS[own], style: own, glassAdaptive: true };
    const dark = media.matches;
    applyAppearance(a, dark);
    document.documentElement.dataset.pillStyle =
      a.style === "glass" && a.glassAdaptive && dark ? "glass-dark" : a.style;
  };
  media.addEventListener("change", apply);
  watchAppearance((a) => {
    current = a;
    apply();
  }).catch(() => {});
}
