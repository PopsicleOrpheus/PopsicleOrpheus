import { Fragment, useMemo, useRef } from "react";
import { useTranslation } from "react-i18next";
import { emit } from "@tauri-apps/api/event";
import {
  BrushCleaning,
  ChevronRight,
  ClipboardPaste,
  Eye,
  Languages,
  List,
  LocateFixed,
  Mic,
  Network,
  NotebookPen,
  Pause,
  RotateCcw,
  ScrollText,
  Settings,
  Sparkles,
  TriangleAlert,
  X,
  type LucideIcon,
} from "lucide-react";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { Button } from "@/components/ui/Button";
import { Switch } from "@/components/ui/Switch";
import { useSettings } from "@/hooks/useSettings";
import { useOsType } from "@/hooks/useOsType";
import { useShortcutCapture } from "@/hooks/useShortcutCapture";
import { usePressAway } from "@/hooks/usePressAway";
import { notify } from "@/stores/noticeStore";
import type { ShortcutActivation } from "@/bindings";

/*
 * Settings → Shortcuts: every key combination Popsicle answers to, in one
 * place. Each can be changed (click its keys and press new ones), put back
 * to how it came, or turned off (all but Dictate). Two shortcuts on the same
 * keys get a warning, since only one of them would work.
 */

interface Item {
  id: string;
  icon: LucideIcon;
  /** Shown only when this holds (e.g. Post-process needs its feature on). */
  when?: (settings: Record<string, unknown> | null) => boolean;
}

interface Group {
  key: "dictation" | "keys" | "bar";
  color: string;
  items: Item[];
}

const GROUPS: Group[] = [
  {
    key: "dictation",
    color: "var(--color-logo-primary)",
    items: [
      { id: "transcribe", icon: Mic },
      { id: "cancel", icon: X },
      { id: "popsicle_pause_recording", icon: Pause },
      { id: "popsicle_paste_last", icon: ClipboardPaste },
      {
        id: "transcribe_with_post_process",
        icon: Sparkles,
        when: (s) => Boolean(s?.post_process_enabled),
      },
    ],
  },
  {
    key: "keys",
    color: "var(--color-logo-primary)",
    items: [
      { id: "popsicle_mode_bullets", icon: List },
      { id: "popsicle_mode_map", icon: Network },
      { id: "popsicle_mode_clean", icon: BrushCleaning },
      { id: "popsicle_mode_summary", icon: ScrollText },
      { id: "popsicle_mode_translate", icon: Languages },
      { id: "popsicle_toggle_notepad", icon: NotebookPen },
    ],
  },
  {
    key: "bar",
    color: "var(--color-logo-primary)",
    items: [
      { id: "popsicle_toggle_bar", icon: Eye },
      { id: "popsicle_reset_bar", icon: LocateFixed },
      { id: "popsicle_open_settings", icon: Settings },
    ],
  },
];

/** The Mac's modifier symbols, as printed on its keys. */
const MODIFIER_LEGEND = [
  ["⌃", "control"],
  ["⌥", "option"],
  ["⇧", "shift"],
  ["⌘", "command"],
] as const;

/** Dictating needs a shortcut: this one can't be turned off. */
const ALWAYS_ON = new Set(["transcribe"]);

/** The same keys written two ways ("alt" / "option", any order) match. */
const ALIASES: Record<string, string> = {
  alt: "option",
  control: "ctrl",
  cmd: "command",
  meta: "command",
  super: "command",
  esc: "escape",
  return: "enter",
};

function normalizeCombo(binding: string): string {
  return binding
    .split("+")
    .map((k) =>
      k
        .trim()
        .toLowerCase()
        .replace(/_(left|right)$/, ""),
    )
    .filter(Boolean)
    .map((k) => ALIASES[k] ?? k)
    .sort()
    .join("+");
}

interface KeyCap {
  symbol?: string;
  label: string;
}

/** A binding as keycaps: "ctrl+option+1" → ⌃ control, ⌥ option, 1. */
function useKeyCaps(): (binding: string) => KeyCap[] {
  const { t } = useTranslation();
  return (binding) =>
    binding
      .split("+")
      .map((raw) => raw.trim().toLowerCase())
      .filter(Boolean)
      .map((raw) => {
        const side = raw.match(/_(left|right)$/)?.[1];
        const key = ALIASES[raw.replace(/_(left|right)$/, "")] ?? raw;
        const sideLabel = side
          ? ` ${t(`popsicle.shortcuts.keys.${side}`)}`
          : "";
        const named: Record<string, KeyCap> = {
          ctrl: { symbol: "⌃", label: "control" },
          option: { symbol: "⌥", label: "option" },
          shift: { symbol: "⇧", label: "shift" },
          command: { symbol: "⌘", label: "command" },
          fn: { label: "fn" },
          space: { label: t("popsicle.shortcuts.keys.space") },
          escape: { label: "esc" },
          enter: { symbol: "↩", label: "return" },
          tab: { symbol: "⇥", label: "tab" },
          backspace: { symbol: "⌫", label: "delete" },
          delete: { symbol: "⌦", label: "del" },
          up: { label: "↑" },
          down: { label: "↓" },
          left: { label: "←" },
          right: { label: "→" },
        };
        const cap = named[key] ?? { label: key.toUpperCase() };
        return { ...cap, label: cap.label + sideLabel };
      });
}

function KeyCaps({ binding }: { binding: string }) {
  const caps = useKeyCaps()(binding);
  return (
    <span className="flex items-center gap-1">
      {caps.map((cap, i) => (
        <kbd
          key={i}
          className="inline-flex h-[26px] min-w-[26px] items-center justify-center gap-1 rounded-md border border-line-strong/60 border-b-[3px] bg-surface px-1.5 font-sans text-[12px] font-semibold text-text shadow-[0_1px_0_rgba(29,39,64,.04)]"
        >
          {cap.symbol && <span className="text-[13px]">{cap.symbol}</span>}
          {cap.label && (
            <span className={cap.symbol ? "font-medium text-ink-2" : ""}>
              {cap.label}
            </span>
          )}
        </kbd>
      ))}
    </span>
  );
}

interface RowProps {
  item: Item;
  color: string;
  /** Names of the other shortcuts on the same keys. */
  clashes: string[];
}

function ShortcutRow({ item, color, clashes }: RowProps) {
  const { t } = useTranslation();
  const osType = useOsType();
  const { getSetting, updateBinding, resetBinding, isUpdating } = useSettings();
  const binding = (getSetting("bindings") ?? {})[item.id];
  const { capturing, partial, start, cancel } = useShortcutCapture(
    item.id,
    osType,
    // Esc stops recording, except for Cancel, whose key is Esc.
    { escapeCancels: item.id !== "cancel" },
  );
  const slotRef = useRef<HTMLDivElement | null>(null);
  usePressAway(capturing, slotRef, cancel);

  if (!binding) return null;
  const current = binding.current_binding ?? "";
  const off = current.trim() === "";
  const changed =
    normalizeCombo(current) !== normalizeCombo(binding.default_binding);
  const busy = isUpdating(`binding_${item.id}`);
  const name = t(`popsicle.shortcuts.items.${item.id}.name`, binding.name);
  const Icon = item.icon;

  const turnOff = async () => {
    try {
      await updateBinding(item.id, "");
    } catch (error) {
      notify({
        title: t("settings.general.shortcut.errors.set", {
          error: String(error),
        }),
      });
    }
  };

  /** Back on with the keys it came with. */
  const turnOn = () => resetBinding(item.id);

  return (
    // In a narrow window the keys and the switch go under the text, on the
    // right, instead of squeezing it into a thin column.
    <div className="flex flex-wrap items-center gap-x-3 gap-y-2 px-4 py-3">
      <span
        className="grid h-8 w-8 shrink-0 place-items-center rounded-[9px]"
        style={{
          color,
          background: `color-mix(in srgb, ${color} 14%, transparent)`,
        }}
        aria-hidden="true"
      >
        <Icon className="h-[17px] w-[17px]" strokeWidth={2.2} />
      </span>
      <div className="min-w-[11rem] flex-1">
        <h3 className={`text-sm font-semibold ${off ? "text-ink-3" : ""}`}>
          {name}
        </h3>
        <p className="text-xs leading-snug text-ink-2">
          {t(
            `popsicle.shortcuts.items.${item.id}.description`,
            binding.description,
          )}
        </p>
        {clashes.length > 0 && !off && (
          <p className="mt-1 flex items-center gap-1 text-xs font-medium text-warning">
            <TriangleAlert className="h-3.5 w-3.5 shrink-0" />
            {t("popsicle.shortcuts.clash", { names: clashes.join(", ") })}
          </p>
        )}
      </div>

      <div ref={slotRef} className="ms-auto flex shrink-0 items-center gap-1">
        {capturing ? (
          <div className="flex h-[34px] items-center gap-2 rounded-lg border-2 border-dashed border-logo-primary bg-logo-primary/10 px-2 animate-key-slot">
            {partial ? (
              <KeyCaps binding={partial} />
            ) : (
              <span className="px-1 text-xs font-semibold text-logo-primary">
                {t("popsicle.shortcuts.pressKeys")}
              </span>
            )}
          </div>
        ) : (
          <button
            type="button"
            disabled={busy}
            onClick={() => start()}
            title={t("popsicle.shortcuts.change")}
            aria-label={t("popsicle.shortcuts.changeNamed", { name })}
            className={`flex h-[34px] cursor-pointer items-center rounded-lg px-1.5 transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary disabled:opacity-50 ${
              off
                ? "border border-dashed border-line-strong px-3 text-xs font-semibold text-ink-3 hover:border-logo-primary hover:text-logo-primary"
                : "hover:bg-logo-primary/10"
            }`}
          >
            {off ? t("popsicle.shortcuts.off") : <KeyCaps binding={current} />}
          </button>
        )}
        {/* Room is kept for the reset arrow, so the keys don't shift. */}
        <span className="grid w-7 place-items-center">
          {changed && !off && !capturing && (
            <button
              type="button"
              disabled={busy}
              onClick={() => resetBinding(item.id)}
              title={t("popsicle.shortcuts.reset")}
              aria-label={t("popsicle.shortcuts.resetNamed", { name })}
              className="grid h-7 w-7 cursor-pointer place-items-center rounded-md text-ink-3 transition-colors hover:bg-wash hover:text-text disabled:opacity-50"
            >
              <RotateCcw className="h-4 w-4" />
            </button>
          )}
        </span>
        {/* On/off. Dictate always has one, so its switch is locked on. */}
        <span
          className="ms-1"
          title={
            ALWAYS_ON.has(item.id)
              ? t("popsicle.shortcuts.alwaysOn")
              : off
                ? t("popsicle.shortcuts.turnOn")
                : t("popsicle.shortcuts.turnOff")
          }
        >
          <Switch
            checked={!off}
            disabled={busy || capturing || ALWAYS_ON.has(item.id)}
            onChange={(on) => (on ? turnOn() : turnOff())}
            ariaLabel={t("popsicle.shortcuts.toggleNamed", { name })}
          />
        </span>
      </div>
    </div>
  );
}

const ACTIVATIONS: { value: ShortcutActivation; key: string }[] = [
  { value: "hold_or_toggle", key: "holdOrToggle" },
  { value: "push_to_talk", key: "pushToTalk" },
  { value: "toggle", key: "toggle" },
];

/** How the Dictate shortcut works: hold, tap, or either. */
function ActivationPicker() {
  const { t } = useTranslation();
  const { getSetting, updateSetting, isUpdating } = useSettings();
  const selected = (getSetting("shortcut_activation") ||
    "hold_or_toggle") as ShortcutActivation;
  return (
    <div className="px-4 py-3">
      <h3 className="text-sm font-semibold">
        {t("popsicle.shortcuts.activation.title")}
      </h3>
      <p className="text-xs text-ink-2">
        {t("popsicle.shortcuts.activation.description")}
      </p>
      <div
        className="mt-2.5 grid grid-cols-[repeat(auto-fit,minmax(11rem,1fr))] gap-2"
        role="radiogroup"
        aria-label={t("popsicle.shortcuts.activation.title")}
      >
        {ACTIVATIONS.map(({ value, key }) => {
          const on = selected === value;
          return (
            <button
              key={value}
              type="button"
              role="radio"
              aria-checked={on}
              disabled={isUpdating("shortcut_activation")}
              onClick={() => updateSetting("shortcut_activation", value)}
              className={`cursor-pointer rounded-xl border-2 px-3 py-2 text-start transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary ${
                on
                  ? "border-logo-primary bg-logo-primary/10"
                  : "border-line hover:border-line-strong"
              }`}
            >
              <span className="block text-[13px] font-semibold">
                {t(`popsicle.shortcuts.activation.${key}.name`)}
              </span>
              <span className="block text-[11px] leading-snug text-ink-2">
                {t(`popsicle.shortcuts.activation.${key}.description`)}
              </span>
            </button>
          );
        })}
      </div>
    </div>
  );
}

export function ShortcutsSettings() {
  const { t } = useTranslation();
  const { settings, getSetting, resetBinding } = useSettings();
  const stored = getSetting("bindings");
  // A new {} each render would redo the clash check below every time.
  const bindings = useMemo(() => stored ?? {}, [stored]);
  const plain = settings as unknown as Record<string, unknown> | null;

  const visible = GROUPS.map((group) => ({
    ...group,
    items: group.items.filter(
      (item) => bindings[item.id] && (!item.when || item.when(plain)),
    ),
  }));
  const shown = visible.flatMap((g) => g.items.map((i) => i.id));

  // Shortcuts on the same keys: only one of them would work.
  const clashes = useMemo(() => {
    const byKeys = new Map<string, string[]>();
    for (const id of shown) {
      const current = bindings[id]?.current_binding ?? "";
      if (!current.trim()) continue;
      const k = normalizeCombo(current);
      byKeys.set(k, [...(byKeys.get(k) ?? []), id]);
    }
    const out: Record<string, string[]> = {};
    for (const ids of byKeys.values()) {
      if (ids.length < 2) continue;
      for (const id of ids)
        out[id] = ids
          .filter((other) => other !== id)
          .map((other) =>
            t(
              `popsicle.shortcuts.items.${other}.name`,
              bindings[other]?.name ?? other,
            ),
          );
    }
    return out;
  }, [bindings, shown, t]);

  const changed = shown.filter(
    (id) =>
      normalizeCombo(bindings[id]?.current_binding ?? "") !==
      normalizeCombo(bindings[id]?.default_binding ?? ""),
  );

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <div className="flex flex-wrap items-start gap-3 rounded-xl border border-logo-primary/25 bg-logo-primary/[.07] px-4 py-3">
        <div className="min-w-[14rem] flex-1 text-[13px] leading-relaxed">
          <p>{t("popsicle.shortcuts.intro")}</p>
          <p className="mt-1.5 flex flex-wrap items-center gap-x-3 gap-y-1 text-xs text-ink-2">
            {MODIFIER_LEGEND.map(([symbol, name]) => (
              <span key={name}>
                <b className="text-text">{symbol}</b> {name}
              </span>
            ))}
          </p>
        </div>
        {changed.length > 0 && (
          <Button
            variant="secondary"
            size="sm"
            className="shrink-0"
            onClick={() => changed.forEach((id) => resetBinding(id))}
          >
            {t("popsicle.shortcuts.resetAll")}
          </Button>
        )}
      </div>

      {visible.map((group) =>
        group.items.length === 0 ? null : (
          <SettingsGroup
            key={group.key}
            title={t(`popsicle.shortcuts.groups.${group.key}.title`)}
            description={t(
              `popsicle.shortcuts.groups.${group.key}.description`,
            )}
          >
            {group.items.map((item) => (
              <Fragment key={item.id}>
                <ShortcutRow
                  item={item}
                  color={group.color}
                  clashes={clashes[item.id] ?? []}
                />
                {/* How Dictate works sits right under its keys. */}
                {item.id === "transcribe" && <ActivationPicker />}
              </Fragment>
            ))}
          </SettingsGroup>
        ),
      )}
    </div>
  );
}

/** A line in another section that leads to Shortcuts, where they all live. */
export function ShortcutsLink({ hint }: { hint: string }) {
  const { t } = useTranslation();
  return (
    <button
      type="button"
      onClick={() =>
        emit("popsicle-show-section", "system/shortcuts").catch(() => {})
      }
      className="flex w-full cursor-pointer items-center gap-3 px-4 py-3 text-start transition-colors hover:bg-wash focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary"
    >
      <span className="min-w-0 flex-1">
        <span className="block text-sm font-semibold">
          {t("popsicle.shortcuts.link")}
        </span>
        <span className="block text-xs text-ink-2">{hint}</span>
      </span>
      <ChevronRight className="h-4 w-4 shrink-0 text-ink-3" />
    </button>
  );
}
