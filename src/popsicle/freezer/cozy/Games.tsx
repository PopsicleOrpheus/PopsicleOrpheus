import { useEffect, useRef, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowLeft,
  Coffee,
  Leaf,
  Moon,
  Music,
  Popsicle,
  Snowflake,
  type LucideIcon,
} from "lucide-react";
import { MascotArt } from "@/popsicle/brand/BrandArt";

/**
 * Two little games, played with the mouse only (the Freezer doesn't take
 * the keyboard for them): a memory of icons, and catching popsicles that
 * peek out of holes. The best results stay on this Mac.
 */
type Game = "memory" | "catch";
type Sound = (kind: "default" | "toggle" | "shrink" | "grow") => void;

function best(key: string): number | null {
  try {
    const v = localStorage.getItem(key);
    return v === null ? null : Number(v);
  } catch {
    return null;
  }
}

function keep(key: string, value: number) {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    // Without storage the best result isn't kept: the game still works.
  }
}

export function Games({ sound }: { sound: Sound }) {
  const { t } = useTranslation();
  const [game, setGame] = useState<Game | null>(null);
  return (
    <section
      className="cz-card cz-games"
      aria-label={t("popsicle.cozy.gamesPanel.title")}
    >
      <header>
        {game && (
          <button
            type="button"
            className="fz-close"
            aria-label={t("popsicle.cozy.gamesPanel.back")}
            onClick={() => {
              sound("shrink");
              setGame(null);
            }}
          >
            <ArrowLeft strokeWidth={2.4} />
          </button>
        )}
        <h2>
          {game
            ? t(`popsicle.cozy.gamesPanel.${game}`)
            : t("popsicle.cozy.gamesPanel.title")}
        </h2>
      </header>
      {game === null && (
        <div className="cz-gamelist">
          {(["memory", "catch"] as const).map((g) => (
            <button
              key={g}
              type="button"
              onClick={() => {
                sound("grow");
                setGame(g);
              }}
            >
              <strong>{t(`popsicle.cozy.gamesPanel.${g}`)}</strong>
              <span>{t(`popsicle.cozy.gamesPanel.${g}Hint`)}</span>
            </button>
          ))}
        </div>
      )}
      {game === "memory" && <Memory sound={sound} />}
      {game === "catch" && <Catch sound={sound} />}
    </section>
  );
}

const FACES: LucideIcon[] = [Popsicle, Snowflake, Moon, Coffee, Music, Leaf];
const MEMORY_BEST = "popsicle.memoryBest";

function deal(): number[] {
  const cards = [...FACES.keys(), ...FACES.keys()];
  for (let i = cards.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [cards[i], cards[j]] = [cards[j], cards[i]];
  }
  return cards;
}

function Memory({ sound }: { sound: Sound }) {
  const { t } = useTranslation();
  const [cards, setCards] = useState(deal);
  const [shown, setShown] = useState<number[]>([]);
  const [found, setFound] = useState<Set<number>>(new Set());
  const [moves, setMoves] = useState(0);
  const [record, setRecord] = useState(() => best(MEMORY_BEST));
  const done = found.size === FACES.length;

  const flip = (i: number) => {
    if (shown.length === 2 || shown.includes(i) || found.has(cards[i])) return;
    sound("toggle");
    const next = [...shown, i];
    setShown(next);
    if (next.length < 2) return;
    const count = moves + 1;
    setMoves(count);
    const [a, b] = next;
    if (cards[a] === cards[b]) {
      const all = new Set(found).add(cards[a]);
      setFound(all);
      setShown([]);
      if (all.size === FACES.length) {
        sound("grow");
        if (record === null || count < record) {
          keep(MEMORY_BEST, count);
          setRecord(count);
        }
      }
    } else {
      window.setTimeout(() => setShown([]), 800);
    }
  };

  const again = () => {
    sound("default");
    setCards(deal());
    setShown([]);
    setFound(new Set());
    setMoves(0);
  };

  return (
    <div className="cz-memory">
      <div className="cz-cards">
        {cards.map((face, i) => {
          const Face = FACES[face];
          const open = shown.includes(i) || found.has(face);
          return (
            <button
              key={i}
              type="button"
              className="cz-cardbtn"
              data-open={open}
              data-found={found.has(face)}
              aria-label={open ? undefined : "?"}
              onClick={() => flip(i)}
            >
              {open && <Face strokeWidth={2.2} />}
            </button>
          );
        })}
      </div>
      <p className="cz-gamebar">
        <span>
          {done
            ? t("popsicle.cozy.gamesPanel.won", { count: moves })
            : t("popsicle.cozy.gamesPanel.moves", { count: moves })}
        </span>
        {record !== null && (
          <span>{t("popsicle.cozy.gamesPanel.best", { count: record })}</span>
        )}
        {done && (
          <button type="button" onClick={again}>
            {t("popsicle.cozy.gamesPanel.again")}
          </button>
        )}
      </p>
    </div>
  );
}

const CATCH_BEST = "popsicle.catchBest";
const HOLES = 6;
const ROUND_S = 30;

function Catch({ sound }: { sound: Sound }) {
  const { t } = useTranslation();
  const [playing, setPlaying] = useState(false);
  const [left, setLeft] = useState(ROUND_S);
  const [score, setScore] = useState(0);
  const [up, setUp] = useState<number | null>(null);
  const [record, setRecord] = useState(() => best(CATCH_BEST));
  const [over, setOver] = useState(false);
  const scoreRef = useRef(0);
  scoreRef.current = score;

  // The clock.
  useEffect(() => {
    if (!playing) return;
    const id = window.setInterval(() => {
      setLeft((s) => {
        if (s > 1) return s - 1;
        setPlaying(false);
        setOver(true);
        setUp(null);
        sound("grow");
        const final = scoreRef.current;
        if (record === null || final > record) {
          keep(CATCH_BEST, final);
          setRecord(final);
        }
        return 0;
      });
    }, 1000);
    return () => window.clearInterval(id);
  }, [playing, record, sound]);

  // A popsicle peeks out of a hole, a little faster as you score.
  useEffect(() => {
    if (!playing) return;
    const stay = Math.max(520, 1000 - score * 20);
    const id = window.setTimeout(
      () => {
        setUp((now) => {
          let next = Math.floor(Math.random() * HOLES);
          if (next === now) next = (next + 1) % HOLES;
          return next;
        });
      },
      up === null ? 300 : stay,
    );
    return () => window.clearTimeout(id);
  }, [playing, up, score]);

  const start = () => {
    sound("default");
    setScore(0);
    setLeft(ROUND_S);
    setOver(false);
    setUp(null);
    setPlaying(true);
  };

  const hit = (i: number) => {
    if (!playing || up !== i) return;
    sound("toggle");
    setScore((s) => s + 1);
    setUp(null);
  };

  return (
    <div className="cz-catch">
      <div className="cz-holes">
        {Array.from({ length: HOLES }, (_, i) => (
          <button
            key={i}
            type="button"
            className="cz-hole"
            data-up={up === i}
            aria-label={up === i ? "!" : undefined}
            onClick={() => hit(i)}
          >
            <span className="cz-peek">
              <MascotArt />
            </span>
          </button>
        ))}
      </div>
      <p className="cz-gamebar">
        <span>{t("popsicle.cozy.gamesPanel.score", { count: score })}</span>
        {playing && (
          <span>{t("popsicle.cozy.gamesPanel.time", { count: left })}</span>
        )}
        {over && (
          <span>{t("popsicle.cozy.gamesPanel.over", { count: score })}</span>
        )}
        {record !== null && !playing && (
          <span>{t("popsicle.cozy.gamesPanel.best", { count: record })}</span>
        )}
        {!playing && (
          <button type="button" onClick={start}>
            {t(
              over
                ? "popsicle.cozy.gamesPanel.again"
                : "popsicle.cozy.gamesPanel.start",
            )}
          </button>
        )}
      </p>
    </div>
  );
}
