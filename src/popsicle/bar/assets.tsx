import { useEffect, useState, type ReactNode } from "react";

/*
 * Drop-in assets: files in public/popsicle-assets/ replace the built-in
 * drawings and synthesized sounds by name (see the README there). They are
 * read at run time, so a missing file is never an error: the built-in one is
 * used instead, and files can be added or removed without rebuilding.
 */

const BASE = "/popsicle-assets";
const SOUND_EXTENSIONS = ["mp3", "wav", "m4a"];

type Icon = { svg: string } | { png: string };

/** The files there are (vite.config.ts writes the list): only those are
 * asked for. Without the list (an old build), every name is tried. */
type Present = { icons: string[]; sounds: string[] } | null;
let present: Promise<Present> | null = null;
function presentFiles(): Promise<Present> {
  present ??= fetch(`${BASE}/index.json`)
    .then(async (r) =>
      r.ok && (r.headers.get("content-type") ?? "").includes("json")
        ? ((await r.json()) as Present)
        : null,
    )
    .catch(() => null);
  return present;
}
const has = async (dir: "icons" | "sounds", file: string) => {
  const files = await presentFiles();
  return !files || files[dir].includes(file);
};

const iconCache = new Map<string, Promise<Icon | null>>();
const soundCache = new Map<string, Promise<string | null>>();

/** `name.svg` (inlined, recolorable) or else `name.png`, or null. */
function loadIcon(name: string): Promise<Icon | null> {
  let pending = iconCache.get(name);
  if (!pending) {
    pending = (async () => {
      try {
        // The dev server answers a missing file with the app's HTML page
        // (status 200), so check what came back.
        if (await has("icons", `${name}.svg`)) {
          const svg = await fetch(`${BASE}/icons/${name}.svg`);
          const type = svg.headers.get("content-type") ?? "";
          if (svg.ok && type.includes("svg")) {
            const text = await svg.text();
            if (text.includes("<svg")) return { svg: text };
          }
        }
        if (await has("icons", `${name}.png`)) {
          const png = `${BASE}/icons/${name}.png`;
          const r = await fetch(png);
          if (r.ok && (r.headers.get("content-type") ?? "").includes("png")) {
            return { png };
          }
        }
      } catch {
        // fall through to the built-in drawing
      }
      return null;
    })();
    iconCache.set(name, pending);
  }
  return pending;
}

/** URL of the first `name.{mp3,wav,m4a}` that exists, or null. */
export function loadSound(name: string): Promise<string | null> {
  let pending = soundCache.get(name);
  if (!pending) {
    pending = (async () => {
      for (const ext of SOUND_EXTENSIONS) {
        if (!(await has("sounds", `${name}.${ext}`))) continue;
        const url = `${BASE}/sounds/${name}.${ext}`;
        try {
          const r = await fetch(url);
          const type = r.headers.get("content-type") ?? "";
          if (r.ok && (type.startsWith("audio") || type.includes("octet"))) {
            return url;
          }
        } catch {
          // try the next extension
        }
      }
      return null;
    })();
    soundCache.set(name, pending);
  }
  return pending;
}

/** Our icon named `name` if there is one (SVG or PNG), otherwise `fallback`. */
export function BarIcon({
  name,
  fallback,
  className = "pb-icon",
}: {
  name: string;
  fallback: ReactNode;
  className?: string;
}) {
  const [icon, setIcon] = useState<Icon | null>(null);
  useEffect(() => {
    let alive = true;
    loadIcon(name).then((found) => alive && setIcon(found));
    return () => {
      alive = false;
    };
  }, [name]);

  if (!icon) return <>{fallback}</>;
  if ("png" in icon) {
    return (
      <img
        className={`${className} pb-png`}
        src={icon.png}
        alt=""
        draggable={false}
      />
    );
  }
  return (
    <span
      className={`${className} pb-svg`}
      aria-hidden="true"
      // Our own files shipped with the app, inlined so `currentColor`
      // follows the icon color setting.
      dangerouslySetInnerHTML={{ __html: icon.svg }}
    />
  );
}
