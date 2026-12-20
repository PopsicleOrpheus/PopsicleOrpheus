import { useEffect, useState } from "react";
import logoUrl from "./assets/logo.png";
import blankEyesUrl from "./assets/mascot-blank-eyes.png";
import { BRANDS, brandOf, type BrandId } from "./themes";
import { prefs } from "@/popsicle/prefs";

/*
 * The mascot's color follows the look chosen in Settings → Appearance
 * (themes.ts `mascot`). "original" is the black popsicle of the logo (and of
 * the app icon in the bundle); the others repaint its body with the look's
 * gradient, keeping what isn't body as drawn: the black outline, the white
 * shines, the mouth, the stick. Done in the page, on a canvas, and kept.
 */

export type MascotColorId = "original" | BrandId;

/** The look's key in popsicle.json (useBrand.ts). */
const LOOK_KEY = "brandTheme";

/** The body's gradient for a color (null: as drawn). */
export function bodyOf(id: MascotColorId): [string, string, string] | null {
  if (id === "original") return null;
  return BRANDS.find((b) => b.id === id)?.body ?? null;
}

const hexRgb = (hex: string): [number, number, number] => {
  const n = parseInt(hex.replace("#", ""), 16);
  return [(n >> 16) & 255, (n >> 8) & 255, n & 255];
};

/** Repaints the dark greys of a picture with a gradient (a data: URL). */
async function repaint(
  src: string,
  body: [string, string, string],
): Promise<string> {
  const img = new Image();
  img.src = src;
  await img.decode();
  const w = img.naturalWidth;
  const h = img.naturalHeight;
  const canvas = document.createElement("canvas");
  canvas.width = w;
  canvas.height = h;
  const ctx = canvas.getContext("2d", { willReadFrequently: true });
  if (!ctx) return src;
  ctx.drawImage(img, 0, 0);
  const pixels = ctx.getImageData(0, 0, w, h);
  const px = pixels.data;
  const stops = body.map(hexRgb);
  const at = (t: number): [number, number, number] => {
    const [a, b, k] = t < 0.55 ? [0, 1, t / 0.55] : [1, 2, (t - 0.55) / 0.45];
    return [0, 1, 2].map((c) =>
      Math.round(stops[a][c] + (stops[b][c] - stops[a][c]) * k),
    ) as [number, number, number];
  };
  // The body's fill is this grey; darker is its edge, lighter its grooves
  // and shine.
  const FILL = 46;
  const OUTLINE = 20;
  const WHITE = 232;
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = (y * w + x) * 4;
      if (px[i + 3] < 8) continue;
      const r = px[i];
      const g = px[i + 1];
      const b = px[i + 2];
      // Colors (the mouth, the stick) stay.
      if (Math.max(r, g, b) - Math.min(r, g, b) > 22) continue;
      const l = (r * 299 + g * 587 + b * 114) / 1000;
      // The outline and the white shines stay.
      if (l < OUTLINE || l > WHITE) continue;
      const c = at(Math.min(1, Math.max(0, (x / w) * 0.35 + (y / h) * 0.65)));
      let out: number[];
      if (l <= FILL) {
        const d = ((FILL - l) / (FILL - OUTLINE)) * 0.85;
        out = c.map((v) => v * (1 - d));
      } else {
        const k = Math.min(1, ((l - FILL) / (WHITE - FILL)) * 1.5);
        out = c.map((v) => v + (255 - v) * k);
      }
      px[i] = out[0];
      px[i + 1] = out[1];
      px[i + 2] = out[2];
    }
  }
  ctx.putImageData(pixels, 0, 0);
  return canvas.toDataURL("image/png");
}

const cache = new Map<string, Promise<string>>();

/** A picture of the mascot in a color (cached). */
export function mascotPicture(
  which: "logo" | "blankEyes",
  id: MascotColorId,
): Promise<string> {
  const src = which === "logo" ? logoUrl : blankEyesUrl;
  const body = bodyOf(id);
  if (!body) return Promise.resolve(src);
  const key = `${which}|${id}`;
  let found = cache.get(key);
  if (!found) {
    found = repaint(src, body).catch(() => src);
    cache.set(key, found);
  }
  return found;
}

/** The chosen look's mascot color, live. */
export function useMascotColor(): MascotColorId {
  const [color, setColor] = useState<MascotColorId>("original");
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    const of = (v: unknown) => brandOf(typeof v === "string" ? v : null).mascot;
    prefs()
      .then(async (store) => {
        if (!alive) return;
        setColor(of(await store.get(LOOK_KEY)));
        const off = await store.onKeyChange(LOOK_KEY, (next) =>
          setColor(of(next)),
        );
        if (alive) stop = off;
        else off();
      })
      .catch(() => {});
    return () => {
      alive = false;
      stop?.();
    };
  }, []);
  return color;
}

/**
 * The mascot's picture in a color (`id`), or in the chosen one: the drawn
 * one until the repainted one is ready.
 */
export function useMascotPicture(
  which: "logo" | "blankEyes",
  id?: MascotColorId,
): string {
  const chosen = useMascotColor();
  const color = id ?? chosen;
  const [url, setUrl] = useState(which === "logo" ? logoUrl : blankEyesUrl);
  useEffect(() => {
    let alive = true;
    mascotPicture(which, color).then((u) => alive && setUrl(u));
    return () => {
      alive = false;
    };
  }, [which, color]);
  return url;
}
