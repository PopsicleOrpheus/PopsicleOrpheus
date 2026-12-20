import { useMemo } from "react";
import { useTranslation } from "react-i18next";
import { ChevronRight } from "lucide-react";
import {
  SECTIONS_CONFIG,
  parsePlace,
  tabsOf,
  type SidebarSection,
} from "@/components/Sidebar";
import { useSettings } from "@/hooks/useSettings";
import { SEARCH_INDEX, fold } from "./search";
import "./search.css";

/*
 * What the search field over the sidebar finds (search.ts): settings and
 * pages, best first, each with where it lives. Picking one is App's job
 * (open the page, light the row up).
 */

export interface SearchHit {
  /** The text to light up on the page; none for a whole page. */
  title?: string;
  place: string;
  label: string;
  description?: string;
  /** "Dictate › Pasting". */
  path: string;
}

/** Small words that don't help find anything ("per", "the"). */
const FILLER = new Set([
  "a",
  "al",
  "che",
  "con",
  "da",
  "del",
  "della",
  "di",
  "e",
  "i",
  "il",
  "in",
  "la",
  "le",
  "lo",
  "per",
  "un",
  "una",
  "and",
  "for",
  "of",
  "on",
  "the",
  "to",
]);

/** A word's root: "dettare" finds "Detta", "scorciatoia" "Scorciatoie". */
const root = (word: string) =>
  word.length > 5 ? word.slice(0, Math.max(4, word.length - 3)) : word;

/** The description next to a title key, when the page has one. */
const descriptionKey = (title: string) =>
  title.replace(/\.(title|label|name)$/, ".description");

export function useSearchHits(query: string): SearchHit[] {
  const { t, i18n } = useTranslation();
  const { settings } = useSettings();
  return useMemo(() => {
    const all = fold(query).split(/\s+/).filter(Boolean);
    const meaningful = all.filter((w) => !FILLER.has(w));
    // Only small words: look for them anyway.
    const words = (meaningful.length ? meaningful : all).map(root);
    if (!words.length) return [];
    const pathOf = (place: string) => {
      const { place: p } = parsePlace(place);
      const section = SECTIONS_CONFIG[p.section];
      const label = t(section.labelKey);
      if (section.tabs.length < 2) return label;
      const tab = section.tabs.find((each) => each.id === p.tab);
      return tab ? `${label} › ${t(tab.labelKey)}` : label;
    };
    const visible = (place: string) => {
      const { place: p } = parsePlace(place);
      return tabsOf(p.section, settings).some((tab) => tab.id === p.tab);
    };

    const candidates: (SearchHit & { haystack: string })[] = [];
    // The pages themselves: "calls" finds Archive › Calls.
    for (const section of Object.keys(SECTIONS_CONFIG) as SidebarSection[]) {
      for (const tab of tabsOf(section, settings)) {
        const place = `${section}/${tab.id}`;
        const label =
          SECTIONS_CONFIG[section].tabs.length > 1
            ? t(tab.labelKey)
            : t(SECTIONS_CONFIG[section].labelKey);
        const description = t(tab.descKey);
        candidates.push({
          place,
          label,
          description,
          path: pathOf(place),
          haystack: fold(`${label} ${description} ${pathOf(place)}`),
        });
      }
    }
    for (const entry of SEARCH_INDEX) {
      if (entry.when && !entry.when(settings)) continue;
      if (!visible(entry.place)) continue;
      const label = t(entry.title, entry.vars ?? {});
      const dKey = descriptionKey(entry.title);
      const description =
        dKey !== entry.title && i18n.exists(dKey)
          ? t(dKey, entry.vars ?? {})
          : undefined;
      const extra = entry.words
        ? t(`popsicle.search.words.${entry.words}`)
        : "";
      candidates.push({
        title: label,
        place: entry.place,
        label,
        description,
        path: pathOf(entry.place),
        haystack: fold(
          `${label} ${description ?? ""} ${extra} ${pathOf(entry.place)}`,
        ),
      });
    }

    const whole = fold(query.trim());
    const rank = (hit: SearchHit) => {
      const label = fold(hit.label);
      if (label.startsWith(whole)) return 0;
      if (label.includes(whole)) return 1;
      if (words.every((w) => label.includes(w))) return 2;
      if (hit.description && fold(hit.description).includes(whole)) return 3;
      return 4;
    };
    return candidates
      .filter((c) => words.every((w) => c.haystack.includes(w)))
      .map((hit, order) => ({ hit, order, rank: rank(hit) }))
      .sort((a, b) => a.rank - b.rank || a.order - b.order)
      .slice(0, 40)
      .map(({ hit: { haystack: _drop, ...hit } }) => hit);
  }, [query, settings, t, i18n]);
}

export function SearchResults({
  hits,
  query,
  onPick,
}: {
  hits: SearchHit[];
  query: string;
  onPick: (hit: SearchHit) => void;
}) {
  const { t } = useTranslation();
  if (!hits.length) {
    return (
      <div className="max-w-3xl w-full mx-auto px-1 py-10 text-center text-sm text-ink-2">
        {t("popsicle.search.none", { query: query.trim() })}
      </div>
    );
  }
  return (
    <div className="max-w-3xl w-full mx-auto">
      <ul
        data-ui="card"
        className="divide-y divide-line overflow-hidden rounded-2xl border border-line bg-surface shadow-[0_1px_2px_rgba(29,39,64,.05),0_8px_24px_-18px_rgba(29,39,64,.25)]"
      >
        {hits.map((hit, i) => (
          <li key={`${hit.place}-${hit.label}-${i}`}>
            <button
              type="button"
              data-search-hit={i}
              onClick={() => onPick(hit)}
              className="ps-search-hit flex w-full cursor-pointer items-center gap-3 px-4 py-2.5 text-start transition-colors hover:bg-wash focus:outline-none focus-visible:bg-wash"
            >
              <span className="min-w-0 flex-1">
                <span className="block text-sm font-medium">{hit.label}</span>
                {hit.description && (
                  <span className="block truncate text-xs text-ink-2">
                    {hit.description}
                  </span>
                )}
              </span>
              <span className="shrink-0 text-[11.5px] text-ink-3">
                {hit.path}
              </span>
              <ChevronRight
                aria-hidden="true"
                className="size-3.5 shrink-0 text-ink-3"
              />
            </button>
          </li>
        ))}
      </ul>
    </div>
  );
}
