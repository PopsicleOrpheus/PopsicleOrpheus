import { useState } from "react";
import { useTranslation } from "react-i18next";
import { Check } from "lucide-react";
import type { Rewards, Trophy } from "@/popsicle/freezer/trophies";
import "./firsts.css";

/*
 * The first times (rewards.rs, the "first" trophies) as a list of things to
 * try, ticked off as they're done: in Settings → Popsicle and in the
 * Freezer's trophy cabinet ("To try"). The ones still to do come first,
 * each with how; the done ones after, folded.
 */

export function firstsOf(rewards: Rewards): {
  todo: Trophy[];
  done: Trophy[];
} {
  const firsts = rewards.trophies.filter((tr) => tr.track === "first");
  return {
    todo: firsts.filter((tr) => tr.unlocked === null),
    done: firsts.filter((tr) => tr.unlocked !== null),
  };
}

/** The list; `look` picks the Settings card or the Freezer's paper. */
export function FirstsList({
  rewards,
  look,
}: {
  rewards: Rewards;
  look: "settings" | "freezer";
}) {
  const { t } = useTranslation();
  const { todo, done } = firstsOf(rewards);
  const [showDone, setShowDone] = useState(todo.length === 0);
  const name = (tr: Trophy) => t(`popsicle.rewards.trophies.${tr.id}.name`);
  const hint = (tr: Trophy) => t(`popsicle.rewards.trophies.${tr.id}.hint`);
  const count = t("popsicle.firsts.count", {
    done: done.length,
    all: todo.length + done.length,
  });
  return (
    <div className="pf-firsts" data-look={look}>
      <div className="pf-head">
        <strong>
          {/* In Settings the group says the title already. */}
          {look === "settings"
            ? t("popsicle.firsts.sub")
            : t("popsicle.firsts.title")}
        </strong>
        <span>{count}</span>
      </div>
      <div
        className="pf-meter"
        style={{
          ["--pf-part" as string]: `${(done.length / Math.max(1, todo.length + done.length)) * 100}%`,
        }}
      />
      {todo.length === 0 && (
        <p className="pf-all">{t("popsicle.firsts.all")}</p>
      )}
      <ul>
        {todo.map((tr) => (
          <li key={tr.id}>
            <span className="pf-box" aria-hidden="true" />
            <span>
              <b>{name(tr)}</b>
              <small>{hint(tr)}</small>
            </span>
          </li>
        ))}
        {showDone &&
          done.map((tr) => (
            <li key={tr.id} data-done="true">
              <span className="pf-box" aria-hidden="true">
                <Check />
              </span>
              <span>
                <b>{name(tr)}</b>
              </span>
            </li>
          ))}
      </ul>
      {done.length > 0 && todo.length > 0 && (
        <button
          type="button"
          className="pf-more"
          onClick={() => setShowDone(!showDone)}
        >
          {showDone
            ? t("popsicle.firsts.hideDone")
            : t("popsicle.firsts.showDone", { count: done.length })}
        </button>
      )}
    </div>
  );
}
