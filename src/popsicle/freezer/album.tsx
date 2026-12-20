import { useEffect, useMemo, useState, type ComponentType } from "react";
import { useTranslation } from "react-i18next";
import {
  Cake,
  Flower,
  Flower2,
  Ghost,
  PartyPopper,
  Rainbow,
  Sun,
  TreePine,
  VenetianMask,
  Wind,
} from "lucide-react";
import type { WearId } from "@/popsicle/brand/popsicle3dWear";
import type { BrandId } from "@/popsicle/brand/themes";
import { Closeup, Pic, useShots } from "./closeup";
import { prefs } from "@/popsicle/prefs";

/*
 * The photos on the cork board (docs/PREMI.md): one for each surprise
 * (bar/extras.tsx, `useSurprise`) and each season seen on the bar.
 */

/** The butterfly that crosses the bar (extras.tsx), still. */
const Butterfly = () => (
  <svg viewBox="-1 -3 24 22" aria-hidden="true">
    <path d="M11 8C7-2 0 1 1.6 6.4 0 11 6 14 11 8z" fill="#7b6cff" />
    <path d="M11 8c4-10 11-7 9.4-1.6 1.6 4.6-4.4 7.6-9.4 1.6z" fill="#ff8fb8" />
    <path
      d="M11 3.6v9"
      stroke="#1d2740"
      strokeWidth="1.8"
      strokeLinecap="round"
    />
  </svg>
);

/** A photo in the album: what it is, its drawing and its color. */
export interface AlbumEntry {
  id: string;
  kind: "surprise" | "season";
  Icon: ComponentType<{ strokeWidth?: number | string }>;
  color: string;
}

export const ALBUM: AlbumEntry[] = [
  { id: "flower", kind: "surprise", Icon: Flower2, color: "#ff8fb8" },
  { id: "sneeze", kind: "surprise", Icon: Wind, color: "#9fd8ff" },
  { id: "butterfly", kind: "surprise", Icon: Butterfly, color: "#a48cff" },
  { id: "rainbow", kind: "surprise", Icon: Rainbow, color: "#ffd23f" },
  { id: "newyear", kind: "season", Icon: PartyPopper, color: "#ff5a5f" },
  { id: "carnival", kind: "season", Icon: VenetianMask, color: "#c03dd6" },
  { id: "spring", kind: "season", Icon: Flower, color: "#8fd17a" },
  { id: "summer", kind: "season", Icon: Sun, color: "#ffb31a" },
  { id: "halloween", kind: "season", Icon: Ghost, color: "#ff9f1c" },
  { id: "christmas", kind: "season", Icon: TreePine, color: "#2fb35a" },
  { id: "anniversary", kind: "season", Icon: Cake, color: "#ff6fa8" },
];

/** Written by the bar (extras.tsx, Bar.tsx). */
const SURPRISES_SEEN_KEY = "surprisesSeen";
const SEASONS_SEEN_KEY = "seasonsSeen";

/** The surprises and seasons seen so far, live. */
export function useAlbumSeen(): ReadonlySet<string> {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    const stops: (() => void)[] = [];
    let alive = true;
    const list = (v: unknown) => (Array.isArray(v) ? (v as string[]) : []);
    let surprises: string[] = [];
    let seasons: string[] = [];
    const publish = () => setSeen(new Set([...surprises, ...seasons]));
    prefs()
      .then(async (store) => {
        surprises = list(await store.get(SURPRISES_SEEN_KEY));
        seasons = list(await store.get(SEASONS_SEEN_KEY));
        if (!alive) return;
        publish();
        stops.push(
          await store.onKeyChange(SURPRISES_SEEN_KEY, (v) => {
            surprises = list(v);
            publish();
          }),
          await store.onKeyChange(SEASONS_SEEN_KEY, (v) => {
            seasons = list(v);
            publish();
          }),
        );
        if (!alive) stops.forEach((s) => s());
      })
      .catch(() => {});
    return () => {
      alive = false;
      stops.forEach((s) => s());
    };
  }, []);
  return seen;
}

/** What Popsicle wears in a season's photo. */
const DRESSED: Record<string, WearId[]> = {
  newyear: ["party"],
  carnival: ["mask"],
  spring: ["flowers"],
  summer: ["shades"],
  halloween: ["witch"],
  christmas: ["santa"],
  anniversary: ["cake"],
  flower: ["flowers"],
};

/**
 * The cork board, up close: a photo of Popsicle for each surprise that
 * happened on the bar and each season seen with it. Only those you have.
 * Touch one and Popsicle does it again in the room (the board closes, so you
 * see it).
 */
export function AlbumPanel({
  brand,
  seen,
  onReplay,
  onClose,
}: {
  brand: BrandId;
  seen: ReadonlySet<string>;
  /** A photo you have, touched: Popsicle does it again. */
  onReplay: (id: string) => void;
  onClose: () => void;
}) {
  const { t } = useTranslation();
  const mine = ALBUM.filter((e) => seen.has(e.id));
  const shots = useMemo(
    () =>
      ALBUM.filter((e) => seen.has(e.id)).map((e) => ({
        key: e.id,
        look: brand,
        wear: DRESSED[e.id] ?? [],
      })),
    [brand, seen],
  );
  const pics = useShots(shots);
  return (
    <Closeup
      of="album"
      title={t("popsicle.freezer.album.title")}
      onClose={onClose}
    >
      <div
        className="cu-cork"
        style={{
          ["--cu-n" as string]: mine.length <= 4 ? 4 : mine.length <= 8 ? 5 : 6,
        }}
      >
        {mine.length === 0 && <p>{t("popsicle.freezer.album.empty")}</p>}
        {mine.map((e) => (
          <button
            key={e.id}
            type="button"
            className="cu-photo"
            style={{ ["--cu-photo" as string]: e.color }}
            onClick={() => onReplay(e.id)}
          >
            <span className="cu-print">
              <Pic src={pics[e.id]} />
              <e.Icon strokeWidth={2.2} />
            </span>
            <span className="cu-written">
              {t(`popsicle.freezer.album.items.${e.id}.name`)}
            </span>
          </button>
        ))}
      </div>
    </Closeup>
  );
}
