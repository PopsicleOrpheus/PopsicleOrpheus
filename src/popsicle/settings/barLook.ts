import { useEffect, useState } from "react";
import {
  applyAppearance,
  isDark,
  resolveColors,
  useSystemDark,
  watchAppearance,
  type BarAppearance,
  type BarStyle,
} from "../bar/appearance";
import "./bar-look.css";

/** The sheet's paper, warm or cool after the bar's style. */
const PAPER: Record<BarStyle, string> = {
  island: "#f8f6f2",
  glass: "#f6f6f8",
  hardware: "#f6f4ee",
  playful: "#fbfaf8",
  cartoon: "#f5f6f8",
};

/** The controls' ink with a light bar (a dark bar lends its own color). */
const INK: Record<BarStyle, string> = {
  island: "#1e1e1e",
  glass: "#3a3a3e",
  hardware: "#2b2b2b",
  playful: "#3c3c3c",
  cartoon: "#1b1d22",
};

/**
 * Settings in the bar's style (Settings → Bar, on by default): the window
 * takes the bar's colors (the same --pb-* variables the bar uses) and its
 * style's shapes (bar-look.css), live as they change. Off, or on the
 * onboarding screens (`enabled` false), Popsicle's own light or dark look.
 * On the sheet resting on the bar (`paper`), their own paper look.
 */
export function useBarLook(enabled: boolean, paper = false): void {
  const systemDark = useSystemDark();
  const [appearance, setAppearance] = useState<BarAppearance | null>(null);

  useEffect(() => {
    const stop = watchAppearance(setAppearance);
    return () => {
      stop.then((s) => s());
    };
  }, []);

  useEffect(() => {
    const root = document.documentElement;
    // The bar's colors are always there: Settings' frame takes them.
    if (enabled && appearance) {
      applyAppearance(appearance, systemDark, root);
      // On the bar, Settings are a sheet of paper resting on it (frame.tsx,
      // bar-look.css "Carta"): its tint, and the ink of its controls, a
      // matte dark of the bar's own family, never a brand color.
      const bar = resolveColors(appearance, systemDark).barColor;
      root.dataset.frameStyle = appearance.style;
      root.style.setProperty("--ps-paper", PAPER[appearance.style]);
      root.style.setProperty(
        "--ps-ink",
        isDark(bar) ? bar : INK[appearance.style],
      );
    }
    // On paper (resting on the bar) Settings have their own look, "Carta"
    // in bar-look.css: only the colors come from the bar.
    if (!enabled || paper || !appearance?.settingsFollowBar) {
      delete root.dataset.barStyle;
      delete root.dataset.barTone;
      return;
    }
    root.dataset.barStyle = appearance.style;
    root.dataset.barTone = isDark(
      resolveColors(appearance, systemDark).barColor,
    )
      ? "dark"
      : "light";
  }, [enabled, paper, appearance, systemDark]);
}
