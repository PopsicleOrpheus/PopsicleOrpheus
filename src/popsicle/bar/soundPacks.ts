import { prefs } from "@/popsicle/prefs";

/*
 * Orpheus's sounds (docs/PREMI.md): packs of key sounds won with the
 * rewards. The marimba is the bar's own (sound files); the others are
 * played by Web Audio, an instrument each, so they need no files. Every
 * pack has the same sounds (sound.ts, SoundKind): a few notes of a major
 * scale, up when something opens or starts, down when it closes.
 */

export type SoundPackId =
  | "marimba"
  | "carillon"
  | "xylophone"
  | "drops"
  | "eightbit"
  | "bells"
  | "lyre";

export interface SoundPack {
  id: SoundPackId;
  /** How it's won: a trophy (popsicle/rewards.rs), or December. */
  unlock: { trophy?: string; december?: boolean };
  /** The record's label, for the Freezer's turntable. */
  color: string;
}

export const SOUND_PACKS: SoundPack[] = [
  { id: "marimba", unlock: {}, color: "#e8823a" },
  { id: "carillon", unlock: { trophy: "words_1k" }, color: "#f2a7c3" },
  { id: "eightbit", unlock: { trophy: "saved_1h" }, color: "#7bd389" },
  { id: "drops", unlock: { trophy: "saved_5h" }, color: "#6fc3f7" },
  { id: "xylophone", unlock: { trophy: "words_15k" }, color: "#f5c542" },
  { id: "bells", unlock: { december: true }, color: "#e2453c" },
  { id: "lyre", unlock: { trophy: "words_100k" }, color: "#8a5cd1" },
];

/** Whether a pack can be played: its trophy is won, or it's its season. */
export function packUnlocked(
  pack: SoundPack,
  won: ReadonlySet<string>,
  now = new Date(),
): boolean {
  if (pack.unlock.december) return now.getMonth() === 11;
  return !pack.unlock.trophy || won.has(pack.unlock.trophy);
}

export const SOUND_PACK_KEY = "soundPack";

let current: SoundPackId = "marimba";

/** The pack in use in this window, kept in step with the store. */
export function currentPack(): SoundPackId {
  // Campanelli are December's: out of season, the marimba again.
  if (current === "bells" && new Date().getMonth() !== 11) return "marimba";
  return current;
}

const isPack = (v: unknown): v is SoundPackId =>
  SOUND_PACKS.some((p) => p.id === v);

void prefs()
  .then(async (store) => {
    const value = await store.get(SOUND_PACK_KEY);
    if (isPack(value)) current = value;
    await store.onKeyChange(SOUND_PACK_KEY, (v) => {
      current = isPack(v) ? v : "marimba";
    });
  })
  .catch(() => {});

/** Puts a pack on (every window hears it through the store). */
export async function chooseSoundPack(id: SoundPackId): Promise<void> {
  current = id;
  const store = await prefs();
  await store.set(SOUND_PACK_KEY, id);
}

// ---------- the instruments ----------

/** Semitones of a major scale. */
const SCALE = [0, 2, 4, 5, 7, 9, 11, 12, 14, 16, 17, 19, 21, 23, 24];

const freqOf = (base: number, step: number) =>
  base * Math.pow(2, SCALE[Math.max(0, Math.min(SCALE.length - 1, step))] / 12);

/** A sine (or other) partial with a quick attack and a decay. */
function partial(
  audio: AudioContext,
  out: AudioNode,
  t: number,
  freq: number,
  peak: number,
  decay: number,
  type: OscillatorType = "sine",
) {
  const osc = audio.createOscillator();
  const gain = audio.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t);
  gain.gain.setValueAtTime(0.0001, t);
  gain.gain.exponentialRampToValueAtTime(peak, t + 0.004);
  gain.gain.exponentialRampToValueAtTime(0.0001, t + decay);
  osc.connect(gain).connect(out);
  osc.start(t);
  osc.stop(t + decay + 0.05);
}

type Voice = (
  audio: AudioContext,
  out: AudioNode,
  t: number,
  freq: number,
  volume: number,
) => void;

const VOICES: Record<Exclude<SoundPackId, "marimba">, Voice> = {
  // A music box: a pure tone with a faint, slightly sharp octave above.
  carillon: (a, out, t, f, v) => {
    partial(a, out, t, f, 0.16 * v, 1.1);
    partial(a, out, t, f * 2.005, 0.05 * v, 0.6);
    partial(a, out, t, f * 3.01, 0.02 * v, 0.3);
  },
  // Wood: a short body and a knock four times higher.
  xylophone: (a, out, t, f, v) => {
    partial(a, out, t, f, 0.2 * v, 0.28, "triangle");
    partial(a, out, t, f * 4, 0.06 * v, 0.06);
  },
  // A drop: a short sine that springs up in pitch.
  drops: (a, out, t, f, v) => {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(f * 0.6, t);
    osc.frequency.exponentialRampToValueAtTime(f * 1.35, t + 0.07);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.2 * v, t + 0.01);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.16);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + 0.2);
  },
  // An old console: a square blip.
  eightbit: (a, out, t, f, v) => {
    const osc = a.createOscillator();
    const gain = a.createGain();
    osc.type = "square";
    osc.frequency.setValueAtTime(f, t);
    gain.gain.setValueAtTime(0.06 * v, t);
    gain.gain.setValueAtTime(0.06 * v, t + 0.07);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.1);
    osc.connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + 0.12);
  },
  // Sleigh bells: bright partials that don't line up, ringing on.
  bells: (a, out, t, f, v) => {
    partial(a, out, t, f, 0.12 * v, 0.9);
    partial(a, out, t, f * 2.76, 0.05 * v, 0.5);
    partial(a, out, t, f * 5.4, 0.03 * v, 0.25);
  },
  // A lyre string: bright when plucked, mellowing as it rings.
  lyre: (a, out, t, f, v) => {
    const osc = a.createOscillator();
    const filter = a.createBiquadFilter();
    const gain = a.createGain();
    osc.type = "sawtooth";
    osc.frequency.setValueAtTime(f, t);
    filter.type = "lowpass";
    filter.frequency.setValueAtTime(f * 6, t);
    filter.frequency.exponentialRampToValueAtTime(f * 1.2, t + 0.5);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.13 * v, t + 0.005);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 1.2);
    osc.connect(filter).connect(gain).connect(out);
    osc.start(t);
    osc.stop(t + 1.25);
  },
};

/** Each pack's lowest note: a register that suits the instrument. */
const BASE: Record<Exclude<SoundPackId, "marimba">, number> = {
  carillon: 1046.5,
  xylophone: 784,
  drops: 880,
  eightbit: 523.25,
  bells: 1318.5,
  lyre: 392,
};

/** Scale steps, and how far apart (s), for each kind of key. */
const PATTERNS: Record<string, { steps: number[]; gap: number }> = {
  default: { steps: [2], gap: 0 },
  toggle: { steps: [4], gap: 0 },
  grow: { steps: [0, 4], gap: 0.06 },
  shrink: { steps: [4, 0], gap: 0.06 },
  noteOpen: { steps: [0, 2, 4], gap: 0.05 },
  noteClose: { steps: [4, 2, 0], gap: 0.05 },
  start: { steps: [0, 7], gap: 0.07 },
  stop: { steps: [7, 0], gap: 0.07 },
};

let audioCtx: AudioContext | null = null;

function audio(): AudioContext {
  audioCtx ??= new AudioContext();
  if (audioCtx.state === "suspended") void audioCtx.resume();
  return audioCtx;
}

/** Plays a key's sound in a pack (not the marimba, which has files). */
export function playInPack(
  pack: Exclude<SoundPackId, "marimba">,
  kind: string,
) {
  try {
    const a = audio();
    const pattern = PATTERNS[kind] ?? PATTERNS.default;
    const t = a.currentTime + 0.005;
    pattern.steps.forEach((step, i) =>
      VOICES[pack](
        a,
        a.destination,
        t + i * pattern.gap,
        freqOf(BASE[pack], step),
        1,
      ),
    );
  } catch {
    // Sound is decoration; never let it break a click.
  }
}

/** One note `step` degrees up the pack's scale (the bar being built). */
export function playNoteInPack(
  pack: Exclude<SoundPackId, "marimba">,
  step: number,
  volume = 0.8,
) {
  try {
    const a = audio();
    VOICES[pack](
      a,
      a.destination,
      a.currentTime + 0.005,
      freqOf(BASE[pack], step),
      volume,
    );
  } catch {
    // decoration only
  }
}
