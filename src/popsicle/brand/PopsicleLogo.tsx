import "./mascot.css";
import { LOGO, MASCOT_ASPECT } from "./BrandArt";
import { costumeOf } from "./costumes";
import { useMascotColor, useMascotPicture } from "./mascotColor";

/**
 * Popsicle Orpheus: the logo (the popsicle waving, in the color of the look
 * chosen in Settings → Appearance; black by default) next to the name,
 * solid in the text color, "ORPHEUS" spaced out under it in the accent.
 * Follows light and dark mode.
 */
/** Brand names: never translated. */
const NAME = "Popsicle";
const SUBNAME = "ORPHEUS";

export function PopsicleLogo({
  width = 128,
  className,
  hideMascot = false,
}: {
  width?: number;
  className?: string;
  /** Onboarding: the logo's mascot is the guide, which hops out of here. */
  hideMascot?: boolean;
}) {
  // The popsicle stands a little taller than the name.
  const mascotH = width * 0.4;
  const picture = useMascotPicture("logo");
  const costume = costumeOf(useMascotColor());
  return (
    <span
      className={`inline-flex items-center ${className ?? ""}`}
      style={{ width, height: mascotH, gap: width * 0.035 }}
      role="img"
      aria-label="Popsicle Orpheus"
    >
      <span
        data-guide-origin
        className="block shrink-0"
        style={{
          width: mascotH * MASCOT_ASPECT,
          height: mascotH,
          opacity: hideMascot ? 0 : 1,
        }}
      >
        {costume.back || costume.front ? (
          // A look's costume (costumes.tsx) around the picture.
          <svg
            viewBox={`0 0 ${LOGO.width} ${LOGO.height}`}
            className="pm-logo block h-full w-full overflow-visible select-none"
          >
            {costume.back}
            <image href={picture} width={LOGO.width} height={LOGO.height} />
            {costume.front}
          </svg>
        ) : (
          <img
            src={picture}
            alt=""
            draggable={false}
            className="pm-logo block h-full w-full select-none"
          />
        )}
      </span>
      <svg viewBox="0 0 196 70" className="min-w-0 flex-1">
        <text
          x="1"
          y="41"
          textLength="186"
          lengthAdjust="spacingAndGlyphs"
          fontFamily="-apple-system, 'SF Pro Display', system-ui, sans-serif"
          fontWeight="650"
          fontSize="44"
          letterSpacing="-1.2"
          style={{ fill: "var(--color-text)" }}
        >
          {NAME}
        </text>
        <text
          x="3"
          y="63"
          textLength="120"
          lengthAdjust="spacing"
          fontFamily="-apple-system, system-ui, sans-serif"
          fontWeight="600"
          fontSize="12"
          style={{ fill: "var(--color-logo-primary)" }}
        >
          {SUBNAME}
        </text>
      </svg>
    </span>
  );
}

/** The mascot as a small line drawing, for the sidebar's General entry. */
export function MascotGlyph({
  width = 24,
  height = 24,
  className,
}: {
  width?: number | string;
  height?: number | string;
  className?: string;
}) {
  return (
    <svg
      width={width}
      height={height}
      viewBox="0 0 24 24"
      fill="none"
      stroke="currentColor"
      strokeWidth="2"
      strokeLinecap="round"
      strokeLinejoin="round"
      className={className}
      aria-hidden="true"
    >
      <path d="M7 9.5a5 5 0 0 1 10 0v6a2.5 2.5 0 0 1-2.5 2.5h-5A2.5 2.5 0 0 1 7 15.5z" />
      <path d="M12 18v3.5" />
      <circle cx="10.4" cy="11" r=".9" fill="currentColor" stroke="none" />
      <circle cx="13.6" cy="11" r=".9" fill="currentColor" stroke="none" />
    </svg>
  );
}
