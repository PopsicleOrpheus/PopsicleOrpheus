import { useId } from "react";
import { GLYPH } from "@/popsicle/brand/BrandArt";

/**
 * The menu bar icon as drawn by scripts/popsicle-icons.mjs (the logo's
 * silhouette; a disc while busy). currentColor only, like a macOS template
 * image.
 */
type TrayIconState = "idle" | "recording" | "transcribing";

/** The silhouette in the 64×64 box. */
const GLYPH_H = 58;
const GLYPH_W = (GLYPH_H * GLYPH.width) / GLYPH.height;

const TrayIcon = ({
  state,
  size,
}: {
  state: TrayIconState;
  size: number | string;
}) => {
  const id = useId().replace(/:/g, "");
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 64 64"
      className="fill-current"
      xmlns="http://www.w3.org/2000/svg"
    >
      <defs>
        {/* Any picture to black, keeping its shape: a hole in a mask. */}
        <filter id={`${id}k`}>
          <feColorMatrix values="0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 0 1 0" />
        </filter>
      </defs>
      {state === "idle" ? (
        <>
          <mask id={`${id}m`}>
            <image
              href={GLYPH.src}
              x={32 - GLYPH_W / 2}
              y={32 - GLYPH_H / 2}
              width={GLYPH_W}
              height={GLYPH_H}
            />
          </mask>
          <rect width="64" height="64" mask={`url(#${id}m)`} />
        </>
      ) : (
        <>
          <mask id={`${id}m`}>
            <rect width="64" height="64" fill="#fff" />
            {state === "recording" ? (
              <image
                href={GLYPH.src}
                x={32 - (GLYPH_W * 0.72) / 2}
                y={33 - (GLYPH_H * 0.72) / 2}
                width={GLYPH_W * 0.72}
                height={GLYPH_H * 0.72}
                filter={`url(#${id}k)`}
              />
            ) : (
              [19, 32, 45].map((cx) => (
                <circle key={cx} cx={cx} cy="32" r="5" fill="#000" />
              ))
            )}
          </mask>
          <circle cx="32" cy="32" r="30" mask={`url(#${id}m)`} />
        </>
      )}
    </svg>
  );
};

export default TrayIcon;
