import { useEffect, useMemo, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import { Trophy } from "lucide-react";
import {
  SLOT_OF,
  WARDROBE,
  type WearId,
} from "@/popsicle/brand/popsicle3dWear";
import { useBuddyWear } from "@/popsicle/brand/useBuddyWear";
import { putOn } from "@/popsicle/brand/wear";
import type { BrandId } from "@/popsicle/brand/themes";
import { HATS } from "@/popsicle/bar/extras";
import type { SoundKind } from "@/popsicle/bar/sound";
import { Closeup, Pic, Popsicle3DView, useThings } from "./closeup";

/*
 * The wardrobe, open: Popsicle beside it, and everything it can wear on the
 * shelves, each thing as it is. Touched, Popsicle puts it on (and takes off
 * what was in its place) and its place on the shelf stays empty; touched
 * again it goes back. Nothing to confirm: it's worn on the bar and on the
 * screen right away. What's still to win is a dark shape with a tag saying
 * what it takes; touched, Popsicle tries it on for a moment.
 */

/** Shelf by shelf: everyday hats, dressing-up ones, heroes and glasses,
 * ears and neck. */
const SHELVES: WearId[] = [
  "cap",
  "beret",
  "nightcap",
  "party",
  "crown",
  "quill",
  "antenna",
  "bat",
  "hero",
  "bolt",
  "shades",
  "goggles",
  "headphones",
  "operator",
  "pencil",
  "scarf",
];
/** Any new thing goes after them. */
const THINGS = [...SHELVES, ...WARDROBE.filter((w) => !SHELVES.includes(w))];
/** How long a locked thing is tried on. */
const TRY_MS = 2600;

/** What each thing takes: a hat's own rule, or days. */
function unlockOf(id: WearId): { days?: number; trophy?: string } {
  const hat = HATS.find((h) => h.id === id);
  if (hat) return { days: hat.days, trophy: hat.trophy };
  return { days: 10 };
}

export function WardrobePanel({
  brand,
  days,
  won,
  sound,
  onClose,
}: {
  brand: BrandId;
  days: number;
  won: ReadonlySet<string>;
  sound: (kind: SoundKind) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [worn, setWorn] = useBuddyWear();
  const [trying, setTrying] = useState<WearId | null>(null);
  const [last, setLast] = useState<WearId | null>(null);
  const timer = useRef(0);
  useEffect(() => () => window.clearTimeout(timer.current), []);
  const pics = useThings(THINGS);
  const shown = useMemo(
    () => (trying ? putOn(worn, trying) : worn),
    [trying, worn],
  );
  const unlocked = (id: WearId) => {
    const rule = unlockOf(id);
    if (rule.trophy) return won.has(rule.trophy);
    return days >= (rule.days ?? 0);
  };
  const name = (id: WearId) =>
    id === "scarf"
      ? t("popsicle.freezer.wardrobe.scarf")
      : t(`popsicle.settings.extras.hat.${id}`);

  const touch = (id: WearId) => {
    window.clearTimeout(timer.current);
    setLast(id);
    if (!unlocked(id)) {
      sound("default");
      setTrying(id);
      timer.current = window.setTimeout(() => setTrying(null), TRY_MS);
      return;
    }
    setTrying(null);
    const on = worn.includes(id);
    sound(on ? "shrink" : "toggle");
    setWorn(on ? worn.filter((w) => w !== id) : putOn(worn, id));
  };

  const rule = last && !unlocked(last) ? unlockOf(last) : null;
  return (
    <Closeup
      of="wardrobe"
      title={t("popsicle.freezer.wardrobe.title")}
      onClose={onClose}
    >
      <div className="cu-wardrobe">
        <div className="cu-stand">
          <Popsicle3DView look={brand} wear={shown} className="cu-stand-pop" />
          {/* What was touched last, and what it takes if it's to win. */}
          <p className="cu-about" aria-live="polite">
            {last && <strong>{name(last)}</strong>}
            {rule && (
              <span>
                {rule.trophy
                  ? t(`popsicle.rewards.trophies.${rule.trophy}.hint`)
                  : t("popsicle.freezer.daysLeft", {
                      count: Math.max(1, (rule.days ?? 0) - days),
                    })}
              </span>
            )}
          </p>
        </div>
        <div className="cu-shelves">
          {THINGS.map((id) => {
            const locked = !unlocked(id);
            const needs = unlockOf(id);
            return (
              <button
                key={id}
                type="button"
                className="cu-thing"
                aria-label={name(id)}
                aria-pressed={worn.includes(id)}
                data-on={shown.includes(id)}
                data-locked={locked}
                data-place={SLOT_OF[id]}
                onClick={() => touch(id)}
              >
                <Pic src={pics[id]} />
                {locked && (
                  <span className="cu-tag">
                    {needs.trophy ? (
                      <Trophy strokeWidth={2.4} aria-hidden="true" />
                    ) : (
                      t("popsicle.freezer.wardrobe.lockedDays", {
                        count: needs.days ?? 0,
                      })
                    )}
                  </span>
                )}
                <span className="cu-name" aria-hidden="true">
                  {name(id)}
                </span>
              </button>
            );
          })}
        </div>
      </div>
    </Closeup>
  );
}
