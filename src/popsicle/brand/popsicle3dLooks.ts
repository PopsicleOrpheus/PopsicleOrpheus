import * as THREE from "three";
import { BRANDS, type BrandId } from "./themes";

/*
 * The 3D Popsicle in the app's look (Settings → Bar and look → Colors, the
 * Freezer's paintings; themes.ts): not just its color, its material. Silver
 * is metal, Orpheus gold; Ice lets the light through; Galaxy has stars,
 * Lava glowing cracks, Watermelon its rind and seeds; the playful ones a
 * gradient of their three colors. The others: their color, glossy as the
 * logo. Some looks come with something to wear (Bat its ears, Orpheus its
 * laurel, Galaxy a ring going round it), like the drawn mascot's costumes
 * (costumes.tsx).
 */

export type Pattern = "stars" | "cracks" | "seeds" | "gradient";

export interface Look3D {
  /** The body's color (or the gradient's middle). */
  color: string;
  /** Its three colors, dark to light (themes.ts `body`). */
  colors: [string, string, string];
  metalness: number;
  roughness: number;
  clearcoat: number;
  /** 0 opaque, up to 1 clear as ice. */
  transmission: number;
  pattern?: Pattern;
  /** Grooves a little darker, or lighter on a dark body. */
  groove: string;
  /** What the look puts on (wear ids, popsicle3dWear.ts). */
  extras: string[];
}

const shade = (hex: string, by: number) => {
  const c = new THREE.Color(hex);
  const hsl = { h: 0, s: 0, l: 0 };
  c.getHSL(hsl);
  c.setHSL(hsl.h, hsl.s, Math.max(0, Math.min(1, hsl.l + by)));
  return `#${c.getHexString()}`;
};

/** How each look is made, beyond its colors. */
const MADE: Partial<Record<BrandId, Partial<Look3D>>> = {
  original: { color: "#222227" },
  matte: { color: "#202024", roughness: 0.85, clearcoat: 0 },
  silver: { color: "#d4d9e2", metalness: 1, roughness: 0.22, clearcoat: 0.6 },
  orpheus: {
    color: "#e8b830",
    metalness: 1,
    roughness: 0.25,
    clearcoat: 0.8,
    extras: ["laurel"],
  },
  ice: { color: "#8fd6ff", roughness: 0.08, transmission: 0.62, clearcoat: 1 },
  iceDark: {
    color: "#3f7dff",
    roughness: 0.1,
    transmission: 0.45,
    clearcoat: 1,
  },
  galaxy: { pattern: "stars", roughness: 0.3, extras: ["galaxyRing"] },
  lava: { pattern: "cracks", roughness: 0.55, clearcoat: 0.3 },
  watermelon: { pattern: "seeds", roughness: 0.45 },
  tutti: { pattern: "gradient" },
  sunset: { pattern: "gradient" },
  aurora: { pattern: "gradient" },
  raspberry: { pattern: "gradient" },
  bat: { color: "#16171b", extras: ["batEars"] },
};

export function look3d(id: BrandId): Look3D {
  const brand = BRANDS.find((b) => b.id === id) ?? BRANDS[0];
  const colors = brand.body;
  const made = MADE[brand.id] ?? {};
  const color = made.color ?? colors[1];
  const dark = new THREE.Color(color).getHSL({ h: 0, s: 0, l: 0 }).l < 0.35;
  return {
    color,
    colors,
    metalness: 0,
    roughness: 0.42,
    clearcoat: 1,
    transmission: 0,
    groove: shade(color, dark ? 0.08 : -0.1),
    extras: [],
    ...made,
  };
}

/* ---------------- patterns, drawn on a canvas ---------------- */

const SIZE = 512;

/** A texture for the body's front (its UVs are its x, y: about −0.5…0.5
 * wide and −0.75…0.75 tall). */
function texture(draw: (g: CanvasRenderingContext2D) => void): THREE.Texture {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = SIZE;
  const g = canvas.getContext("2d");
  if (g) draw(g);
  const tex = new THREE.CanvasTexture(canvas);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.ClampToEdgeWrapping;
  // UV (x, y) of the body → 0…1 across it.
  tex.repeat.set(1 / 1.1, 1 / 1.7);
  tex.offset.set(0.5, 0.5);
  tex.center.set(0, 0);
  return tex;
}

/** The body's map, and what glows (stars, lava). */
export function patternMaps(look: Look3D): {
  map: THREE.Texture | null;
  glow: THREE.Texture | null;
} {
  const [c0, c1, c2] = look.colors;
  switch (look.pattern) {
    case "gradient":
      return {
        map: texture((g) => {
          const grad = g.createLinearGradient(0, 0, 0, SIZE);
          grad.addColorStop(0, c2);
          grad.addColorStop(0.5, c1);
          grad.addColorStop(1, c0);
          g.fillStyle = grad;
          g.fillRect(0, 0, SIZE, SIZE);
        }),
        glow: null,
      };
    case "stars": {
      const sky = (g: CanvasRenderingContext2D, glow: boolean) => {
        const grad = g.createLinearGradient(0, 0, SIZE, SIZE);
        grad.addColorStop(0, glow ? "#000" : c0);
        grad.addColorStop(0.6, glow ? "#000" : c1);
        grad.addColorStop(1, glow ? "#000" : c2);
        g.fillStyle = grad;
        g.fillRect(0, 0, SIZE, SIZE);
        let seed = 7;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        for (let i = 0; i < 90; i++) {
          const r = rnd() < 0.85 ? 1.6 : 3.4;
          g.fillStyle = glow ? "#ffffff" : "#fff6e8";
          g.beginPath();
          g.arc(rnd() * SIZE, rnd() * SIZE, r, 0, Math.PI * 2);
          g.fill();
        }
      };
      return {
        map: texture((g) => sky(g, false)),
        glow: texture((g) => sky(g, true)),
      };
    }
    case "cracks": {
      const rock = (g: CanvasRenderingContext2D, glow: boolean) => {
        g.fillStyle = glow ? "#000" : c0;
        g.fillRect(0, 0, SIZE, SIZE);
        let seed = 11;
        const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
        g.lineCap = "round";
        g.lineJoin = "round";
        for (let i = 0; i < 14; i++) {
          let x = rnd() * SIZE;
          let y = rnd() * SIZE;
          g.strokeStyle = glow ? "#ff8a2a" : c2;
          g.lineWidth = 3 + rnd() * 5;
          g.beginPath();
          g.moveTo(x, y);
          for (let k = 0; k < 5; k++) {
            x += (rnd() - 0.5) * 120;
            y += (rnd() - 0.3) * 90;
            g.lineTo(x, y);
          }
          g.stroke();
        }
      };
      return {
        map: texture((g) => rock(g, false)),
        glow: texture((g) => rock(g, true)),
      };
    }
    case "seeds":
      return {
        map: texture((g) => {
          // Pink flesh, a white line, the green rind at the bottom.
          g.fillStyle = "#ff4d5e";
          g.fillRect(0, 0, SIZE, SIZE);
          g.fillStyle = "#f4f7ee";
          g.fillRect(0, SIZE * 0.8, SIZE, SIZE * 0.05);
          g.fillStyle = "#2fae4a";
          g.fillRect(0, SIZE * 0.85, SIZE, SIZE * 0.15);
          g.fillStyle = "#1a1a1a";
          let seed = 5;
          const rnd = () => (seed = (seed * 16807) % 2147483647) / 2147483647;
          for (let i = 0; i < 16; i++) {
            g.save();
            g.translate(
              SIZE * (0.12 + rnd() * 0.76),
              SIZE * (0.12 + rnd() * 0.6),
            );
            g.rotate((rnd() - 0.5) * 0.8);
            g.beginPath();
            g.ellipse(0, 0, 6, 10, 0, 0, Math.PI * 2);
            g.fill();
            g.restore();
          }
        }),
        glow: null,
      };
    default:
      return { map: null, glow: null };
  }
}
