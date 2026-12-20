import { useState, type ReactNode } from "react";
import { useTranslation } from "react-i18next";
import { Lock } from "lucide-react";
import {
  SOUND_PACKS,
  packUnlocked,
  type SoundPack,
  type SoundPackId,
} from "@/popsicle/bar/soundPacks";
import { Closeup } from "./closeup";

/*
 * The turntable seen from above, and the records (Orpheus's sounds,
 * bar/soundPacks.ts) beside it in their covers. Touch one and it plays; one
 * that's yours stays on, and every key in Popsicle sounds like it. One
 * still to win plays too, then the record you had comes back.
 */

/** Each record's cover: its instrument, drawn in its own colors. */
function Cover({ id }: { id: SoundPackId }) {
  const art: Record<SoundPackId, ReactNode> = {
    marimba: (
      <>
        <rect width="80" height="80" fill="#e2803a" />
        {[0, 1, 2, 3, 4].map((i) => (
          <rect
            key={i}
            x={11 + i * 12.4}
            y={14 + i * 4}
            width="9"
            height={52 - i * 8}
            rx="4"
            fill={i % 2 ? "#ffe2b8" : "#6b2d12"}
          />
        ))}
      </>
    ),
    carillon: (
      <>
        <rect width="80" height="80" fill="#f3b3cb" />
        <circle cx="40" cy="40" r="27" fill="#fbe3ec" />
        {Array.from({ length: 18 }, (_, i) => {
          const a = (i / 18) * Math.PI * 2;
          const r = i % 3 ? 20 : 12;
          return (
            <circle
              key={i}
              cx={40 + Math.cos(a) * r}
              cy={40 + Math.sin(a) * r}
              r="2.2"
              fill="#b8436f"
            />
          );
        })}
        <circle cx="40" cy="40" r="4" fill="#d9a441" />
      </>
    ),
    eightbit: (
      <>
        <rect width="80" height="80" fill="#15201a" />
        {[
          [4, 2],
          [5, 2],
          [6, 2],
          [7, 2],
          [4, 3],
          [7, 3],
          [4, 4],
          [7, 4],
          [4, 5],
          [7, 5],
          [3, 6],
          [4, 6],
          [6, 6],
          [7, 6],
          [3, 7],
          [4, 7],
          [6, 7],
          [7, 7],
        ].map(([x, y]) => (
          <rect
            key={`${x}${y}`}
            x={x * 7.2}
            y={y * 7.2}
            width="7.2"
            height="7.2"
            fill="#7bd389"
          />
        ))}
      </>
    ),
    drops: (
      <>
        <rect width="80" height="80" fill="#1f5f96" />
        {[30, 21, 12].map((r, i) => (
          <ellipse
            key={r}
            cx="40"
            cy="58"
            rx={r}
            ry={r * 0.34}
            fill="none"
            stroke="#9fd8ff"
            strokeWidth="2"
            opacity={0.35 + i * 0.25}
          />
        ))}
        <path
          d="M40 12c8 12 12 17 12 24a12 12 0 0 1-24 0c0-7 4-12 12-24z"
          fill="#cdeeff"
        />
        <path
          d="M34 38a7 7 0 0 0 5 5"
          stroke="#fff"
          strokeWidth="2.4"
          strokeLinecap="round"
          fill="none"
        />
      </>
    ),
    xylophone: (
      <>
        <rect width="80" height="80" fill="#fff2c9" />
        {["#e2453c", "#f08c2e", "#f5c542", "#58b368", "#3d8fd6", "#8a5cd1"].map(
          (c, i) => (
            <rect
              key={c}
              x={10 + i * 3}
              y={10 + i * 10.2}
              width={60 - i * 6}
              height="7.6"
              rx="3.8"
              fill={c}
            />
          ),
        )}
      </>
    ),
    bells: (
      <>
        <rect width="80" height="80" fill="#b3261f" />
        {[
          [12, 14],
          [66, 20],
          [20, 62],
          [60, 66],
          [34, 10],
          [70, 48],
          [8, 40],
        ].map(([x, y]) => (
          <circle key={`${x}${y}`} cx={x} cy={y} r="2" fill="#fff" />
        ))}
        <path
          d="M40 18c11 0 14 9 14 20 0 6 3 8 5 11H21c2-3 5-5 5-11 0-11 3-20 14-20z"
          fill="#f2c14a"
        />
        <circle cx="40" cy="53" r="5" fill="#8f6110" />
      </>
    ),
    lyre: (
      <>
        <rect width="80" height="80" fill="#33205c" />
        <path
          d="M22 16c-8 18 0 34 18 34s26-16 18-34c6 22-4 26-18 26s-24-4-18-26z"
          fill="#e7c15a"
        />
        <path
          d="M26 24h28M40 50v12M30 62h20"
          stroke="#e7c15a"
          strokeWidth="4"
          strokeLinecap="round"
        />
        {[33, 38, 43, 48].map((x) => (
          <path key={x} d={`M${x} 25v20`} stroke="#fff3cf" strokeWidth="1" />
        ))}
      </>
    ),
  };
  return (
    <svg viewBox="0 0 80 80" aria-hidden="true">
      {art[id]}
    </svg>
  );
}

export function TurntablePanel({
  won,
  current,
  playing,
  onHear,
  onChoose,
  onClose,
}: {
  /** Trophies won (packs come with some). */
  won: ReadonlySet<string>;
  current: SoundPackId;
  /** A record is being heard now. */
  playing: boolean;
  onHear: (pack: SoundPackId) => void;
  onChoose: (pack: SoundPackId) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [picked, setPicked] = useState<SoundPackId>(current);
  const name = (id: SoundPackId) => t(`popsicle.rewards.sounds.packs.${id}`);
  const how = (pack: SoundPack) =>
    pack.unlock.december
      ? t("popsicle.rewards.sounds.december")
      : pack.unlock.trophy
        ? t(`popsicle.rewards.trophies.${pack.unlock.trophy}.hint`)
        : "";
  const pickedPack = SOUND_PACKS.find((p) => p.id === picked) ?? SOUND_PACKS[0];
  const pickedOpen = packUnlocked(pickedPack, won);
  // The one heard is on the platter while it plays, then the one in use.
  const onPlatter = playing ? pickedPack : undefined;
  const disc =
    onPlatter ?? SOUND_PACKS.find((p) => p.id === current) ?? SOUND_PACKS[0];

  const touch = (pack: SoundPack) => {
    setPicked(pack.id);
    onHear(pack.id);
    if (packUnlocked(pack, won) && pack.id !== current) onChoose(pack.id);
  };

  return (
    <Closeup
      of="sounds"
      title={t("popsicle.freezer.turntable.title")}
      onClose={onClose}
    >
      <div className="cu-records">
        <div className="cu-player">
          <div className="cu-deck" data-playing={playing}>
            <span
              key={disc.id}
              className="cu-disc"
              style={{ ["--cu-label" as string]: disc.color }}
            >
              <i />
            </span>
            <span className="cu-arm" />
            <span className="cu-knob" />
          </div>
          {/* Only what a record still to win takes. */}
          <p className="cu-about" aria-live="polite">
            {!pickedOpen && <span>{how(pickedPack)}</span>}
          </p>
        </div>
        <div className="cu-covers">
          {SOUND_PACKS.map((pack) => {
            const open = packUnlocked(pack, won);
            return (
              <button
                key={pack.id}
                type="button"
                className="cu-cover"
                aria-pressed={current === pack.id}
                data-locked={!open}
                data-out={disc.id === pack.id}
                onClick={() => touch(pack)}
              >
                <span
                  className="cu-sleeve"
                  style={{ ["--cu-label" as string]: pack.color }}
                >
                  <span className="cu-disc" aria-hidden="true">
                    <i />
                  </span>
                  <Cover id={pack.id} />
                  {!open && <Lock strokeWidth={2.6} aria-hidden="true" />}
                </span>
                <span className="cu-cover-name">{name(pack.id)}</span>
              </button>
            );
          })}
        </div>
      </div>
    </Closeup>
  );
}
