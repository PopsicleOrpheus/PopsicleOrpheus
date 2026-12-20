import { useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Lock } from "lucide-react";
import { BRANDS, isUnlocked, type BrandId } from "@/popsicle/brand/themes";
import { useBuddyWear } from "@/popsicle/brand/useBuddyWear";
import type { SoundKind } from "@/popsicle/bar/sound";
import { Closeup, Pic, Popsicle3DView, useShots } from "./closeup";

/*
 * The paintings (the app's looks), one at a time: the painting you're
 * looking at big on the wall, Popsicle turning in it, the ones before and
 * after it half in the dark at its sides. A row of dabs of paint under it,
 * one per look, to go straight to one. "Hang it" changes the look of the
 * whole app, Popsicle included.
 */

export function GalleryPanel({
  current,
  days,
  sound,
  onHang,
  onClose,
}: {
  current: BrandId;
  days: number;
  sound: (kind: SoundKind) => void;
  onHang: (id: BrandId) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const [wear] = useBuddyWear();
  const [at, setAt] = useState(
    Math.max(
      0,
      BRANDS.findIndex((b) => b.id === current),
    ),
  );
  const shots = useMemo(
    () => BRANDS.map((b) => ({ key: b.id, look: b.id, wear: [] })),
    [],
  );
  const pics = useShots(shots);
  const n = BRANDS.length;
  const look = BRANDS[at];
  const before = BRANDS[(at + n - 1) % n];
  const after = BRANDS[(at + 1) % n];
  const open = isUnlocked(look, days);
  const name = (id: BrandId) => t(`popsicle.appearance.looks.${id}`);
  const go = (to: number) => {
    sound("default");
    setAt((to + n) % n);
  };

  return (
    <Closeup
      of="gallery"
      title={t("popsicle.freezer.gallery.title")}
      onClose={onClose}
    >
      <div className="cu-gallery">
        <div className="cu-wall">
          {[before, look, after].map((b, i) =>
            i === 1 ? (
              <span key="now" className="cu-frame" data-now="true">
                <Popsicle3DView look={look.id} wear={wear} className="cu-art" />
              </span>
            ) : (
              <button
                key={i}
                type="button"
                className="cu-frame"
                data-side={i === 0 ? "left" : "right"}
                aria-label={name(b.id)}
                onClick={() => go(at + (i === 0 ? -1 : 1))}
              >
                <span className="cu-art">
                  <Pic src={pics[b.id]} />
                </span>
              </button>
            ),
          )}
          <button
            type="button"
            className="cu-arrow"
            data-side="left"
            aria-label={name(before.id)}
            onClick={() => go(at - 1)}
          >
            <ChevronLeft strokeWidth={2.6} />
          </button>
          <button
            type="button"
            className="cu-arrow"
            data-side="right"
            aria-label={name(after.id)}
            onClick={() => go(at + 1)}
          >
            <ChevronRight strokeWidth={2.6} />
          </button>
        </div>
        <div className="cu-caption">
          <strong aria-live="polite">{name(look.id)}</strong>
          {open ? (
            <button
              type="button"
              className="cu-do"
              disabled={look.id === current}
              onClick={() => onHang(look.id)}
            >
              {look.id === current
                ? t("popsicle.freezer.gallery.inUse")
                : t("popsicle.freezer.gallery.hang")}
            </button>
          ) : (
            <span>
              {t("popsicle.freezer.daysLeft", {
                count: Math.max(1, (look.unlockDays ?? 0) - days),
              })}
            </span>
          )}
        </div>
        <div className="cu-dabs">
          {BRANDS.map((b, i) => (
            <button
              key={b.id}
              type="button"
              className="cu-dab"
              aria-label={name(b.id)}
              aria-pressed={i === at}
              data-hung={b.id === current}
              onClick={() => go(i)}
              style={{
                background: `linear-gradient(140deg, ${b.body.join(", ")})`,
              }}
            >
              {!isUnlocked(b, days) && (
                <Lock strokeWidth={3} aria-hidden="true" />
              )}
            </button>
          ))}
        </div>
      </div>
    </Closeup>
  );
}
