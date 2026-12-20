import { useId } from "react";
import type { BrandTheme } from "./themes";
import logoUrl from "./assets/logo.png";
import glyphUrl from "./assets/glyph.png";
import {
  useMascotColor,
  useMascotPicture,
  type MascotColorId,
} from "./mascotColor";
import geometry from "./assets/logo.json";
import { costumeOf } from "./costumes";

/*
 * Popsicle's logo: the black popsicle waving (a picture, made from the
 * drawing by scripts/popsicle-logo.swift), and the app icon, the logo on
 * its key. The animated mascot is the same picture with its eyes painted
 * over, and the eyes drawn on top so they blink and look around.
 */

/** The logo picture and its size in pixels (the units of MascotArt). */
export const LOGO = {
  src: logoUrl,
  width: geometry.width,
  height: geometry.height,
};

/** width / height of the logo and the mascot. */
export const MASCOT_ASPECT = geometry.width / geometry.height;

/** The menu bar's silhouette: white, eyes and mouth cut out. */
export const GLYPH = {
  src: glyphUrl,
  width: geometry.glyph.width,
  height: geometry.glyph.height,
};

/**
 * The mascot: the logo with eyes that blink (unless `blink` is false) and,
 * given `gazeClassName`, a group that can move them (the onboarding guide).
 * In the logo's units (LOGO.width × LOGO.height).
 */
export function MascotArt({
  blink = true,
  gazeClassName,
  className,
  width,
  height,
  color,
}: {
  blink?: boolean;
  gazeClassName?: string;
  className?: string;
  width?: number | string;
  height?: number | string;
  /** The mascot's color; the one chosen in Settings if not given. */
  color?: MascotColorId;
}) {
  const { width: w, height: h } = geometry;
  const picture = useMascotPicture("blankEyes", color);
  const chosen = useMascotColor();
  const costume = costumeOf(color ?? chosen);
  return (
    <svg
      viewBox={`0 0 ${w} ${h}`}
      width={width}
      height={height}
      className={className}
      // A costume reaches past the picture (ears, a cape).
      overflow="visible"
      aria-hidden="true"
    >
      {costume.back}
      <image href={picture} width={w} height={h} />
      <g className={gazeClassName}>
        <g className={blink ? "pm-eyes" : undefined}>
          {geometry.eyes.map(({ eye, shine }) => (
            <g key={eye.cx}>
              {/* A little bigger than the painted-over eye: no seam. */}
              <ellipse
                cx={eye.cx}
                cy={eye.cy}
                rx={eye.rx + 0.6}
                ry={eye.ry + 0.6}
                fill={geometry.eyeColor}
              />
              <ellipse
                cx={shine.cx}
                cy={shine.cy}
                rx={shine.rx}
                ry={shine.ry}
                fill="#fff"
              />
            </g>
          ))}
        </g>
      </g>
      {costume.front}
    </svg>
  );
}

/** The logo picture, as a data: URL (for drawings turned into images). */
export async function logoDataUrl(): Promise<string> {
  const blob = await (await fetch(logoUrl)).blob();
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result));
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
  });
}

/** Where the logo sits on the key (viewBox 64…960). */
const ICON_LOGO_H = 600;
const ICON_LOGO_W = ICON_LOGO_H * MASCOT_ASPECT;
/** The body's middle, as a share of the picture's width (the motion lines
 *  stick out on the right). */
const BODY_MID =
  geometry.glyph.width / geometry.glyph.height / MASCOT_ASPECT / 2;

/**
 * The app icon: the logo on a white key (light from above, a hairline
 * inside, a short soft shadow); inside the app (`glass`) the key is
 * see-through, tinted by the look, so it adapts to what's behind. `logoHref`
 * replaces the picture's URL (a data: URL when the icon is turned into an
 * image, for the Dock).
 */
export function BrandIcon({
  brand,
  size = 64,
  glass = false,
  logoHref,
  mascot,
  className,
}: {
  brand: BrandTheme;
  size?: number;
  /** Inside the app: a see-through glass key instead of the white one. */
  glass?: boolean;
  /** The picture to draw (a data: URL when turned into an image). */
  logoHref?: string;
  /** The mascot's color; the one chosen in Settings if not given. */
  mascot?: MascotColorId;
  className?: string;
}) {
  const livePicture = useMascotPicture("logo", mascot);
  const chosen = useMascotColor();
  const costume = costumeOf(mascot ?? chosen);
  const id = useId().replace(/:/g, "");
  // The logo's units on the key, for the costume.
  const logoX = 512 - ICON_LOGO_W * BODY_MID;
  const logoY = 520 - ICON_LOGO_H / 2;
  const inLogo = `translate(${logoX} ${logoY}) scale(${ICON_LOGO_H / geometry.height})`;
  const dark = brand.key[0] !== "#ffffff";
  return (
    <svg
      width={size}
      height={size}
      viewBox="64 64 896 896"
      className={className}
      aria-hidden="true"
    >
      <defs>
        <linearGradient id={`${id}key`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor={brand.key[0]} />
          <stop offset=".7" stopColor={dark ? brand.key[0] : "#f6f8fb"} />
          <stop offset="1" stopColor={brand.key[1]} />
        </linearGradient>
        <linearGradient id={`${id}tint`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={brand.body[0]} />
          <stop offset=".55" stopColor={brand.body[1]} />
          <stop offset="1" stopColor={brand.body[2]} />
        </linearGradient>
        <radialGradient id={`${id}sheen`} cx=".5" cy="0" r=".9">
          <stop offset="0" stopColor="#fff" stopOpacity=".32" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}light`} cx=".5" cy="0" r=".9">
          <stop offset="0" stopColor="#fff" stopOpacity={dark ? 0.14 : 0.9} />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <filter
          id={`${id}tile`}
          filterUnits="userSpaceOnUse"
          x="40"
          y="60"
          width="944"
          height="944"
        >
          <feDropShadow
            dx="0"
            dy="6"
            stdDeviation="8"
            floodColor="#1d2740"
            floodOpacity=".12"
          />
        </filter>
        <filter
          id={`${id}pop`}
          filterUnits="userSpaceOnUse"
          x="100"
          y="100"
          width="824"
          height="824"
        >
          <feDropShadow
            dx="0"
            dy="18"
            stdDeviation="20"
            floodColor="#000"
            floodOpacity=".22"
          />
        </filter>
      </defs>
      {glass ? (
        <>
          {/* Inside the app: see-through glass tinted by the look, so it
              sits on light and dark alike; light from above, a hairline. */}
          <rect
            x="100"
            y="100"
            width="824"
            height="824"
            rx="196"
            fill={`url(#${id}tint)`}
            opacity=".2"
          />
          <rect
            x="100"
            y="100"
            width="824"
            height="420"
            rx="196"
            fill={`url(#${id}sheen)`}
          />
          <rect
            x="101.5"
            y="101.5"
            width="821"
            height="821"
            rx="194.5"
            fill="none"
            strokeWidth="3"
            style={{
              stroke:
                "color-mix(in srgb, var(--color-text, #1d2740) 12%, transparent)",
            }}
          />
        </>
      ) : (
        <>
          <rect
            x="100"
            y="100"
            width="824"
            height="824"
            rx="196"
            fill={`url(#${id}key)`}
            filter={`url(#${id}tile)`}
          />
          <rect
            x="100"
            y="100"
            width="824"
            height="420"
            rx="196"
            fill={`url(#${id}light)`}
          />
          <rect
            x="101.5"
            y="101.5"
            width="821"
            height="821"
            rx="194.5"
            fill="none"
            stroke={brand.rim}
            strokeWidth="3"
          />
        </>
      )}
      {costume.back && <g transform={inLogo}>{costume.back}</g>}
      <image
        href={logoHref ?? livePicture}
        x={logoX}
        y={logoY}
        width={ICON_LOGO_W}
        height={ICON_LOGO_H}
        filter={`url(#${id}pop)`}
      />
      {costume.front && <g transform={inLogo}>{costume.front}</g>}
    </svg>
  );
}
