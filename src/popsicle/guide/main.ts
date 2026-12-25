import { invoke } from "@tauri-apps/api/core";
import { listen } from "@tauri-apps/api/event";
import i18n from "@/i18n";
import { commands, events, type LocalModelStatus } from "@/bindings";
import {
  DEFAULT_BUTTONS,
  saveButtons,
  type BarButtonId,
} from "@/popsicle/bar/buttons";
import "./guide.css";
import { prefs } from "@/popsicle/prefs";

/*
 * The guide on the bar, the first time (popsicle/guide.rs; TODO.md «Il
 * primo minuto», fase 2). Popsicle talks from a bubble beside the bar's mic
 * and waits for what you do: the bar in five lines, the first dictation in
 * the notepad (hold the shortcut, or tap it once), Bullets, a voice command
 * and «Ehi Orpheus», a dictation in an app of yours, a pretend call (a real
 * one can't happen here: everything of it is drawn by this page, nothing is
 * recorded or saved), the last touches to pick from, goodbye. Nothing moves
 * on by itself: "Next" and "Skip" are always there, and the ✕ leaves it.
 */

type Bar = {
  x: number;
  y: number;
  width: number;
  height: number;
  note: boolean;
  /** The notepad and the Freezer, when open: the bubble keeps clear of
   * them. */
  panels: Box[];
};
type Dictated = {
  notepad: boolean;
  mode: string;
  command: boolean;
  words: number;
  /** Bullets was on, but no text model answered ("Pasted Without
   * Notes"). */
  notesFailed?: boolean;
};

const $ = (id: string) => document.getElementById(id) as HTMLElement;
const bubble = $("bubble");
const confettiBox = $("confetti");
const callwin = $("callwin");
const banner = $("banner");
const callnote = $("callnote");
const t = (key: string, opts?: Record<string, unknown>) =>
  i18n.t(`popsicle.guide.${key}`, {
    ...opts,
    interpolation: { escapeValue: false },
  });
const list = (key: string) =>
  i18n.t(`popsicle.guide.${key}`, {
    returnObjects: true,
  }) as unknown as string[];
const log = (message: string) =>
  invoke("popsicle_guide_log", { message }).catch(() => {});
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const on = (el: HTMLElement, shown: boolean) => {
  el.dataset.on = String(shown);
  tellHot();
};

const LOCK =
  '<svg viewBox="0 0 24 24" aria-hidden="true"><rect x="5" y="11" width="14" height="10" rx="2.5"/><path d="M8 11V8a4 4 0 0 1 8 0v3"/></svg>';
const AVATAR =
  '<svg class="av" viewBox="0 0 108 140" aria-hidden="true"><path d="M22 40 Q22 6 54 6 Q86 6 86 40 L86 92 Q86 102 76 102 L32 102 Q22 102 22 92 Z" fill="none" stroke="#fff" stroke-width="7"/><circle cx="44" cy="50" r="5" fill="#fff"/><circle cx="64" cy="50" r="5" fill="#fff"/><rect x="47" y="102" width="14" height="34" rx="7" fill="none" stroke="#fff" stroke-width="7"/></svg>';

/* ---------- the shortcut, drawn as keys ---------- */

let dictateBinding = "option+space";
let bulletsBinding = "ctrl+option+1";
let hideBinding = "ctrl+option+space";
let pasteBinding = "ctrl+option+v";

const SYMBOLS: Record<string, [string, string?]> = {
  ctrl: ["⌃", "control"],
  control: ["⌃", "control"],
  option: ["⌥", "option"],
  alt: ["⌥", "option"],
  shift: ["⇧", "shift"],
  command: ["⌘", "command"],
  cmd: ["⌘", "command"],
  meta: ["⌘", "command"],
  space: ["space"],
  fn: ["fn"],
};
/** "option+space" → the keys, big and pressable-looking. */
const keysHtml = (binding: string) =>
  `<span class="keys">${binding
    .split("+")
    .map((k) => k.trim().toLowerCase())
    .filter(Boolean)
    .map((k) => {
      const [face, name] = SYMBOLS[k] ?? [k.toUpperCase()];
      const wide = face.length > 2;
      return `<span class="kc${wide ? " wide" : ""}">${face}${name ? `<small>${name}</small>` : ""}</span>`;
    })
    .join('<span class="plus">+</span>')}</span>`;
/** The same, small, inside a sentence. */
const keysInline = (binding: string) =>
  binding
    .split("+")
    .map((k) => {
      const [face] = SYMBOLS[k.trim().toLowerCase()] ?? [k.toUpperCase()];
      return `<kbd>${face}</kbd>`;
    })
    .join("");

/* ---------- where the bar is: the bubble beside it, steadily ---------- */

let bar: Bar | null = null;
/** When the bar was last seen: a moment without it (the window resizing,
 * hidden for a frame) doesn't send the bubble to the middle. */
let seenAt = 0;
/** Popsicle out of the bar: the box around it (page points). */
type Box = { x: number; y: number; width: number; height: number };
let buddy: Box | null = null;
async function readBar() {
  const [now, state, out] = await Promise.all([
    invoke<Bar | null>("popsicle_guide_bar").catch(() => null),
    invoke<{ collapsed: boolean }>("popsicle_bar_state").catch(() => null),
    invoke<Box | null>("popsicle_guide_buddy").catch(() => null),
  ]);
  buddy = out;
  // Hidden at the screen's edge: only its tab is there.
  if (state?.collapsed) {
    bar = null;
    seenAt = 0;
  } else if (now) {
    bar = now;
    seenAt = performance.now();
  } else if (performance.now() - seenAt > 1500) bar = null;
}

/** The bar grows on both sides while recording (pause, stop, cancel): the
 * side is kept with room for that, and isn't changed while you dictate. */
const GROWS = 110;
let side: "right" | "left" | null = null;
/** Where the bar's middle was when the side was picked. */
let sideFor = 0;
/** Whether the side was picked with a panel open (picked again when that
 * changes). */
let sideWide = false;
let recording = false;
/** How far into Popsicle's box (out of the bar) the bubble may come: the
 * box is wider than it, with room for its fan of keys above. */
const BUDDY_PAD = 70;
/** Room between the bubble and the bar (or what's open out of it). */
const GAP = 22;

function place() {
  if (bubble.dataset.on !== "true") return;
  const w = bubble.offsetWidth;
  const h = bubble.offsetHeight;
  let x: number;
  let y: number;
  if (bar) {
    y = Math.max(40, bar.y + bar.height - h);
    // Beside the bar, and beside the notepad or the Freezer open out of it
    // where they're as high as the bubble (they're wider than the bar, and
    // covered it: Giacomo's video, 17 Dec).
    let left = bar.x;
    let right = bar.x + bar.width;
    for (const p of bar.panels ?? []) {
      if (p.y < y + h && p.y + p.height > y) {
        left = Math.min(left, p.x);
        right = Math.max(right, p.x + p.width);
      }
    }
    const wide = right - left > bar.width + 4;
    const middle = bar.x + bar.width / 2;
    if (
      !side ||
      wide !== sideWide ||
      (!recording && Math.abs(middle - sideFor) > 160)
    ) {
      const room = left - GAP - w - (wide ? 0 : GROWS);
      side = room >= 12 ? "right" : "left";
      // No room on that side either: the wider one.
      if (side === "left" && right + GAP + w > window.innerWidth - 12)
        side = left > window.innerWidth - right ? "right" : "left";
      sideFor = middle;
      sideWide = wide;
    }
    x = side === "right" ? left - w - GAP : right + GAP;
    bubble.dataset.tail = side;
  } else if (buddy) {
    // Popsicle out of the bar: beside it, toward the middle of the screen,
    // the tail at its body. Its box holds the fan of keys: kept clear.
    const toLeft = buddy.x + buddy.width / 2 > window.innerWidth / 2;
    const room = toLeft
      ? buddy.x + BUDDY_PAD - 12
      : window.innerWidth - (buddy.x + buddy.width - BUDDY_PAD) - 12;
    const left = room >= w ? toLeft : !toLeft;
    x = left ? buddy.x + BUDDY_PAD - w : buddy.x + buddy.width - BUDDY_PAD;
    y = buddy.y + buddy.height / 2 + 36 - h;
    y = Math.max(40, Math.min(window.innerHeight - h - 12, y));
    bubble.dataset.tail = left ? "right" : "left";
  } else {
    // No bar and no Popsicle (hidden): low in the middle.
    x = window.innerWidth / 2 - w / 2;
    y = window.innerHeight - h - 140;
    bubble.dataset.tail = "none";
  }
  x = Math.max(12, Math.min(window.innerWidth - w - 12, x));
  bubble.style.left = `${Math.round(x)}px`;
  bubble.style.top = `${Math.round(y)}px`;
  // Placed once: from then on it glides (bubble[data-placed] in the css).
  requestAnimationFrame(() => (bubble.dataset.placed = "true"));
  tellHot();
}
// The bar moves, the notepad opens: the bubble follows.
setInterval(() => {
  void readBar().then(place);
}, 400);

/** The window takes clicks there only (guide.rs): the bubble, and the
 * pretend call's parts that have keys. */
function tellHot() {
  const rects = [bubble, banner, callnote]
    .filter((el) => el.dataset.on === "true")
    .map((el) => {
      const r = el.getBoundingClientRect();
      if (el !== bubble) return r;
      // While it glides, where it is and where it's going: a click on it
      // mid-way passed through to what's under it (a «Skip» took several).
      const x = parseFloat(el.style.left) || r.left;
      const y = parseFloat(el.style.top) || r.top;
      const left = Math.min(r.left, x);
      const top = Math.min(r.top, y);
      return new DOMRect(
        left,
        top,
        Math.max(r.right, x + el.offsetWidth) - left,
        Math.max(r.bottom, y + el.offsetHeight) - top,
      );
    })
    .filter((r) => r.width > 0)
    .map((r) => ({ x: r.left, y: r.top, width: r.width, height: r.height }));
  invoke("popsicle_guide_hot", { rects }).catch(() => {});
}

/* ---------- the bubble ---------- */

/** Bumped by every new step: what an older one awaits is dropped. */
let turn = 0;

type Key = { id: string; label: string; kind?: "primary" | "link" | "ghost" };
function say(html: string, keys: Key[] = [], aside = "") {
  bubble.innerHTML = `<button class="x" id="leave" aria-label="${t("close")}">✕</button>${html}${
    keys.length || aside
      ? `<div class="acts">${keys
          .map(
            (k) =>
              `<button class="${k.kind ?? "primary"}" id="${k.id}">${k.label}</button>`,
          )
          .join("")}${aside ? `<span class="aside">${aside}</span>` : ""}</div>`
      : ""
  }`;
  const was = bubble.dataset.on === "true";
  bubble.dataset.on = "true";
  place();
  if (was)
    bubble.animate([{ transform: "scale(.97)" }, { transform: "scale(1)" }], {
      duration: 220,
      easing: "cubic-bezier(.3,1.4,.5,1)",
    });
  $("leave").onclick = () => void end();
}
const hint = (text: string) => {
  let h = bubble.querySelector<HTMLElement>(".hint");
  if (!h) {
    h = document.createElement("p");
    h.className = "hint";
    bubble.insertBefore(h, bubble.querySelector(".acts"));
  }
  h.innerHTML = text;
  place();
};

/** Waits for one of these keys (in the bubble or the pretend call); `null`
 * when a new step took over. */
function press(ids: string[]): Promise<string | null> {
  const mine = turn;
  return new Promise((resolve) => {
    for (const id of ids) {
      const el = document.getElementById(id);
      if (el) el.onclick = () => resolve(turn === mine ? id : null);
    }
  });
}

const ring = (targets: string[], pulse = false) =>
  invoke("popsicle_guide_ring", { targets, pulse }).catch(() => {});

/**
 * The bar's parts this step lets you press (guide.rs, `allows`): the others
 * fade and do nothing, and the bubble says one step at a time (Paolo,
 * 11 Dec: pressing what the step wasn't about turned it into a mess). The
 * mic, its pause and stop, and the tab of a hidden bar always work. "lift":
 * every key can be held to lift the bar, but not pressed. `null`: all.
 */
const allow = (parts: string[] | null) =>
  invoke("popsicle_guide_lock", { parts }).catch(() => {});
void listen<string>("popsicle-guide-nudge", () => {
  if (bubble.dataset.on !== "true") return;
  hint(t("oneStep"));
  bubble.animate(
    [
      { translate: "0 0" },
      { translate: "-5px 0" },
      { translate: "5px 0" },
      { translate: "0 0" },
    ],
    { duration: 280, easing: "ease-in-out" },
  );
});

/** Until no dictation is going on (at most `ms`): the notepad isn't opened
 * or closed under one, or its text would land somewhere else. */
async function quiet(ms = 20000) {
  const until = performance.now() + ms;
  while (recording && performance.now() < until) await sleep(300);
}

/* ---------- what happens on the Mac ---------- */

type Waiter<T> = { test: (v: T) => boolean; resolve: (v: T) => void };
const dictatedWaiters: Waiter<Dictated>[] = [];
const modeWaiters: Waiter<string>[] = [];
void listen<Dictated>("popsicle-dictated", (e) => {
  log(
    `dictated (notepad ${e.payload.notepad}, mode ${e.payload.mode}, command ${e.payload.command})`,
  );
  for (const w of [...dictatedWaiters])
    if (w.test(e.payload)) {
      dictatedWaiters.splice(dictatedWaiters.indexOf(w), 1);
      w.resolve(e.payload);
    }
});
void listen<string>("popsicle-note-mode", (e) => {
  for (const w of [...modeWaiters])
    if (w.test(e.payload)) {
      modeWaiters.splice(modeWaiters.indexOf(w), 1);
      w.resolve(e.payload);
    }
});
const dictated = (test: (d: Dictated) => boolean) =>
  new Promise<Dictated>((resolve) => dictatedWaiters.push({ test, resolve }));
const modeOn = (mode: string) =>
  new Promise<string>((resolve) =>
    modeWaiters.push({ test: (m) => m === mode, resolve }),
  );

/** A tap (not a hold) since the last start: recording stayed on. */
let tapped = false;
let onTap: (() => void) | null = null;
void events.recordingStateEvent.listen((e) => {
  const phase = e.payload.phase;
  if (phase === "started") {
    tapped = false;
    recording = true;
  }
  if (phase === "locked") {
    tapped = true;
    onTap?.();
  }
  // The bar shrinks back a moment later.
  if (phase === "stopped" || phase === "cancelled")
    setTimeout(() => (recording = false), 1500);
});

/** Until this is true (looked at every half second). */
async function until(check: () => Promise<boolean>, mine: number) {
  while (turn === mine && !(await check())) await sleep(500);
  return turn === mine;
}

/* ---------- the steps ---------- */

async function barTour(): Promise<void> {
  const lines: [string, string[]][] = [
    ["barMic", ["mic"]],
    ["barModes", ["bullets", "map", "clean", "summary", "translate"]],
    ["barNote", ["note"]],
    ["barOpen", ["settings", "freezer"]],
    ["barArrows", ["out", "hide"]],
  ];
  for (let i = 0; i < lines.length; i++) {
    const [key, targets] = lines[i];
    turn++;
    void ring(targets);
    say(
      `<p class="small">${t("barIntro")}</p><p>${t(key)}</p>`,
      [
        { id: "next", label: i === lines.length - 1 ? t("gotIt") : t("next") },
        { id: "skip", label: t("skip"), kind: "link" },
      ],
      t("of", { n: i + 1, count: lines.length }),
    );
    const got = await press(["next", "skip"]);
    if (got !== "next") break;
  }
  void ring([]);
}

async function firstDictation(): Promise<void> {
  turn++;
  await quiet();
  await invoke("popsicle_guide_note", { open: true }).catch(() => {});
  await sleep(500);
  await readBar();
  say(
    `<p>${t("dictateTitle")}</p>${keysHtml(dictateBinding)}<div class="ways"><div><i>1</i><span>${t("wayHold")}</span></div><div><i>2</i><span>${t("wayTap")}</span></div></div><p class="small">${t("wayMic")}</p>`,
    [{ id: "skip", label: t("skip"), kind: "link" }],
  );
  onTap = () => hint(t("tapHint"));
  const got = await Promise.race([
    dictated((d) => d.notepad).then(() => "done"),
    press(["skip"]),
  ]);
  onTap = null;
  if (got !== "done") return;
  turn++;
  say(`<p>${tapped ? t("dictatedTap") : t("dictatedHold")}</p>`, [
    { id: "next", label: t("next") },
  ]);
  await press(["next"]);
}

async function textModelReady(): Promise<"ready" | "off" | "skip"> {
  for (;;) {
    const llm = await invoke<LocalModelStatus>("popsicle_llm_status").catch(
      () => null,
    );
    if (!llm?.enabled) return "off";
    const model = llm.models.find((m) => m.id === llm.model);
    if (model?.downloaded) return "ready";
    turn++;
    const off = await listen<{ downloaded_mb: number; total_mb: number }>(
      "popsicle-llm-progress",
      (e) => {
        if (e.payload.total_mb <= 0) return;
        const p = bubble.querySelector(".pct");
        if (p)
          p.textContent = String(
            Math.round((e.payload.downloaded_mb / e.payload.total_mb) * 100),
          );
      },
    );
    say(
      `<p>${t("magicDownloading", { percent: '<span class="pct">0</span>' })}</p>`,
      [{ id: "skip", label: t("skip"), kind: "link" }],
    );
    const got = await Promise.race([
      sleep(3000).then(() => "again"),
      press(["skip"]),
    ]);
    off();
    if (got === "skip") return "skip";
  }
}

async function magic(): Promise<void> {
  const ready = await textModelReady();
  if (ready === "skip") return;
  if (ready === "off") {
    turn++;
    say(`<p>${t("magicNeedsModel")}</p>`, [{ id: "next", label: t("next") }]);
    await press(["next"]);
    return;
  }
  turn++;
  void ring(["bullets"], true);
  void allow(["bullets"]);
  say(`<p>${t("magicAsk", { keys: keysInline(bulletsBinding) })}</p>`, [
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  const lit = await Promise.race([
    modeOn("bullets").then(() => "on"),
    press(["skip"]),
  ]);
  void ring([]);
  void allow([]);
  if (lit !== "on") return;
  turn++;
  say(`<p>${t("magicOn")}</p>${keysHtml(dictateBinding)}`, [
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  const got = await Promise.race([
    dictated((d) => d.mode === "bullets").then((d) =>
      d.notesFailed ? "failed" : "done",
    ),
    press(["skip"]),
  ]);
  if (got !== "done" && got !== "failed") return;
  turn++;
  // It didn't work: said, not cheered (Giacomo's video, 17 Dec).
  say(`<p>${t(got === "done" ? "magicDone" : "magicFailed")}</p>`, [
    { id: "next", label: t("next") },
  ]);
  await press(["next"]);
}

async function voice(): Promise<void> {
  turn++;
  say(
    `<p>${t("voiceAsk")}</p><div class="quote">${t("voiceQuote")}</div>${keysHtml(dictateBinding)}`,
    [{ id: "skip", label: t("skip"), kind: "link" }],
  );
  const got = await Promise.race([
    dictated((d) => d.command).then(() => "done"),
    press(["skip"]),
  ]);
  // Tried or skipped, the commands are told: the list, and the spoken stop.
  if (got !== null) {
    turn++;
    say(
      `<p>${got === "done" ? t("voiceDone") : t("voiceList")}</p><div class="cmds">${list(
        "voiceCommands",
      )
        .map((c) => `<span>${c}</span>`)
        .join(
          "",
        )}</div><p>${t("voiceStop")}</p><div class="lockline">${LOCK}<span>${t("voiceLocal")}</span></div>`,
      [{ id: "next", label: t("next") }],
    );
    await press(["next"]);
  }
  // «Ehi Orpheus», with its switch and what it costs.
  turn++;
  let wake = await invoke<boolean>("popsicle_wake_enabled").catch(() => false);
  say(
    `<p>${t("wakeText")}</p><div class="row2"><span>${t("wakeSwitch")}</span><button class="sw" role="switch" id="swWake" aria-checked="${wake}" aria-label="${t("wakeSwitch")}"></button></div><p class="small" id="wakeNote">${wake ? t("wakeOn") : t("wakeOff")}</p><div class="lockline">${LOCK}<span>${t("wakeLocal")}</span></div>`,
    [{ id: "next", label: t("next") }],
  );
  const sw = $("swWake");
  sw.onclick = () => {
    wake = !wake;
    sw.setAttribute("aria-checked", String(wake));
    $("wakeNote").textContent = wake ? t("wakeOn") : t("wakeOff");
    place();
    invoke("popsicle_set_wake", { enabled: wake }).catch(() => {});
  };
  await press(["next"]);
}

async function inAnApp(): Promise<void> {
  turn++;
  await quiet();
  await invoke("popsicle_guide_note", { open: false }).catch(() => {});
  await sleep(400);
  await readBar();
  say(`<p>${t("appAsk")}</p>${keysHtml(dictateBinding)}`, [
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  const got = await Promise.race([
    dictated((d) => !d.notepad).then((d) => d),
    press(["skip"]),
  ]);
  if (!got || typeof got === "string") return;
  confetti();
  turn++;
  say(
    `<p>${t("appDone", { seconds: Math.max(3, Math.round(got.words * 0.9)) })}</p>`,
    [{ id: "next", label: t("next") }],
  );
  await press(["next"]);
}

/* ---------- the pretend call (all drawn here: nothing is recorded) ---------- */

function drawCallWindow() {
  callwin.innerHTML = `<div class="cw-top"><i style="background:#ff5f57"></i><i style="background:#febc2e"></i><i style="background:#28c840"></i><span>${t("callTitle")}</span><em>${t("demoLabel")}</em></div>
    <div class="cw-grid">
      <div class="cw-tile talk" style="background:linear-gradient(135deg,#3d5a80,#293241)"><b>SR</b><small>Sara</small></div>
      <div class="cw-tile" style="background:linear-gradient(135deg,#6d597a,#355070)"><b>LB</b><small>Luca</small></div>
      <div class="cw-tile" style="background:linear-gradient(135deg,#2a9d8f,#264653)"><b>${t("callYou").slice(0, 2)}</b><small>${t("callYou")}</small></div>
      <div class="cw-tile empty"><small>${t("callWaiting")}</small></div>
    </div>
    <div class="cw-bar"><i></i><i></i><i class="end"></i><i></i></div>`;
}

function drawCallNote() {
  const lines = list("noteLines");
  callnote.innerHTML = `<div class="n-tabs"><span class="n-tab">${t("noteTitle")}</span><em>${t("demoLabel")}</em></div>
    <div class="n-page" id="notePage">
      <p><b>${t("noteSummaryLabel")}.</b> ${t("noteSummary")}</p>
      <h6>${t("noteTopicsLabel")}</h6><ul>${list("noteTopics")
        .map((x) => `<li>${x}</li>`)
        .join("")}</ul>
      <h6>${t("noteTodosLabel")}</h6><ul class="todo">${list("noteTodos")
        .map((x) => `<li>${x}</li>`)
        .join("")}</ul>
    </div>
    <div class="n-bottom"><button class="tr" id="transcript" aria-pressed="false">${t("noteTranscript")}</button></div>`;
  const page = $("notePage");
  const kept = page.innerHTML;
  $("transcript").onclick = () => {
    const shown = $("transcript").getAttribute("aria-pressed") !== "true";
    $("transcript").setAttribute("aria-pressed", String(shown));
    page.innerHTML = shown
      ? lines
          .map((l) => {
            const [time, rest] = l.split("] ");
            return `<p class="tline"><b>${time}]</b> ${rest}</p>`;
          })
          .join("")
      : kept;
  };
}

/** Puts the pretend notepad on the bar, as a call's note opens there. */
/** Free from the top of the screen (menu bar, notch). */
let topInset = 0;
function placeCallNote() {
  const w = Math.max(bar?.width ?? 480, 480);
  const x = bar ? bar.x + bar.width / 2 - w / 2 : window.innerWidth / 2 - w / 2;
  const h = callnote.offsetHeight || 392;
  callnote.style.width = `${w}px`;
  callnote.style.left = `${Math.round(x)}px`;
  // Above the bar, as the notepad opens; with no room there (the bar high
  // on the screen), below it, as the notepad does then: never over the bar.
  const top =
    !bar || bar.y - 8 - h >= topInset + 8
      ? (bar ? bar.y - 8 : window.innerHeight - 140) - h
      : Math.max(
          bar.y + bar.height + 8,
          // The capsule may be under the bar too, for a moment more.
          banner.dataset.on === "true"
            ? banner.getBoundingClientRect().bottom + 8
            : 0,
        );
  callnote.style.top = `${Math.round(Math.min(top, window.innerHeight - h - 8))}px`;
}

/** The capsule at the top and the call's window under it, kept off the
 * bar: with the bar high on the screen they covered it. */
function placeCall() {
  const bottom = bar ? bar.y + bar.height : 0;
  // The capsule's band: with the bar in it, the capsule goes under the bar.
  const mid = window.innerWidth / 2;
  const inBand =
    bar &&
    bar.y < topInset + 64 &&
    bar.x < mid + 240 &&
    bar.x + bar.width > mid - 240;
  const bannerTop = inBand ? bottom + 10 : topInset + 8;
  banner.style.top = `${Math.round(bannerTop)}px`;
  const h = callwin.offsetHeight || 340;
  let top = bannerTop + 82;
  const half = (callwin.offsetWidth || 520) / 2;
  const across =
    bar &&
    bar.x < window.innerWidth / 2 + half &&
    bar.x + bar.width > window.innerWidth / 2 - half;
  if (bar && across && top < bottom + 16 && top + h > bar.y - 16) {
    // In the way: below the bar if it's high, else above it.
    top =
      bar.y < window.innerHeight / 2
        ? Math.max(top, bottom + 24)
        : Math.max(bannerTop + 60, bar.y - 24 - h);
  }
  callwin.style.top = `${Math.round(top)}px`;
}

async function call(): Promise<void> {
  turn++;
  say(`<p>${t("callIntro")}</p>`, [
    { id: "show", label: t("callShow") },
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  if ((await press(["show", "skip"])) !== "show") return;

  // Below the menu bar and the camera's notch, as Popsicle's real capsule.
  const top = await invoke<number>("popsicle_guide_top").catch(() => 0);
  topInset = top;
  drawCallWindow();
  await readBar();
  placeCall();
  on(callwin, true);
  await sleep(900);
  turn++;
  banner.innerHTML = `${AVATAR}<span>${t("bannerAsk")}</span><button class="yes" id="cYes">${t("bannerYes")}</button><button id="cAlways">${t("bannerAlways")}</button><button id="cNo">${t("bannerNo")}</button>`;
  on(banner, true);
  say(
    `<p>${t("callAsk")}</p><p>${t("callHow")}</p><div class="lockline">${LOCK}<span>${t("callLocal")}</span></div><p class="small">${t("callConsent")}</p>`,
    [{ id: "skip", label: t("skip"), kind: "link" }],
  );
  const answer = await press(["cYes", "cAlways", "cNo", "skip"]);
  if (answer === "skip" || answer === null) return closeCall();
  if (answer === "cNo") {
    on(banner, false);
    turn++;
    say(`<p>${t("callNo")}</p>`, [{ id: "next", label: t("next") }]);
    await press(["next"]);
    return closeCall();
  }

  // Recording, with the clock; the tiles take turns talking.
  turn++;
  const mine = turn;
  const started = performance.now();
  banner.innerHTML = `<span class="rdot"></span><span>${t("bannerRec")}</span><span id="cTime">0:00</span><button id="cStop">${t("bannerStop")}</button>`;
  // From 0:00, in real seconds, as the real one: it started at 12:34 and ran
  // 37 times too fast, and read as a time of day (13:11).
  const clock = setInterval(() => {
    const s = Math.floor((performance.now() - started) / 1000);
    const el = document.getElementById("cTime");
    if (el)
      el.textContent = `${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`;
  }, 250);
  const tiles = [...callwin.querySelectorAll<HTMLElement>(".cw-tile")].slice(
    0,
    3,
  );
  let speaker = 0;
  const talking = setInterval(() => {
    tiles.forEach((tile) => tile.classList.remove("talk"));
    tiles[speaker++ % 3]?.classList.add("talk");
  }, 1300);
  tellHot();
  say(
    `${answer === "cAlways" ? `<p>${t("callAlways")}</p>` : ""}<p>${t("callPermission")}</p><p>${t("callRecording")}</p>`,
  );
  await press(["cStop"]);
  clearInterval(clock);
  clearInterval(talking);
  if (turn !== mine) return closeCall();

  // Transcribing, then the note on the bar.
  banner.innerHTML = `${AVATAR}<span>${t("bannerWorking")}</span><span class="bprog"><i id="cProg"></i></span>`;
  for (let p = 0; p <= 100; p += 4) {
    const bar = document.getElementById("cProg");
    if (bar) bar.style.width = `${p}%`;
    await sleep(60);
  }
  banner.innerHTML = `${AVATAR}<span>${t("bannerDone")}</span>`;
  on(callwin, false);
  drawCallNote();
  await readBar();
  placeCallNote();
  on(callnote, true);
  setTimeout(() => on(banner, false), 1800);

  const keys = await barButtons();
  const hasCall = keys.includes("call");
  turn++;
  say(
    `<p>${t("callDone")}</p><p>${t("callWhere")}</p>${
      hasCall
        ? ""
        : `<div class="row2" id="addRow"><span>${t("callAddKey")}</span><button class="primary" id="addCall">${t("callAdd")}</button></div>`
    }`,
    [{ id: "next", label: t("next"), kind: hasCall ? "primary" : "ghost" }],
  );
  const add = document.getElementById("addCall");
  if (add)
    add.onclick = async () => {
      await saveBarButtons([...(await barButtons()), "call"]);
      $("addRow").innerHTML = `<span>${t("callAdded")}</span>`;
      place();
    };
  await press(["next"]);
  closeCall();
}

function closeCall() {
  on(callwin, false);
  on(banner, false);
  on(callnote, false);
}

/** The bar's keys, as saved (the bar listens and redraws). */
async function barButtons(): Promise<BarButtonId[]> {
  const store = await prefs().catch(() => null);
  const saved = await store?.get<BarButtonId[]>("barButtons").catch(() => null);
  return Array.isArray(saved) ? saved : DEFAULT_BUTTONS;
}
async function saveBarButtons(keys: BarButtonId[]) {
  await saveButtons(keys).catch(() => {});
}

/* ---------- the last touches, picked ---------- */

const touched = new Set<string>();

async function lastTouches(): Promise<void> {
  const items: [string, string, string, boolean][] = [
    ["freezer", t("hubFreezer"), t("hubFreezerSub"), true],
    ["notes", t("hubNotes"), t("hubNotesSub"), true],
    ["look", t("hubLook"), t("hubLookSub"), false],
  ];
  const touches: Record<string, () => Promise<void>> = {
    freezer: freezerTouch,
    notes: notesTouch,
    look: lookTouch,
  };
  for (;;) {
    turn++;
    say(
      `<p>${t("hubTitle")}</p><div class="hub">${items
        .map(
          ([id, title, sub, hot]) =>
            `<button class="pick" id="h-${id}"><span>${title}${hot && !touched.has(id) ? ` <em>${t("hubHot")}</em>` : ""}<small>${sub}</small></span>${touched.has(id) ? '<span class="ok">✓</span>' : '<span class="go">›</span>'}</button>`,
        )
        .join("")}</div>`,
      [{ id: "hubDone", label: t("hubDone") }],
    );
    const got = await press([...items.map(([id]) => `h-${id}`), "hubDone"]);
    if (got === null || got === "hubDone") return;
    const id = got.slice(2);
    await touches[id]();
    touched.add(id);
    if (ended) return;
  }
}

async function freezerTouch() {
  turn++;
  const fits = await invoke<boolean>("popsicle_freezer_fits").catch(() => true);
  if (!fits) {
    say(`<p>${t("freezerNoRoom")}</p>`, [{ id: "back", label: t("back") }]);
    await press(["back"]);
    return;
  }
  const mine = turn;
  await invoke("popsicle_freezer_set_open", { open: true }).catch(() => {});
  void allow(["freezer"]);
  await sleep(900);
  say(`<p>${t("freezerText")}</p>`, [{ id: "back", label: t("back") }]);
  // "Back", or the Freezer closed from its key or its ✕: before, the guide
  // kept waiting for "Back" and never got to the end (Giacomo, 17 Dec).
  const got = await Promise.race([press(["back"]), freezerClosed(mine)]);
  void allow([]);
  if (got === "back")
    await invoke("popsicle_freezer_set_open", { open: false }).catch(() => {});
  await sleep(600);
}

/** Once the Freezer is closed, some other way than "Back": `"closed"`;
 * `null` when a new step took over. */
async function freezerClosed(mine: number): Promise<"closed" | null> {
  const open = () => invoke<boolean>("popsicle_freezer_open").catch(() => true);
  // It opens after Settings slide away, if they were open.
  for (let i = 0; i < 10 && !(await open()); i++) await sleep(300);
  for (;;) {
    if (turn !== mine) return null;
    if (!(await open())) return "closed";
    await sleep(400);
  }
}

async function notesTouch() {
  turn++;
  // Explained here: the notepad doesn't again on its first opening.
  await markSeen("notepadFirstVisit");
  await invoke("popsicle_guide_note", { open: true }).catch(() => {});
  await sleep(500);
  say(`<p>${t("notesText")}</p><p>${t("notesTools")}</p>`, [
    { id: "back", label: t("back") },
  ]);
  await press(["back"]);
  await quiet();
  await invoke("popsicle_guide_note", { open: false }).catch(() => {});
  await sleep(400);
}

/** The proof it all stays on the Mac: Wi‑Fi off, a dictation all the
 * same. A step of the path, skippable. */
async function offline(): Promise<void> {
  turn++;
  const mine = turn;
  if (navigator.onLine) {
    say(`<p>${t("wifiAsk")}</p>`, [
      { id: "skip", label: t("skip"), kind: "link" },
    ]);
    const off = await Promise.race([
      until(async () => !navigator.onLine, mine).then(() => "off"),
      press(["skip"]),
    ]);
    if (off !== "off") return;
  }
  turn++;
  say(`<p>${t("wifiOff")}</p>${keysHtml(dictateBinding)}`, [
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  const got = await Promise.race([
    dictated(() => true).then(() => "done"),
    press(["skip"]),
  ]);
  if (got !== "done") return;
  turn++;
  say(`<p>${t("wifiDone")}</p>`, [{ id: "next", label: t("next") }]);
  await press(["next"]);
}

/** Your words: the names you say often, written in the notepad's panel.
 * A step of the path, skippable. */
async function words(): Promise<void> {
  const before = await customWords();
  turn++;
  say(`<p>${t("wordsText")}</p>`, [
    { id: "open", label: t("wordsOpen") },
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  if ((await press(["open", "skip"])) !== "open") return;
  await invoke("popsicle_guide_note_words").catch(() => {});
  await sleep(600);
  await readBar();
  turn++;
  const writing = turn;
  say(`<p>${t("wordsOpened")}</p>`, [
    { id: "done", label: t("wordsDone"), kind: "ghost" },
  ]);
  const got = await Promise.race([
    until(async () => (await customWords()) > before, writing).then(
      () => "added",
    ),
    press(["done"]),
  ]);
  if (got === "added" && turn === writing) {
    turn++;
    say(`<p>${t("wordsAdded")}</p>`, [{ id: "done", label: t("wordsDone") }]);
    await press(["done"]);
  }
  await quiet();
  await invoke("popsicle_guide_note", { open: false }).catch(() => {});
  await sleep(400);
}
const customWords = () =>
  commands
    .getAppSettings()
    .then((r) => (r.status === "ok" ? (r.data.custom_words ?? []).length : 0))
    .catch(() => 0);

/** A key in popsicle.json set to `true` (something explained here). */
async function markSeen(key: string) {
  const store = await prefs().catch(() => null);
  await store?.set(key, true).catch(() => {});
}

/* ---------- an errand: the first «Not pasted» (tips.rs) ---------- */

async function lost(): Promise<void> {
  turn++;
  say(
    `<p>${t("lostTitle", { keys: keysInline(pasteBinding) })}</p><p>${t("lostHistory")}</p><div class="lockline">${LOCK}<span>${t("lostLocal")}</span></div>`,
    [
      { id: "history", label: t("lostShow") },
      { id: "ok", label: t("gotIt"), kind: "ghost" },
      { id: "never", label: t("lostNever"), kind: "link" },
    ],
  );
  const got = await press(["history", "ok", "never"]);
  if (got === "history")
    await invoke("popsicle_open_section", { section: "archive/history" }).catch(
      () => {},
    );
  if (got === "never")
    await invoke("popsicle_set_tips", { enabled: false }).catch(() => {});
}

async function lookTouch() {
  turn++;
  void allow(["settings"]);
  say(`<p>${t("lookText")}</p>`, [
    { id: "style", label: t("lookStyle") },
    { id: "keys", label: t("lookKeys"), kind: "ghost" },
    { id: "back", label: t("back"), kind: "link" },
  ]);
  for (;;) {
    const got = await press(["style", "keys", "back"]);
    if (got === "style")
      await invoke("popsicle_open_section", { section: "look/bar" }).catch(
        () => {},
      );
    else if (got === "keys")
      await invoke("popsicle_open_section", { section: "look/buttons" }).catch(
        () => {},
      );
    else {
      void allow([]);
      return;
    }
  }
}

/** Popsicle out of the bar, on the screen: shown to everyone (it can be
 * skipped), as nobody finds the ‹ by chance. */
async function mascot(): Promise<void> {
  // Its own first hints («Click me»…) would talk over the guide: done here.
  const store = await prefs().catch(() => null);
  await store?.set("buddyHints", 3).catch(() => {});
  turn++;
  const mine = turn;
  void ring(["out"], true);
  void allow(["out"]);
  say(`<p>${t("outAsk")}</p>`, [
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  const out = await Promise.race([
    until(isOut, mine).then(() => "out"),
    press(["skip"]),
  ]);
  void ring([]);
  void allow([]);
  if (out !== "out") return;
  turn++;
  const shown = turn;
  say(`<p>${t("outShown")}</p>`, [
    { id: "back", label: t("outBring"), kind: "link" },
  ]);
  void press(["back"]).then((got) => {
    if (got) invoke("popsicle_buddy_hide").catch(() => {});
  });
  await until(async () => !(await isOut()), shown);
  if (turn !== shown) return;
  await sleep(700);
  await readBar();
  turn++;
  say(`<p>${t("outBack", { keys: keysInline(hideBinding) })}</p>`, [
    { id: "next", label: t("next") },
  ]);
  await press(["next"]);
}
const isOut = () =>
  invoke<boolean>("popsicle_buddy_is_shown").catch(() => false);

/** Moving the bar anywhere, and hiding it with its shortcut. */
async function moveAndHide(): Promise<void> {
  await readBar();
  const from = bar ? { x: bar.x, y: bar.y } : null;
  turn++;
  const mine = turn;
  void ring(["bullets", "settings"], true);
  void allow(["lift"]);
  say(
    `<p>${t("moveTitle")}</p><div class="ways"><div><i>1</i><span>${t("moveHold")}</span></div><div><i>2</i><span>${t("moveSpace")}</span></div><div><i>3</i><span>${t("moveOption")}</span></div></div>`,
    [{ id: "skip", label: t("skip"), kind: "link" }],
  );
  const moved = await Promise.race([
    until(
      async () =>
        !!from && !!bar && Math.hypot(bar.x - from.x, bar.y - from.y) > 60,
      mine,
    ).then(() => "moved"),
    press(["skip"]),
  ]);
  void ring([]);
  void allow([]);
  if (moved === "moved") {
    // Let go first: the bubble talks once the bar is down.
    await sleep(900);
    turn++;
    say(`<p>${t("moveDone")}</p>`);
    await sleep(1400);
  } else if (moved !== "skip") return;

  turn++;
  const hide = turn;
  void ring(["hide"], true);
  void allow(["hide"]);
  say(`<p>${t("hideAsk")}</p>${keysHtml(hideBinding)}`, [
    { id: "skip", label: t("skip"), kind: "link" },
  ]);
  const away = await Promise.race([
    until(collapsed, hide).then(() => "away"),
    press(["skip"]),
  ]);
  void ring([]);
  void allow([]);
  if (away !== "away") return;
  turn++;
  const back = turn;
  say(`<p>${t("hideAway")}</p>${keysHtml(hideBinding)}`, [
    { id: "skip", label: t("hideBring"), kind: "link" },
  ]);
  void press(["skip"]).then((got) => {
    if (got)
      invoke("popsicle_bar_set_collapsed", { collapsed: false }).catch(
        () => {},
      );
  });
  await until(async () => !(await collapsed()), back);
  if (turn !== back) return;
  await sleep(600);
  await readBar();
  turn++;
  say(`<p>${t("hideDone")}</p>`, [{ id: "next", label: t("next") }]);
  await press(["next"]);
}
const collapsed = () =>
  invoke<{ collapsed: boolean }>("popsicle_bar_state")
    .then((s) => s.collapsed)
    .catch(() => false);

/* ---------- goodbye ---------- */

async function goodbye(): Promise<void> {
  turn++;
  const settings = await commands.getAppSettings().catch(() => null);
  let login =
    settings?.status === "ok" ? settings.data.autostart_enabled : true;
  const missing = ["freezer", "notes"].filter((k) => !touched.has(k));
  const invite = missing.length
    ? `<p>${t("byeInvite", {
        what:
          missing.length === 2
            ? t("inviteBoth")
            : missing[0] === "freezer"
              ? t("inviteFreezer")
              : t("inviteNotes"),
      })}</p>`
    : "";
  if (missing.length) {
    const keys = missing.map((k) => (k === "notes" ? "note" : "freezer"));
    void ring(keys, true);
    void allow(keys);
  }
  say(
    `<p>${t("byeTitle", { keys: keysInline(dictateBinding) })}</p>${invite}<div class="row2"><span>${t("byeLogin")}</span><button class="sw" role="switch" id="swLogin" aria-checked="${login}" aria-label="${t("byeLogin")}"></button></div><p class="small">${t("byeAgain")}</p><div class="lockline">${LOCK}<span>${t("byeLocal")}</span></div>`,
    [{ id: "done", label: t("done") }],
  );
  const sw = $("swLogin");
  sw.onclick = () => {
    login = !login;
    sw.setAttribute("aria-checked", String(login));
    commands.changeAutostartSetting(login).catch(() => {});
  };
  await press(["done"]);
}

/* ---------- confetti, from the mic ---------- */

function confetti() {
  if (!bar || window.matchMedia("(prefers-reduced-motion: reduce)").matches)
    return;
  const x = bar.x + 40;
  const y = bar.y + bar.height / 2;
  const colors = [
    "#ffd23f",
    "#ff5d8f",
    "#3a86ff",
    "#2ec4b6",
    "#ff9f1c",
    "#ffffff",
  ];
  for (let i = 0; i < 60; i++) {
    const p = document.createElement("i");
    p.style.left = `${x}px`;
    p.style.top = `${y}px`;
    p.style.background = colors[i % colors.length];
    confettiBox.appendChild(p);
    const dx = (Math.random() - 0.5) * 640;
    const up = 240 + Math.random() * 300;
    const rot = (Math.random() - 0.5) * 900;
    const a = p.animate(
      [
        { transform: "translate(0,0) rotate(0)", opacity: 1 },
        {
          transform: `translate(${dx * 0.6}px,${-up}px) rotate(${rot / 2}deg)`,
          opacity: 1,
          offset: 0.45,
        },
        {
          transform: `translate(${dx}px,${-up + 380}px) rotate(${rot}deg)`,
          opacity: 0,
        },
      ],
      {
        duration: 1700 + Math.random() * 700,
        easing: "cubic-bezier(.2,.7,.4,1)",
      },
    );
    a.onfinish = () => p.remove();
  }
}

/* ---------- the pointer: hover, as the window never is in front ---------- */

let hovered: HTMLElement | null = null;
void listen<{ x: number; y: number } | null>("popsicle-guide-pointer", (e) => {
  const at = e.payload;
  const under = at
    ? (document
        .elementFromPoint(at.x, at.y)
        ?.closest<HTMLElement>(
          "#bubble button, #banner button, #callnote button",
        ) ?? null)
    : null;
  if (under === hovered && under?.isConnected) return;
  hovered?.removeAttribute("data-hover");
  hovered = under;
  hovered?.setAttribute("data-hover", "");
  invoke("popsicle_guide_hand", { hand: !!hovered }).catch(() => {});
});

/* ---------- start, and end ---------- */

let ended = false;
async function end() {
  if (ended) return;
  ended = true;
  turn++;
  void ring([]);
  void allow(null);
  closeCall();
  bubble.dataset.on = "false";
  log("over");
  await invoke("popsicle_guide_done").catch(() => {});
}

async function start() {
  const settings = await commands.getAppSettings().catch(() => null);
  if (settings?.status === "ok") {
    dictateBinding =
      settings.data.bindings?.transcribe?.current_binding ?? dictateBinding;
    bulletsBinding =
      settings.data.bindings?.popsicle_mode_bullets?.current_binding ??
      bulletsBinding;
    hideBinding =
      settings.data.bindings?.popsicle_toggle_bar?.current_binding ??
      hideBinding;
    pasteBinding =
      settings.data.bindings?.popsicle_paste_last?.current_binding ??
      pasteBinding;
  }
  await readBar();
  // An errand only (the first «Not pasted»), not the whole guide.
  const mode = await invoke<string>("popsicle_guide_mode").catch(() => "tour");
  if (mode === "lost") {
    log("errand: not pasted");
    await lost();
    await end();
    return;
  }
  log("starts");
  // One thing at a time: each step lets through only what it's about.
  void allow([]);
  for (const step of [
    barTour,
    firstDictation,
    magic,
    voice,
    inAnApp,
    words,
    offline,
    moveAndHide,
    mascot,
    call,
    lastTouches,
    goodbye,
  ]) {
    if (ended) return;
    await step();
  }
  await end();
}

void start();
