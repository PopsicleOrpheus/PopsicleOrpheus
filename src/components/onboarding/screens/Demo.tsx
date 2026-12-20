import React, {
  useCallback,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
} from "react";
import { Trans, useTranslation } from "react-i18next";
import { commands } from "@/bindings";
import { useSettings } from "@/hooks/useSettings";
import { useShortcutCapture } from "@/hooks/useShortcutCapture";
import { type OSType, spaceDoesNotClick } from "@/lib/utils/keyboard";
import { prefersReducedMotion } from "@/lib/utils/motion";
import { cjkSubsetFont } from "@/lib/utils/cjkFont";
import { Button } from "../../ui/Button";
import { CapturedKeys, captureHintKey, Keycaps } from "../../shared/Keycaps";
import { DesktopBar } from "../DesktopBar";
import { DemoBar } from "@/popsicle/onboarding/DemoBar";
import { demoTake, type DemoKey } from "@/popsicle/onboarding/demoLines";
import { WindowBar } from "../WindowBar";
import { OnboardingShell, ScreenHeader, ScreenMain } from "../OnboardingShell";
import { useOnboardingStore } from "../onboardingStore";
import "./demo.css";

type Mode = "hold" | "tap";
type PillState = "hidden" | "rec" | "work";
/** The pointer on the drawn screen: off to the side, on the field, gone. */
type Pointer = "rest" | "key" | "field" | "gone";
/** The sentence's lit phrase: click, press and talk, the words appear. */
type Phrase = 0 | 1 | 2;
/** `lift` is a tap's first key-up, while Handy keeps listening. */
type Beat =
  | "reset"
  | "toKey"
  | "pick"
  | "point"
  | "click"
  | "press"
  | "lift"
  | "release"
  | "land";

/** Popsicle: each way first picks a key on the bar (hold → Translate,
 * tap → Bullet points), so the demo shows what the bar's keys do. */
const KEY_OF: Record<"hold" | "tap", DemoKey> = {
  hold: "translate",
  tap: "bullets",
};

/**
 * Each way's beats, in ms from its start. `ms` is its full length (then the
 * other way plays); `still` is the moment shown under reduced motion.
 */
const CHAPTERS: Record<
  Mode,
  { script: [number, Beat][]; ms: number; still: number }
> = {
  hold: {
    script: [
      [0, "reset"],
      [300, "toKey"], //    to Translate on the bar
      [1150, "pick"],
      [1600, "point"], //   the glide takes 850ms
      [2500, "click"],
      [3500, "press"], //   the keys held, Handy listens: 2s
      [5500, "release"],
      [6300, "land"], //    the words stay 2.5s
    ],
    ms: 8800,
    still: 4500,
  },
  tap: {
    script: [
      [0, "reset"],
      [300, "toKey"], //    to Bullet points on the bar
      [1150, "pick"],
      [1600, "point"],
      [2500, "click"],
      [3700, "press"],
      [3880, "lift"], //    a tap; Handy keeps listening: 2.8s
      [6700, "press"],
      [6880, "release"], // the second tap
      [7480, "land"], //    the words stay 2.5s
    ],
    ms: 10000,
    still: 5300,
  },
};

/** Under reduced motion: each way's still picture, in turn. */
const STILL_MS = 5000;

/* ---------------- the laptop ---------------- */

const DemoLaptop: React.FC<{
  os: OSType;
  shortcut: string;
  keyDown: boolean;
  mode: Mode;
  text: string;
  landed: boolean;
  landKey: number;
  lang: string;
  pill: PillState;
  still: boolean;
  /** The bar's key picked for this take, and what's being said. */
  lit: DemoKey | null;
  said: { text: string; lang: string } | null;
  dimmed: boolean;
  pointer: Pointer;
  /** Bumped on each click, to replay its ring. */
  clickKey: number;
  /** The field has the caret: it's been clicked, or you pressed the keys. */
  focused: boolean;
}> = ({
  os,
  shortcut,
  keyDown,
  mode,
  text,
  landed,
  landKey,
  lang,
  pill,
  still,
  lit,
  said,
  dimmed,
  pointer,
  clickKey,
  focused,
}) => {
  const { t } = useTranslation();
  // On Linux the pointer stays put and only clicks: WebKitGTK renders the
  // glide and fade unevenly. It sits at the field's end, clear of the text.
  const settled = os === "linux";
  const place: Pointer = settled ? "field" : pointer;
  // Measured: the field's position varies by app and OS.
  const screenRef = useRef<HTMLDivElement>(null);
  const fieldRef = useRef<HTMLDivElement>(null);
  const [at, setAt] = useState({ x: 0, y: 0 });
  useLayoutEffect(() => {
    const screen = screenRef.current;
    const sc = screen?.getBoundingClientRect();
    const f = fieldRef.current?.getBoundingClientRect();
    if (!screen || !sc || !f || place === "gone") return;
    if (place === "key") {
      // The key this take picks, on the bar at the bottom.
      const k = screen
        .querySelector(`.db-key[data-k="${KEY_OF[mode]}"]`)
        ?.getBoundingClientRect();
      if (k) {
        setAt({
          x: k.left - sc.left + k.width * 0.55,
          y: k.top - sc.top + k.height * 0.55,
        });
        return;
      }
    }
    setAt(
      place === "field"
        ? {
            x: settled
              ? f.right - sc.left - 22
              : f.left - sc.left + Math.min(58, f.width * 0.3),
            y: f.top - sc.top + f.height / 2,
          }
        : { x: screen.offsetWidth * 0.8, y: screen.offsetHeight * 0.86 },
    );
  }, [place, settled, mode, os]);
  return (
    <div
      role="img"
      aria-label={t("onboarding.demo.screenLabel")}
      className="demo-laptop"
    >
      <div className="demo-lid">
        <span className="demo-cam" />
        <div
          ref={screenRef}
          className={`demo-screen ${dimmed ? "is-dimmed" : ""}`}
        >
          <DesktopBar
            os={os}
            size="demo"
            state={
              pill === "rec"
                ? "recording"
                : pill === "work"
                  ? "transcribing"
                  : "idle"
            }
          />
          <div
            className="demo-app"
            data-mode={mode}
            data-focused={focused || undefined}
          >
            <WindowBar
              size="sm"
              title={t(
                mode === "hold"
                  ? "onboarding.demo.apps.messages"
                  : "onboarding.demo.apps.notes",
              )}
            />
            <div className="demo-app-body">
              {mode === "hold" ? (
                <p className="demo-them">{t("onboarding.demo.chat")}</p>
              ) : (
                <p className="demo-note-title">
                  {t("onboarding.demo.noteTitle")}
                </p>
              )}
              <div ref={fieldRef} className="demo-field">
                <span
                  key={landKey}
                  dir="auto"
                  lang={lang}
                  className={`whitespace-pre-line ${landed ? "demo-landed" : ""} ${cjkSubsetFont(text) ?? ""}`}
                >
                  {text}
                </span>
                <span className="demo-caret ms-[1px] inline-block h-[1.1em] w-[1.5px] bg-text align-[-0.18em]" />
              </div>
            </div>
          </div>
          <div className="demo-pill-wrap">
            <DemoBar state={pill} still={still} lit={lit} said={said} />
          </div>
          <div className="demo-keys">
            <Keycaps
              binding={shortcut}
              osType={os}
              size="screen"
              pressed={keyDown}
            />
          </div>
          <span
            className="demo-pointer"
            data-p={place}
            data-settled={settled || undefined}
            style={{ transform: `translate(${at.x}px, ${at.y}px)` }}
          >
            {clickKey > 0 && <i key={clickKey} className="demo-click" />}
            <svg width="14" height="20" viewBox="0 0 11 16" aria-hidden="true">
              <path
                d="M1 1v12.2l3-2.9 1.9 4.5 2-.9-1.9-4.4h4.1z"
                fill="#111"
                stroke="#fff"
                strokeWidth="1.1"
                strokeLinejoin="round"
              />
            </svg>
          </span>
        </div>
      </div>
      <div className="demo-base">
        <span className="demo-notch" />
      </div>
      <div className="demo-floor" />
    </div>
  );
};

/* ---------------- the sentence ---------------- */

/** One phrase of the sentence, lit while it's happening. */
const Lit: React.FC<{ on?: boolean; children?: React.ReactNode }> = ({
  on = false,
  children,
}) => <span className={`demo-phrase ${on ? "is-on" : ""}`}>{children}</span>;

/**
 * Each way's instructions, current phrase lit. All variants share one grid
 * cell so switching never shifts layout, even when a translation wraps.
 */
const DemoSentence: React.FC<{
  mode: Mode;
  phrase: Phrase;
  /** While changing the shortcut, one line in the sentence's place. */
  say: string | null;
}> = ({ mode, phrase, say }) => {
  const { t } = useTranslation();
  const cell = "col-start-1 row-start-1";
  return (
    <>
      {(["hold", "tap"] as const).map((m) => {
        const on = !say && m === mode;
        return (
          <span
            key={m}
            aria-hidden={!on}
            className={`${cell} ${on ? "demo-swap" : "invisible"}`}
          >
            <Trans
              i18nKey={`onboarding.demo.${m}`}
              components={[0, 1, 2].map((i) => (
                <Lit key={i} on={on && phrase === i} />
              ))}
            />
          </span>
        );
      })}
      {[t("onboarding.demo.pressKeys"), t("onboarding.demo.addKey")].map(
        (line) => (
          <span key={line} aria-hidden="true" className={`${cell} invisible`}>
            {line}
          </span>
        ),
      )}
      {say && (
        <span role="status" className={`${cell} font-[650] text-text`}>
          {say}
        </span>
      )}
    </>
  );
};

interface DemoProps {
  progress: { index: number; count: number };
  os: OSType;
  /** The model is ready, so Try it can start. */
  ready: boolean;
  /** Its download stopped: the button retries it. */
  downloadFailed: boolean;
  /** The download's status, beside the button it's holding back. */
  download: React.ReactNode;
  onRetry: () => void;
  onBack: () => void;
  onContinue: () => void;
  /** Popsicle: straight to All set, past the demo and Try it. */
  onSkip?: () => void;
}

/** Screen 4: an animated demo of hold and tap while the model downloads. */
export const Demo: React.FC<DemoProps> = ({
  progress,
  os,
  ready,
  downloadFailed,
  download,
  onRetry,
  onBack,
  onContinue,
  onSkip,
}) => {
  const { t } = useTranslation();
  const { getSetting } = useSettings();
  const { languages, script, preview } = useOnboardingStore();
  const binding = getSetting("bindings")?.transcribe;
  const shortcut = binding?.current_binding ?? "";
  const [still] = useState(prefersReducedMotion);

  const [chapter, setChapter] = useState<Mode>("hold");
  const [phrase, setPhrase] = useState<Phrase>(0);
  const [pointer, setPointer] = useState<Pointer>("rest");
  const [clickKey, setClickKey] = useState(0);
  const [focused, setFocused] = useState(false);
  const [keyDown, setKeyDown] = useState(false);
  const [pillState, setPillState] = useState<PillState>("hidden");
  const [lit, setLit] = useState<DemoKey | null>(null);
  const [said, setSaid] = useState<{ text: string; lang: string } | null>(null);
  const [text, setText] = useState({
    value: "",
    lang: "en",
    landed: false,
    key: 0,
  });

  // The engine's own bookkeeping, outside React's renders.
  const timers = useRef<ReturnType<typeof setTimeout>[]>([]);
  const nextMode = useRef<Mode>("hold");

  const clear = () => {
    timers.current.forEach(clearTimeout);
    timers.current = [];
  };
  const later = (fn: () => void, ms: number) =>
    timers.current.push(setTimeout(fn, ms));

  const apply = useCallback(
    (mode: Mode, beat: Beat, animate = true) => {
      if (beat === "reset") {
        setChapter(mode);
        setPhrase(0);
        setText((x) => ({ ...x, value: "", landed: false }));
        setPillState("hidden");
        setKeyDown(false);
        setPointer("rest");
        setFocused(false);
        setLit(null);
        setSaid(null);
      } else if (beat === "toKey") {
        setPointer("key");
      } else if (beat === "pick") {
        setPointer("key");
        setLit(KEY_OF[mode]);
        if (animate) setClickKey((k) => k + 1);
      } else if (beat === "point") {
        setPointer("field");
      } else if (beat === "click") {
        setPointer("field");
        setFocused(true);
        if (animate) setClickKey((k) => k + 1);
      } else if (beat === "press") {
        setKeyDown(true);
        // Hide while listening; the still frame keeps it to show the click.
        setPointer(animate ? "gone" : "field");
        setPillState((p) => (p === "hidden" ? "rec" : p));
        const take = demoTake(KEY_OF[mode], languages, script);
        setSaid({ text: take.said, lang: take.saidLang });
        setPhrase(1);
      } else if (beat === "lift") {
        setKeyDown(false);
      } else if (beat === "release") {
        setKeyDown(false);
        setPillState("work");
        setPhrase(2);
      } else {
        const take = demoTake(KEY_OF[mode], languages, script);
        setPillState("hidden");
        setSaid(null);
        setText((x) => ({
          value: take.text,
          lang: take.lang,
          landed: animate,
          key: x.key + 1,
        }));
      }
    },
    [languages, script],
  );

  const play = useCallback(
    (mode: Mode = nextMode.current) => {
      clear();
      nextMode.current = mode === "hold" ? "tap" : "hold";
      const { script: beats, ms, still: at } = CHAPTERS[mode];
      if (still) {
        for (const [time, beat] of beats)
          if (time <= at) apply(mode, beat, false);
        later(() => play(), STILL_MS);
        return;
      }
      for (const [time, beat] of beats) later(() => apply(mode, beat), time);
      later(() => play(), ms);
    },
    [apply, still],
  );

  useEffect(() => {
    nextMode.current = "hold";
    play();
    return clear;
    // The loop starts once; it reschedules itself.
  }, []);

  /* ---------- changing the shortcut ---------- */

  // Normally on since Permissions; this is for when that screen was skipped
  // (Windows and Linux, mostly), so Change has shortcuts to change.
  useEffect(() => {
    if (!preview) commands.initializeShortcuts().catch(console.error);
  }, [preview]);

  // The loop stops while new keys go in, and starts over after.
  const capture = useShortcutCapture("transcribe", os, {
    onDone: () => play("hold"),
    inert: preview,
    escapeCancels: true,
  });

  const startCapture = () => {
    clear();
    apply(chapter, "reset");
    capture.start().then((began) => began || play(chapter));
  };

  const say = capture.capturing ? t(captureHintKey(capture.partial)) : null;

  return (
    <OnboardingShell
      progress={progress}
      onBack={onBack}
      onSkip={onSkip}
      skipLabel={t("onboarding.demo.skip")}
      hint={download}
      primary={
        downloadFailed ? (
          <Button variant="primary" size="lg" onClick={onRetry}>
            {t("onboarding.download.retryDownload")}
          </Button>
        ) : (
          <Button
            variant="primary"
            size="lg"
            disabled={!ready}
            onClick={onContinue}
          >
            {t("onboarding.demo.tryIt")}
          </Button>
        )
      }
    >
      <ScreenMain
        header={
          <ScreenHeader
            title={t("onboarding.demo.title")}
            sub={<DemoSentence mode={chapter} phrase={phrase} say={say} />}
            // 8px, not 4: the bold lead-in would read as the title's next line.
            subClassName="mt-[8px]! grid items-center justify-items-center"
          />
        }
      >
        <DemoLaptop
          os={os}
          shortcut={shortcut}
          keyDown={keyDown}
          mode={chapter}
          text={text.value}
          landed={text.landed}
          landKey={text.key}
          lang={text.lang}
          pill={pillState}
          still={still}
          lit={lit}
          said={said}
          dimmed={capture.capturing}
          pointer={pointer}
          clickKey={clickKey}
          focused={focused}
        />
        {/* The shortcut and Change as one button; capture happens in place. */}
        <button
          type="button"
          // Named by what it shows: "Your shortcut is ⌥ Space, Change".
          onClick={(e) => {
            if (e.detail) e.currentTarget.blur();
            if (capture.capturing) capture.cancel();
            else startCapture();
          }}
          {...spaceDoesNotClick}
          // Shrink-wrapped, the two 1fr sides size to the wider of the two,
          // so the keys sit on the laptop's centre in any language.
          className="group/keycaps mt-[26px] inline-grid cursor-pointer grid-cols-[1fr_auto_1fr] items-center gap-[14px] text-small focus-visible:outline-none"
        >
          <span className="justify-self-end whitespace-nowrap text-ink-3">
            {t("onboarding.demo.yourShortcut")}
          </span>
          {/* The resting keys hold the cell's width while new ones go in,
              so nothing beside them moves. */}
          <span className="grid rounded-[9px] ring-offset-[6px] ring-offset-background group-focus-visible/keycaps:ring-2 group-focus-visible/keycaps:ring-logo-primary">
            <Keycaps
              binding={shortcut}
              osType={os}
              lift
              className={`col-start-1 row-start-1 justify-self-center ${capture.capturing ? "invisible" : ""}`}
            />
            {capture.capturing && (
              <CapturedKeys
                partial={capture.partial}
                osType={os}
                className="col-start-1 row-start-1"
                keysClassName="justify-self-center"
              />
            )}
          </span>
          <span className="justify-self-start whitespace-nowrap text-ink-2 underline decoration-line underline-offset-[3px] transition-colors group-hover/keycaps:text-text group-hover/keycaps:decoration-current">
            {t(
              capture.capturing
                ? "onboarding.demo.cancel"
                : "onboarding.demo.change",
            )}
          </span>
        </button>
      </ScreenMain>
    </OnboardingShell>
  );
};
