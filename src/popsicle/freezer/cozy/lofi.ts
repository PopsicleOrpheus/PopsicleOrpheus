import { MUSIC_URL, PLAYLISTS, type PlaylistId, type Track } from "./playlists";
import { prefs } from "@/popsicle/prefs";

/**
 * The Freezer's sound, with Web Audio: the playlists (free recordings in the
 * app, playlists.ts; they took the place of a lo-fi loop made on the spot,
 * 23 Nov), rain on the window (a real recording: the made-up one sounded
 * fake, Paolo, 22 Nov) and a crackling fire. It keeps playing with the
 * Freezer closed (the page stays alive) and goes quiet while you dictate,
 * so the mic doesn't hear it.
 */

/** Silent this long (the fades done), the audio sleeps. */
const SLEEP_AFTER_MS = 2500;
/** Scheduled this far ahead: hidden pages get their timers slowed down. */
const AHEAD = 3.5;
const TICK_MS = 250;

/** Rain at a window, recorded: "Rain loopable" by Ylmir, OpenGameArt,
 * CC0 (public/popsicle-assets/ambient/README.md). */
const RAIN_URL = "/popsicle-assets/ambient/rain.m4a";
/** Its end fades into its start over this long, so the loop never shows. */
const RAIN_SEAM = 2.5;

const MUSIC_KEY = "freezerMusic";

export interface CozySound {
  music: boolean;
  /** The playlist playing, and the track in it. */
  playlist: PlaylistId;
  track: number;
  rain: boolean;
  fire: boolean;
  /** 0–1. */
  volume: number;
}

class CozyAudio {
  private ctx: AudioContext | null = null;
  private master!: GainNode;
  private musicBus!: GainNode;
  private rainBus!: GainNode;
  private fireBus!: GainNode;
  private noise!: AudioBuffer;
  private player: HTMLAudioElement | null = null;
  private timer: number | undefined;
  /** Puts the audio to sleep once everything has faded out. */
  private sleep: number | undefined;
  private nextCrackle = 0;
  private state: CozySound = {
    music: false,
    playlist: "piano",
    track: 0,
    rain: false,
    fire: false,
    volume: 0.6,
  };
  private ducked = false;
  private listeners = new Set<(s: CozySound) => void>();

  get sound(): CozySound {
    return this.state;
  }

  /** Called back whenever music, rain, fire or the volume change. */
  subscribe(fn: (s: CozySound) => void): () => void {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  }

  /** Changes what plays (needs a click first: WebKit only starts audio after one). */
  set(next: Partial<CozySound>): void {
    this.state = { ...this.state, ...next };
    const playing = this.state.music || this.state.rain || this.state.fire;
    if (playing) this.ensure();
    if (this.ctx) {
      const t = this.ctx.currentTime;
      this.fade(this.musicBus, this.state.music ? 0.9 : 0, t);
      this.fade(this.rainBus, this.state.rain ? 0.32 : 0, t);
      this.fade(this.fireBus, this.state.fire ? 0.5 : 0, t);
      this.applyMaster(t);
      this.follow();
    }
    // Nothing plays: once the fades are over the audio sleeps (`ensure`
    // wakes it). Left running at volume zero, it worked for ever (G, 1 Dec).
    window.clearTimeout(this.sleep);
    this.sleep = undefined;
    if (!playing && this.ctx) {
      const ctx = this.ctx;
      this.sleep = window.setTimeout(() => {
        this.sleep = undefined;
        const s = this.state;
        if (!(s.music || s.rain || s.fire) && ctx.state === "running")
          void ctx.suspend().catch(() => {});
      }, SLEEP_AFTER_MS);
    }
    if (playing && this.timer === undefined) {
      this.timer = window.setInterval(() => this.schedule(), TICK_MS);
    } else if (!playing && this.timer !== undefined) {
      window.clearInterval(this.timer);
      this.timer = undefined;
    }
    this.listeners.forEach((fn) => fn(this.state));
  }

  /** The track that plays, or would. */
  get current(): Track {
    const list = playlistOf(this.state.playlist);
    return list.tracks[this.state.track % list.tracks.length];
  }

  /** Another playlist, from its first track, playing. */
  choose(playlist: PlaylistId): void {
    this.state = { ...this.state, playlist, track: 0 };
    this.loadTrack();
    this.set({ music: true });
  }

  /** The next track (the playlist goes round), or the one before. */
  skip(by: 1 | -1): void {
    const n = playlistOf(this.state.playlist).tracks.length;
    this.state = { ...this.state, track: (this.state.track + by + n) % n };
    this.loadTrack();
    this.set({ music: true });
  }

  /** Where it was left, from popsicle.json (the page's first moment). */
  restore(): void {
    prefs()
      .then((store) =>
        store.get<{ playlist?: string; track?: number }>(MUSIC_KEY),
      )
      .then((saved) => {
        if (!saved || this.state.music) return;
        const list = PLAYLISTS.find((p) => p.id === saved.playlist);
        if (!list) return;
        this.state = {
          ...this.state,
          playlist: list.id,
          track: Math.max(
            0,
            Math.min(list.tracks.length - 1, saved.track ?? 0),
          ),
        };
        this.listeners.forEach((fn) => fn(this.state));
      })
      .catch(() => {});
  }

  private save() {
    const { playlist, track } = this.state;
    prefs()
      .then((store) => store.set(MUSIC_KEY, { playlist, track }))
      .catch(() => {});
  }

  /** The player plays or pauses with `music`. */
  private follow() {
    const player = this.player;
    if (!player) return;
    if (this.state.music) {
      if (!player.src) this.loadTrack();
      void player.play().catch(() => {});
    } else player.pause();
  }

  private loadTrack() {
    const player = this.player;
    if (!player) return;
    player.src = `${MUSIC_URL}/${this.current.file}`;
    this.save();
  }

  /** Quiet while a dictation records (the mic would hear it). */
  duck(on: boolean): void {
    this.ducked = on;
    if (this.ctx) this.applyMaster(this.ctx.currentTime);
  }

  private applyMaster(t: number) {
    const v = this.ducked ? 0 : this.state.volume * 0.9;
    this.master.gain.cancelScheduledValues(t);
    this.master.gain.setTargetAtTime(v, t, 0.12);
  }

  private fade(node: GainNode, to: number, t: number) {
    node.gain.cancelScheduledValues(t);
    node.gain.setTargetAtTime(to, t, 0.35);
  }

  private ensure() {
    if (this.ctx) {
      if (this.ctx.state === "suspended") void this.ctx.resume();
      return;
    }
    const ctx = new AudioContext();
    this.ctx = ctx;
    this.master = ctx.createGain();
    this.master.gain.value = 0;
    this.master.connect(ctx.destination);
    this.musicBus = this.bus(this.master);
    this.rainBus = this.bus(this.master);
    this.fireBus = this.bus(this.master);
    this.noise = this.makeNoise(4);
    this.startRain();
    this.startFireBed();
    // The playlists: an audio element through the music bus, so the
    // volume and the quiet while dictating reach it too.
    const player = new Audio();
    player.preload = "auto";
    player.addEventListener("ended", () => this.skip(1));
    ctx.createMediaElementSource(player).connect(this.musicBus);
    this.player = player;
  }

  private bus(to: AudioNode): GainNode {
    const g = this.ctx!.createGain();
    g.gain.value = 0;
    g.connect(to);
    return g;
  }

  private makeNoise(seconds: number): AudioBuffer {
    const ctx = this.ctx!;
    const buffer = ctx.createBuffer(
      1,
      ctx.sampleRate * seconds,
      ctx.sampleRate,
    );
    const data = buffer.getChannelData(0);
    // Pinkish: a little memory makes it softer than white noise.
    let last = 0;
    for (let i = 0; i < data.length; i++) {
      last = 0.97 * last + 0.03 * (Math.random() * 2 - 1);
      data[i] = last * 6 + (Math.random() * 2 - 1) * 0.15;
    }
    return buffer;
  }

  private loop(buffer: AudioBuffer, to: AudioNode): AudioBufferSourceNode {
    const src = this.ctx!.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.connect(to);
    src.start();
    return src;
  }

  /** The recording, looped without a seam; the old made-up rain only if
   * it can't be read. */
  private startRain() {
    const ctx = this.ctx!;
    fetch(RAIN_URL)
      .then((r) => {
        if (!r.ok) throw new Error(`rain: ${r.status}`);
        return r.arrayBuffer();
      })
      .then((bytes) => ctx.decodeAudioData(bytes))
      .then((buffer) => {
        const g = ctx.createGain();
        g.gain.value = 1.4;
        g.connect(this.rainBus);
        this.loop(seamless(ctx, buffer, RAIN_SEAM), g);
      })
      .catch(() => {
        const hp = ctx.createBiquadFilter();
        hp.type = "highpass";
        hp.frequency.value = 500;
        const lp = ctx.createBiquadFilter();
        lp.type = "lowpass";
        lp.frequency.value = 5200;
        hp.connect(lp).connect(this.rainBus);
        this.loop(this.noise, hp);
      });
  }

  private startFireBed() {
    const ctx = this.ctx!;
    const lp = ctx.createBiquadFilter();
    lp.type = "lowpass";
    lp.frequency.value = 380;
    const g = ctx.createGain();
    g.gain.value = 0.5;
    lp.connect(g).connect(this.fireBus);
    this.loop(this.noise, lp);
  }

  private schedule() {
    const ctx = this.ctx;
    if (!ctx) return;
    const horizon = ctx.currentTime + AHEAD;
    if (this.state.fire) {
      if (this.nextCrackle < ctx.currentTime)
        this.nextCrackle = ctx.currentTime;
      while (this.nextCrackle < horizon) {
        this.pop(this.nextCrackle);
        this.nextCrackle += 0.08 + Math.random() * 0.6;
      }
    }
  }

  private env(
    at: number,
    peak: number,
    attack: number,
    length: number,
  ): GainNode {
    const g = this.ctx!.createGain();
    g.gain.setValueAtTime(0.0001, at);
    g.gain.exponentialRampToValueAtTime(peak, at + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, at + length);
    return g;
  }

  private burst(
    at: number,
    peak: number,
    length: number,
    type: BiquadFilterType,
    freq: number,
    to: AudioNode,
  ) {
    const ctx = this.ctx!;
    const src = ctx.createBufferSource();
    src.buffer = this.noise;
    const f = ctx.createBiquadFilter();
    f.type = type;
    f.frequency.value = freq;
    const g = this.env(at, peak, 0.003, length);
    src.connect(f).connect(g).connect(to);
    const offset = Math.random() * (this.noise.duration - 1);
    src.start(at, offset);
    src.stop(at + length + 0.05);
  }

  /** A crackle of the fire. */
  private pop(at: number) {
    const peak = 0.05 + Math.random() * 0.25;
    this.burst(
      at,
      peak,
      0.01 + Math.random() * 0.03,
      "highpass",
      1800 + Math.random() * 2500,
      this.fireBus,
    );
  }
}

/**
 * `buffer` made to loop without a seam: the silence an encoder leaves at
 * its ends cut, and its last `seconds` faded into its first (equal power),
 * so the end runs straight into the start.
 */
function seamless(
  ctx: BaseAudioContext,
  buffer: AudioBuffer,
  seconds: number,
): AudioBuffer {
  const first = buffer.getChannelData(0);
  let from = 0;
  let to = first.length;
  while (from < to && Math.abs(first[from]) < 1e-4) from++;
  while (to > from && Math.abs(first[to - 1]) < 1e-4) to--;
  const length = to - from;
  const fade = Math.min(Math.floor(seconds * buffer.sampleRate), length >> 2);
  const out = ctx.createBuffer(
    buffer.numberOfChannels,
    length - fade,
    buffer.sampleRate,
  );
  for (let c = 0; c < buffer.numberOfChannels; c++) {
    const src = buffer.getChannelData(c).subarray(from, to);
    const dst = out.getChannelData(c);
    for (let i = 0; i < fade; i++) {
      const k = i / fade;
      dst[i] =
        src[i] * Math.sin((k * Math.PI) / 2) +
        src[length - fade + i] * Math.cos((k * Math.PI) / 2);
    }
    dst.set(src.subarray(fade, length - fade), fade);
  }
  return out;
}

const playlistOf = (id: PlaylistId) =>
  PLAYLISTS.find((p) => p.id === id) ?? PLAYLISTS[0];

/** One for the page: the Freezer's controls and the bar's dictations share it. */
export const cozyAudio = new CozyAudio();
cozyAudio.restore();
