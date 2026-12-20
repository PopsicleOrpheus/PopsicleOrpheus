/*
 * Popsicle's looks, chosen in Settings → Appearance: one choice changes the
 * whole app, the mascot's color (the logo, the onboarding guide, the Dock),
 * Settings' colors and page tint, the welcome and the menu bar panel.
 * "Original", the default, is the black popsicle of the app icon. Some
 * unlock with the days Popsicle has been used, like the mascot's hats.
 */

export type BrandId =
  | "original"
  | "graphite"
  | "silver"
  | "ice"
  | "night"
  | "matte"
  | "slate"
  | "petrol"
  | "iceDark"
  | "raspberry"
  | "tutti"
  | "mint"
  | "watermelon"
  | "sunset"
  | "lava"
  | "aurora"
  | "bat"
  | "galaxy"
  | "orpheus";

export interface BrandTheme {
  id: BrandId;
  /** The look's gradient, top-left to bottom-right (the sidebar's keys,
   *  the tint of the logo's key in Settings). */
  body: [string, string, string];
  /** What's drawn on the gradient (the sidebar's icons). */
  eyes: string;
  /** How shiny (0–1), kept for the --brand-gloss variable. */
  gloss: number;
  /** The key behind the logo, top to bottom, and the hairline inside it. */
  key: [string, string];
  rim: string;
  /** A soft shadow in the look's color. */
  shadow: string;
  /** Settings' accent (links, picks, focus) in light and dark mode. */
  accent: { light: string; dark: string };
  /** Solid fill under white text (main buttons, switches). */
  strong: string;
  /** A playful one (shown after the serious ones). */
  playful?: boolean;
  /**
   * The mascot's body in this look (mascotColor.ts repaints the black
   * popsicle with it); "original" leaves it black as drawn.
   */
  mascot: "original" | BrandId;
  /** Unlocked after this many days of use (popsicle/usage.rs). */
  unlockDays?: number;
}

const WHITE_KEY: [string, string] = ["#ffffff", "#e9edf4"];
const INK_RIM = "rgba(29,39,64,.07)";
const NAVY = "#1d2740";
const ICE_BODY: [string, string, string] = ["#3b6cff", "#3aa8ff", "#7fe3f5"];

export const BRANDS: BrandTheme[] = [
  {
    // The logo as drawn: the black popsicle, Settings in their usual blue.
    id: "original",
    body: ["#15171c", "#2b2f37", "#4a505c"],
    eyes: "#d6dae2",
    gloss: 0.3,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#000000",
    accent: { light: "#2f5fd0", dark: "#7aa6ff" },
    strong: "#2a55c4",
    mascot: "original",
  },
  {
    id: "graphite",
    body: ["#1f232b", "#2a3a63", "#3d74e8"],
    eyes: "#b8d4ff",
    gloss: 0.5,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#0d1a3a",
    accent: { light: "#2f5fd0", dark: "#7aa6ff" },
    strong: "#2a55c4",
    mascot: "graphite",
  },
  {
    id: "silver",
    body: ["#aab2c0", "#cfd5df", "#eef1f6"],
    eyes: NAVY,
    gloss: 0.9,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#3a4357",
    accent: { light: "#566173", dark: "#b9c2d0" },
    strong: "#4a5466",
    mascot: "silver",
  },
  {
    id: "ice",
    body: ICE_BODY,
    eyes: NAVY,
    gloss: 0.82,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#1f4fd1",
    accent: { light: "#2f7bff", dark: "#5b9bff" },
    strong: "#2468e8",
    mascot: "ice",
  },
  {
    id: "night",
    body: ["#1d2b5c", "#2f62e0", "#69b6ff"],
    eyes: "#b8d4ff",
    gloss: 0.6,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#16307a",
    accent: { light: "#2a4fb8", dark: "#7aa8ff" },
    strong: "#24449e",
    mascot: "night",
  },
  {
    id: "matte",
    body: ["#15171c", "#2b2f37", "#4a505c"],
    eyes: "#c9ced8",
    gloss: 0.28,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#000000",
    accent: { light: "#2b2f37", dark: "#c9ced8" },
    strong: "#2b2f37",
    mascot: "matte",
  },
  {
    id: "slate",
    body: ["#2c3850", "#47587c", "#8195bd"],
    eyes: "#c7d4ee",
    gloss: 0.55,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#1c2638",
    accent: { light: "#47587c", dark: "#9fb1d6" },
    strong: "#3d4c6c",
    mascot: "slate",
  },
  {
    id: "petrol",
    body: ["#0d3550", "#16607f", "#3b9cbc"],
    eyes: "#b5e6f2",
    gloss: 0.55,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#082636",
    accent: { light: "#16607f", dark: "#5cc0de" },
    strong: "#145a77",
    mascot: "petrol",
  },
  {
    id: "iceDark",
    body: ICE_BODY,
    eyes: NAVY,
    gloss: 0.82,
    key: ["#2e323b", "#16181d"],
    rim: "rgba(255,255,255,.1)",
    shadow: "#000000",
    accent: { light: "#2f7bff", dark: "#5b9bff" },
    strong: "#2468e8",
    mascot: "ice",
  },
  {
    id: "raspberry",
    body: ["#f0407a", "#ff6f6b", "#ffb877"],
    eyes: NAVY,
    gloss: 0.82,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#d0405a",
    accent: { light: "#e23d6d", dark: "#ff7fa3" },
    strong: "#d93466",
    mascot: "raspberry",
    playful: true,
  },
  {
    id: "tutti",
    body: ["#38a3ff", "#7a5cff", "#ff8ec2"],
    eyes: NAVY,
    gloss: 0.82,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#5a3fd0",
    accent: { light: "#6a4cf0", dark: "#a592ff" },
    strong: "#5f43e0",
    mascot: "tutti",
    playful: true,
  },
  {
    id: "mint",
    body: ["#0fa894", "#36d1b2", "#aef3dc"],
    eyes: NAVY,
    gloss: 0.82,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#0b7d6c",
    accent: { light: "#0f9583", dark: "#4fd8bd" },
    strong: "#0d8c7a",
    mascot: "mint",
    playful: true,
  },
  // ---- Unlocked by days of use, between the hats' days (extras.tsx). ----
  {
    id: "watermelon",
    body: ["#ff4d5e", "#f03a52", "#2fae4a"],
    eyes: NAVY,
    gloss: 0.82,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#b8283c",
    accent: { light: "#d92f4a", dark: "#ff7d8e" },
    strong: "#cc2a44",
    mascot: "watermelon",
    unlockDays: 5,
  },
  {
    id: "sunset",
    body: ["#ff8a3d", "#ff4f8b", "#7b4dff"],
    eyes: NAVY,
    gloss: 0.8,
    key: WHITE_KEY,
    rim: INK_RIM,
    shadow: "#c4386e",
    accent: { light: "#e0457a", dark: "#ff8fb4" },
    strong: "#d63c72",
    mascot: "sunset",
    unlockDays: 10,
  },
  {
    // Embers inside, glowing at the edge.
    id: "lava",
    body: ["#3a0d0d", "#c0261b", "#ff9a2e"],
    eyes: "#ffe2b8",
    gloss: 0.6,
    key: ["#2a1512", "#120807"],
    rim: "rgba(255,140,60,.35)",
    shadow: "#7a1208",
    accent: { light: "#c0361b", dark: "#ff8a4a" },
    strong: "#b3301a",
    mascot: "lava",
    unlockDays: 21,
  },
  {
    id: "aurora",
    body: ["#0b2a3a", "#1fbf8f", "#9a6bff"],
    eyes: "#d9fff3",
    gloss: 0.7,
    key: ["#13233a", "#08111d"],
    rim: "rgba(120,255,210,.3)",
    shadow: "#0a4a44",
    accent: { light: "#128a6c", dark: "#4fe0b5" },
    strong: "#11806a",
    mascot: "aurora",
    unlockDays: 30,
  },
  {
    // The night watcher: a black popsicle on a yellow signal, like a
    // light in the sky (an original look, no one's emblem).
    id: "bat",
    body: ["#0c0d10", "#22252c", "#454a55"],
    eyes: "#ffd23f",
    gloss: 0.35,
    key: ["#ffd84a", "#e9a800"],
    rim: "rgba(29,39,64,.35)",
    shadow: "#000000",
    accent: { light: "#8a6a00", dark: "#ffd23f" },
    strong: "#22252c",
    mascot: "bat",
    unlockDays: 50,
  },
  {
    id: "galaxy",
    body: ["#0d0b2e", "#4b2bbf", "#ff7ad9"],
    eyes: "#ece4ff",
    gloss: 0.75,
    key: ["#1a1640", "#0a0820"],
    rim: "rgba(200,170,255,.3)",
    shadow: "#2a1580",
    accent: { light: "#5a3ad0", dark: "#b49cff" },
    strong: "#4f30c4",
    mascot: "galaxy",
    unlockDays: 75,
  },
  {
    // Popsicle Orpheus: a golden popsicle, as the lyre, on deep purple.
    id: "orpheus",
    body: ["#b07a12", "#f0c23a", "#fff3c4"],
    eyes: "#2b1846",
    gloss: 0.95,
    key: ["#3a1f5e", "#1c0e30"],
    rim: "rgba(255,215,120,.5)",
    shadow: "#5a3a08",
    accent: { light: "#5b2d91", dark: "#e2bf5c" },
    strong: "#4f2785",
    mascot: "orpheus",
    unlockDays: 100,
  },
];

export const DEFAULT_BRAND: BrandId = "original";

/** Whether a look can be chosen after `days` of use. */
export const isUnlocked = (brand: BrandTheme, days: number): boolean =>
  !brand.unlockDays || days >= brand.unlockDays;

export const brandOf = (id: string | null | undefined): BrandTheme =>
  BRANDS.find((b) => b.id === id) ?? BRANDS[0];
