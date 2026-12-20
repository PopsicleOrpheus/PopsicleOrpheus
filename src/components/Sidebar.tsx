import React from "react";
import { useTranslation } from "react-i18next";
import {
  Archive,
  AudioLines,
  Mic,
  Palette,
  SlidersHorizontal,
  Sparkles,
} from "lucide-react";
import { BarSettings } from "@/popsicle/settings/BarSettings";
import { ButtonsSettings } from "@/popsicle/settings/ButtonsSettings";
import { MascotGlyph } from "@/popsicle/brand/PopsicleLogo";
import { HomeSettings } from "@/popsicle/settings/HomeSettings";
import { SavedNotesSettings } from "@/popsicle/settings/SavedNotesSettings";
import { LocalModelSettings } from "@/popsicle/settings/LocalModelSettings";
import { PromptsSettings } from "@/popsicle/settings/PromptsSettings";
import { MascotSettings } from "@/popsicle/settings/MascotSettings";
import { ShortcutsSettings } from "@/popsicle/settings/ShortcutsSettings";
import { CallsSettings } from "@/popsicle/settings/CallsSettings";
import { AppearanceSettings } from "@/popsicle/settings/AppearanceSettings";
import { VoiceSettings } from "@/popsicle/settings/VoiceSettings";
import {
  DictateSettings,
  HistoryPage,
  PasteSettings,
  ServicePage,
  SystemSettings,
} from "@/popsicle/settings/pages";
import { useSettings } from "../hooks/useSettings";
import { AboutSettings } from "./settings";

/*
 * Popsicle: Settings in seven sections (Home, then six), one per question someone asks
 * (docs: the 17 Nov reorganization). A section with more than one page has
 * tabs under its title. Old section names (from the bar, the notepad, the
 * Freezer, the menu bar panel) still land on the right page: `ALIASES`.
 */

interface IconProps {
  width?: number | string;
  height?: number | string;
  size?: number | string;
  className?: string;
  [key: string]: any;
}

interface TabConfig {
  id: string;
  labelKey: string;
  /** The line under the section's title while this tab is open. */
  descKey: string;
  /** `null` when App renders it itself (Models, Debug: they take handlers). */
  component: React.ComponentType | null;
  enabled?: (settings: any) => boolean;
}

interface SectionConfig {
  labelKey: string;
  icon: React.ComponentType<IconProps>;
  tabs: TabConfig[];
}

export const SECTIONS_CONFIG = {
  home: {
    labelKey: "sidebar.home",
    icon: MascotGlyph,
    tabs: [
      {
        id: "home",
        labelKey: "sidebar.home",
        descKey: "sidebar.descriptions.home",
        component: HomeSettings,
      },
    ],
  },
  dictate: {
    labelKey: "sidebar.dictate",
    icon: Mic,
    tabs: [
      {
        id: "voice",
        labelKey: "sidebar.tabs.voice",
        descKey: "sidebar.descriptions.dictate",
        component: DictateSettings,
      },
      {
        id: "commands",
        labelKey: "sidebar.voice",
        descKey: "sidebar.descriptions.voice",
        component: VoiceSettings,
      },
      {
        id: "paste",
        labelKey: "sidebar.tabs.paste",
        descKey: "sidebar.descriptions.paste",
        component: PasteSettings,
      },
    ],
  },
  look: {
    labelKey: "sidebar.look",
    icon: Palette,
    tabs: [
      {
        id: "bar",
        labelKey: "sidebar.bar",
        descKey: "sidebar.descriptions.bar",
        component: BarSettings,
      },
      {
        id: "buttons",
        labelKey: "sidebar.buttons",
        descKey: "sidebar.descriptions.buttons",
        component: ButtonsSettings,
      },
      {
        id: "colors",
        labelKey: "sidebar.appearance",
        descKey: "sidebar.descriptions.appearance",
        component: AppearanceSettings,
      },
      {
        id: "mascot",
        labelKey: "sidebar.tabs.mascot",
        descKey: "sidebar.descriptions.mascot",
        component: MascotSettings,
      },
    ],
  },
  text: {
    labelKey: "sidebar.text",
    icon: Sparkles,
    tabs: [
      {
        id: "model",
        labelKey: "sidebar.localModel",
        descKey: "sidebar.descriptions.localModel",
        component: LocalModelSettings,
      },
      {
        id: "prompts",
        labelKey: "sidebar.prompts",
        descKey: "sidebar.descriptions.prompts",
        component: PromptsSettings,
      },
      {
        id: "service",
        labelKey: "sidebar.tabs.service",
        descKey: "sidebar.descriptions.postprocessing",
        component: ServicePage,
        // Behind the experimental switch, as it was; or already on.
        enabled: (settings) =>
          (settings?.experimental_enabled ?? false) ||
          (settings?.post_process_enabled ?? false),
      },
    ],
  },
  archive: {
    labelKey: "sidebar.archive",
    icon: Archive,
    tabs: [
      {
        id: "history",
        labelKey: "sidebar.history",
        descKey: "sidebar.descriptions.history",
        component: HistoryPage,
      },
      {
        id: "notes",
        labelKey: "sidebar.notes",
        descKey: "sidebar.descriptions.notes",
        component: SavedNotesSettings,
      },
      {
        id: "calls",
        labelKey: "sidebar.calls",
        descKey: "sidebar.descriptions.calls",
        component: CallsSettings,
      },
    ],
  },
  models: {
    labelKey: "sidebar.models",
    icon: AudioLines,
    tabs: [
      {
        id: "models",
        labelKey: "sidebar.models",
        descKey: "sidebar.descriptions.models",
        component: null,
      },
    ],
  },
  system: {
    labelKey: "sidebar.system",
    icon: SlidersHorizontal,
    tabs: [
      {
        id: "general",
        labelKey: "sidebar.tabs.general",
        descKey: "sidebar.descriptions.system",
        component: SystemSettings,
      },
      {
        id: "shortcuts",
        labelKey: "sidebar.shortcuts",
        descKey: "sidebar.descriptions.shortcuts",
        component: ShortcutsSettings,
      },
      {
        id: "about",
        labelKey: "sidebar.about",
        descKey: "sidebar.descriptions.about",
        component: AboutSettings,
      },
      {
        id: "debug",
        labelKey: "sidebar.debug",
        descKey: "sidebar.descriptions.debug",
        component: null,
        enabled: (settings) => settings?.debug_mode ?? false,
      },
    ],
  },
} as const satisfies Record<string, SectionConfig>;

export type SidebarSection = keyof typeof SECTIONS_CONFIG;

/** Where Settings are: a section and one of its tabs. */
export interface SettingsPlace {
  section: SidebarSection;
  tab: string;
}

export const FIRST_PLACE: SettingsPlace = { section: "home", tab: "home" };

/** The sections before the reorganization, and where they went. */
const ALIASES: Record<string, string> = {
  general: "dictate/voice",
  voice: "dictate/commands",
  // Its one link left was to the words, now in Dictate.
  advanced: "dictate/voice",
  bar: "look/bar",
  buttons: "look/buttons",
  appearance: "look/colors",
  rewards: "look/mascot",
  localModel: "text/model",
  prompts: "text/prompts",
  postprocessing: "text/service",
  history: "archive/history",
  notes: "archive/notes",
  calls: "archive/calls",
  shortcuts: "system/shortcuts",
  about: "system/about",
  debug: "system/debug",
};

/**
 * "archive/history#anchor", "archive", or an old name ("history"): the
 * place it means and the anchor, if any.
 */
export function parsePlace(raw: string): {
  place: SettingsPlace;
  anchor?: string;
} {
  const [path, anchor] = raw.split("#");
  const [name, tab] = (ALIASES[path] ?? path).split("/");
  const config = (SECTIONS_CONFIG as Record<string, SectionConfig>)[name];
  if (!config) return { place: FIRST_PLACE, anchor };
  const known = config.tabs.some((t) => t.id === tab);
  return {
    place: {
      section: name as SidebarSection,
      tab: known ? tab : config.tabs[0].id,
    },
    anchor,
  };
}

/** A section's tabs that show with these settings. */
export function tabsOf(section: SidebarSection, settings: any): TabConfig[] {
  return (SECTIONS_CONFIG[section].tabs as readonly TabConfig[]).filter(
    (t) => !t.enabled || t.enabled(settings),
  );
}

/** The tab to draw: the one asked, or the first that shows. */
export function currentTab(
  place: SettingsPlace,
  settings: any,
): TabConfig | undefined {
  const tabs = tabsOf(place.section, settings);
  return tabs.find((t) => t.id === place.tab) ?? tabs[0];
}

/** The search field's id: ⌘F focuses it (App). */
export const SEARCH_FIELD_ID = "settings-search";

/**
 * The top of a section, above the part that scrolls: its name, what the
 * open tab is for, and the section's tabs. (The ✕ that closes Settings is
 * the last of the section keys, SectionKeys.tsx.)
 */
export const SectionHeader: React.FC<{
  place: SettingsPlace;
  onTabChange: (tab: string) => void;
  /** While searching: "Results" and what was found, no tabs. */
  search?: { title: string; description: string };
}> = ({ place, onTabChange, search }) => {
  const { t } = useTranslation();
  const { settings } = useSettings();
  const tabs = search ? [] : tabsOf(place.section, settings);
  const tab = currentTab(place, settings);
  return (
    <header className="flex w-full shrink-0 flex-col ps-7 pe-3 pt-4 pb-3 text-start">
      <div className="flex w-full items-start gap-3">
        <div className="min-w-0 flex-1">
          <h1
            data-ui="title"
            className="text-[22px] font-[650] leading-tight tracking-[-0.02em]"
          >
            {search ? search.title : t(SECTIONS_CONFIG[place.section].labelKey)}
          </h1>
          {search ? (
            <p className="text-[13px] text-ink-2">{search.description}</p>
          ) : (
            tab && <p className="text-[13px] text-ink-2">{t(tab.descKey)}</p>
          )}
        </div>
      </div>
      {tabs.length > 1 && (
        <div
          role="tablist"
          aria-label={t(SECTIONS_CONFIG[place.section].labelKey)}
          className="-ms-2.5 mt-2.5 flex flex-wrap gap-1 pe-4"
        >
          {tabs.map((each) => {
            const on = each.id === tab?.id;
            return (
              <button
                key={each.id}
                type="button"
                role="tab"
                aria-selected={on}
                aria-current={on ? "page" : undefined}
                data-ui="nav"
                onClick={() => onTabChange(each.id)}
                className={`cursor-pointer rounded-[9px] px-2.5 py-[5px] text-[12.5px] transition-colors focus:outline-none focus-visible:ring-2 focus-visible:ring-logo-primary ${
                  on
                    ? "bg-logo-primary/12 font-semibold text-text"
                    : "font-medium text-text/75 hover:bg-wash hover:text-text"
                }`}
              >
                {t(each.labelKey)}
              </button>
            );
          })}
        </div>
      )}
    </header>
  );
};
