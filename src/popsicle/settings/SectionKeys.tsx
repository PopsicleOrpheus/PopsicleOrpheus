import { useEffect, useRef, useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { invoke } from "@tauri-apps/api/core";
import { commands } from "@/bindings";
import {
  SECTIONS_CONFIG,
  SEARCH_FIELD_ID,
  type SidebarSection,
} from "@/components/Sidebar";
import { useOsType } from "@/hooks/useOsType";
import { keycapLabel } from "@/lib/utils/keyboard";
import {
  isDark,
  resolveColors,
  useSystemDark,
  watchAppearance,
  type BarAppearance,
} from "@/popsicle/bar/appearance";
import { LineIcon } from "@/popsicle/bar/line-icons";
import { useReadiness } from "./readiness";
import { useTroubleText } from "./HomeSettings";
import "@/popsicle/bar/bar.css";
import "./section-keys.css";

/*
 * Settings' sections as keys of the bar (direction B, 17 Nov), in the
 * frame's top edge (frame.tsx), or along the top of the window when there's
 * no frame: real bar keys (bar.css), in the bar's style and colors. The
 * first is the mascot (direction D): it takes you to the Popsicle page and,
 * from any page, wiggles with a dot and says in its bubble what isn't ready.
 * Search opens out of its key on the left (⌘F), the ✕ closes on the right.
 */

/** Line drawings for the sections the bar has no icon for. */
const PATHS: Partial<Record<SidebarSection | "search", string>> = {
  look: "M3 12a4 4 0 0 1 4-4h10a4 4 0 0 1 0 8H7a4 4 0 0 1-4-4z M7.5 12h.01 M12 12h.01 M16.5 12h.01",
  archive:
    "M4 5h16v4H4z M5.5 9v9.5A1.5 1.5 0 0 0 7 20h10a1.5 1.5 0 0 0 1.5-1.5V9 M10 13h4",
  models: "M4 10.5v3 M8 7v10 M12 4v16 M16 8v8 M20 10.5v3",
  system: "M4 7h9 M17 7h3 M15 5v4 M4 17h3 M11 17h9 M9 15v4",
  search: "M11 4.5a6.5 6.5 0 1 1 0 13a6.5 6.5 0 1 1 0-13z M20 20l-4.3-4.3",
};

function Path({ d }: { d: string }) {
  return (
    <svg className="pb-icon pb-line" viewBox="0 0 24 24" aria-hidden="true">
      <path d={d} />
    </svg>
  );
}

/** The mascot, drawn like the bar's icons: it blinks (bar.css, .pb-eye). */
function MascotFace() {
  return (
    <svg
      className="pb-icon pb-line ps-key-mascot"
      viewBox="0 0 24 24"
      aria-hidden="true"
    >
      <path d="M7 9.5a5 5 0 0 1 10 0v6a2.5 2.5 0 0 1-2.5 2.5h-5A2.5 2.5 0 0 1 7 15.5z M12 18v3.5" />
      <ellipse
        className="pb-eye"
        cx="10.2"
        cy="10.6"
        rx="1"
        ry="1.3"
        fill="currentColor"
        stroke="none"
      />
      <ellipse
        className="pb-eye"
        cx="13.8"
        cy="10.6"
        rx="1"
        ry="1.3"
        fill="currentColor"
        stroke="none"
      />
      <path d="M10.4 13.9q1.6 1.2 3.2 0" />
    </svg>
  );
}

function iconOf(section: SidebarSection): ReactNode {
  switch (section) {
    case "home":
      return <MascotFace />;
    case "dictate":
      return <LineIcon name="mic" />;
    case "text":
      return <LineIcon name="clean" />;
    default:
      return <Path d={PATHS[section] ?? ""} />;
  }
}

/** The bar's look, live: its style and whether it's dark. */
function useBarStyle(): { style: string; tone: "dark" | "light" } {
  const systemDark = useSystemDark();
  const [appearance, setAppearance] = useState<BarAppearance | null>(null);
  useEffect(() => {
    const stop = watchAppearance(setAppearance);
    return () => {
      stop.then((s) => s());
    };
  }, []);
  if (!appearance) return { style: "island", tone: "dark" };
  return {
    style: appearance.style,
    tone: isDark(resolveColors(appearance, systemDark).barColor)
      ? "dark"
      : "light",
  };
}

/** A key of the bar: hovers and presses the way the bar's do. */
function Key({
  label,
  on = false,
  className,
  onPress,
  children,
}: {
  label: string;
  on?: boolean;
  className?: string;
  onPress: () => void;
  children: ReactNode;
}) {
  const [hover, setHover] = useState(false);
  const [pressed, setPressed] = useState(false);
  return (
    <button
      type="button"
      className={`pb-btn ${className ?? ""}`}
      aria-label={label}
      aria-current={on ? "page" : undefined}
      data-on={on}
      data-hover={hover}
      data-pressed={pressed}
      onPointerEnter={() => setHover(true)}
      onPointerLeave={() => {
        setHover(false);
        setPressed(false);
      }}
      onPointerDown={(e) => {
        if (e.button === 0) setPressed(true);
      }}
      onPointerUp={() => setPressed(false)}
      onClick={onPress}
    >
      <span className="pb-face">{children}</span>
    </button>
  );
}

export function SectionKeys({
  active,
  onSection,
  query,
  onQueryChange,
  onQuerySubmit,
  framed,
  paper = false,
}: {
  /** None while searching. */
  active: SidebarSection | null;
  onSection: (section: SidebarSection) => void;
  query: string;
  onQueryChange: (query: string) => void;
  /** Return in the field: open the first hit. */
  onQuerySubmit: () => void;
  /** In the frame's edge; otherwise a band along the window's top. */
  framed: boolean;
  /** On the sheet of paper resting on the bar (frame.tsx, Slab). */
  paper?: boolean;
}) {
  const { t } = useTranslation();
  const os = useOsType();
  const { style, tone } = useBarStyle();
  const ready = useReadiness();
  const troubleText = useTroubleText();
  const field = useRef<HTMLInputElement>(null);
  const [focused, setFocused] = useState(false);
  const searchOpen = focused || query.length > 0;

  // Something isn't ready: the mascot says so on its own for a moment
  // (not on its page, which says it already), then on hover.
  const trouble =
    ready.trouble !== "ready" && ready.trouble !== "checking"
      ? ready.trouble
      : null;
  const [telling, setTelling] = useState(false);
  useEffect(() => {
    if (!trouble || active === "home") {
      setTelling(false);
      return;
    }
    setTelling(true);
    const id = window.setTimeout(() => setTelling(false), 5000);
    return () => window.clearTimeout(id);
    // Once per new trouble, not per page.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [trouble]);

  // A hop of the mascot each time the page changes.
  const [hop, setHop] = useState(0);
  useEffect(() => setHop((n) => n + 1), [active]);

  const sections = Object.keys(SECTIONS_CONFIG) as SidebarSection[];
  const keys = ready.binding ? keycapLabel(ready.binding, os) : "";

  const searchField = (
    <input
      ref={field}
      id={SEARCH_FIELD_ID}
      type="search"
      className="ps-keys-field"
      data-open={searchOpen}
      tabIndex={searchOpen ? 0 : -1}
      value={query}
      onChange={(e) => onQueryChange(e.target.value)}
      onFocus={() => setFocused(true)}
      onBlur={() => setFocused(false)}
      onKeyDown={(e) => {
        if (e.key === "Escape") {
          e.preventDefault();
          e.stopPropagation();
          if (query) onQueryChange("");
          else field.current?.blur();
        } else if (e.key === "Enter") {
          e.preventDefault();
          onQuerySubmit();
        }
      }}
      placeholder={t("popsicle.search.placeholder")}
      aria-label={t("popsicle.search.label")}
      autoComplete="off"
      spellCheck={false}
    />
  );
  const toggleSearch = () => {
    if (searchOpen && !query) field.current?.blur();
    else field.current?.focus();
  };
  const close = () => {
    // Open, the gear's toggle closes them (and the bar lies down).
    invoke("popsicle_toggle_settings").catch(() => {});
  };

  // On paper: quiet icons, the open section a white capsule with its name.
  if (paper) {
    return (
      <div
        className="ps-paper-keys"
        data-searching={searchOpen}
        role="navigation"
        aria-label={t("popsicle.keys.label")}
        onPointerDown={(event) => {
          // The sheet's top, like a window's title bar: away from its keys
          // and the search, it carries Settings and the bar together
          // (popsicle/carry.rs).
          if (event.button !== 0) return;
          if ((event.target as HTMLElement).closest("button, input")) return;
          event.preventDefault();
          commands.popsicleCarry().catch(() => {});
        }}
      >
        <div className="ps-paper-start">
          <button
            type="button"
            className="ps-paper-btn"
            data-on={searchOpen}
            aria-label={t("popsicle.search.label")}
            title={t("popsicle.search.label")}
            onClick={toggleSearch}
          >
            <Path d={PATHS.search ?? ""} />
          </button>
          {searchField}
        </div>
        <div className="ps-paper-row">
          {sections.map((id) => {
            const label = t(SECTIONS_CONFIG[id].labelKey);
            const home = id === "home";
            const on = active === id;
            const tip =
              home && trouble
                ? troubleText(trouble, { keys, name: ready.microphone })
                : null;
            return (
              <span
                key={id}
                className="ps-paper-slot"
                data-section={id}
                data-trouble={tip ? true : undefined}
                data-telling={home && telling ? true : undefined}
              >
                <button
                  type="button"
                  className="ps-paper-key"
                  data-on={on}
                  aria-current={on ? "page" : undefined}
                  aria-label={tip ? `${label}: ${tip}` : label}
                  title={on ? undefined : label}
                  onClick={() => onSection(id)}
                >
                  {home ? (
                    <span key={hop} className="ps-key-hop">
                      {iconOf(id)}
                    </span>
                  ) : (
                    iconOf(id)
                  )}
                  <span className="ps-paper-name">{label}</span>
                </button>
                {tip && <i className="ps-key-dot" />}
                {tip && (
                  <span className="ps-paper-say" aria-hidden="true">
                    {tip}
                  </span>
                )}
              </span>
            );
          })}
        </div>
        <div className="ps-paper-end">
          <button
            type="button"
            className="ps-paper-btn"
            aria-label={t("sidebar.close")}
            title={t("sidebar.close")}
            onClick={close}
          >
            <LineIcon name="cancel" />
          </button>
        </div>
      </div>
    );
  }

  return (
    <div
      className="pb-root ps-keys"
      data-style={style}
      data-tone={tone}
      data-framed={framed}
      data-searching={searchOpen}
      role="navigation"
      aria-label={t("popsicle.keys.label")}
    >
      {/* Search: its key, and the field that opens out of it. */}
      <div className="ps-keys-start">
        <span className="pb-slot" data-id="settings" data-section="search">
          <Key
            label={t("popsicle.search.label")}
            on={searchOpen}
            onPress={toggleSearch}
          >
            <Path d={PATHS.search ?? ""} />
          </Key>
        </span>
        {searchField}
      </div>

      <div className="ps-keys-row">
        {sections.map((id) => {
          const label = t(SECTIONS_CONFIG[id].labelKey);
          const home = id === "home";
          const tip =
            home && trouble
              ? troubleText(trouble, { keys, name: ready.microphone })
              : label;
          return (
            <span
              key={id}
              className="pb-slot ps-key"
              data-section={id}
              data-id={id === "system" ? "settings" : undefined}
              data-trouble={home && trouble ? true : undefined}
              data-telling={home && telling ? true : undefined}
            >
              <Key
                label={home && trouble ? `${label}: ${tip}` : label}
                on={active === id}
                className={home ? "pb-mic" : undefined}
                onPress={() => onSection(id)}
              >
                {home ? (
                  <span key={hop} className="ps-key-hop">
                    {iconOf(id)}
                  </span>
                ) : (
                  iconOf(id)
                )}
              </Key>
              {home && trouble && <i className="ps-key-dot" />}
              <span
                className={`ps-key-tip ${home && trouble ? "ps-key-say" : ""}`}
                aria-hidden="true"
              >
                {tip}
              </span>
            </span>
          );
        })}
      </div>

      <div className="ps-keys-end">
        <span className="pb-slot" data-id="settings" data-section="close">
          <Key label={t("sidebar.close")} onPress={close}>
            <LineIcon name="cancel" />
          </Key>
          <span className="ps-key-tip ps-key-tip-end" aria-hidden="true">
            {t("sidebar.close")}
          </span>
        </span>
      </div>
    </div>
  );
}
