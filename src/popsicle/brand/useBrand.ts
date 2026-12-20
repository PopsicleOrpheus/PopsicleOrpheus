import { createElement, useCallback, useEffect, useState } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { invoke } from "@tauri-apps/api/core";
import { BrandIcon, logoDataUrl } from "./BrandArt";
import { mascotPicture } from "./mascotColor";
import {
  brandOf,
  DEFAULT_BRAND,
  type BrandId,
  type BrandTheme,
} from "./themes";
import { prefs } from "@/popsicle/prefs";

/*
 * The look chosen in Settings → Appearance, kept in popsicle.json and shared
 * live by every window. Applying it sets CSS variables on the page: the
 * look's colors (--brand-*, the sidebar's keys) and Settings' accent (the
 * theme.css tokens), and, in the main window, the icon in the Dock.
 */

const KEY = "brandTheme";

/** Puts a look's colors on this page. */
export function applyBrand(brand: BrandTheme): void {
  const s = document.documentElement.style;
  s.setProperty("--brand-c1", brand.body[0]);
  s.setProperty("--brand-c2", brand.body[1]);
  s.setProperty("--brand-c3", brand.body[2]);
  s.setProperty("--brand-eyes", brand.eyes);
  s.setProperty("--brand-gloss", String(brand.gloss));
  s.setProperty("--brand-shadow", brand.shadow);
  s.setProperty("--light-color-logo-primary", brand.accent.light);
  s.setProperty("--dark-color-logo-primary", brand.accent.dark);
  s.setProperty("--color-background-ui", brand.strong);
  // The page itself takes a hint of the look: the window's background
  // (light and dark), under the white cards.
  s.setProperty(
    "--light-color-background",
    `color-mix(in srgb, ${brand.accent.light} 5%, #f2f4f9)`,
  );
  s.setProperty(
    "--dark-color-background",
    `color-mix(in srgb, ${brand.accent.dark} 7%, #12151e)`,
  );
  s.setProperty(
    "--light-color-surface",
    `color-mix(in srgb, ${brand.accent.light} 1.5%, #ffffff)`,
  );
  s.setProperty(
    "--dark-color-surface",
    `color-mix(in srgb, ${brand.accent.dark} 5%, #1b2030)`,
  );
}

/**
 * The Dock shows this look's icon: its key and the mascot in its color (the
 * bundle's icon is the default look, the black mascot).
 */
export async function applyDockIcon(brand: BrandTheme): Promise<void> {
  const mascot = brand.mascot;
  if (brand.id === DEFAULT_BRAND) {
    await invoke("popsicle_set_app_icon", { png: [] }).catch(() => {});
    return;
  }
  // Turned into an image, the drawing can't load the logo from a URL.
  const logoHref =
    mascot === "original"
      ? await logoDataUrl()
      : await mascotPicture("logo", mascot);
  const svg = renderToStaticMarkup(
    createElement(BrandIcon, { brand, size: 512, logoHref, mascot }),
  ).replace("<svg", '<svg xmlns="http://www.w3.org/2000/svg"');
  const img = new Image();
  img.src = `data:image/svg+xml;charset=utf-8,${encodeURIComponent(svg)}`;
  await img.decode();
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = 512;
  canvas.getContext("2d")?.drawImage(img, 0, 0, 512, 512);
  const blob = await new Promise<Blob | null>((r) =>
    canvas.toBlob(r, "image/png"),
  );
  if (!blob) return;
  const png = Array.from(new Uint8Array(await blob.arrayBuffer()));
  await invoke("popsicle_set_app_icon", { png }).catch(() => {});
}

/** The chosen look, live, and a setter that saves it. */
export function useBrand(): [BrandTheme, (id: BrandId) => void] {
  const [brand, setBrand] = useState<BrandTheme>(() => brandOf(DEFAULT_BRAND));
  useEffect(() => {
    let stop: (() => void) | undefined;
    let alive = true;
    prefs()
      .then(async (store) => {
        if (!alive) return;
        setBrand(brandOf(await store.get<string>(KEY)));
        const off = await store.onKeyChange<string>(KEY, (v) =>
          setBrand(brandOf(v)),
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
  const choose = useCallback((id: BrandId) => {
    setBrand(brandOf(id));
    prefs()
      .then((store) => store.set(KEY, id))
      .catch(() => {});
  }, []);
  return [brand, choose];
}

/**
 * Keeps this page in the chosen look. `dock`: also the Dock icon (the main
 * window only, so it's set once).
 */
export function useBrandSync({ dock = false }: { dock?: boolean } = {}) {
  const [brand] = useBrand();
  useEffect(() => {
    applyBrand(brand);
  }, [brand]);
  useEffect(() => {
    if (dock) applyDockIcon(brand).catch(() => {});
  }, [brand, dock]);
  return brand;
}
