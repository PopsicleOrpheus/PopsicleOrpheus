import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import i18n from "@/i18n";
import { brandOf } from "@/popsicle/brand/themes";
import { cleanWear, WEAR_KEY } from "@/popsicle/brand/wear";
import { fridgeFilm } from "./fridge";
import { askWhatsNeeded, type Needs, type SheetHost } from "./sheet";
import "./intro.css";
import { prefs } from "@/popsicle/prefs";

/*
 * The opening (popsicle/intro.rs): the fridge film over the screen, the
 * speech model warming up meanwhile; at its end the puddle slides to where
 * the bar's mic is and shrinks into it, the stick flies in, and the real
 * bar is there, as it is (its own opening would only repeat it). A click on the
 * fridge skips it, as Esc does (intro.rs: clicks elsewhere go through to
 * what's under it); with Reduce Motion it's skipped as soon as the model is
 * ready.
 *
 * When something has to be asked (the welcome, a permission missing:
 * intro.rs), the film is in two acts: Popsicle stays beside the fridge while
 * a sheet asks it (sheet.ts), then says it becomes the bar and melts. Then
 * there's nothing to skip: a click doesn't end it, and with Reduce Motion the
 * sheet asks without the film.
 */

type Target = { micX: number; micY: number; height: number };
/** Where the film's puddle and stick are as it hands them on (fridge.ts):
 * page points, the puddle's color. */
type HandOff = {
  x: number;
  y: number;
  w: number;
  h: number;
  color: string;
  stick: { x: number; y: number; h: number };
};

/** Into the app's log: how the opening goes. */
const log = (message: string) => {
  invoke("popsicle_intro_log", { message }).catch(() => {});
};
window.addEventListener("error", (e) => log(`error: ${e.message}`));
window.addEventListener("unhandledrejection", (e) =>
  log(`rejected: ${String(e.reason)}`),
);
log(`page loaded, ${window.innerWidth}×${window.innerHeight}`);

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const dim = $("dim");
const blob = $("blob");
const stick = $("stick");
const waking = $("waking");
const sheet = $("sheet");
const say = $("say");

/** Asking something (two acts): set once, at the start. */
let asking = false;
/** Where the film's fridge and Popsicle are (page points). */
let filmHot: { x: number; y: number; width: number; height: number } | null =
  null;

/** The window takes clicks there only (intro.rs): the film, and the sheet. */
function tellHot() {
  const boxes = [filmHot];
  if (sheet.dataset.on === "true") {
    const r = sheet.getBoundingClientRect();
    boxes.push({ x: r.left, y: r.top, width: r.width, height: r.height });
  }
  const shown = boxes.filter((b) => b && b.width > 0) as NonNullable<
    typeof filmHot
  >[];
  if (!shown.length) return;
  const x = Math.min(...shown.map((b) => b.x));
  const y = Math.min(...shown.map((b) => b.y));
  const right = Math.max(...shown.map((b) => b.x + b.width));
  const bottom = Math.max(...shown.map((b) => b.y + b.height));
  invoke("popsicle_intro_hot", {
    x,
    y,
    width: right - x,
    height: bottom - y,
  }).catch(() => {});
}

/** Popsicle's head, about (the film's box: the fridge, Popsicle on its right). */
const popHead = () =>
  filmHot
    ? { x: filmHot.x + filmHot.width - 40, y: filmHot.y + filmHot.height - 92 }
    : { x: window.innerWidth / 2, y: window.innerHeight / 2 };

const host: SheetHost = {
  place(el) {
    const w = el.offsetWidth;
    const h = el.offsetHeight;
    const tail = el.querySelector<HTMLElement>(".tail");
    if (!filmHot) {
      el.style.left = `${Math.round((window.innerWidth - w) / 2)}px`;
      el.style.top = `${Math.round((window.innerHeight - h) / 2)}px`;
      if (tail) tail.style.display = "none";
      return;
    }
    const head = popHead();
    const left = Math.min(
      window.innerWidth - w - 24,
      filmHot.x + filmHot.width + 34,
    );
    const top = Math.max(
      40,
      Math.min(window.innerHeight - h - 100, head.y - 170),
    );
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
    if (tail) {
      tail.style.display = "";
      tail.style.top = `${Math.max(24, Math.min(h - 40, head.y - top + 6))}px`;
    }
  },
  pose(pose) {
    fridgeFilm.hold(pose);
  },
  changed: tellHot,
};

/* The window is never in front: no hover of its own. Rust says where the
   pointer is (intro.rs), the key under it lights up, and Rust shows the
   hand while it's on one. */
let hovered: HTMLElement | null = null;
void listen<{ x: number; y: number } | null>("popsicle-intro-pointer", (e) => {
  const at = e.payload;
  const under = at
    ? (document
        .elementFromPoint(at.x, at.y)
        ?.closest<HTMLElement>("#sheet button") ?? null)
    : null;
  if (under === hovered && under?.isConnected) return;
  hovered?.removeAttribute("data-hover");
  hovered = under;
  hovered?.setAttribute("data-hover", "");
  invoke("popsicle_intro_hand", { hand: !!hovered }).catch(() => {});
});

let askingStarted = false;
/** Act 1's end: ask, then Popsicle becomes the bar. */
async function askThenMelt(needs: Needs) {
  if (askingStarted) return;
  askingStarted = true;
  log("asking");
  await askWhatsNeeded(needs, sheet, host);
  log("asked, into the bar");
  if (!filmHot) {
    await untilWarmed();
    return finish();
  }
  fridgeFilm.hold("idle");
  await untilWarmed();
  speak(i18n.t("popsicle.intro.sheet.becomeBar"));
  fridgeFilm.hold("happy");
  window.setTimeout(() => {
    say.dataset.on = "false";
    fridgeFilm.act2();
  }, 1600);
}

let ready = false;
let done = false;
/** The speech model's first phrase is done (intro.rs, `WARMED`). */
let warmed = false;
const warmPoll = window.setInterval(() => {
  invoke<boolean>("popsicle_intro_warmed")
    .then((w) => {
      if (w) {
        warmed = true;
        window.clearInterval(warmPoll);
      }
    })
    .catch(() => {
      warmed = true;
      window.clearInterval(warmPoll);
    });
}, 300);

/** Popsicle says it above its head (the film's box), or hides it. */
function speak(text: string | null, dots = false) {
  if (!text) {
    say.dataset.on = "false";
    return;
  }
  const head = popHead();
  say.textContent = text;
  say.dataset.dots = String(dots);
  say.style.left = `${head.x}px`;
  say.style.top = `${head.y - 70}px`;
  say.dataset.on = "true";
}

/** Until the speech model's first phrase is done, at most `ms`: Popsicle
 * says it's getting ready meanwhile. */
async function untilWarmed(ms = 25_000) {
  if (warmed) return;
  speak(i18n.t("popsicle.intro.gettingReady"), true);
  const from = Date.now();
  while (!warmed && Date.now() - from < ms)
    await new Promise((r) => window.setTimeout(r, 200));
}
const poll = window.setInterval(() => {
  invoke<boolean>("popsicle_intro_ready")
    .then((r) => {
      if (r) {
        ready = true;
        window.clearInterval(poll);
      }
    })
    .catch(() => {
      ready = true;
    });
}, 150);

/* ---- sounds, made on the spot (off with the bar's sounds) ---- */
let sound = true;
let ctx: AudioContext | null = null;
let humStop: (() => void) | null = null;
function audio(): AudioContext {
  ctx ??= new AudioContext();
  if (ctx.state === "suspended") void ctx.resume();
  return ctx;
}
function tone(
  freq: number,
  dur: number,
  type: OscillatorType = "sine",
  vol = 0.12,
  slide = 0,
  at = 0,
) {
  if (!sound) return;
  const a = audio();
  const t = a.currentTime + at;
  const o = a.createOscillator();
  const g = a.createGain();
  o.type = type;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(freq * slide, t + dur);
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  o.connect(g).connect(a.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}
function noise(dur: number, from: number, to: number, vol = 0.1, at = 0) {
  if (!sound) return;
  const a = audio();
  const t = a.currentTime + at;
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const d = buf.getChannelData(0);
  for (let i = 0; i < d.length; i++) d[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buf;
  const f = a.createBiquadFilter();
  f.type = "bandpass";
  f.Q.value = 0.8;
  f.frequency.setValueAtTime(from, t);
  f.frequency.exponentialRampToValueAtTime(to, t + dur);
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(vol, t + dur * 0.2);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(f).connect(g).connect(a.destination);
  src.start(t);
}
function humOn() {
  if (!sound || humStop) return;
  const a = audio();
  const g = a.createGain();
  g.gain.value = 0;
  const o1 = a.createOscillator();
  const o2 = a.createOscillator();
  o1.frequency.value = 58;
  o2.frequency.value = 117;
  o1.connect(g);
  o2.connect(g);
  g.connect(a.destination);
  o1.start();
  o2.start();
  g.gain.linearRampToValueAtTime(0.03, a.currentTime + 0.4);
  humStop = () => {
    g.gain.linearRampToValueAtTime(0, a.currentTime + 0.25);
    o1.stop(a.currentTime + 0.3);
    o2.stop(a.currentTime + 0.3);
  };
}
function humOff() {
  humStop?.();
  humStop = null;
}

/* ---- the end: into the bar ---- */

/** The opening is over: the bar comes out (it opens by itself). */
function finish() {
  if (done) return;
  done = true;
  humOff();
  invoke("popsicle_intro_done").catch(() => {});
  dim.dataset.on = "false";
  blob.style.transition = "opacity .3s";
  blob.style.opacity = "0";
  // Hidden next (intro.rs): nothing more to draw.
  window.setTimeout(() => fridgeFilm.rest(), 450);
}

async function intoTheBar(p: HandOff) {
  const target = await invoke<Target | null>("popsicle_intro_target").catch(
    () => null,
  );
  if (!target) return finish();
  const size = target.height * 0.86;
  // Taking over the film's puddle and stick right where they are.
  Object.assign(blob.style, {
    left: `${p.x}px`,
    top: `${p.y}px`,
    width: `${Math.min(p.w, 160)}px`,
    height: `${Math.min(Math.max(p.h, 4), 40)}px`,
    background: p.color,
    opacity: "1",
    transition: "none",
  });
  Object.assign(stick.style, {
    left: `${p.stick.x}px`,
    top: `${p.stick.y}px`,
    scale: `${Math.min(Math.max(p.stick.h / 34, 0.4), 2)}`,
    opacity: "1",
    transition: "none",
    rotate: "0deg",
  });
  requestAnimationFrame(() =>
    requestAnimationFrame(() => {
      blob.style.transition =
        "left .55s cubic-bezier(.3,1.2,.5,1), top .55s cubic-bezier(.3,1.2,.5,1), width .5s, height .5s, border-radius .5s";
      Object.assign(blob.style, {
        left: `${target.micX}px`,
        top: `${target.micY}px`,
        width: `${size}px`,
        height: `${size}px`,
      });
      stick.style.transition =
        "left .6s cubic-bezier(.2,.8,.3,1), top .6s cubic-bezier(.5,-0.9,.5,1.2), rotate .6s, scale .6s, opacity .15s .55s";
      Object.assign(stick.style, {
        left: `${target.micX}px`,
        top: `${target.micY}px`,
        rotate: "540deg",
        scale: "0.6",
        opacity: "0",
      });
      noise(0.4, 300, 1800, 0.04);
      window.setTimeout(() => {
        tone(880, 0.12, "triangle", 0.07);
        finish();
      }, 620);
    }),
  );
}

/* ---- off we go ---- */

const skip = () => {
  // Asking: the bar needs the answers first.
  if (done || asking) return;
  log("skipped");
  fridgeFilm.skip();
  finish();
};
document.addEventListener("pointerdown", skip);
void listen("popsicle-intro-skip", skip);

async function start() {
  const store = await prefs().catch(() => null);
  const appearance =
    (await store
      ?.get<{ sound?: boolean }>("barAppearance")
      .catch(() => null)) ?? null;
  sound = appearance?.sound !== false;
  waking.textContent = i18n.t("popsicle.intro.waking");
  const needs = await invoke<Needs>("popsicle_intro_needs").catch(
    (): Needs => ({
      firstRun: false,
      microphone: true,
      accessibility: true,
      ask: false,
    }),
  );
  asking = needs.ask;
  if (asking && window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    // Less motion: the sheet alone, in the middle; then the bar.
    dim.dataset.on = "true";
    void askThenMelt(needs);
    return;
  }
  if (window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    // Less motion: no film; the bar as soon as the model is ready.
    const wait = window.setInterval(() => {
      if (ready) {
        window.clearInterval(wait);
        finish();
      }
    }, 100);
    return;
  }
  const look = brandOf(
    await store?.get<string>("brandTheme").catch(() => null),
  ).id;
  const wear = cleanWear(await store?.get(WEAR_KEY).catch(() => null));
  const won = await invoke<{ trophies: { unlocked: string | null }[] }>(
    "popsicle_rewards",
  )
    .then((r) => r.trophies.filter((t) => t.unlocked).length)
    .catch(() => 0);
  const now = new Date();
  dim.dataset.on = "true";
  log(`film starts (look ${look}, ${won} trophies)`);
  fridgeFilm.play(
    {
      ask: asking,
      look,
      wear,
      stickers: Math.min(7, won),
      evening: now.getHours() >= 19 || now.getHours() < 6,
      december: now.getMonth() === 11,
      warmed: () => warmed,
    },
    (name, data) => {
      // How smooth each phase was (fridge.ts, `meter`): logged even once over.
      if (name === "frames") return log(`frames ${String(data)}`);
      if (done) return;
      if (name === "hot") {
        const r = data as {
          x: number;
          y: number;
          width: number;
          height: number;
        };
        filmHot = r;
        tellHot();
        return;
      }
      if (name !== "hum") log(`cue ${name}`);
      if (name === "hum") humOn();
      if (name === "waking") waking.dataset.on = "true";
      if (name === "open") {
        humOff();
        waking.dataset.on = "false";
        noise(0.05, 2500, 2400, 0.2);
        tone(140, 0.12, "triangle", 0.1, 0.6);
        noise(0.7, 4000, 500, 0.06, 0.06);
      }
      if (name === "jump") tone(420, 0.25, "sine", 0.07, 1.8);
      if (name === "land") {
        tone(110, 0.18, "sine", 0.15, 0.6);
        // The speech model's first phrase can go now (intro.rs).
        invoke("popsicle_intro_landed").catch(() => {});
        // Act 1 ends after the wave: the sheet comes, beside Popsicle.
        if (asking) window.setTimeout(() => void askThenMelt(needs), 1400);
      }
      if (name === "melt") {
        dim.dataset.on = "false";
        tone(520, 0.5, "sine", 0.08, 0.35, 0.25);
      }
      if (name === "bar") void intoTheBar(data as HandOff);
      // Waiting for the speech model, beside the fridge.
      if (name === "drowsy") {
        fridgeFilm.gazeAt(0, 0.1);
        speak(i18n.t("popsicle.intro.gettingReady"), true);
      }
      if (name === "awake") speak(null);
    },
    () => ready,
  );
}

void start();
