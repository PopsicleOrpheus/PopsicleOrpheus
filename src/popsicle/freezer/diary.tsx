import { useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { useTranslation } from "react-i18next";
import { ChevronLeft, ChevronRight } from "lucide-react";
import { Closeup } from "./closeup";

/*
 * The diary on the Freezer's nightstand (docs/PREMI.md): a week at a time,
 * Monday to Sunday (popsicle/rewards.rs, `popsicle_diary`): words each
 * day, time saved, the chattiest day, the mode used most, the trophies won,
 * and something not tried yet.
 */

/** Mirrors `DiaryWeek` in popsicle/rewards.rs. */
interface DiaryWeek {
  monday: string;
  days: { date: string; words: number; dictations: number }[];
  words: number;
  dictations: number;
  savedSeconds: number;
  topMode: string | null;
  bestDay: string | null;
  trophies: string[];
  suggestion: string | null;
  hasEarlier: boolean;
}

const dayOf = (date: string) => new Date(`${date}T12:00:00`);

/** "3 h 20 min", "45 min", "under a minute". */
export function useDuration() {
  const { t } = useTranslation();
  return (seconds: number) => {
    const minutes = Math.floor(seconds / 60);
    if (minutes < 1) return t("popsicle.rewards.time.lessThanMinute");
    const hours = Math.floor(minutes / 60);
    const rest = minutes % 60;
    if (hours === 0) return t("popsicle.rewards.time.minutes", { count: rest });
    if (rest === 0) return t("popsicle.rewards.time.hours", { count: hours });
    return t("popsicle.rewards.time.hoursMinutes", { hours, minutes: rest });
  };
}

export function DiaryPanel({
  startWeeksBack,
  onClose,
  onTurn,
  year,
  onYear,
}: {
  /** 1 when last week's diary is ready, else this week. */
  startWeeksBack: number;
  onClose: () => void;
  /** A page turned (for its sound). */
  onTurn: () => void;
  /** The year's review: can it be opened (from 20 December), is it new. */
  year: { ready: boolean; unread: boolean };
  onYear: () => void;
}) {
  const { t, i18n } = useTranslation();
  const duration = useDuration();
  const [weeksBack, setWeeksBack] = useState(startWeeksBack);
  const [week, setWeek] = useState<DiaryWeek | null>(null);

  useEffect(() => {
    let alive = true;
    invoke<DiaryWeek>("popsicle_diary", { weeksBack })
      .then((w) => alive && setWeek(w))
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [weeksBack]);

  const lang = i18n.language;
  const max = Math.max(1, ...(week?.days.map((d) => d.words) ?? [1]));
  const range = week
    ? `${dayOf(week.monday).toLocaleDateString(lang, {
        day: "numeric",
        month: "short",
      })} – ${dayOf(week.days[6].date).toLocaleDateString(lang, {
        day: "numeric",
        month: "short",
      })}`
    : "";
  const which =
    weeksBack === 0
      ? t("popsicle.freezer.diary.thisWeek")
      : weeksBack === 1
        ? t("popsicle.freezer.diary.lastWeek")
        : range;
  const turn = (by: number) => {
    onTurn();
    setWeeksBack((w) => Math.max(0, w + by));
  };

  const nav = (
    <span className="fz-diary-week">
      <button
        type="button"
        className="fz-arrow"
        disabled={!week?.hasEarlier}
        aria-label={t("popsicle.freezer.diary.earlier")}
        onClick={() => turn(1)}
      >
        <ChevronLeft strokeWidth={2.6} />
      </button>
      <span>{which}</span>
      <button
        type="button"
        className="fz-arrow"
        disabled={weeksBack === 0}
        aria-label={t("popsicle.freezer.diary.later")}
        onClick={() => turn(-1)}
      >
        <ChevronRight strokeWidth={2.6} />
      </button>
    </span>
  );

  // An open book: the week's chart on its left page, its numbers on the
  // right one.
  return (
    <Closeup
      of="diary"
      title={t("popsicle.freezer.diary.title")}
      head={nav}
      onClose={onClose}
    >
      {week && (
        <div className="cu-book">
          <div className="cu-page">
            <span className="fz-diary-chart" aria-hidden="true">
              {week.days.map((d) => (
                <span
                  key={d.date}
                  className="fz-diary-day"
                  data-best={d.date === week.bestDay}
                >
                  <span className="fz-diary-bar-wrap">
                    <span
                      className="fz-diary-bar"
                      style={{ height: `${(d.words / max) * 100}%` }}
                    />
                  </span>
                  <span className="fz-diary-letter">
                    {dayOf(d.date).toLocaleDateString(lang, {
                      weekday: "narrow",
                    })}
                  </span>
                </span>
              ))}
            </span>
            <span className="cu-range">{range}</span>
          </div>
          <div className="cu-page">
            {week.dictations === 0 ? (
              <p className="fz-diary-empty">
                {t("popsicle.freezer.diary.empty")}
              </p>
            ) : (
              <>
                <div className="fz-diary-stats">
                  <span>
                    <strong>{week.words.toLocaleString(lang)}</strong>
                    {t("popsicle.freezer.diary.words", { count: week.words })}
                  </span>
                  <span>
                    <strong>{duration(week.savedSeconds)}</strong>
                    {t("popsicle.freezer.diary.saved")}
                  </span>
                  <span>
                    <strong>{week.dictations}</strong>
                    {t("popsicle.freezer.diary.dictations", {
                      count: week.dictations,
                    })}
                  </span>
                </div>
                <ul className="fz-diary-lines">
                  {week.bestDay && (
                    <li>
                      {t("popsicle.freezer.diary.bestDay", {
                        day: dayOf(week.bestDay).toLocaleDateString(lang, {
                          weekday: "long",
                        }),
                        count:
                          week.days.find((d) => d.date === week.bestDay)
                            ?.words ?? 0,
                      })}
                    </li>
                  )}
                </ul>
              </>
            )}
            {year.ready && (
              <button
                type="button"
                className="cu-do"
                data-new={year.unread}
                onClick={onYear}
              >
                {t("popsicle.freezer.year.open")}
              </button>
            )}
          </div>
        </div>
      )}
    </Closeup>
  );
}
