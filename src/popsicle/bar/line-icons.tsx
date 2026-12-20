/**
 * Line icons for the bar's four styles: one stroke weight, rounded ends,
 * drawn in `currentColor`. A drop-in SVG with the same name replaces them
 * (see public/popsicle-assets/README.md).
 */

export type LineIconName =
  | "mic"
  | "bullets"
  | "map"
  | "clean"
  | "summary"
  | "translate"
  | "folder"
  | "history"
  | "settings"
  | "pause"
  | "resume"
  | "stop"
  | "cancel"
  | "phone"
  | "freezer";

const PATHS: Record<LineIconName, string> = {
  mic: "M9 6a3 3 0 0 1 6 0v5a3 3 0 0 1-6 0z M5 11a7 7 0 0 0 14 0 M12 18v3",
  bullets: "M9 6h11 M9 12h11 M9 18h11 M4.5 6h.01 M4.5 12h.01 M4.5 18h.01",
  map: "M12 9.5a2.5 2.5 0 1 1 0 5a2.5 2.5 0 1 1 0-5z M5 3a2 2 0 1 1 0 4a2 2 0 1 1 0-4z M19 3a2 2 0 1 1 0 4a2 2 0 1 1 0-4z M12 18a2 2 0 1 1 0 4a2 2 0 1 1 0-4z M6.5 6.5l3.6 3.6 M17.5 6.5l-3.6 3.6 M12 14.5V18",
  clean:
    "M4 7h9 M4 12h6 M4 17h9 M18 4l1 2.5 2.5 1-2.5 1L18 11l-1-2.5-2.5-1 2.5-1z",
  summary: "M4 6h16 M4 12h11 M4 18h6",
  translate:
    "M3.5 5.5h9 M8 3.5v2 M10.5 5.5c-.6 3.4-2.9 6.2-6 7.5 M6 8.5c1 1.9 2.6 3.4 4.6 4.2 M12.5 20.5l4-9 4 9 M14 17.5h5",
  folder:
    "M4 6a2 2 0 0 1 2-2h3.5l2 2.5H18a2 2 0 0 1 2 2V17a2 2 0 0 1-2 2H6a2 2 0 0 1-2-2z",
  history: "M3.5 12a8.5 8.5 0 1 0 2.5-6 M3.5 4v4h4 M12 8v4.5l3 1.8",
  pause: "M9 6v12 M15 6v12",
  resume:
    "M8.5 6.2v11.6a.8.8 0 0 0 1.2.7l9-5.8a.8.8 0 0 0 0-1.4l-9-5.8a.8.8 0 0 0-1.2.7z",
  cancel: "M7.5 7.5l9 9 M16.5 7.5l-9 9",
  // A handset (Lucide's "phone", ISC).
  phone:
    "M22 16.92v3a2 2 0 0 1-2.18 2 19.79 19.79 0 0 1-8.63-3.07 19.5 19.5 0 0 1-6-6 19.79 19.79 0 0 1-3.07-8.67A2 2 0 0 1 4.11 2h3a2 2 0 0 1 2 1.72 12.84 12.84 0 0 0 .7 2.81 2 2 0 0 1-.45 2.11L8.09 9.91a16 16 0 0 0 6 6l1.27-1.27a2 2 0 0 1 2.11-.45 12.84 12.84 0 0 0 2.81.7A2 2 0 0 1 22 16.92z",
  // A small freezer: two doors, two handles.
  freezer:
    "M7.5 3h9A2.5 2.5 0 0 1 19 5.5v13a2.5 2.5 0 0 1-2.5 2.5h-9A2.5 2.5 0 0 1 5 18.5v-13A2.5 2.5 0 0 1 7.5 3z M5 10h14 M8.5 6v1.5 M8.5 13v3",
  stop: "M8.5 7h7A1.5 1.5 0 0 1 17 8.5v7a1.5 1.5 0 0 1-1.5 1.5h-7A1.5 1.5 0 0 1 7 15.5v-7A1.5 1.5 0 0 1 8.5 7z",
  settings:
    "M12 9a3 3 0 1 1 0 6a3 3 0 1 1 0-6z M19.4 15a1.7 1.7 0 0 0 .3 1.8l.1.1a2 2 0 1 1-2.8 2.8l-.1-.1a1.7 1.7 0 0 0-1.8-.3 1.7 1.7 0 0 0-1 1.5V21a2 2 0 1 1-4 0v-.1a1.7 1.7 0 0 0-1.1-1.5 1.7 1.7 0 0 0-1.8.3l-.1.1a2 2 0 1 1-2.8-2.8l.1-.1a1.7 1.7 0 0 0 .3-1.8 1.7 1.7 0 0 0-1.5-1H3a2 2 0 1 1 0-4h.1a1.7 1.7 0 0 0 1.5-1.1 1.7 1.7 0 0 0-.3-1.8l-.1-.1a2 2 0 1 1 2.8-2.8l.1.1a1.7 1.7 0 0 0 1.8.3H9a1.7 1.7 0 0 0 1-1.5V3a2 2 0 1 1 4 0v.1a1.7 1.7 0 0 0 1 1.5 1.7 1.7 0 0 0 1.8-.3l.1-.1a2 2 0 1 1 2.8 2.8l-.1.1a1.7 1.7 0 0 0-.3 1.8V9a1.7 1.7 0 0 0 1.5 1H21a2 2 0 1 1 0 4h-.1a1.7 1.7 0 0 0-1.5 1z",
};

/**
 * Optical balance: the drawings don't fill their 24-unit box alike (the gear
 * reaches the edges, the bullets are short and wide), so side by side on the
 * bar they looked like different sizes. Each is scaled to the same visual
 * size and centered on its own drawing: [scale, center x, center y], from
 * the path's bounding box. The line weight is divided by the scale so every
 * icon keeps the same stroke.
 */
const BALANCE: Partial<Record<LineIconName, [number, number, number]>> = {
  bullets: [1.1, 12.25, 12],
  map: [0.88, 12, 12.5],
  clean: [1, 12.75, 10.5],
  summary: [1.1, 12, 12],
  translate: [0.97, 12, 12],
  folder: [1.04, 12, 11.5],
  history: [0.97, 12, 12],
  settings: [0.8, 12, 12],
  phone: [0.86, 12.05, 12],
};

export function LineIcon({ name }: { name: LineIconName }) {
  const balance = BALANCE[name];
  return (
    <svg className="pb-icon pb-line" viewBox="0 0 24 24" aria-hidden="true">
      {balance ? (
        <path
          d={PATHS[name]}
          transform={`translate(12 12) scale(${balance[0]}) translate(${-balance[1]} ${-balance[2]})`}
          style={{ strokeWidth: `calc(var(--pb-lw, 1.8) / ${balance[0]})` }}
        />
      ) : (
        <path d={PATHS[name]} />
      )}
    </svg>
  );
}

/**
 * The Freezer's key: a little freezer whose door swings open (bar.css,
 * as the mascot jumps into it), cold light inside.
 */
export function FreezerIcon() {
  return (
    <svg
      className="pb-icon pb-line pb-fz-icon"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <rect
        className="pb-fz-inside"
        x="5"
        y="3"
        width="14"
        height="18"
        rx="2.5"
      />
      <g className="pb-fz-door">
        <rect x="5" y="3" width="14" height="18" rx="2.5" />
        <path d="M5 10h14 M8.5 6v1.5 M8.5 13v3" />
      </g>
    </svg>
  );
}

/**
 * The mic as a little character, drawn like the line icons (same stroke,
 * `currentColor`): eyes and a mouth inside the capsule. Uses the mascot's
 * class names (pb-head, pb-eye, pb-mouth), so it blinks, talks with the
 * voice and sways while recording exactly like the Cartoon 3D mascot.
 */
export function MicFace() {
  return (
    <svg
      className="pb-icon pb-line pb-micface"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M4.5 11.2a7.5 7.5 0 0 0 15 0 M12 18.7v3.2" />
      <g className="pb-head">
        <rect x="7" y="1.8" width="10" height="13.4" rx="5" />
        <ellipse
          className="pb-eye"
          cx="10.2"
          cy="7.3"
          rx="1.05"
          ry="1.4"
          fill="currentColor"
          stroke="none"
        />
        <ellipse
          className="pb-eye"
          cx="13.8"
          cy="7.3"
          rx="1.05"
          ry="1.4"
          fill="currentColor"
          stroke="none"
        />
        <ellipse
          className="pb-mouth"
          cx="12"
          cy="11"
          rx="1.6"
          ry="1.3"
          fill="currentColor"
          stroke="none"
        />
      </g>
    </svg>
  );
}
