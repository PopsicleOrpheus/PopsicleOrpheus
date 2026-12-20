import { watchAppearance } from "./appearance";
import { loadSound } from "./assets";
import {
  currentPack,
  playInPack,
  playNoteInPack,
  type SoundPackId,
} from "./soundPacks";

/**
 * Sounds for the bar and the notepad, one per kind of key. A file in
 * public/popsicle-assets/sounds/ wins; a kind without its own file uses
 * `press`; with no file at all, a short synthesized "pop" (placeholder).
 * The AudioContext is created lazily because WebKit only allows audio after
 * a gesture.
 */
let ctx: AudioContext | null = null;
const players = new Map<string, HTMLAudioElement>();

/**
 * - default: keys that act and come back up (settings, copy, the mic…)
 * - toggle: keys that stay down (the note modes)
 * - grow / shrink: the bar getting bigger (mini → full, tab → bar) or
 *   smaller (full → mini, bar → tab)
 * - noteOpen / noteClose: the notepad coming down and going back up
 * - start / stop: the mic, if those files exist; otherwise `press`.
 */
export type SoundKind =
  | "default"
  | "toggle"
  | "grow"
  | "shrink"
  | "noteOpen"
  | "noteClose"
  | "start"
  | "stop";

const SOUND_NAMES: Record<SoundKind, string> = {
  default: "press",
  toggle: "toggle",
  grow: "grow",
  shrink: "shrink",
  noteOpen: "note-open",
  noteClose: "note-close",
  start: "record-start",
  stop: "record-stop",
};

/** Found file URLs by name, filled in at startup (null = no such file). */
const resolved = new Map<string, string | null>();
for (const name of Object.values(SOUND_NAMES)) {
  void loadSound(name).then((url) => resolved.set(name, url));
}

/**
 * The bar's sounds switch (Settings → Bar), read here once for every
 * window: banners, the Freezer and Popsicle on the screen used to click
 * with it off. Until the store answers, quiet.
 */
let soundOn = false;
void watchAppearance((a) => {
  soundOn = a.sound;
}).catch(() => {});

function playFile(url: string): void {
  let player = players.get(url);
  if (!player) {
    player = new Audio(url);
    player.preload = "auto";
    players.set(url, player);
  }
  // A clone lets quick repeated clicks overlap instead of cutting off.
  const shot = player.cloneNode() as HTMLAudioElement;
  void shot.play().catch(() => {});
}

function tone(
  audio: AudioContext,
  start: number,
  from: number,
  to: number,
  duration: number,
  peak: number,
  type: OscillatorType,
) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(from, start);
  osc.frequency.exponentialRampToValueAtTime(to, start + duration * 0.6);
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(peak, start + 0.006);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
  osc.connect(gain).connect(audio.destination);
  osc.start(start);
  osc.stop(start + duration + 0.02);
}

export function playPress(variant: SoundKind = "default") {
  if (!soundOn) return;
  // A pack won in the rewards (Orpheus's sounds) plays instead.
  const pack = currentPack();
  if (pack !== "marimba") {
    playInPack(pack, variant);
    return;
  }
  const url =
    resolved.get(SOUND_NAMES[variant]) ?? resolved.get(SOUND_NAMES.default);
  if (url) {
    playFile(url);
    return;
  }
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const t = ctx.currentTime;
    if (variant === "start") {
      tone(ctx, t, 520, 700, 0.09, 0.22, "triangle");
      tone(ctx, t + 0.07, 780, 1040, 0.14, 0.18, "sine");
    } else if (variant === "stop") {
      tone(ctx, t, 760, 620, 0.09, 0.2, "triangle");
      tone(ctx, t + 0.07, 520, 440, 0.14, 0.16, "sine");
    } else {
      tone(ctx, t, 600, 880, 0.08, 0.2, "triangle");
    }
  } catch {
    // Sound is decoration; never let it break a click.
  }
}

/** Semitones of a major scale, for the keys popping out one by one. */
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19];

/**
 * One marimba note, `step` degrees up the major scale from the "grow"
 * sound (the same sample, played faster); synthesized when there is no
 * file. For the bar being built: do, re, mi… and a chord at the end.
 */
export function playNote(step: number, volume = 0.8) {
  if (!soundOn) return;
  const pack = currentPack();
  if (pack !== "marimba") {
    playNoteInPack(pack, step, volume);
    return;
  }
  marimbaNote(step, volume);
}

/** A little tune, to hear a pack before putting it on. */
export function previewPack(pack: SoundPackId) {
  [0, 2, 4, 7, 4, 9, 7].forEach((step, i) =>
    window.setTimeout(() => {
      if (pack === "marimba") marimbaNote(step, 0.8);
      else playNoteInPack(pack, step, 0.9);
    }, i * 150),
  );
}

function marimbaNote(step: number, volume: number) {
  const semitones = SCALE[Math.max(0, Math.min(SCALE.length - 1, step))];
  const rate = Math.pow(2, semitones / 12);
  const url =
    resolved.get(SOUND_NAMES.grow) ?? resolved.get(SOUND_NAMES.toggle);
  if (url) {
    const shot = new Audio(url);
    shot.preservesPitch = false;
    shot.playbackRate = rate;
    shot.volume = volume;
    void shot.play().catch(() => {});
    return;
  }
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
    const f = 523.25 * rate;
    tone(ctx, ctx.currentTime, f, f, 0.22, 0.18 * volume, "sine");
  } catch {
    // decoration only
  }
}

/** A few notes at once: the bar is built, or the user got it right. */
export function playChord(steps: number[] = [0, 2, 4, 7]) {
  steps.forEach((step, i) =>
    window.setTimeout(() => playNote(step, 0.55), i * 35),
  );
}
