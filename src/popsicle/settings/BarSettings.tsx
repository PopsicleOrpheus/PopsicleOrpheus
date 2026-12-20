import { useEffect, useRef, useState, type CSSProperties } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { getCurrentWindow } from "@tauri-apps/api/window";
import { Check } from "lucide-react";
import { TOUR_KEY } from "@/popsicle/bar/mascot";
import { SettingsGroup } from "@/components/ui/SettingsGroup";
import { SettingContainer } from "@/components/ui/SettingContainer";
import { Slider } from "@/components/ui/Slider";
import { ToggleSwitch } from "@/components/ui/ToggleSwitch";
import { Button } from "@/components/ui/Button";
import { ShortcutsLink } from "@/popsicle/settings/ShortcutsSettings";
import { ShowOverlay } from "@/components/settings/ShowOverlay";
import {
  BAR_STYLES,
  COLOR_KEYS,
  DEFAULT_APPEARANCE,
  STYLE_COLORS,
  type PillStyle,
  resolveColors,
  saveAppearance,
  useSystemDark,
  watchAppearance,
  type BarAppearance,
  type BarStyle,
} from "@/popsicle/bar/appearance";
import { prefs } from "@/popsicle/prefs";

/** The guide starts once Settings are back in the bar (frame.tsx closes
 * in about 420 ms). */
const GUIDE_AFTER_CLOSE_MS = 520;

/** A small drawing of each style's bar, in that style's own colors. */
export function StylePreview({ style }: { style: BarStyle }) {
  const c = STYLE_COLORS[style];
  const bar: Record<BarStyle, CSSProperties> = {
    island: { background: c.barColor, borderRadius: 999 },
    glass: {
      background: "rgba(250,250,252,.85)",
      borderRadius: 999,
      boxShadow: "inset 0 0 0 .5px rgba(0,0,0,.15)",
    },
    hardware: {
      background: c.barColor,
      borderRadius: 7,
      boxShadow: "inset 0 0 0 1px #cfc9bd",
    },
    playful: {
      background: c.barColor,
      borderRadius: 8,
      boxShadow: "0 0 0 1.5px #e5e5e5, 0 2px 0 #e5e5e5",
    },
    cartoon: {
      background: `linear-gradient(180deg, #3a3b40, ${c.barColor} 55%)`,
      borderRadius: 999,
      boxShadow: "inset 0 1px 0 rgba(255,255,255,.35)",
    },
  };
  const key = (i: number): CSSProperties => {
    if (style === "cartoon") {
      const face = i === 0 ? c.mascotBackground : c.buttonColor;
      return {
        background: `linear-gradient(180deg, #ffffff33, transparent 60%), ${face}`,
        borderRadius: 4,
        border: "1.5px solid #5a5c62",
        boxShadow: "0 2px 0 #5a5c62",
      };
    }
    if (i === 0) {
      return {
        background: c.mascotBackground,
        borderRadius: style === "playful" ? 4 : 999,
      };
    }
    if (style === "playful") {
      return {
        background: ["#2fd08a", "#4aa8ff", "#ffb020"][i - 1],
        borderRadius: 4,
      };
    }
    if (style === "hardware") {
      return {
        background: c.buttonColor,
        borderRadius: 3,
        boxShadow: "0 0 0 1px #cbc5b8",
      };
    }
    return {
      background: c.iconColor,
      opacity: 0.85,
      transform: "scale(.45)",
      borderRadius: 2,
    };
  };
  return (
    <span
      className="flex items-center gap-1 px-1.5 py-1"
      style={bar[style]}
      aria-hidden="true"
    >
      {[0, 1, 2, 3].map((i) => (
        <span key={i} className="block w-4 h-4" style={key(i)} />
      ))}
    </span>
  );
}

/**
 * Bar look: one of four styles (each brings its own colors, which can then
 * be changed one by one), size, click sounds, position and shortcuts.
 * Every change is saved at once and the bar on screen updates live.
 */
/** The notepad's text size and height on the bar, kept in popsicle.json
 * (the notepad reads the text size live; Rust places the page). */
const NOTE_TEXT_DEFAULT = 14;
const NOTE_HEIGHT_DEFAULT = 330;
function useNoteLook(): [
  { text: number; height: number },
  (change: { text?: number; height?: number }) => void,
] {
  const [note, setState] = useState({
    text: NOTE_TEXT_DEFAULT,
    height: NOTE_HEIGHT_DEFAULT,
  });
  useEffect(() => {
    prefs()
      .then(async (store) => {
        const text = await store.get<number>("noteTextSize");
        const height = await store.get<number>("noteHeight");
        setState({
          text: typeof text === "number" ? text : NOTE_TEXT_DEFAULT,
          height: typeof height === "number" ? height : NOTE_HEIGHT_DEFAULT,
        });
      })
      .catch(() => {});
  }, []);
  const set = (change: { text?: number; height?: number }) => {
    setState((now) => ({ ...now, ...change }));
    if (change.text !== undefined) {
      const text = change.text;
      prefs()
        .then((store) => store.set("noteTextSize", text))
        .catch(() => {});
    }
    if (change.height !== undefined) {
      invoke("popsicle_note_set_height", { height: change.height }).catch(
        () => {},
      );
    }
  };
  return [note, set];
}

export function BarSettings() {
  const [note, setNote] = useNoteLook();
  const { t } = useTranslation();
  const [appearance, setAppearance] =
    useState<BarAppearance>(DEFAULT_APPEARANCE);
  // Edits made here win over the store echoing them back.
  const latest = useRef(appearance);
  const systemDark = useSystemDark();
  // What the bar shows: the adaptive glass picks its colors from macOS.
  const shown = resolveColors(appearance, systemDark);
  const glassAdaptive =
    appearance.style === "glass" && appearance.glassAdaptive;

  useEffect(() => {
    const stop = watchAppearance((a) => {
      latest.current = a;
      setAppearance(a);
    });
    return () => {
      stop.then((s) => s());
    };
  }, []);

  // Focus mode lives in the same store; Rust reads it (focusmode.rs).
  const [focusMode, setFocusMode] = useState(false);
  useEffect(() => {
    prefs()
      .then(async (store) =>
        setFocusMode((await store.get("focusMode")) === true),
      )
      .catch(() => {});
  }, []);
  const saveFocusMode = (on: boolean) => {
    setFocusMode(on);
    prefs()
      .then((store) => store.set("focusMode", on))
      .catch(() => {});
  };

  const update = (patch: Partial<BarAppearance>) => {
    const next = { ...latest.current, ...patch };
    latest.current = next;
    setAppearance(next);
    saveAppearance(next).catch(() => {});
  };

  return (
    <div className="max-w-3xl w-full mx-auto space-y-6">
      <SettingsGroup title={t("popsicle.settings.look")}>
        <SettingContainer
          title={t("popsicle.settings.style.title")}
          description={t("popsicle.settings.style.description")}
          layout="stacked"
          grouped
        >
          {/* One per row, long and thin like a bar: five in a grid were
            lopsided. */}
          <div className="flex flex-col gap-1.5">
            {BAR_STYLES.map((style) => {
              const active = appearance.style === style;
              return (
                <button
                  key={style}
                  type="button"
                  aria-pressed={active}
                  // A style comes with its own colors.
                  onClick={() =>
                    update({
                      style,
                      ...STYLE_COLORS[style],
                      glassAdaptive: true,
                    })
                  }
                  className={`flex w-full items-center gap-3 rounded-lg px-3 py-1.5 border text-start transition-colors ${
                    active
                      ? "border-ink-3 bg-wash"
                      : "border-line hover:bg-wash"
                  }`}
                >
                  <span className="min-w-0 flex-1 text-sm font-medium">
                    {t(`popsicle.settings.style.${style}`)}
                  </span>
                  <StylePreview style={style} />
                  <Check
                    aria-hidden="true"
                    className={`h-4 w-4 shrink-0 ${active ? "" : "invisible"}`}
                    strokeWidth={2.6}
                  />
                </button>
              );
            })}
          </div>
        </SettingContainer>

        {/* Thickness: the bar's side shows underneath, like a slab. */}
        <ToggleSwitch
          label={t("popsicle.settings.depth.title")}
          description={t("popsicle.settings.depth.description")}
          descriptionMode="inline"
          checked={appearance.depth === "slab"}
          onChange={(slab) => update({ depth: slab ? "slab" : "flat" })}
          grouped
        />

        {/* Cartoon 3D always has its mascot on the mic. */}
        {appearance.style !== "cartoon" && (
          <ToggleSwitch
            label={t("popsicle.settings.micFace.title")}
            description={t("popsicle.settings.micFace.description")}
            descriptionMode="inline"
            checked={appearance.micFace}
            onChange={(micFace) => update({ micFace })}
            grouped
          />
        )}

        <ToggleSwitch
          label={t("popsicle.settings.noteFollowsBar.title")}
          description={t("popsicle.settings.noteFollowsBar.description")}
          descriptionMode="inline"
          checked={appearance.noteFollowsBar}
          onChange={(noteFollowsBar) => update({ noteFollowsBar })}
          grouped
        />

        {/* The notepad's text and its height on the bar (Note.tsx,
          notepad.rs). */}
        <Slider
          label={t("popsicle.settings.noteText.title")}
          description={t("popsicle.settings.noteText.description")}
          value={note.text}
          min={12}
          max={22}
          step={1}
          onChange={(text) => setNote({ text })}
          formatValue={(v) => `${v} pt`}
          grouped
        />
        <Slider
          label={t("popsicle.settings.noteHeight.title")}
          description={t("popsicle.settings.noteHeight.description")}
          value={note.height}
          min={260}
          max={720}
          step={10}
          onChange={(height) => setNote({ height })}
          formatValue={(v) => `${v} pt`}
          grouped
        />

        <ToggleSwitch
          label={t("popsicle.settings.settingsFollowBar.title")}
          description={t("popsicle.settings.settingsFollowBar.description")}
          descriptionMode="inline"
          checked={appearance.settingsFollowBar}
          onChange={(settingsFollowBar) => update({ settingsFollowBar })}
          grouped
        />

        {/* The pill at the top of the screen while dictating: like the bar,
          or a style of its own (overlay/pill-styles.css). */}
        <SettingContainer
          title={t("popsicle.settings.pillStyle.title")}
          description={t("popsicle.settings.pillStyle.description")}
          layout="stacked"
          grouped
        >
          <div className="flex flex-wrap gap-1.5">
            {(["bar", ...BAR_STYLES] as PillStyle[]).map((pillStyle) => {
              const active = appearance.pillStyle === pillStyle;
              return (
                <button
                  key={pillStyle}
                  type="button"
                  aria-pressed={active}
                  onClick={() => update({ pillStyle })}
                  className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-colors ${
                    active
                      ? "border-ink-3 bg-wash"
                      : "border-line hover:bg-wash"
                  }`}
                >
                  {pillStyle === "bar"
                    ? t("popsicle.settings.pillStyle.bar")
                    : t(`popsicle.settings.style.${pillStyle}`)}
                </button>
              );
            })}
          </div>
        </SettingContainer>

        {/* Where that pill shows (was in Advanced). */}
        <ShowOverlay descriptionMode="tooltip" grouped />

        <ToggleSwitch
          label={t("popsicle.settings.moods.title")}
          description={t("popsicle.settings.moods.description")}
          descriptionMode="inline"
          checked={appearance.moods}
          onChange={(moods) => update({ moods })}
          grouped
        />

        <SettingContainer
          title={t("popsicle.settings.tour.title")}
          description={t("popsicle.settings.tour.description")}
          grouped
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={() => {
              // Settings go back into the bar first: the guide plays on the
              // bar alone, not under an open sheet.
              getCurrentWindow()
                .close()
                .catch(() => {});
              window.setTimeout(() => {
                prefs()
                  .then((store) => store.set(TOUR_KEY, false))
                  .catch(() => {});
              }, GUIDE_AFTER_CLOSE_MS);
            }}
          >
            {t("popsicle.settings.tour.button")}
          </Button>
        </SettingContainer>

        {appearance.style === "glass" && (
          <ToggleSwitch
            label={t("popsicle.settings.glassAdaptive.title")}
            description={t("popsicle.settings.glassAdaptive.description")}
            descriptionMode="inline"
            checked={appearance.glassAdaptive}
            onChange={(on) => update({ glassAdaptive: on })}
            grouped
          />
        )}

        {COLOR_KEYS.map((key) => (
          <SettingContainer
            key={key}
            title={t(`popsicle.settings.colors.${key}`)}
            description={t("popsicle.settings.colors.description")}
            grouped
          >
            <label className="flex items-center gap-2 cursor-pointer">
              <span className="text-xs font-mono text-ink-3 uppercase">
                {shown[key]}
              </span>
              <input
                type="color"
                value={shown[key]}
                // Picking a color by hand leaves the adaptive glass,
                // starting from the colors it was showing.
                onChange={(e) =>
                  update(
                    glassAdaptive
                      ? {
                          ...shown,
                          glassAdaptive: false,
                          [key]: e.target.value,
                        }
                      : { [key]: e.target.value },
                  )
                }
                className="w-9 h-7 rounded-md border border-line bg-transparent cursor-pointer"
              />
            </label>
          </SettingContainer>
        ))}

        <SettingContainer
          title={t("popsicle.settings.resetColors.title")}
          description={t("popsicle.settings.resetColors.description")}
          grouped
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              update({ ...STYLE_COLORS[appearance.style], glassAdaptive: true })
            }
          >
            {t("popsicle.settings.resetColors.button")}
          </Button>
        </SettingContainer>

        <Slider
          label={t("popsicle.settings.size.title")}
          description={t("popsicle.settings.size.description")}
          value={appearance.scale}
          min={0.7}
          max={1.5}
          step={0.05}
          onChange={(scale) => update({ scale })}
          formatValue={(v) => `${Math.round(v * 100)}%`}
          grouped
        />

        <ToggleSwitch
          label={t("popsicle.settings.sound.title")}
          description={t("popsicle.settings.sound.description")}
          checked={appearance.sound}
          onChange={(sound) => update({ sound })}
          grouped
        />
      </SettingsGroup>

      <SettingsGroup title={t("popsicle.settings.focus.group")}>
        <ToggleSwitch
          label={t("popsicle.settings.focus.title")}
          description={t("popsicle.settings.focus.description")}
          descriptionMode="inline"
          checked={focusMode}
          onChange={saveFocusMode}
          grouped
        />
      </SettingsGroup>

      <SettingsGroup title={t("popsicle.settings.position.group")}>
        <SettingContainer
          title={t("popsicle.settings.position.title")}
          description={t("popsicle.settings.position.description")}
          grouped
        >
          <Button
            variant="secondary"
            size="sm"
            onClick={() =>
              invoke("popsicle_bar_reset_position").catch(() => {})
            }
          >
            {t("popsicle.settings.position.button")}
          </Button>
        </SettingContainer>
        <ShortcutsLink hint={t("popsicle.shortcuts.linkBar")} />
      </SettingsGroup>

      <div className="px-4">
        <Button
          variant="secondary"
          size="sm"
          onClick={() => update(DEFAULT_APPEARANCE)}
        >
          {t("popsicle.settings.reset")}
        </Button>
      </div>
    </div>
  );
}
