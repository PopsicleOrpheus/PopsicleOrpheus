import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type CSSProperties,
} from "react";
import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import { useTranslation } from "react-i18next";
import { CircleHelp, X } from "lucide-react";
import type { RecordingStateEvent } from "@/bindings";
import type { BrandId } from "@/popsicle/brand/themes";
import { useBrand, useBrandSync } from "@/popsicle/brand/useBrand";
import { useMascotExtras } from "@/popsicle/bar/extras";
import {
  applyAppearance,
  DEFAULT_APPEARANCE,
  useSystemDark,
  watchAppearance,
  type BarAppearance,
} from "@/popsicle/bar/appearance";
import { playPress, previewPack, type SoundKind } from "@/popsicle/bar/sound";
import {
  chooseSoundPack,
  currentPack,
  type SoundPackId,
} from "@/popsicle/bar/soundPacks";
import { DiaryPanel, useDuration } from "./diary";
import { YearPanel } from "./year";
import { AlbumPanel, useAlbumSeen } from "./album";
import { TurntablePanel } from "./turntable";
import { WardrobePanel } from "./Wardrobe3D";
import { GalleryPanel } from "./gallery";
import { TrophyCasePanel } from "./trophyCase";
import { ROOM_KEY, useFreezerSize } from "./useFreezerSize";
import { isNight, seasonOf } from "./season";
import { useRewards } from "./trophies";
import { Chat } from "./cozy/Chat";
import { Games } from "./cozy/Games";
import { House } from "./house/House";
// The chat's and the games' looks (they were the old cozy room's).
import "./cozy/cozy.css";
import { useBuddyWear } from "@/popsicle/brand/useBuddyWear";
import { cozyAudio } from "./cozy/lofi";
import { FreezerFilm, sweep, type FilmPlace } from "./film";
import { prefs } from "@/popsicle/prefs";

/*
 * The Freezer (docs/PREMI.md, popsicle/freezer.rs): the mascot's home. It
 * takes the bar in: the room grows out of the Freezer key on the bar, and
 * the bar sits in the base under the floor, its keys still working. The
 * rooms are the house's (house/House.tsx); the rewards are things in its
 * rewards room, and touched, Popsicle hops over and their panel opens.
 */

type Panel =
  | "wardrobe"
  | "gallery"
  | "trophies"
  | "turntable"
  | "diary"
  | "album"
  | "year"
  | null;
/** How long a photo from the album plays again in the room. */
const REPLAY_MS = 5200;
/** How long a record plays when you touch it (soundPacks' little tune). */
const PREVIEW_MS = 1200;
type Stage = "closed" | "opening" | "open" | "closing";

/** Open or closed (Rust says), and where the room grows from. */
interface FreezerStage {
  originX: number | null;
  originY: number | null;
  base: number;
}

function useOpen(): [boolean, FreezerStage] {
  const [open, setOpen] = useState(false);
  const [stage, setStage] = useState<FreezerStage>({
    originX: null,
    originY: null,
    base: 0,
  });
  useEffect(() => {
    // A page that loads as it opens heard neither: it asks (stage first).
    invoke<FreezerStage | null>("popsicle_freezer_stage")
      .then((s) => {
        if (s) setStage(s);
      })
      .finally(() => {
        invoke<boolean>("popsicle_freezer_open").then(setOpen, () => {});
      });
    const stops = [
      listen<boolean>("popsicle-freezer-open", ({ payload }) =>
        setOpen(payload),
      ),
      listen<FreezerStage>("popsicle-freezer-stage", ({ payload }) =>
        setStage(payload),
      ),
    ];
    return () => {
      stops.forEach((p) => p.then((s) => s()));
    };
  }, []);
  return [open, stage];
}

/** The bar's look: the room takes its style, the keys its sounds. */
function useBarAppearance(): BarAppearance {
  const [appearance, setAppearance] =
    useState<BarAppearance>(DEFAULT_APPEARANCE);
  const systemDark = useSystemDark();
  useEffect(() => {
    const stop = watchAppearance(setAppearance);
    return () => {
      stop.then((s) => s());
    };
  }, []);
  useEffect(() => {
    applyAppearance(appearance, systemDark);
  }, [appearance, systemDark]);
  return appearance;
}

/** What lights up under the pointer. */
const LIT = "button, [role='button'], .hs-music, .fz-drag";

/**
 * The page gets no mouse moves while another app is in front: Rust sends
 * where the pointer is. The thing under it lights up with its name, and
 * Rust shows the hand over anything you can touch.
 */
function usePointer() {
  useEffect(() => {
    let lit: Element[] = [];
    let hand = false;
    // What's under the pointer and what it's in (a key, the music it's part
    // of): lit as :hover would, which the page doesn't get while the Freezer
    // hasn't the keyboard.
    const light = (el: Element | null) => {
      const now: Element[] = [];
      for (let e = el?.closest(LIT) ?? null; e; ) {
        now.push(e);
        e = e.parentElement?.closest(LIT) ?? null;
      }
      for (const e of lit) if (!now.includes(e)) e.removeAttribute("data-ptr");
      for (const e of now)
        if (!lit.includes(e)) e.setAttribute("data-ptr", "true");
      lit = now;
    };
    const stop = listen<{ x: number; y: number } | null>(
      "popsicle-freezer-pointer",
      ({ payload }) => {
        const el = payload
          ? document.elementFromPoint(payload.x, payload.y)
          : null;
        light(el);
        // A thing in the house says so with the cursor (House.tsx, hover).
        const touchable =
          !!el?.closest(".fz-drag, button:not(:disabled), [role='button']") ||
          el?.closest<HTMLElement>(".hs-stage")?.style.cursor === "pointer";
        if (touchable !== hand) {
          hand = touchable;
          invoke("popsicle_freezer_hand", { hand }).catch(() => {});
        }
      },
    );
    return () => {
      light(null);
      stop.then((s) => s());
    };
  }, []);
}

/** Still this long, the house's keys and the top step aside. */
const IDLE_MS = 2400;

/**
 * The pointer is still, or away from the Freezer: its keys step aside
 * (Paolo, 22 Nov: too many keys over the rooms). From the page's own moves
 * and from Rust's (the page gets none while another app is in front);
 * shown a while when the Freezer opens, so you see they're there.
 */
function useIdle(open: boolean): boolean {
  const [idle, setIdle] = useState(true);
  useEffect(() => {
    if (!open) return;
    let timer = 0;
    let last: { x: number; y: number } | null = null;
    const wake = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), IDLE_MS);
    };
    const away = () => {
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), 500);
    };
    wake();
    const onMove = () => wake();
    window.addEventListener("pointermove", onMove);
    const stop = listen<{ x: number; y: number } | null>(
      "popsicle-freezer-pointer",
      ({ payload }) => {
        if (!payload) {
          last = null;
          away();
          return;
        }
        if (
          !last ||
          Math.abs(payload.x - last.x) + Math.abs(payload.y - last.y) > 2
        )
          wake();
        last = payload;
      },
    );
    return () => {
      window.clearTimeout(timer);
      window.removeEventListener("pointermove", onMove);
      stop.then((s) => s());
    };
  }, [open]);
  return idle;
}

/** `true` in popsicle.json once the Freezer has been opened. */
const FIRST_VISIT_KEY = "freezerFirstVisit";

export default function Freezer() {
  const { t } = useTranslation();
  const [open, { originX, originY, base }] = useOpen();
  const appearance = useBarAppearance();
  // The chosen look, live here too: the mascot wears it.
  useBrandSync();
  const [brand, chooseBrand] = useBrand();
  const rewards = useRewards();
  const [extras] = useMascotExtras();
  usePointer();
  const idle = useIdle(open);
  const [stage, setStage] = useState<Stage>("closed");
  const [panel, setPanel] = useState<Panel>(null);
  // The chat with Popsicle, and the games.
  const [chatOpen, setChatOpen] = useState(false);
  const [gamesOpen, setGamesOpen] = useState(false);
  // The Room menu, and the guide (every thing says what it is).
  const [picker, setPicker] = useState(false);
  const [guide, setGuide] = useState(false);
  // What Popsicle wears (the same on the bar and on the screen).
  const [wear] = useBuddyWear();
  const timers = useRef<number[]>([]);
  const now = new Date();
  const season = seasonOf(now);
  const night = isNight(now);

  // playPress follows the sounds switch by itself (bar/sound.ts).
  const sound = useCallback((kind: SoundKind) => playPress(kind), []);
  const later = (fn: () => void, ms: number) => {
    timers.current.push(window.setTimeout(fn, ms));
  };
  useEffect(
    () => () => {
      timers.current.forEach((id) => window.clearTimeout(id));
    },
    [],
  );

  // Open: the bar has gone into its key, a little 3D freezer is born there
  // and comes on until the room behind its door is this room (film.ts),
  // Popsicle turning round in its armchair to wave; then the bar comes out
  // of the key into the base (Rust tells it: popsicle_freezer_film).
  // Closed: the same backwards, and Rust hides the window when it's done.
  const roomRef = useRef<HTMLDivElement>(null);
  const backRef = useRef<HTMLCanvasElement>(null);
  const frontRef = useRef<HTMLCanvasElement>(null);
  const filmRef = useRef<FreezerFilm | null>(null);
  const [filming, setFilming] = useState(false);
  const [greet, setGreet] = useState(0);
  // The first visit (TODO.md «Il primo minuto», fase 3): every thing in the
  // room says what it is, and Popsicle says where the trophies are.
  const [intro, setIntro] = useState<{ text: string; n: number } | null>(null);
  const wonRef = useRef(0);
  useEffect(() => {
    if (stage !== "open") return;
    let gone = false;
    prefs()
      .then(async (store) => {
        if (gone || (await store.get<boolean>(FIRST_VISIT_KEY))) return;
        await store.set(FIRST_VISIT_KEY, true);
        // Opened by the guide on the bar: it welcomes you itself, so Orpheus
        // doesn't say it again (two «Welcome to my home!» at once).
        const toured = await invoke<boolean>("popsicle_guide_running").catch(
          () => false,
        );
        later(() => {
          if (gone) return;
          setGuide(true);
          if (toured) return;
          const count = wonRef.current;
          setIntro({
            text: count
              ? t("popsicle.freezer.firstVisit", { count })
              : t("popsicle.freezer.firstVisitNone"),
            n: Date.now(),
          });
        }, 1800);
      })
      .catch(() => {});
    return () => {
      gone = true;
    };
    // Once the room is open; `later` and `t` don't change what it does.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [stage]);
  const soundOn = useRef(appearance.sound);
  soundOn.current = appearance.sound;
  const placeRef = useRef<() => FilmPlace | null>(() => null);
  placeRef.current = () => {
    const room = roomRef.current;
    if (!room) return null;
    return {
      keyX: originX ?? window.innerWidth / 2,
      keyY: originY ?? window.innerHeight - 10 - base / 2,
      keyH: base > 0 ? base - 16 : 28,
      room: {
        x: room.offsetLeft,
        y: room.offsetTop,
        w: room.offsetWidth,
        h: room.offsetHeight - base,
      },
    };
  };
  const stickersRef = useRef(0);
  const shown = useRef(false);
  useEffect(() => {
    const film = () => {
      if (filmRef.current) return filmRef.current;
      if (!backRef.current || !frontRef.current) return null;
      try {
        filmRef.current = new FreezerFilm(backRef.current, frontRef.current);
      } catch (e) {
        // No WebGL: no film, the room just shows.
        console.warn("Freezer film unavailable", e);
      }
      return filmRef.current;
    };
    const still = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    const tell = (phase: "inside" | "closed") =>
      invoke("popsicle_freezer_film", { phase }).catch(() => {});
    const inside = () => {
      if (roomRef.current) roomRef.current.style.transform = "";
      setFilming(false);
      setStage("open");
      tell("inside");
    };
    if (open) {
      shown.current = true;
      setStage("opening");
      setChatOpen(false);
      setGamesOpen(false);
      setPicker(false);
      setGuide(false);
      setPanel(null);
      // Not seen until the film lays it behind the little freezer's door.
      if (!still && roomRef.current) {
        roomRef.current.style.transform = "scale(0)";
        setFilming(true);
      }
      // A frame later: the window has its size and the room its layout.
      const raf = window.requestAnimationFrame(() => {
        const place = placeRef.current();
        const f = still ? null : film();
        const room = roomRef.current;
        if (!f || !place || !room) {
          inside();
          return;
        }
        if (soundOn.current) sweep(true);
        setFilming(true);
        f.play(place, room, stickersRef.current, (cue) => {
          if (cue === "greet") setGreet((g) => g + 1);
          if (cue === "inside") inside();
        });
      });
      return () => window.cancelAnimationFrame(raf);
    }
    if (!shown.current) return;
    shown.current = false;
    setStage("closing");
    const f = still ? null : filmRef.current;
    const place = placeRef.current();
    const room = roomRef.current;
    if (!f || !place || !room) {
      setStage("closed");
      tell("closed");
      return;
    }
    if (soundOn.current) sweep(false);
    setFilming(true);
    f.close(place, room, (cue) => {
      if (cue !== "closed") return;
      setFilming(false);
      setStage("closed");
      tell("closed");
    });
  }, [open]);
  useEffect(
    () => () => {
      filmRef.current?.dispose();
      filmRef.current = null;
    },
    [],
  );

  // While you dictate the cozy music goes quiet, so the mic doesn't hear
  // it; written to in the chat, the dictation lands there.
  useEffect(() => {
    const stop = listen<RecordingStateEvent>(
      "recording-state-event",
      ({ payload }) => {
        const recording =
          payload.phase === "started" || payload.phase === "locked";
        // The Freezer stays open: you dictate from the bar in its base, and
        // the text lands where it would anyway (Paolo, 23 Nov); unless you
        // were writing in the chat, the Freezer lets go of the keyboard.
        cozyAudio.duck(recording);
        const chatting =
          document.hasFocus() && !!document.activeElement?.closest(".cz-say");
        if (payload.phase === "started" && !chatting)
          invoke("popsicle_freezer_release_keyboard").catch(() => {});
      },
    );
    return () => {
      stop.then((s) => s());
    };
  }, []);

  // Its size changed in Settings: Rust sizes the window again.
  const [roomSize] = useFreezerSize(ROOM_KEY);
  useEffect(() => {
    invoke("popsicle_freezer_resize").catch(() => {});
  }, [roomSize]);

  const close = () => {
    invoke("popsicle_freezer_set_open", { open: false }).catch(() => {});
  };

  const closePanel = () => {
    sound("shrink");
    setPanel(null);
  };

  const openPanel = (next: Exclude<Panel, null>) => {
    if (panel === next) {
      closePanel();
      return;
    }
    sound("default");
    setPanel(next);
    // Looked at: no trophy stays new.
    if (next === "trophies") invoke("popsicle_rewards_seen").catch(() => {});
  };

  /** Something is open over the rooms: the ✕ closes it first. */
  const over = !!panel || guide || picker || chatOpen || gamesOpen;
  const stepBack = () => {
    if (panel) return closePanel();
    sound("shrink");
    setGuide(false);
    setPicker(false);
    setChatOpen(false);
    setGamesOpen(false);
  };

  // ---- the turntable, the diary, the jar ----

  const [pack, setPack] = useState<SoundPackId>(currentPack());
  const [playing, setPlaying] = useState(false);
  const [diaryStart, setDiaryStart] = useState(0);
  const duration = useDuration();

  const hearRecord = (id: SoundPackId) => {
    // Heard even with the bar's sounds off: it was asked for.
    previewPack(id);
    setPlaying(true);
    later(() => setPlaying(false), PREVIEW_MS);
  };

  const putOnRecord = (id: SoundPackId) => {
    void chooseSoundPack(id).then(() => {
      setPack(id);
      playPress("toggle");
    });
  };

  const openDiary = () => {
    if (panel !== "diary") {
      // Last week's is ready: open on it.
      setDiaryStart(rewards?.diaryUnread ? 1 : 0);
      invoke("popsicle_diary_seen").catch(() => {});
    }
    openPanel("diary");
  };

  /** A thing in the house's rewards room, reached by Popsicle: its panel
   * opens; the porthole and the jar are said instead. */
  const openThing = (id: string): string | void => {
    switch (id) {
      case "wardrobe":
        return openPanel("wardrobe");
      case "gallery":
        return openPanel("gallery");
      case "cabinet":
        return openPanel("trophies");
      case "sounds":
        return openPanel("turntable");
      case "diary":
        return openDiary();
      case "album":
        return openPanel("album");
      case "porthole":
        return t(`popsicle.freezer.outside.${night ? "night" : season}`);
      case "jar":
        return t("popsicle.freezer.jar", {
          time: duration(rewards?.savedSeconds ?? 0),
        });
    }
  };

  const wonTrophies = new Set(
    rewards?.trophies.filter((tr) => tr.unlocked).map((tr) => tr.id) ?? [],
  );
  wonRef.current = wonTrophies.size;
  // A sticker on the little freezer for each trophy won (up to seven).
  stickersRef.current = Math.min(7, wonTrophies.size);

  const hangLook = (id: BrandId) => {
    if (id === brand.id) return;
    sound("toggle");
    chooseBrand(id);
  };

  // ---- the guide and the album ----

  const albumSeen = useAlbumSeen();
  const [replay, setReplay] = useState<string | null>(null);
  const replayAgain = (id: string) => {
    sound("toggle");
    setReplay(null);
    // A frame later, so the same photo twice starts over.
    window.requestAnimationFrame(() => setReplay(id));
    later(() => setReplay((r) => (r === id ? null : r)), REPLAY_MS);
  };
  // Days of use: the same live count as Settings → Colors (bar/extras.tsx),
  // so a look is never open in one and locked in the other.
  const days = extras.days;

  // The room grows from the key (risen over the bar).
  const keyX = originX === null ? null : originX - 10;
  const keyY = originY === null ? null : originY - 10;
  const style = {
    "--fz-base": `${base}px`,
    "--fz-origin-x": keyX === null ? "50%" : `${Math.round(keyX)}px`,
    "--fz-origin-y": keyY === null ? "100%" : `${Math.round(keyY)}px`,
  } as CSSProperties;

  return (
    <div
      className="fz-root"
      data-stage={stage}
      data-room={appearance.style}
      data-panel={panel ?? undefined}
      data-base={base > 0}
      data-film={filming}
      data-idle={(idle || filming) && !over}
      style={style}
      // A click anywhere but the chat leaves the keyboard to the app you
      // were writing in, so a dictation lands there (freezer.rs).
      onPointerDownCapture={(event) => {
        if (!(event.target as Element).closest?.(".cz-say"))
          invoke("popsicle_freezer_release_keyboard").catch(() => {});
      }}
    >
      {/* The little freezer coming on (film.ts): behind the room, and its
          door in front of it. */}
      <canvas ref={backRef} className="fz-film" aria-hidden="true" />
      <div className="fz-room" ref={roomRef}>
        <div className="fz-art">
          {/* The house: games room, cozy room, rewards room, side by
            side; Popsicle in 3D hops between them (house/House.tsx). */}
          <House
            active={open && stage !== "closed"}
            look={brand.id}
            wear={wear}
            days={days}
            won={wonTrophies}
            sound={sound}
            onOpen={openThing}
            onGames={() => {
              sound("grow");
              setPicker(false);
              setChatOpen(false);
              setGamesOpen(true);
            }}
            onChat={() => {
              setPicker(false);
              setGamesOpen(false);
              setChatOpen(true);
            }}
            onRoom={() => {
              setGamesOpen(false);
              setChatOpen(false);
              setPicker(false);
              setGuide(false);
            }}
            picker={picker}
            onPicker={(on) => {
              sound(on ? "grow" : "shrink");
              setPicker(on);
            }}
            guide={guide && !panel}
            onGuide={(on) => {
              sound(on ? "grow" : "shrink");
              setPicker(false);
              setGuide(on);
            }}
            replay={replay}
            idle={idle || filming}
            still={panel !== null}
            greet={greet}
            intro={intro}
          />
          {chatOpen && <Chat sound={sound} />}
          {gamesOpen && <Games sound={sound} />}

          {/* The door, swinging open over the room. */}
          <div className="fz-door-panel" aria-hidden="true">
            <span className="fz-door-handle" />
            <span className="fz-door-frost" />
          </div>

          {/* The room's top is its title bar: pressed and dragged, bar and
              Freezer move together (popsicle/carry.rs). Nothing lights up;
              only the hand shows. */}
          <div
            className="fz-drag"
            aria-hidden="true"
            onPointerDown={(event) => {
              if (event.button !== 0) return;
              event.preventDefault();
              invoke("popsicle_carry").catch(() => {});
            }}
          >
            {/* Three dots, see-through, inside the top edge: you move it
                from here (Paolo, 23 Nov). */}
            <span className="fz-dots">
              <i />
              <i />
              <i />
            </span>
          </div>
          <header className="fz-header">
            {/* The guide, beside the ✕, while nothing is open. The ✕ goes one
                step back: out of what's open, then out of the Freezer (Paolo,
                24 Nov: it's what one clicks to leave anything). */}
            {!over && (
              <button
                type="button"
                className="fz-close fz-guide"
                aria-label={t("popsicle.house.keys.guide")}
                title={t("popsicle.house.keys.guide")}
                onClick={() => {
                  sound("grow");
                  setGuide(true);
                }}
              >
                <CircleHelp strokeWidth={2.4} />
              </button>
            )}
            <button
              type="button"
              className="fz-close"
              aria-label={t(
                over ? "popsicle.freezer.closePanel" : "popsicle.freezer.close",
              )}
              title={t(
                over ? "popsicle.freezer.closePanel" : "popsicle.freezer.close",
              )}
              onClick={over ? stepBack : close}
            >
              <X strokeWidth={2.4} />
            </button>
          </header>
          {panel === "wardrobe" && (
            <WardrobePanel
              brand={brand.id}
              days={days}
              won={wonTrophies}
              sound={sound}
              onClose={closePanel}
            />
          )}

          {panel === "gallery" && (
            <GalleryPanel
              current={brand.id}
              days={days}
              sound={sound}
              onHang={hangLook}
              onClose={closePanel}
            />
          )}

          {panel === "trophies" && rewards && (
            <TrophyCasePanel
              rewards={rewards}
              sound={sound}
              onClose={closePanel}
            />
          )}

          {panel === "turntable" && (
            <TurntablePanel
              won={wonTrophies}
              current={pack}
              playing={playing}
              onHear={hearRecord}
              onChoose={putOnRecord}
              onClose={closePanel}
            />
          )}

          {panel === "year" && (
            <YearPanel onClose={closePanel} onTurn={() => sound("default")} />
          )}

          {panel === "album" && (
            <AlbumPanel
              brand={brand.id}
              seen={albumSeen}
              onReplay={(id) => {
                // The board closes, so you see Popsicle do it.
                closePanel();
                replayAgain(id);
              }}
              onClose={closePanel}
            />
          )}

          {panel === "diary" && (
            <DiaryPanel
              startWeeksBack={diaryStart}
              year={{
                ready: !!rewards?.yearReady,
                unread: !!rewards?.yearUnread,
              }}
              onYear={() => {
                sound("noteOpen");
                setPanel("year");
              }}
              onClose={closePanel}
              onTurn={() => sound("default")}
            />
          )}
        </div>
        {/* The base, under the floor: the bar sits here (drawn over it,
          from its own window), its keys still working. */}
        <div className="fz-base" aria-hidden="true" />
      </div>
      <canvas
        ref={frontRef}
        className="fz-film fz-film-front"
        aria-hidden="true"
      />
    </div>
  );
}
