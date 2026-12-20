/**
 * Popsicle drawn simple and a little alien (docs/mockups/popsicle-stile.html,
 * B): the popsicle shape in the colors of the bar's mic key (--pb-mascot-bg,
 * eyes in --pb-mascot), shaded to look round and soft, two small eyes set
 * far apart, a little mouth. Faces are made by the page around it with the
 * class names (open eyes, closed, glad, a wink, flat, a raised brow, the
 * mouth): the edge of the screen (buddy/) and the recording capsule
 * (overlay/MascotVoice).
 *
 * The view box is 56 × 74: the stick reaches the bottom edge, so standing
 * on the screen's edge it touches it.
 */
export function AlienPopsicle({
  className,
  look,
  id,
}: {
  className?: string;
  /** Where it looks, -1…1 each way. */
  look?: { dx: number; dy: number };
  /** Unique per page, for the gradients. */
  id: string;
}) {
  const eyes = look
    ? { transform: `translate(${look.dx * 2.2}px, ${look.dy * 1.6}px)` }
    : undefined;
  const body =
    "M28 4c10 0 18 8 18 18v26c0 8-6 14-14 14h-8c-8 0-14-6-14-14V22c0-10 8-18 18-18z";
  return (
    <svg className={className} viewBox="0 0 56 74" aria-hidden="true">
      <defs>
        {/* Light from the top left, round shade toward the bottom right. */}
        <radialGradient id={`${id}-light`} cx="0.32" cy="0.22" r="0.75">
          <stop offset="0" stopColor="#fff" stopOpacity="0.55" />
          <stop offset="0.45" stopColor="#fff" stopOpacity="0.08" />
          <stop offset="1" stopColor="#fff" stopOpacity="0" />
        </radialGradient>
        <radialGradient id={`${id}-shade`} cx="0.72" cy="0.9" r="0.8">
          <stop offset="0" stopColor="#000" stopOpacity="0.32" />
          <stop offset="0.55" stopColor="#000" stopOpacity="0.08" />
          <stop offset="1" stopColor="#000" stopOpacity="0" />
        </radialGradient>
      </defs>
      <rect
        className="al-stick"
        x="24.5"
        y="58"
        width="7"
        height="16"
        rx="3.5"
        fill="#e3b07e"
      />
      <path d={body} style={{ fill: "var(--pb-mascot-bg, #f5f5f7)" }} />
      <path d={body} fill={`url(#${id}-shade)`} />
      <path d={body} fill={`url(#${id}-light)`} />
      {/* A rim of light along the left, a shine on the top. */}
      <path
        d="M14 46V22c0-6 3-11 8-14"
        stroke="#fff"
        strokeOpacity="0.35"
        strokeWidth="2"
        strokeLinecap="round"
        fill="none"
      />
      <path
        d="M18 17c2-5 6-8 11-8"
        stroke="#fff"
        strokeOpacity="0.75"
        strokeWidth="3"
        strokeLinecap="round"
        fill="none"
      />
      <g className="bd-eyes" style={eyes}>
        <g className="bd-lw bd-lw-l">
          <ellipse
            className="bd-eye"
            cx="20"
            cy="23"
            rx="2.7"
            ry="3.5"
            style={{ fill: "var(--pb-mascot, #1e1e1e)" }}
          />
        </g>
        <g className="bd-lw bd-lw-r">
          <ellipse
            className="bd-eye"
            cx="36"
            cy="23"
            rx="2.7"
            ry="3.5"
            style={{ fill: "var(--pb-mascot, #1e1e1e)" }}
          />
        </g>
        <g
          strokeWidth="2.1"
          strokeLinecap="round"
          fill="none"
          style={{ stroke: "var(--pb-mascot, #1e1e1e)" }}
        >
          <path className="bd-closed" d="M17 24q3 2 6 0 M33 24q3 2 6 0" />
          <path className="bd-glad" d="M17 24q3-4 6 0 M33 24q3-4 6 0" />
          <path className="bd-wink" d="M33 24q3-3 6 0" />
          <path className="bd-flat" d="M17 24h6 M33 24h6" />
          <path className="bd-brow" d="M33 15.5q3.2-2.4 6.5-0.6" />
        </g>
      </g>
      <rect
        className="bd-mouth"
        x="25.5"
        y="31"
        width="5"
        height="2"
        rx="1"
        style={{ fill: "var(--pb-mascot, #1e1e1e)" }}
      />
    </svg>
  );
}
