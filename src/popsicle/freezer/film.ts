import * as THREE from "three";
import { lightScene } from "@/popsicle/brand/popsicle3d";
import { FRIDGE, makeFridge } from "@/popsicle/brand/fridge3d";

/*
 * The way into the Freezer, as one movement (Giacomo, 26 Nov; tried first
 * on a page of its own): the bar has gone into its Freezer key; there a
 * small 3D freezer is born (the opening's fridge, brand/fridge3d.ts), grows,
 * rises turning toward you, opens its door while still rising and comes on
 * until the room behind its door is exactly the Freezer's room. The room is
 * the real one (the page's `.fz-room`, Popsicle and all): each frame it is
 * laid on the plane behind the door with a CSS matrix, between two canvases
 * of the same scene, the fridge behind it and its door in front. Closing is
 * the same backwards.
 */

const { W, FLOOR, TOP, SPLIT, FRONT } = FRIDGE;
/** The fridge, feet to top. */
const HEIGHT = TOP - FLOOR;
/** The freezer's compartment behind the door, where the room goes. */
const BOX_W = W - 0.32;
const BOX_H = TOP - SPLIT - 0.32;
const INSIDE_Y = (TOP + SPLIT) / 2 - 0.02;
const INSIDE_Z = FRONT + 0.005;

/** On the key, risen over it, inside (seconds). */
const BORN = 0;
const RISEN = 0.42;
const INSIDE = 1.05;
/** The door opens while it rises. */
const DOOR = 0.3;
const DOOR_LEN = 0.38;
/** Popsicle turns round in its armchair and waves as you come in. */
const GREET = 0.62;
/** Out a little faster than in. */
const OUT_SPEED = 1.15;

export type FilmCue = "greet" | "inside" | "closed";

/** Where it goes, in page points: the key it's born on, and the room it
 * becomes (the part of `.fz-room` above the base). */
export interface FilmPlace {
  keyX: number;
  keyY: number;
  keyH: number;
  room: { x: number; y: number; w: number; h: number };
}

type Key = { t: number; s: number; x: number; y: number; r: number };

/** Hermite through the keys, the middle one passed at speed (no stop). */
function along(keys: Key[], t: number, f: (k: Key) => number) {
  if (t <= keys[0].t) return f(keys[0]);
  const n = keys.length - 1;
  if (t >= keys[n].t) return f(keys[n]);
  let i = 0;
  while (t > keys[i + 1].t) i++;
  const a = keys[i];
  const b = keys[i + 1];
  const slope = (j: number) =>
    j === 0 || j === n
      ? 0
      : (f(keys[j + 1]) - f(keys[j - 1])) / (keys[j + 1].t - keys[j - 1].t);
  const h = b.t - a.t;
  const u = (t - a.t) / h;
  const u2 = u * u;
  const u3 = u2 * u;
  return (
    (2 * u3 - 3 * u2 + 1) * f(a) +
    (u3 - 2 * u2 + u) * h * slope(i) +
    (-2 * u3 + 3 * u2) * f(b) +
    (u3 - u2) * h * slope(i + 1)
  );
}

const clamp01 = (x: number) => Math.min(1, Math.max(0, x));

export class FreezerFilm {
  private readonly renderer: THREE.WebGLRenderer;
  private readonly scene = new THREE.Scene();
  private readonly cam = new THREE.OrthographicCamera(0, 1, 0, -1, -5000, 5000);
  private readonly parts: ReturnType<typeof makeFridge>;
  private readonly back: CanvasRenderingContext2D | null;
  private readonly front: CanvasRenderingContext2D | null;
  private keys: Key[] = [];
  private place: FilmPlace | null = null;
  private target: HTMLElement | null = null;
  /** The plane behind the door the room is laid on, in fridge units. */
  private pw = BOX_W;
  private ph = BOX_H;
  private t = -1;
  private dir = 1;
  private fired = new Set<string>();
  private onCue: (cue: FilmCue) => void = () => {};
  private raf = 0;
  private last = 0;
  private readonly corner = new THREE.Vector3();

  constructor(
    private readonly backCanvas: HTMLCanvasElement,
    private readonly frontCanvas: HTMLCanvasElement,
  ) {
    // Drawn off the page, then copied into the two canvases: one scene, the
    // fridge behind the room, its door in front of it.
    this.renderer = new THREE.WebGLRenderer({
      canvas: document.createElement("canvas"),
      antialias: true,
      alpha: true,
      preserveDrawingBuffer: true,
    });
    this.renderer.setPixelRatio(Math.min(2, window.devicePixelRatio));
    this.renderer.outputColorSpace = THREE.SRGBColorSpace;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 0.95;
    this.renderer.setClearColor(0x000000, 0);
    this.back = backCanvas.getContext("2d");
    this.front = frontCanvas.getContext("2d");
    lightScene(this.scene, this.renderer);
    this.cam.position.z = 2000;
    this.parts = makeFridge(this.scene);
    const { fridgeMats, freezerDoor, coldLight, shelf, snowCap } = this.parts;
    snowCap.visible = false;
    shelf.visible = false;
    coldLight.visible = false;
    for (const m of fridgeMats) m.transparent = true;
    // The freezer's door is the front layer; the lights light both.
    freezerDoor.traverse((o) => o.layers.set(1));
    this.scene.traverse((o) => {
      if ((o as THREE.Light).isLight) o.layers.enableAll();
    });
    // Its materials ready for the graphics card now, not as it first shows.
    this.cam.layers.enableAll();
    this.renderer.compile(this.scene, this.cam);
    this.parts.fridge.visible = false;
  }

  /** Running, either way. */
  get running(): boolean {
    return this.t >= 0;
  }

  /** In: from the key to the room. `target` is `.fz-room`, laid on the
   * door's plane until it's exactly where it is. Already on its way out, it
   * just turns round. */
  play(
    place: FilmPlace,
    target: HTMLElement,
    stickers: number,
    onCue: (cue: FilmCue) => void,
  ) {
    this.onCue = onCue;
    if (this.running && this.dir < 0) {
      this.dir = 1;
      return;
    }
    this.target = target;
    this.plan(place);
    this.fired.clear();
    for (const p of this.parts.puffs) p.s.removeFromParent();
    this.parts.puffs.length = 0;
    this.parts.trophyStickers.forEach((d, i) => (d.visible = i < stickers));
    this.dir = 1;
    this.t = 0;
    this.start();
  }

  /** Out: the room back into the door, the door shut, the freezer down
   * into the key ("closed"). */
  close(place: FilmPlace, target: HTMLElement, onCue: (cue: FilmCue) => void) {
    this.onCue = onCue;
    // No cold puff on the way out.
    this.fired.add("open");
    this.dir = -1;
    if (this.running) return;
    this.target = target;
    this.plan(place);
    this.t = INSIDE;
    this.start();
  }

  /** Stops where it is and clears up (the room back where it belongs). */
  stop() {
    cancelAnimationFrame(this.raf);
    this.t = -1;
    this.clear();
    this.release();
  }

  /** The room back to its own place. */
  private release() {
    if (!this.target) return;
    this.target.style.transform = "";
    this.target.style.transformOrigin = "";
  }

  dispose() {
    this.stop();
    this.renderer.dispose();
  }

  private plan(place: FilmPlace) {
    this.place = place;
    const { room } = place;
    // The plane takes the room's shape, as big as the compartment allows.
    const aspect = room.w / Math.max(1, room.h);
    this.pw = Math.min(BOX_W, BOX_H * aspect);
    this.ph = this.pw / aspect;
    const w = window.innerWidth;
    const h = window.innerHeight;
    this.renderer.setSize(w, h, false);
    const pr = this.renderer.getPixelRatio();
    for (const c of [this.backCanvas, this.frontCanvas]) {
      c.width = Math.round(w * pr);
      c.height = Math.round(h * pr);
    }
    this.cam.left = 0;
    this.cam.right = w;
    this.cam.top = 0;
    this.cam.bottom = -h;
    this.cam.updateProjectionMatrix();
    const s0 = (Math.max(14, place.keyH) * 1.05) / HEIGHT;
    const s1 = Math.min(150, room.h * 0.4) / HEIGHT;
    const s2 = room.w / this.pw;
    const cx = room.x + room.w / 2;
    const cy = room.y + room.h / 2;
    this.keys = [
      // On the key: the fridge's middle on the key's middle.
      {
        t: BORN,
        s: Math.log(s0),
        x: place.keyX,
        y: -place.keyY - ((TOP + FLOOR) / 2) * s0,
        r: -0.7,
      },
      // Risen over it, its feet where the key was.
      {
        t: RISEN,
        s: Math.log(s1),
        x: place.keyX,
        y: -place.keyY - FLOOR * s1 - 6,
        r: -0.25,
      },
      // In: the room behind its door on the Freezer's room.
      { t: INSIDE, s: Math.log(s2), x: cx, y: -cy - INSIDE_Y * s2, r: 0 },
    ];
  }

  private start() {
    this.parts.fridge.visible = true;
    cancelAnimationFrame(this.raf);
    this.last = performance.now();
    this.frame(0);
    this.raf = requestAnimationFrame(this.tick);
  }

  private tick = (now: number) => {
    const dt = Math.min(0.05, (now - this.last) / 1000);
    this.last = now;
    this.t += dt * (this.dir > 0 ? 1 : -OUT_SPEED);
    if (this.dir > 0 && this.t >= INSIDE) {
      this.t = INSIDE;
      this.frame(dt);
      this.t = -1;
      this.clear();
      // Exactly where it belongs.
      this.release();
      this.onCue("inside");
      return;
    }
    if (this.dir < 0 && this.t <= 0) {
      this.t = 0;
      this.frame(dt);
      this.t = -1;
      this.clear();
      this.onCue("closed");
      return;
    }
    this.frame(dt);
    this.raf = requestAnimationFrame(this.tick);
  };

  private once(name: string, fn: () => void) {
    if (this.fired.has(name)) return;
    this.fired.add(name);
    fn();
  }

  private frame(dt: number) {
    const { fridge, fridgeMats, frostMat, freezerDoor, puff, puffs } =
      this.parts;
    const t = Math.min(Math.max(this.t, 0), INSIDE);
    const keys = this.keys;
    fridge.scale.setScalar(Math.exp(along(keys, t, (k) => k.s)));
    fridge.position.set(
      along(keys, t, (k) => k.x),
      along(keys, t, (k) => k.y),
      0,
    );
    fridge.rotation.y = along(keys, t, (k) => k.r);
    // The door, while it's still rising.
    const o = (t - DOOR) / DOOR_LEN;
    if (o > 0) {
      this.once("open", () => {
        puff(5);
        for (const p of puffs) {
          p.s.layers.set(1);
          fridge.add(p.s);
        }
      });
      freezerDoor.rotation.y = -1.9 * (1 - Math.pow(1 - Math.min(1, o), 3));
    } else freezerDoor.rotation.y = 0;
    // Going in, all of it but the room fades: the room is all that's left.
    const fade = clamp01((t - (INSIDE - 0.28)) / 0.26);
    for (const m of fridgeMats) if (m !== frostMat) m.opacity = 1 - fade;
    if (this.dir > 0 && t >= GREET)
      this.once("greet", () => this.onCue("greet"));
    this.parts.stepPuffs(dt);
    for (const p of puffs)
      (p.s.material as THREE.SpriteMaterial).opacity *= 1 - fade;
    fridge.updateMatrixWorld(true);
    this.lay();
    this.draw();
  }

  /** The room on the plane behind the door: its corners, projected (flat
   * camera: a page point is a scene unit, y upside down), make a matrix. */
  private lay() {
    const target = this.target;
    const place = this.place;
    if (!target || !place) return;
    const m = this.parts.fridge.matrixWorld;
    const at = (x: number, y: number) => {
      this.corner.set(x, y, INSIDE_Z).applyMatrix4(m);
      return { x: this.corner.x, y: -this.corner.y };
    };
    const top = INSIDE_Y + this.ph / 2;
    const p00 = at(-this.pw / 2, top);
    const p10 = at(this.pw / 2, top);
    const p01 = at(-this.pw / 2, top - this.ph);
    const { room } = place;
    const a = (p10.x - p00.x) / room.w;
    const b = (p10.y - p00.y) / room.w;
    const c = (p01.x - p00.x) / room.h;
    const d = (p01.y - p00.y) / room.h;
    target.style.transformOrigin = "0 0";
    target.style.transform = `matrix(${a}, ${b}, ${c}, ${d}, ${p00.x - room.x}, ${p00.y - room.y})`;
  }

  private draw() {
    const gl = this.renderer.domElement;
    this.cam.layers.set(0);
    this.renderer.render(this.scene, this.cam);
    if (this.back) {
      this.back.clearRect(0, 0, gl.width, gl.height);
      this.back.drawImage(gl, 0, 0);
    }
    this.cam.layers.set(1);
    this.renderer.render(this.scene, this.cam);
    if (this.front) {
      this.front.clearRect(0, 0, gl.width, gl.height);
      this.front.drawImage(gl, 0, 0);
    }
  }

  /** Done: nothing left on screen, and nothing kept in memory. The three
   * canvases are as big as the window (twice over on a Retina screen,
   * 20–30 MB between them): one pixel until the next film (`plan`). */
  private clear() {
    this.parts.fridge.visible = false;
    for (const c of [this.backCanvas, this.frontCanvas]) {
      c.width = 1;
      c.height = 1;
    }
    this.renderer.setSize(1, 1, false);
  }
}

/* ---- one sweep, rising in and falling out (off with the bar's sounds) ---- */

let audio: AudioContext | null = null;
/** Puts the sweep's audio to sleep after it: running, it worked for ever. */
let sleep: number | undefined;

export function sweep(up: boolean) {
  try {
    audio ??= new AudioContext();
    if (audio.state === "suspended") void audio.resume();
  } catch {
    return;
  }
  const a = audio;
  const t = a.currentTime;
  const dur = up ? 1.0 : 0.9;
  const [from, to] = up ? [380, 2600] : [2600, 380];
  // Air: noise through a band that slides.
  const buf = a.createBuffer(1, Math.floor(a.sampleRate * dur), a.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < data.length; i++) data[i] = Math.random() * 2 - 1;
  const src = a.createBufferSource();
  src.buffer = buf;
  const band = a.createBiquadFilter();
  band.type = "bandpass";
  band.Q.value = 1.1;
  band.frequency.setValueAtTime(from, t);
  band.frequency.exponentialRampToValueAtTime(to, t + dur * 0.85);
  const g = a.createGain();
  g.gain.setValueAtTime(0, t);
  g.gain.linearRampToValueAtTime(0.07, t + dur * 0.35);
  g.gain.exponentialRampToValueAtTime(0.001, t + dur);
  src.connect(band).connect(g).connect(a.destination);
  src.start(t);
  // A soft tone gliding with it.
  const osc = a.createOscillator();
  osc.type = "sine";
  osc.frequency.setValueAtTime(up ? 330 : 660, t);
  osc.frequency.exponentialRampToValueAtTime(up ? 660 : 330, t + dur * 0.8);
  const og = a.createGain();
  og.gain.setValueAtTime(0, t);
  og.gain.linearRampToValueAtTime(0.035, t + 0.08);
  og.gain.exponentialRampToValueAtTime(0.0008, t + dur);
  osc.connect(og).connect(a.destination);
  osc.start(t);
  osc.stop(t + dur + 0.05);
  window.clearTimeout(sleep);
  sleep = window.setTimeout(
    () => void a.suspend().catch(() => {}),
    (dur + 0.5) * 1000,
  );
}
