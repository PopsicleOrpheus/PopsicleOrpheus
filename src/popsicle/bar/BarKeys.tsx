import {
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type ReactNode,
} from "react";
import { listen } from "@tauri-apps/api/event";
import {
  BulletsIcon,
  CleanIcon,
  ClockIcon,
  FolderIcon,
  GearIcon,
  MapIcon,
  SummaryIcon,
  TranslateIcon,
} from "./icons";
import { type BarButtonId } from "./buttons";
import { FreezerIcon, LineIcon } from "./line-icons";
import { formatClock, useRecordingClock } from "./micgesture";
import { type Phase } from "./barState";

/*
 * The bar's keys: a key that sinks when pressed, the table of keys, the
 * clock under the mic and the live text. Split out of Bar.tsx.
 */

/** Seconds of dictation, under the mic: a component of its own, so each
 * tick redraws it alone and not the whole bar (G, 1 Dec). */
export function RecordingClock({
  phase,
  paused,
}: {
  phase: Phase;
  paused: boolean;
}) {
  const clock = useRecordingClock(phase, paused);
  if (clock === null) return null;
  return (
    <span className="pb-clock" aria-hidden="true">
      {formatClock(clock)}
    </span>
  );
}

/**
 * The end of what's being said, as a streaming model hears it: the words
 * it has settled on, then the ones it may still change (lighter).
 */
export function LiveText({
  live,
  max,
}: {
  live: { committed: string; tentative: string };
  max: number;
}) {
  const committed = live.committed.trimStart();
  const tentative = live.tentative;
  const all = committed + tentative;
  const cut = Math.max(0, all.length - max);
  const shownCommitted = committed.slice(Math.min(cut, committed.length));
  const shownTentative = tentative.slice(Math.max(0, cut - committed.length));
  return (
    <span className="pb-tip-text pb-live">
      {cut > 0 && "…"}
      {shownCommitted}
      <span className="pb-live-tentative">{shownTentative}</span>
    </span>
  );
}

export interface BarButtonProps {
  label: string;
  className?: string;
  /** A toggle that is on (a note mode): drawn held down, in the mic color. */
  on?: boolean;
  /** Edit mode: a long press hands the pointer to the slot, so start fresh. */
  editing?: boolean;
  onPress: () => void;
  /** Written on the key while its mode is on (bar.css, data-named). */
  name?: string;
  children: ReactNode;
}

/** A chunky button that sinks into its lip on press, Duolingo-style. */
export function BarButton({
  label,
  className = "",
  on,
  editing,
  onPress,
  name,
  children,
}: BarButtonProps) {
  // Hover is tracked here, not with CSS :hover: after a click the button
  // settles back down and only pops out again when the pointer comes back,
  // and it never stays up once the pointer has left the bar.
  const [hovered, setHovered] = useState(false);
  const [pressed, setPressed] = useState(false);
  const ref = useRef<HTMLButtonElement>(null);
  const nameRef = useRef<HTMLSpanElement>(null);
  // How wide the name is, for the key to grow by exactly that much.
  useLayoutEffect(() => {
    const el = nameRef.current;
    if (el)
      ref.current?.style.setProperty("--pb-name-w", `${el.scrollWidth}px`);
  }, [name]);
  useEffect(() => {
    const stop = listen("popsicle-bar-pointer-out", () => {
      setHovered(false);
      setPressed(false);
    });
    return () => {
      stop.then((s) => s());
    };
  }, []);
  useEffect(() => {
    setHovered(false);
    setPressed(false);
  }, [editing]);
  // Lifted from this key and put down: it was never pressed.
  useEffect(() => {
    const stop = listen("popsicle-bar-dropped", () => {
      setHovered(false);
      setPressed(false);
    });
    return () => {
      stop.then((s) => s());
    };
  }, []);
  return (
    <button
      ref={ref}
      type="button"
      className={`pb-btn ${className}`}
      data-named={name ? true : undefined}
      data-hover={hovered}
      data-pressed={pressed}
      data-on={on}
      aria-pressed={on}
      aria-label={label}
      onPointerEnter={() => setHovered(true)}
      onPointerLeave={() => {
        setHovered(false);
        setPressed(false);
      }}
      onPointerDown={() => setPressed(true)}
      onPointerUp={() => {
        setPressed(false);
        setHovered(false);
      }}
      onClick={() => {
        if (!pressSwallowed()) onPress();
      }}
    >
      <span className="pb-face">
        {children}
        {name && (
          <span ref={nameRef} className="pb-keyname" aria-hidden="true">
            {name}
          </span>
        )}
      </span>
    </button>
  );
}

/**
 * The bar was lifted from a key: the click that might follow the drop must
 * not press it.
 */
export const lift = { on: false, droppedAt: 0 };

export const pressSwallowed = () =>
  lift.on || performance.now() - lift.droppedAt < 400;

/** Each button's drawing (a drop-in SVG can replace it), label and look. */
export const BUTTONS: Record<
  BarButtonId,
  {
    asset: string;
    icon: ReactNode;
    /** The chunky filled drawing of the Cartoon 3D style. */
    filled: ReactNode;
    label: string;
  }
> = {
  bullets: {
    asset: "bullets",
    icon: <LineIcon name="bullets" />,
    filled: <BulletsIcon />,
    label: "popsicle.bar.bullets",
  },
  map: {
    asset: "map",
    icon: <LineIcon name="map" />,
    filled: <MapIcon />,
    label: "popsicle.bar.map",
  },
  clean: {
    asset: "clean",
    icon: <LineIcon name="clean" />,
    filled: <CleanIcon />,
    label: "popsicle.bar.clean",
  },
  summary: {
    asset: "summary",
    icon: <LineIcon name="summary" />,
    filled: <SummaryIcon />,
    label: "popsicle.bar.summary",
  },
  translate: {
    asset: "translate",
    icon: <LineIcon name="translate" />,
    filled: <TranslateIcon />,
    label: "popsicle.bar.translate",
  },
  folder: {
    asset: "folder",
    icon: <LineIcon name="folder" />,
    filled: <FolderIcon />,
    label: "popsicle.bar.folder",
  },
  history: {
    asset: "history",
    icon: <LineIcon name="history" />,
    filled: <ClockIcon />,
    label: "popsicle.bar.history",
  },
  settings: {
    asset: "settings",
    icon: <LineIcon name="settings" />,
    filled: <GearIcon />,
    label: "popsicle.bar.settings",
  },
  call: {
    asset: "call",
    icon: <LineIcon name="phone" />,
    filled: <LineIcon name="phone" />,
    label: "popsicle.bar.call",
  },
  freezer: {
    asset: "freezer",
    icon: <FreezerIcon />,
    filled: <FreezerIcon />,
    label: "popsicle.bar.freezer",
  },
};
