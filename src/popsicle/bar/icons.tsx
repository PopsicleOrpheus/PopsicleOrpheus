/** Icons for the bar. Colors come from CSS variables so users can recolor them. */

export function Mascot() {
  return (
    <svg className="pb-mascot" viewBox="0 0 64 64" aria-hidden="true">
      <defs>
        <linearGradient id="pb-head" x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#ffffff" />
          <stop offset="1" stopColor="#e4e9f3" />
        </linearGradient>
        <radialGradient id="pb-shine" cx="0.35" cy="0.22" r="0.5">
          <stop offset="0" stopColor="#ffffff" stopOpacity="0.95" />
          <stop offset="1" stopColor="#ffffff" stopOpacity="0" />
        </radialGradient>
      </defs>
      {/* holder, stem and base take the mascot color */}
      <path
        d="M15.5 29.5c0 10.5 7.4 17 16.5 17s16.5-6.5 16.5-17"
        fill="none"
        stroke="var(--pb-mascot)"
        strokeWidth="4.6"
        strokeLinecap="round"
      />
      <rect
        x="29.6"
        y="45.5"
        width="4.8"
        height="8"
        rx="1.6"
        fill="var(--pb-mascot)"
      />
      <rect
        x="21"
        y="52.2"
        width="22"
        height="6.2"
        rx="3.1"
        fill="var(--pb-mascot)"
      />
      <g className="pb-head">
        <rect
          x="20.5"
          y="8"
          width="23"
          height="36"
          rx="11.5"
          fill="url(#pb-head)"
        />
        <rect
          x="20.5"
          y="8"
          width="23"
          height="36"
          rx="11.5"
          fill="url(#pb-shine)"
        />
        <ellipse
          className="pb-eye"
          cx="27.6"
          cy="25"
          rx="2.7"
          ry="3.9"
          fill="#1d2740"
        />
        <ellipse
          className="pb-eye"
          cx="36.4"
          cy="25"
          rx="2.7"
          ry="3.9"
          fill="#1d2740"
        />
        {/* Opens with the voice (--pb-voice) while recording. */}
        <ellipse
          className="pb-mouth"
          cx="32"
          cy="34.2"
          rx="3.4"
          ry="3"
          fill="#1d2740"
        />
      </g>
    </svg>
  );
}

export function FolderIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M2.8 6.6A2.3 2.3 0 0 1 5.1 4.3h3.8c.6 0 1.2.25 1.6.7l1.3 1.4h6.5a2.3 2.3 0 0 1 2.3 2.3v1H2.8z"
        fill="currentColor"
        opacity="0.78"
      />
      <path
        d="M3.9 10.6a1.5 1.5 0 0 1 1.45-1.1h15.3a1.3 1.3 0 0 1 1.25 1.66l-1.9 7a2.2 2.2 0 0 1-2.12 1.62H4.5a2 2 0 0 1-1.93-2.53z"
        fill="currentColor"
      />
    </svg>
  );
}

export function ClockIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <circle cx="12" cy="12" r="9.4" fill="currentColor" />
      <path
        d="M12 6.9V12l3.3 2.1"
        fill="none"
        stroke="var(--pb-button)"
        strokeWidth="2.3"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Gear outline generated from polar points: 8 teeth, evenodd hole. */
const GEAR_PATH = (() => {
  const cx = 12;
  const cy = 12;
  const teeth = 8;
  const rOut = 10.2;
  const rIn = 7.7;
  const topHalf = 0.2;
  const baseHalf = 0.3;
  const pt = (r: number, a: number) =>
    `${(cx + r * Math.cos(a)).toFixed(2)} ${(cy + r * Math.sin(a)).toFixed(2)}`;
  let d = "";
  for (let i = 0; i < teeth; i++) {
    const a = (i / teeth) * Math.PI * 2 - Math.PI / 2;
    const next = ((i + 1) / teeth) * Math.PI * 2 - Math.PI / 2;
    d += `${i === 0 ? "M" : "L"}${pt(rIn, a - baseHalf)}`;
    d += `L${pt(rOut, a - topHalf)}L${pt(rOut, a + topHalf)}L${pt(rIn, a + baseHalf)}`;
    d += `A${rIn} ${rIn} 0 0 1 ${pt(rIn, next - baseHalf)}`;
  }
  d += "Z";
  const h = 3.3;
  d += `M${cx + h} ${cy}A${h} ${h} 0 1 0 ${cx - h} ${cy}A${h} ${h} 0 1 0 ${cx + h} ${cy}Z`;
  return d;
})();

export function GearIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d={GEAR_PATH}
        fill="currentColor"
        fillRule="evenodd"
        stroke="currentColor"
        strokeWidth="1.3"
        strokeLinejoin="round"
      />
    </svg>
  );
}

export function ChevronIcon({ direction }: { direction: "left" | "right" }) {
  return (
    <svg className="pb-chevron" viewBox="0 0 12 20" aria-hidden="true">
      <path
        d={direction === "right" ? "M3.5 4l5 6-5 6" : "M8.5 4l-5 6 5 6"}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** Three dots, three lines: a bulleted list. */
export function BulletsIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      {[5.5, 12, 18.5].map((y, i) => (
        <g key={y}>
          <circle cx="4.6" cy={y} r="2.1" fill="currentColor" />
          <rect
            x="9"
            y={y - 1.35}
            width={i === 1 ? 9.5 : 12.6}
            height="2.7"
            rx="1.35"
            fill="currentColor"
          />
        </g>
      ))}
    </svg>
  );
}

/** A central idea with three branches: a concept map. */
export function MapIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M12 12L4.6 5.4M12 12l7.4-6.6M12 12v7.2"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
      />
      <circle cx="12" cy="12" r="4.1" fill="currentColor" />
      <circle cx="4.2" cy="5" r="2.6" fill="currentColor" />
      <circle cx="19.8" cy="5" r="2.6" fill="currentColor" />
      <circle cx="12" cy="20" r="2.6" fill="currentColor" />
    </svg>
  );
}

/** For the small badges of the bar's edit mode (remove / add / done). */
export function BadgeIcon({ kind }: { kind: "remove" | "add" | "done" }) {
  const d = {
    remove: "M4.2 4.2l5.6 5.6M9.8 4.2l-5.6 5.6",
    add: "M7 3.2v7.6M3.2 7h7.6",
    done: "M3.4 7.4l2.4 2.4 4.8-5.4",
  }[kind];
  return (
    <svg className="pb-badge-icon" viewBox="0 0 14 14" aria-hidden="true">
      <path
        d={d}
        fill="none"
        stroke="currentColor"
        strokeWidth="2.2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}

/** A big sparkle and a small one: clean up the text. */
export function CleanIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <path
        d="M10 4c.7 4.6 2.3 6.3 6.8 7-4.5.7-6.1 2.4-6.8 7-.7-4.6-2.3-6.3-6.8-7 4.5-.7 6.1-2.4 6.8-7z"
        fill="currentColor"
        stroke="currentColor"
        strokeWidth="1.2"
        strokeLinejoin="round"
      />
      <path
        d="M18.5 2.6c.3 1.9 1 2.6 2.9 2.9-1.9.3-2.6 1-2.9 2.9-.3-1.9-1-2.6-2.9-2.9 1.9-.3 2.6-1 2.9-2.9z"
        fill="currentColor"
      />
    </svg>
  );
}

/** Long lines boiled down to a short one: a summary. */
export function SummaryIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect
        x="2.5"
        y="3"
        width="19"
        height="2.8"
        rx="1.4"
        fill="currentColor"
        opacity="0.5"
      />
      <rect
        x="2.5"
        y="7.6"
        width="19"
        height="2.8"
        rx="1.4"
        fill="currentColor"
        opacity="0.5"
      />
      <path
        d="M8.8 12.6l3.2 2.8 3.2-2.8"
        fill="none"
        stroke="currentColor"
        strokeWidth="2.4"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <rect
        x="6"
        y="17.6"
        width="12"
        height="3.4"
        rx="1.7"
        fill="currentColor"
      />
    </svg>
  );
}

/** "A" and "文" with an arrow: translate. */
export function TranslateIcon() {
  return (
    <svg className="pb-icon" viewBox="0 0 24 24" aria-hidden="true">
      <rect
        x="1.5"
        y="2.5"
        width="12"
        height="11"
        rx="3"
        fill="currentColor"
        opacity="0.55"
      />
      <rect
        x="10.5"
        y="10.5"
        width="12"
        height="11"
        rx="3"
        fill="currentColor"
      />
      <path
        d="M4.6 10.6l2.9-6 2.9 6M5.6 8.6h3.8"
        fill="none"
        stroke="var(--pb-button)"
        strokeWidth="1.6"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
      <path
        d="M13.5 13.6h6M16.5 12.6v1M18.6 13.6c-.5 2.6-2.2 4.4-4.6 5.4M15 15.6c.8 1.4 2 2.5 3.6 3.2"
        fill="none"
        stroke="var(--pb-button)"
        strokeWidth="1.5"
        strokeLinecap="round"
      />
    </svg>
  );
}
