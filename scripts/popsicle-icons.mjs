#!/usr/bin/env bun
/*
 * Draws Popsicle's icons and saves them as PNGs, with headless Chrome:
 * - the app icon (1024 px), then `bun tauri icon` makes every size from it;
 * - the menu bar icons (64 px, macOS template images: only the shape counts),
 *   in white, black and blue, for idle / recording / transcribing / warning.
 *
 *   bun scripts/popsicle-icons.mjs            # writes the files
 *   bun scripts/popsicle-icons.mjs --preview  # only into a temp folder
 *
 * The logo and its silhouette come from scripts/popsicle-logo.swift
 * (src-tauri/icons/popsicle-logo.png, src/popsicle/brand/assets/glyph.png);
 * the app icon is the same as BrandIcon in src/popsicle/brand/BrandArt.tsx.
 */
import { execFileSync } from "node:child_process";
import {
  mkdirSync,
  mkdtempSync,
  readFileSync,
  writeFileSync,
  copyFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";

const ROOT = resolve(import.meta.dir, "..");
const CHROME = "/Applications/Google Chrome.app/Contents/MacOS/Google Chrome";
const preview = process.argv.includes("--preview");
const work = mkdtempSync(join(tmpdir(), "popsicle-icons-"));

/** A PNG as a data: URL, and its size. */
function png(path) {
  const data = readFileSync(join(ROOT, path));
  return {
    href: `data:image/png;base64,${data.toString("base64")}`,
    width: data.readUInt32BE(16),
    height: data.readUInt32BE(20),
  };
}
const LOGO = png("src-tauri/icons/popsicle-logo.png");
const GLYPH = png("src/popsicle/brand/assets/glyph.png");

/** The menu bar silhouette (white, face cut out), in the 64×64 box, at
 *  `scale` around (32, cy); as a mask (white) or a hole in one (black). */
const glyphImage = (scale = 1, cy = 32, hole = false) => {
  const h = 58 * scale;
  const w = (h * GLYPH.width) / GLYPH.height;
  return `<image href="${GLYPH.href}" x="${32 - w / 2}" y="${cy - h / 2}" width="${w}" height="${h}"${hole ? ' filter="url(#black)"' : ""}/>`;
};
const BLACK = `<filter id="black"><feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0"/></filter>`;
const glyph = (c) =>
  `<defs><mask id="g">${glyphImage()}</mask></defs>
   <rect width="64" height="64" fill="${c}" mask="url(#g)"/>`;

/* Where the logo sits on the key (as BrandIcon): 600 tall, the body's
   middle (the motion lines stick out on the right) at the key's middle. */
const LOGO_H = 600;
const LOGO_W = (LOGO_H * LOGO.width) / LOGO.height;
const BODY_MID = GLYPH.width / GLYPH.height / (LOGO.width / LOGO.height) / 2;

/* App icon: the logo on a white key (as BrandIcon). */
const appIcon = `
<svg xmlns="http://www.w3.org/2000/svg" width="1024" height="1024" viewBox="0 0 1024 1024">
  <defs>
    <linearGradient id="key" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#ffffff"/><stop offset=".7" stop-color="#f6f8fb"/><stop offset="1" stop-color="#e9edf4"/></linearGradient>
    <radialGradient id="light" cx=".5" cy="0" r=".9">
      <stop offset="0" stop-color="#fff" stop-opacity=".9"/><stop offset="1" stop-color="#fff" stop-opacity="0"/></radialGradient>
    <filter id="tile" filterUnits="userSpaceOnUse" x="40" y="60" width="944" height="944">
      <feDropShadow dx="0" dy="6" stdDeviation="8" flood-color="#1d2740" flood-opacity=".12"/></filter>
    <filter id="pop" filterUnits="userSpaceOnUse" x="100" y="100" width="824" height="824">
      <feDropShadow dx="0" dy="18" stdDeviation="20" flood-color="#000" flood-opacity=".22"/></filter>
  </defs>
  <rect x="100" y="100" width="824" height="824" rx="196" fill="url(#key)" filter="url(#tile)"/>
  <rect x="100" y="100" width="824" height="420" rx="196" fill="url(#light)"/>
  <rect x="101.5" y="101.5" width="821" height="821" rx="194.5" fill="none" stroke="#1d2740" stroke-opacity=".07" stroke-width="3"/>
  <image href="${LOGO.href}" x="${512 - LOGO_W * BODY_MID}" y="${520 - LOGO_H / 2}" width="${LOGO_W}" height="${LOGO_H}" filter="url(#pop)"/>
</svg>`;

/** Holes in a disc, for the busy states. */
const disc = (color, holes) => `
  <defs>${BLACK}<mask id="m"><rect width="64" height="64" fill="#fff"/>${holes}</mask></defs>
  <circle cx="32" cy="32" r="30" fill="${color}" mask="url(#m)"/>`;

/** Menu bar shapes, 64×64, in one color. */
const tray = {
  idle: (c) => glyph(c),
  // The mascot cut out of a disc: recording.
  recording: (c) => disc(c, glyphImage(0.72, 33, true)),
  // Three dots in a disc: writing.
  transcribing: (c) =>
    disc(
      c,
      `<circle cx="19" cy="32" r="5" fill="#000"/><circle cx="32" cy="32" r="5" fill="#000"/><circle cx="45" cy="32" r="5" fill="#000"/>`,
    ),
  // The mascot with a "!" badge: something needs a look.
  warning: (c) => `
    <defs><mask id="w"><rect width="64" height="64" fill="#fff"/><circle cx="49" cy="49" r="16" fill="#000"/></mask>
    <mask id="b"><rect width="64" height="64" fill="#fff"/><rect x="47" y="39" width="4" height="11" rx="2" fill="#000"/><circle cx="49" cy="55" r="2.4" fill="#000"/></mask></defs>
    <g mask="url(#w)">${glyph(c)}</g>
    <circle cx="49" cy="49" r="13" fill="${c}" mask="url(#b)"/>`,
};

function render(svg, size, out) {
  const html = join(work, `${Math.random().toString(36).slice(2)}.html`);
  writeFileSync(
    html,
    `<!doctype html><html><body style="margin:0;background:transparent">${svg}</body></html>`,
  );
  execFileSync(
    CHROME,
    [
      "--headless=new",
      "--disable-gpu",
      "--hide-scrollbars",
      "--force-device-scale-factor=1",
      "--default-background-color=00000000",
      `--window-size=${size},${size}`,
      `--screenshot=${out}`,
      `file://${html}`,
    ],
    { stdio: "ignore" },
  );
}

const traySvg = (body) =>
  `<svg xmlns="http://www.w3.org/2000/svg" width="64" height="64" viewBox="0 0 64 64">${body}</svg>`;

const outDir = preview ? join(work, "out") : null;
if (outDir) mkdirSync(outDir, { recursive: true });
const resources = join(ROOT, "src-tauri/resources");
const target = (name) => (outDir ? join(outDir, name) : join(resources, name));

// White for dark menu bars, black for light ones (both template images),
// blue for Linux's colored tray.
const COLORS = { light: "#ffffff", dark: "#000000", colored: "#2f7bff" };
const NAMES = {
  idle: {
    light: "tray_idle.png",
    dark: "tray_idle_dark.png",
    colored: "handy.png",
  },
  recording: {
    light: "tray_recording.png",
    dark: "tray_recording_dark.png",
    colored: "recording.png",
  },
  transcribing: {
    light: "tray_transcribing.png",
    dark: "tray_transcribing_dark.png",
    colored: "transcribing.png",
  },
  warning: {
    light: "tray_idle_warning.png",
    dark: "tray_idle_warning_dark.png",
    colored: "handy_warning.png",
  },
};
for (const [state, files] of Object.entries(NAMES)) {
  for (const [tone, file] of Object.entries(files)) {
    render(traySvg(tray[state](COLORS[tone])), 64, target(file));
  }
}

const iconPng = outDir
  ? join(outDir, "app-icon.png")
  : join(work, "app-icon.png");
render(appIcon, 1024, iconPng);
if (!preview) {
  copyFileSync(iconPng, join(ROOT, "src-tauri/icons/popsicle-source.png"));
  execFileSync("bun", ["run", "tauri", "icon", iconPng], {
    cwd: ROOT,
    stdio: "inherit",
  });
}
console.log(outDir ?? "icons written");
