import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight, Sparkles } from "lucide-react";
import { MascotArt } from "@/popsicle/brand/BrandArt";
import { Closeup } from "./closeup";
import { useDuration } from "./diary";
import { ICONS } from "./trophies";

/*
 * "Your year with Popsicle" (docs/PREMI.md): from 20 December, a book of
 * pages in the diary, one thing per page (popsicle/rewards.rs,
 * `popsicle_year`).
 */

/** Mirrors `YearReview` in popsicle/rewards.rs. */
interface YearReview {
  year: number;
  words: number;
  dictations: number;
  savedSeconds: number;
  daysUsed: number;
  months: number[];
  bestMonth: number | null;
  topMode: string | null;
  trophies: string[];
  rarest: string | null;
  firstDay: string | null;
}

/** About as long as The Little Prince, in words. */
const LITTLE_PRINCE = 15_000;
/** Words on a book's page, roughly. */
const PAGE_WORDS = 300;

export function YearPanel({
  onClose,
  onTurn,
}: {
  onClose: () => void;
  onTurn: () => void;
}) {
  const { t, i18n } = useTranslation();
  const duration = useDuration();
  const [review, setReview] = useState<YearReview | null>(null);
  const [page, setPage] = useState(0);

  useEffect(() => {
    invoke<YearReview | null>("popsicle_year")
      .then(setReview)
      .catch(() => {});
    invoke("popsicle_year_seen").catch(() => {});
  }, []);

  if (!review) return null;
  const lang = i18n.language;
  const monthName = (m: number) =>
    new Date(review.year, m - 1, 15).toLocaleDateString(lang, {
      month: "long",
    });
  const max = Math.max(1, ...review.months);
  const savedDays = review.savedSeconds / (24 * 3600);
  const RarestIcon = review.rarest ? ICONS[review.rarest] : null;

  const pages = [
    // The cover.
    <div className="fz-year-page fz-year-cover" key="cover">
      <MascotArt className="fz-year-mascot" />
      <h3>{t("popsicle.freezer.year.cover", { year: review.year })}</h3>
      <p>{t("popsicle.freezer.year.coverSub")}</p>
    </div>,
    <div className="fz-year-page" key="words">
      <strong className="fz-year-big">
        {review.words.toLocaleString(lang)}
      </strong>
      <p>{t("popsicle.freezer.year.words", { count: review.words })}</p>
      <p className="fz-year-aside">
        {review.words >= LITTLE_PRINCE
          ? t("popsicle.freezer.year.littlePrince", {
              count: Math.round(review.words / LITTLE_PRINCE),
            })
          : t("popsicle.freezer.year.bookPages", {
              count: Math.max(1, Math.round(review.words / PAGE_WORDS)),
            })}
      </p>
    </div>,
    <div className="fz-year-page" key="time">
      <strong className="fz-year-big">{duration(review.savedSeconds)}</strong>
      <p>{t("popsicle.freezer.year.saved")}</p>
      <p className="fz-year-aside">
        {savedDays >= 1
          ? t("popsicle.freezer.year.holidays", {
              count: Math.round(savedDays),
            })
          : t("popsicle.freezer.year.coffees", {
              count: Math.max(1, Math.round(review.savedSeconds / 900)),
            })}
      </p>
    </div>,
    <div className="fz-year-page" key="months">
      <div className="fz-year-months" aria-hidden="true">
        {review.months.map((w, i) => (
          <span
            key={i}
            className="fz-diary-day"
            data-best={review.bestMonth === i + 1}
          >
            <span className="fz-diary-bar-wrap">
              <span
                className="fz-diary-bar"
                style={{ height: `${(w / max) * 100}%` }}
              />
            </span>
            <span className="fz-diary-letter">
              {monthName(i + 1).slice(0, 1)}
            </span>
          </span>
        ))}
      </div>
      {review.bestMonth && (
        <p>
          {t("popsicle.freezer.year.bestMonth", {
            month: monthName(review.bestMonth),
          })}
        </p>
      )}
    </div>,
    <div className="fz-year-page" key="habits">
      <strong className="fz-year-big">{review.daysUsed}</strong>
      <p>
        {t("popsicle.freezer.year.days", {
          count: review.daysUsed,
          dictations: review.dictations,
        })}
      </p>
      {review.topMode && (
        <p className="fz-year-aside">
          {t("popsicle.freezer.year.topMode", {
            mode: t(`popsicle.buttons.items.${review.topMode}.name`),
          })}
        </p>
      )}
    </div>,
    <div className="fz-year-page" key="trophies">
      <span className="fz-year-medal" aria-hidden="true">
        {RarestIcon ? <RarestIcon /> : <Sparkles />}
      </span>
      <p>
        {t("popsicle.freezer.year.trophies", {
          count: review.trophies.length,
        })}
      </p>
      {review.rarest && (
        <p className="fz-year-aside">
          {t("popsicle.freezer.year.rarest", {
            name: t(`popsicle.rewards.trophies.${review.rarest}.name`),
          })}
        </p>
      )}
    </div>,
    <div className="fz-year-page" key="first">
      <p>{t("popsicle.freezer.year.firstDayLead")}</p>
      <strong className="fz-year-big fz-year-date">
        {review.firstDay
          ? new Date(`${review.firstDay}T12:00:00`).toLocaleDateString(lang, {
              day: "numeric",
              month: "long",
            })
          : "—"}
      </strong>
      <p className="fz-year-aside">{t("popsicle.freezer.year.firstDay")}</p>
    </div>,
    <div className="fz-year-page fz-year-cover" key="end">
      <MascotArt className="fz-year-mascot fz-year-cheer" />
      <h3>{t("popsicle.freezer.year.thanks")}</h3>
      <p>{t("popsicle.freezer.year.next", { year: review.year + 1 })}</p>
    </div>,
  ];

  const turn = (by: number) => {
    onTurn();
    setPage((p) => Math.max(0, Math.min(pages.length - 1, p + by)));
  };

  return (
    <Closeup
      of="year"
      title={t("popsicle.freezer.year.title", { year: review.year })}
      onClose={onClose}
    >
      <div className="cu-year">
        <div className="fz-year-book" key={page}>
          {pages[page]}
        </div>
        <footer>
          <button
            type="button"
            className="fz-arrow"
            disabled={page === 0}
            aria-label={t("popsicle.freezer.year.back")}
            onClick={() => turn(-1)}
          >
            <ChevronLeft strokeWidth={2.6} />
          </button>
          <span className="fz-year-dots" aria-hidden="true">
            {pages.map((_, i) => (
              <i key={i} data-on={i === page} />
            ))}
          </span>
          <button
            type="button"
            className="fz-arrow"
            disabled={page === pages.length - 1}
            aria-label={t("popsicle.freezer.year.forward")}
            onClick={() => turn(1)}
          >
            <ChevronRight strokeWidth={2.6} />
          </button>
        </footer>
      </div>
    </Closeup>
  );
}
