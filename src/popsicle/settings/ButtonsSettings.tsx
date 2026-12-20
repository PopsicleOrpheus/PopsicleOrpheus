import {
  useRef,
  useState,
  type KeyboardEvent,
  type PointerEvent,
  type ReactNode,
} from "react";
import { useTranslation } from "react-i18next";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { Switch } from "@/components/ui/Switch";
import { Button } from "@/components/ui/Button";
import {
  BulletsIcon,
  CleanIcon,
  ClockIcon,
  FolderIcon,
  GearIcon,
  MapIcon,
  Mascot,
  SummaryIcon,
  TranslateIcon,
} from "@/popsicle/bar/icons";
import { Dropdown } from "@/components/ui/Dropdown";
import { LineIcon } from "@/popsicle/bar/line-icons";
import { ShortcutsLink } from "./ShortcutsSettings";
import {
  DEFAULT_BUTTONS,
  TONES,
  TRANSLATE_LANGUAGES,
  useBarButtons,
  useKeyMotion,
  useNotePrefs,
  type BarButtonId,
} from "@/popsicle/bar/buttons";
import "./buttons-settings.css";

const ICONS: Record<BarButtonId, ReactNode> = {
  bullets: <BulletsIcon />,
  map: <MapIcon />,
  clean: <CleanIcon />,
  summary: <SummaryIcon />,
  translate: <TranslateIcon />,
  folder: <FolderIcon />,
  history: <ClockIcon />,
  settings: <GearIcon />,
  call: <LineIcon name="phone" />,
  freezer: <LineIcon name="freezer" />,
};

/**
 * The keys in two groups that never change: turning one on or off leaves
 * its row where it is (the order on the bar is set in the preview).
 */
const GROUPS: { id: "modes" | "tools"; keys: BarButtonId[] }[] = [
  { id: "modes", keys: ["bullets", "map", "clean", "summary", "translate"] },
  { id: "tools", keys: ["call", "history", "folder", "settings", "freezer"] },
];

/** As on the bar (Bar.tsx), a little quicker: the preview is small. */
const OUT_MS = 420;
const IN_MS = 620;
/** A press moves this far before it's a drag. */
const DRAG_START = 4;

/** The bar's keys' look, for the preview and the list. */
const KEY_STYLE = {
  ["--pb-button" as string]: "var(--color-background)",
  ["--pb-mascot" as string]: "#f4f4f6",
};

/** A small key like the bar's, in a row of the list. */
function Key({ children, on }: { children: ReactNode; on: boolean }) {
  return (
    <span
      className={`grid place-items-center w-8 h-8 shrink-0 rounded-lg border-2 [&>svg]:w-1/2 [&>svg]:h-1/2 transition-[opacity,border-color] duration-200 ${
        on
          ? "bg-wash border-line border-b-4 text-ink-2"
          : "border-dashed border-line text-ink-3 opacity-60"
      }`}
      style={KEY_STYLE}
    >
      {children}
    </span>
  );
}

interface Drag {
  id: BarButtonId;
  from: number;
  to: number;
  dx: number;
  pitch: number;
}

/**
 * The bar in small, as it is: keys pop in and puff away as they're turned
 * on and off, and drag (or arrow keys) to change their order.
 */
function BarPreview({
  buttons,
  hot,
  onMove,
}: {
  buttons: BarButtonId[];
  /** The row under the pointer: its key lights up. */
  hot: BarButtonId | null;
  onMove: (from: number, to: number) => void;
}) {
  const { t } = useTranslation();
  const motion = useKeyMotion(buttons, { outMs: OUT_MS, inMs: IN_MS });
  const rowRef = useRef<HTMLDivElement>(null);
  const press = useRef<{
    id: BarButtonId;
    from: number;
    x: number;
    centers: number[];
    pitch: number;
  } | null>(null);
  const [drag, setDragState] = useState<Drag | null>(null);
  const dragRef = useRef<Drag | null>(null);
  const setDrag = (next: Drag | null) => {
    dragRef.current = next;
    setDragState(next);
  };
  // Just dropped: no sliding for a frame, the keys are in their new places.
  const [settling, setSettling] = useState(false);

  const down = (id: BarButtonId, event: PointerEvent<HTMLButtonElement>) => {
    if (event.button !== 0 || motion.going.has(id) || !rowRef.current) return;
    const keys = [
      ...rowRef.current.querySelectorAll<HTMLElement>(
        "[data-key]:not([data-going='true'])",
      ),
    ];
    const centers = keys.map((el) => {
      const r = el.getBoundingClientRect();
      return r.left + r.width / 2;
    });
    const pitch =
      centers.length > 1
        ? (centers[centers.length - 1] - centers[0]) / (centers.length - 1)
        : 0;
    press.current = {
      id,
      from: buttons.indexOf(id),
      x: event.clientX,
      centers,
      pitch,
    };
    event.currentTarget.setPointerCapture(event.pointerId);
  };

  const move = (event: PointerEvent<HTMLButtonElement>) => {
    const p = press.current;
    if (!p) return;
    const dx = event.clientX - p.x;
    if (!dragRef.current && Math.abs(dx) < DRAG_START) return;
    const center = p.centers[p.from] + dx;
    const to = p.centers.filter((c, i) => i !== p.from && c < center).length;
    setDrag({ id: p.id, from: p.from, to, dx, pitch: p.pitch });
  };

  const up = () => {
    press.current = null;
    const d = dragRef.current;
    setDrag(null);
    if (d && d.to !== d.from) {
      setSettling(true);
      onMove(d.from, d.to);
      requestAnimationFrame(() =>
        requestAnimationFrame(() => setSettling(false)),
      );
    }
  };

  const keyDown = (
    id: BarButtonId,
    event: KeyboardEvent<HTMLButtonElement>,
  ) => {
    const from = buttons.indexOf(id);
    const by =
      event.key === "ArrowLeft" ? -1 : event.key === "ArrowRight" ? 1 : 0;
    if (by === 0 || from < 0) return;
    event.preventDefault();
    const to = from + by;
    if (to >= 0 && to < buttons.length) onMove(from, to);
  };

  /** How far a key is pushed aside to make room for the dragged one. */
  const shiftOf = (id: BarButtonId): number => {
    if (!drag) return 0;
    if (drag.id === id) return drag.dx;
    const index = buttons.indexOf(id);
    if (index < 0) return 0;
    if (drag.from < drag.to && index > drag.from && index <= drag.to)
      return -drag.pitch;
    if (drag.to < drag.from && index >= drag.to && index < drag.from)
      return drag.pitch;
    return 0;
  };

  return (
    <div
      ref={rowRef}
      className="ps-preview flex w-fit max-w-full items-center gap-2 rounded-full border border-line bg-wash px-3 py-2"
      data-dragging={drag !== null}
      data-settling={settling}
    >
      <span
        className="grid place-items-center w-8 h-8 shrink-0 rounded-lg border-2 border-b-4 bg-[#34373f] border-[#5c5f65] text-white [&>svg]:w-1/2 [&>svg]:h-1/2"
        style={KEY_STYLE}
      >
        <Mascot />
      </span>
      {motion.shown.length === 0 && (
        <span className="px-1 text-xs text-ink-3">
          {t("popsicle.buttons.empty")}
        </span>
      )}
      {motion.shown.map((id) => {
        const name = t(`popsicle.buttons.items.${id}.name`);
        const going = motion.going.has(id);
        const shift = shiftOf(id);
        return (
          <button
            key={id}
            type="button"
            data-key
            data-going={going}
            data-coming={motion.arriving.has(id)}
            data-lifted={drag?.id === id}
            data-hot={hot === id}
            className="ps-preview-key relative w-8 min-w-4 shrink aspect-square cursor-grab active:cursor-grabbing touch-none"
            style={{
              ...KEY_STYLE,
              translate: shift ? `${shift}px 0` : undefined,
            }}
            aria-label={t("popsicle.buttons.moveKey", { name })}
            title={name}
            tabIndex={going ? -1 : 0}
            onPointerDown={(e) => down(id, e)}
            onPointerMove={move}
            onPointerUp={up}
            onPointerCancel={up}
            onKeyDown={(e) => keyDown(id, e)}
          >
            <span className="ps-preview-face absolute inset-0 grid place-items-center rounded-lg border-2 border-b-4 bg-wash border-line text-ink-2 [&>svg]:w-1/2 [&>svg]:h-1/2">
              {ICONS[id]}
            </span>
            <span className="ps-preview-burst" aria-hidden="true">
              <i />
              <i />
              <i />
              <i />
              <i />
              <i />
            </span>
          </button>
        );
      })}
    </div>
  );
}

/**
 * Settings → Buttons: which buttons sit on the bar, right of the mic, and in
 * what order. The same can be done on the bar itself (right-click it).
 */
export function ButtonsSettings() {
  const { t, i18n } = useTranslation();
  const [buttons, setButtons] = useBarButtons();
  const [hot, setHot] = useState<BarButtonId | null>(null);

  const moveKey = (from: number, to: number) => {
    const next = [...buttons];
    const [id] = next.splice(from, 1);
    next.splice(to, 0, id);
    setButtons(next);
  };

  // A key turned on goes at the end of the bar; off, it leaves its place.
  const toggle = (id: BarButtonId, on: boolean) =>
    setButtons(on ? [...buttons, id] : buttons.filter((b) => b !== id));

  // Pulisci's tone and Traduci's language (also set from the bar/notepad).
  const [prefs, setPrefs] = useNotePrefs();
  const translateTo =
    prefs.translateTo ?? (i18n.language.startsWith("en") ? "it" : "en");

  const row = (id: BarButtonId) => {
    const on = buttons.includes(id);
    const name = t(`popsicle.buttons.items.${id}.name`);
    return (
      <div
        key={id}
        className="flex items-center gap-3 px-4 py-2.5"
        onPointerEnter={() => setHot(id)}
        onPointerLeave={() => setHot((h) => (h === id ? null : h))}
      >
        <Key on={on}>{ICONS[id]}</Key>
        <div className="flex-1 min-w-0">
          <h3
            className={`text-sm font-medium transition-colors ${on ? "" : "text-ink-3"}`}
          >
            {name}
          </h3>
          <p className="text-xs text-ink-3">
            {t(`popsicle.buttons.items.${id}.description`)}
          </p>
          {id === "clean" && (
            <div className="mt-1.5 flex items-center gap-2 text-xs">
              {/* Named, like "Translate into": search finds it (search.ts). */}
              <span className="shrink-0 whitespace-nowrap text-ink-3">
                {t("popsicle.bar.tone")}
              </span>
              <div
                className="inline-flex rounded-md border border-line overflow-hidden"
                role="radiogroup"
                aria-label={t("popsicle.bar.tone")}
              >
                {TONES.map((tone) => (
                  <button
                    key={tone}
                    type="button"
                    role="radio"
                    aria-checked={prefs.tone === tone}
                    onClick={() => setPrefs({ tone })}
                    className={`px-2.5 py-1 text-xs transition-colors ${
                      prefs.tone === tone
                        ? "bg-logo-primary text-white"
                        : "hover:bg-wash"
                    }`}
                  >
                    {t(`popsicle.buttons.tone.${tone}`)}
                  </button>
                ))}
              </div>
            </div>
          )}
          {id === "translate" && (
            <div className="mt-1.5 flex items-center gap-2 text-xs text-ink-3">
              <span className="shrink-0 whitespace-nowrap">
                {t("popsicle.buttons.translateTo")}
              </span>
              <Dropdown
                className="min-w-36"
                selectedValue={translateTo}
                options={TRANSLATE_LANGUAGES.map((code) => ({
                  value: code,
                  label: t(`popsicle.languages.${code}`),
                }))}
                onSelect={(code) => setPrefs({ translateTo: code })}
              />
            </div>
          )}
        </div>
        <Switch
          checked={on}
          onChange={(value) => toggle(id, value)}
          ariaLabel={name}
        />
      </div>
    );
  };

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      {/* Stays in sight while the list scrolls under it: what you turn on
        or off pops in or puffs away right here, and on the bar. */}
      <div className="sticky top-0 z-10 -mx-1 px-1 pb-1 bg-background">
        <SettingsGroup title={t("popsicle.buttons.preview")}>
          <div className="px-4 py-3">
            <BarPreview buttons={buttons} hot={hot} onMove={moveKey} />
            <p className="mt-2 text-xs text-ink-3">
              {t("popsicle.buttons.dragHint")}
            </p>
          </div>
        </SettingsGroup>
      </div>

      {GROUPS.map((group) => (
        <SettingsGroup
          key={group.id}
          title={t(`popsicle.buttons.groups.${group.id}.title`)}
          description={t(`popsicle.buttons.groups.${group.id}.description`)}
        >
          {group.keys.map(row)}
        </SettingsGroup>
      ))}

      {/* Each key's shortcut (shown in its bubble) is set in Shortcuts. */}
      <SettingsGroup>
        <ShortcutsLink hint={t("popsicle.shortcuts.linkButtons")} />
      </SettingsGroup>

      <p className="px-4 text-xs text-ink-3">
        {t("popsicle.buttons.holdHint")}
      </p>

      <div className="px-4">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => setButtons(DEFAULT_BUTTONS)}
        >
          {t("popsicle.buttons.reset")}
        </Button>
      </div>
    </div>
  );
}
