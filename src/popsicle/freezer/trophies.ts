import { useCallback, useEffect, useState } from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import {
  AlignLeft,
  BookOpen,
  BookPlus,
  CalendarCheck,
  ClipboardPaste,
  Coffee,
  Cpu,
  Ear,
  Feather,
  Globe,
  Hand,
  Hourglass,
  Languages,
  LayoutGrid,
  Library,
  List,
  Lock,
  MessageCircle,
  MessagesSquare,
  Moon,
  Network,
  NotebookPen,
  Palmtree,
  Pause,
  PenLine,
  Phone,
  RefreshCw,
  ScrollText,
  Snowflake,
  Sparkles,
  Sunrise,
  Timer,
  Wand2,
  Waves,
  type LucideIcon,
} from "lucide-react";

/*
 * The trophies (popsicle/rewards.rs), for Settings → Rewards and the
 * Freezer: their shape as Rust sends them, their drawings, and a live view.
 */

/** Mirrors `RewardsView` in popsicle/rewards.rs. */
export interface Trophy {
  id: string;
  track: "first" | "words" | "saved" | "secret";
  at: number;
  unlocked: string | null;
  new: boolean;
}
export interface Rewards {
  /** Last week's diary is ready and not opened yet. */
  diaryUnread: boolean;
  /** The year's review can be opened (from 20 December)… */
  yearReady: boolean;
  /** …and hasn't been yet. */
  yearUnread: boolean;
  daysOfUse: number;
  words: number;
  dictations: number;
  savedSeconds: number;
  firstLaunch: string | null;
  celebrate: boolean;
  trophies: Trophy[];
}

/** Each trophy's drawing on its medal (our own drawings come with the Freezer). */
export const ICONS: Record<string, LucideIcon> = {
  first_words: MessageCircle,
  bullets: List,
  map: Network,
  clean: Sparkles,
  summary: AlignLeft,
  translate: Languages,
  command: Wand2,
  stop: Hand,
  wake: Ear,
  notepad: NotebookPen,
  call: Phone,
  paste_again: ClipboardPaste,
  pause: Pause,
  redo: RefreshCw,
  word_added: BookPlus,
  keys: LayoutGrid,
  bilingual: Globe,
  long: Waves,
  local_model: Cpu,
  words_100: PenLine,
  words_1k: Feather,
  words_5k: ScrollText,
  words_15k: BookOpen,
  words_50k: BookOpen,
  words_100k: Library,
  words_250k: Library,
  saved_15m: Coffee,
  saved_1h: Timer,
  saved_5h: Hourglass,
  saved_1d: Palmtree,
  night_owl: Moon,
  early_bird: Sunrise,
  brrr: Snowflake,
  chatterbox: MessagesSquare,
  faithful: CalendarCheck,
};

export const TRACKS: Trophy["track"][] = ["first", "words", "saved", "secret"];

export function useRewards(): Rewards | null {
  const [rewards, setRewards] = useState<Rewards | null>(null);
  const refresh = useCallback(() => {
    invoke<Rewards>("popsicle_rewards")
      .then(setRewards)
      .catch(() => {});
  }, []);
  useEffect(() => {
    refresh();
    const stop = listen("popsicle-rewards-changed", refresh);
    return () => {
      stop.then((s) => s());
    };
  }, [refresh]);
  return rewards;
}
