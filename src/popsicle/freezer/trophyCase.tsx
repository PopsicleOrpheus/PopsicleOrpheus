import { useId, useState } from "react";
import { useTranslation } from "react-i18next";
import type { SoundKind } from "@/popsicle/bar/sound";
import { FirstsList } from "@/popsicle/firsts";
import { Closeup } from "./closeup";
import { ICONS, TRACKS, type Rewards, type Trophy } from "./trophies";

/*
 * The trophy cabinet, a kind at a time (picked on top): first times, words,
 * time, secrets, big on their lit shelves. A cup for a first time, an obelisk
 * for words, an hourglass for time, a star for a secret; words and time go
 * from bronze to silver to gold, the last one crystal. The ones to win are
 * there as glass, empty. Nothing else is written: under the pointer (or
 * touched) each says what it is.
 */

/** How many to a shelf, by kind. */
const SHELF: Record<Trophy["track"], number> = {
  first: 7,
  words: 4,
  saved: 2,
  secret: 3,
};

type Metal = "bronze" | "silver" | "gold" | "crystal";

const METALS: Record<Metal, [string, string, string, string]> = {
  // light, body, dark, ink (what's engraved)
  bronze: ["#f5c39a", "#c07a44", "#6e3d1c", "#4a260f"],
  silver: ["#ffffff", "#b9c2cf", "#6a7483", "#39414d"],
  gold: ["#fff0b8", "#eab63c", "#8f6110", "#5e3d05"],
  crystal: ["#ffffff", "#9fe4f5", "#4a86d6", "#1f4c8f"],
};

/** Which metal: gold for a first time and a secret; words and time rise. */
function metalOf(tr: Trophy, rank: number, of: number): Metal {
  if (tr.track !== "words" && tr.track !== "saved") return "gold";
  if (rank === of - 1) return "crystal";
  const part = rank / Math.max(1, of - 1);
  return part < 0.34 ? "bronze" : part < 0.67 ? "silver" : "gold";
}

const SHAPES: Record<Trophy["track"], string> = {
  // A cup with two handles on a stem.
  first:
    "M13 5h22v3h6c0 9-3 14-9 16-1 3-3 5-5 6v7h4l2 4H15l2-4h4v-7c-2-1-4-3-5-6-6-2-9-7-9-16h6zM10.5 11.500c.4 4 1.6 6.7 3.7 8.3-.8-2.6-1.2-5.4-1.2-8.300zM35 11.500c0 2.9-.4 5.7-1.2 8.3 2.1-1.6 3.3-4.3 3.7-8.300z",
  // An obelisk.
  words: "M24 3l8 8 3 26H13l3-26zM11 37h26v4H11z",
  // An hourglass.
  saved:
    "M12 3h24v4h-2c0 8-7 11-7 15s7 7 7 15h2v4H12v-4h2c0-8 7-11 7-15s-7-7-7-15h-2z",
  // A star on a stand.
  secret:
    "M24 2l4.6 9.3 10.3 1.5-7.4 7.2 1.7 10.200L24 25.400l-9.2 4.8 1.7-10.2-7.4-7.2 10.3-1.500zM22 27h4v10h-4zM16 37h16v4H16z",
};

/** A trophy as it stands on the shelf. */
function Cup({
  trophy,
  metal,
  won,
}: {
  trophy: Trophy;
  metal: Metal;
  won: boolean;
}) {
  const id = useId();
  const [light, body, dark, ink] = METALS[metal];
  const Icon = ICONS[trophy.id];
  const engraved = won && trophy.track !== "saved" && trophy.track !== "secret";
  return (
    <svg viewBox="0 0 48 52" aria-hidden="true">
      <defs>
        <linearGradient id={`${id}m`} x1="0" y1="0" x2="1" y2="1">
          <stop offset="0" stopColor={light} />
          <stop offset=".45" stopColor={body} />
          <stop offset="1" stopColor={dark} />
        </linearGradient>
        <linearGradient id={`${id}b`} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0" stopColor="#5b3a24" />
          <stop offset="1" stopColor="#2a170c" />
        </linearGradient>
      </defs>
      {won ? (
        <>
          <path
            d={SHAPES[trophy.track]}
            fill={`url(#${id}m)`}
            fillRule="evenodd"
            stroke={dark}
            strokeWidth="1"
            strokeLinejoin="round"
          />
          {/* The light running down its left. */}
          <path
            d={
              trophy.track === "words" ? "M20 11l-2 24" : "M17 8c0 6 1 10 3 14"
            }
            stroke="#fff"
            strokeOpacity=".65"
            strokeWidth="2"
            strokeLinecap="round"
            fill="none"
          />
          <rect
            x="10"
            y="41"
            width="28"
            height="9"
            rx="2"
            fill={`url(#${id}b)`}
          />
          <rect
            x="18"
            y="43.5"
            width="12"
            height="4"
            rx="1"
            fill={`url(#${id}m)`}
          />
          {engraved && Icon && (
            <Icon
              x={17}
              y={trophy.track === "words" ? 17 : 9}
              width={14}
              height={14}
              color={ink}
              strokeWidth={2.6}
            />
          )}
        </>
      ) : (
        <g className="cu-cup-empty">
          <path d={SHAPES[trophy.track]} fillRule="evenodd" />
          <rect x="10" y="41" width="28" height="9" rx="2" />
          {trophy.track === "secret" && (
            <text x="24" y="22" textAnchor="middle">
              ?
            </text>
          )}
        </g>
      )}
    </svg>
  );
}

export function TrophyCasePanel({
  rewards,
  sound,
  onClose,
}: {
  rewards: Rewards;
  sound: (kind: SoundKind) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const won = (tr: Trophy) => tr.unlocked !== null;
  const secret = (tr: Trophy) => tr.track === "secret" && !won(tr);
  // Open where the newest one is.
  // A kind of trophy, or the first times still to try, as a list.
  const [track, setTrack] = useState<Trophy["track"] | "todo">(
    rewards.trophies.find((tr) => tr.new)?.track ?? "first",
  );
  const [picked, setPicked] = useState<string | null>(null);
  const kind: Trophy["track"] = track === "todo" ? "first" : track;
  const all = rewards.trophies.filter((tr) => tr.track === kind);
  const shelves: Trophy[][] = [];
  for (let i = 0; i < all.length; i += SHELF[kind])
    shelves.push(all.slice(i, i + SHELF[kind]));
  const name = (tr: Trophy) =>
    secret(tr)
      ? t("popsicle.rewards.secretName")
      : t(`popsicle.rewards.trophies.${tr.id}.name`);

  return (
    <Closeup
      of="cabinet"
      title={t("popsicle.freezer.things.cabinet")}
      head={
        <div className="cu-kinds" role="tablist">
          {[...TRACKS, "todo" as const].map((id) => (
            <button
              key={id}
              type="button"
              role="tab"
              aria-selected={id === track}
              onClick={() => {
                sound("default");
                setTrack(id);
                setPicked(null);
              }}
            >
              {t(`popsicle.freezer.trophies.tabs.${id}`)}
            </button>
          ))}
        </div>
      }
      onClose={onClose}
    >
      {track === "todo" ? (
        <div className="cu-cabinet cu-todo">
          <FirstsList rewards={rewards} look="freezer" />
        </div>
      ) : (
        <div
          className="cu-cabinet"
          style={{
            ["--cu-n" as string]: SHELF[kind],
            ["--cu-rows" as string]: shelves.length,
          }}
        >
          {shelves.map((cups, row) => (
            <div key={row} className="cu-shelf">
              {cups.map((tr, i) => (
                <button
                  key={tr.id}
                  type="button"
                  className="cu-cup"
                  aria-pressed={picked === tr.id}
                  data-won={won(tr)}
                  data-new={tr.new}
                  onClick={() => {
                    sound("default");
                    setPicked(picked === tr.id ? null : tr.id);
                  }}
                >
                  <Cup
                    trophy={tr}
                    metal={metalOf(tr, all.indexOf(tr), all.length)}
                    won={won(tr)}
                  />
                  <span
                    className="cu-tip"
                    data-down={row === 0 && shelves.length > 1}
                    data-side={
                      i < cups.length / 3
                        ? "left"
                        : i >= (cups.length * 2) / 3
                          ? "right"
                          : "mid"
                    }
                  >
                    <strong>{name(tr)}</strong>
                    {secret(tr)
                      ? t("popsicle.rewards.secretHint")
                      : t(`popsicle.rewards.trophies.${tr.id}.hint`)}
                  </span>
                </button>
              ))}
            </div>
          ))}
        </div>
      )}
    </Closeup>
  );
}
