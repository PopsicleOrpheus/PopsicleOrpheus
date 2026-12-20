/*
 * The opening's film (intro.rs, Intro.ts): a small 3D fridge with the logo
 * on its freezer door and a sticker for each trophy won; the door opens in a
 * puff of cold once the speech model is ready, Popsicle (brand/popsicle3d.ts,
 * in the look and clothes chosen) hops out, waves and melts into a puddle
 * of its color, the stick left standing in it. Where the puddle and the
 * stick are on the screen is handed on (the "bar" cue): the page takes them
 * to the bar from there.
 */
import * as THREE from "three";
import {
  Popsicle,
  TALL,
  type Pose,
  lightScene,
  makeRenderer,
} from "@/popsicle/brand/popsicle3d";
import { look3d } from "@/popsicle/brand/popsicle3dLooks";
import type { BrandId } from "@/popsicle/brand/themes";
import type { WearId } from "@/popsicle/brand/wear";
import { FRIDGE, makeFridge } from "@/popsicle/brand/fridge3d";

const canvas = document.getElementById("stage") as HTMLCanvasElement;
const renderer = makeRenderer(canvas);
renderer.shadowMap.enabled = false;
const scene = new THREE.Scene();
lightScene(scene, renderer);
const cam = new THREE.PerspectiveCamera(32, 16 / 9, 0.1, 100);

function resize() {
  const w = canvas.clientWidth;
  const h = canvas.clientHeight;
  renderer.setSize(w, h, false);
  cam.aspect = w / h;
  cam.updateProjectionMatrix();
}
new ResizeObserver(resize).observe(canvas);

const { W, FLOOR, TOP, SPLIT, FRONT } = FRIDGE;
const {
  fridge,
  fridgeMats,
  frostMat,
  freezerDoor,
  coldLight,
  insideMat,
  snowCap,
  trophyStickers,
  puffTex,
  puff,
  puffs,
  stepPuffs,
} = makeFridge(scene);

const flakes: THREE.Sprite[] = [];
let december = false;
function stepFlakes(dt: number) {
  if (december && flakes.length < 40 && Math.random() < 0.5) {
    const f = new THREE.Sprite(
      new THREE.SpriteMaterial({
        map: puffTex,
        transparent: true,
        depthWrite: false,
        opacity: 0.8,
      }),
    );
    f.scale.setScalar(0.06 + Math.random() * 0.06);
    f.position.set((Math.random() - 0.5) * 9, 4.5, (Math.random() - 0.5) * 3);
    scene.add(f);
    flakes.push(f);
  }
  for (let i = flakes.length - 1; i >= 0; i--) {
    const f = flakes[i];
    f.position.y -= dt * 0.7;
    f.position.x += Math.sin(f.position.y * 2 + i) * dt * 0.2;
    if (f.position.y < FLOOR || !december) {
      scene.remove(f);
      flakes.splice(i, 1);
    }
  }
}

/* ---------------- Popsicle ---------------- */

const pop = new Popsicle();
pop.setAnchor("feet");
pop.root.rotation.y = 0.28;
pop.root.visible = false;
scene.add(pop.root);
const HERO = 1.5; // its height on the floor, in scene units

/* Melting: drawn bent in its vertex shader (its parts stay as they are).
   The top comes down, sagging most, and what comes down spreads out on the
   floor, the lowest the most, with a wobbly edge; at 1 it's flat. The stick
   is wood: it stays standing, and the ice slides down it. Sinking it through
   the floor (before, 29 Nov) looked like falling down a hole. */
const melt = {
  uMelt: { value: 0 },
  uFloor: { value: FLOOR },
  uCenter: { value: new THREE.Vector2() },
  uTall: { value: HERO },
  uTime: { value: 0 },
};
const MELT_VERTEX = /* glsl */ `
vec4 mvPosition = vec4( transformed, 1.0 );
#ifdef USE_INSTANCING
  mvPosition = instanceMatrix * mvPosition;
#endif
vec4 meltW = modelMatrix * mvPosition;
if ( uMelt > 0.0 ) {
  float h = clamp( ( meltW.y - uFloor ) / uTall, 0.0, 1.3 );
  float hn = h * ( 1.0 - uMelt ) * ( 1.0 - 0.4 * uMelt * h );
  vec2 d = meltW.xz - uCenter;
  float low = 1.0 - min( hn, 1.0 );
  float spread = 1.0 + uMelt * ( 0.3 + 1.6 * low * low );
  float wob = 1.0 + 0.1 * uMelt * sin( atan( d.y, d.x ) * 5.0 + uTime * 2.5 + h * 7.0 );
  // Far out (the arms) it's held in, so it all ends inside the puddle.
  float far = length( d ) * spread * wob;
  float held = far < 0.6 ? far : 0.6 + ( far - 0.6 ) * 0.35 / ( 0.35 + far - 0.6 );
  meltW.xz = uCenter + d * ( held / max( length( d ), 1e-4 ) );
  meltW.y = uFloor + 0.02 + hn * uTall;
}
mvPosition = viewMatrix * meltW;
gl_Position = projectionMatrix * mvPosition;
`;
function meltable(m: THREE.Material) {
  if (m.userData.melts || (m as THREE.ShaderMaterial).isShaderMaterial) return;
  m.userData.melts = true;
  m.onBeforeCompile = (shader) => {
    Object.assign(shader.uniforms, melt);
    shader.vertexShader =
      "uniform float uMelt;\nuniform float uFloor;\nuniform vec2 uCenter;\nuniform float uTall;\nuniform float uTime;\n" +
      shader.vertexShader.replace("#include <project_vertex>", MELT_VERTEX);
  };
  m.customProgramCacheKey = () => "popsicle-melt";
  m.needsUpdate = true;
}
/** Everything it has on now melts, but the stick (with outlines of its
 * own: the dark one is shared with the body's). */
function makeMeltable() {
  const wood = new Set<THREE.Object3D>();
  for (const part of pop.stickParts) part.traverse((o) => wood.add(o));
  pop.root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (!mesh.isMesh) return;
    if (wood.has(o)) {
      if (!mesh.userData.ownMat) {
        mesh.userData.ownMat = true;
        mesh.material = (mesh.material as THREE.Material).clone();
      }
      return;
    }
    const m = mesh.material;
    for (const x of Array.isArray(m) ? m : [m]) meltable(x);
  });
}

// The puddle: its color, glossy, with a wobbly edge.
const puddleMat = new THREE.MeshPhysicalMaterial({
  color: 0x0e0e12,
  roughness: 0.35,
  clearcoat: 0.4,
  clearcoatRoughness: 0.2,
  envMapIntensity: 0.2,
  transparent: true,
  opacity: 1,
});
const puddleShape = new THREE.Shape();
for (let i = 0; i <= 64; i++) {
  const a = (i / 64) * Math.PI * 2;
  const r = 1 + 0.07 * Math.sin(a * 3 + 0.5) + 0.05 * Math.sin(a * 5 + 2);
  if (i === 0) puddleShape.moveTo(r * Math.cos(a), r * Math.sin(a));
  else puddleShape.lineTo(r * Math.cos(a), r * Math.sin(a));
}
const puddle = new THREE.Mesh(new THREE.ShapeGeometry(puddleShape), puddleMat);
puddle.rotation.x = -Math.PI / 2;
puddle.visible = false;
scene.add(puddle);
// Its size at the end (scene units, across and front to back): about what
// the melted body covers.
const PUDDLE_X = 0.8;
const PUDDLE_Z = 0.55;
const drips: { m: THREE.Mesh; v: number }[] = [];
const dripGeo = new THREE.SphereGeometry(0.05, 12, 10);
function drip(x: number, y: number, z: number) {
  const m = new THREE.Mesh(dripGeo, puddleMat);
  m.position.set(x, y, z);
  m.scale.set(1, 1.4, 1);
  scene.add(m);
  drips.push({ m, v: 0 });
}

/* ---------------- the film ---------------- */

const ease = (t: number) => (t < 0 ? 0 : t > 1 ? 1 : t * t * (3 - 2 * t));
const easeOut = (t: number) => 1 - Math.pow(1 - Math.min(1, Math.max(0, t)), 3);
const lerp = (a: number, b: number, k: number) => a + (b - a) * k;

type Cue = (name: string, data?: unknown) => void;
let cue: Cue = () => {};
let time = 0;
let speed = 1;
let evening = false;
/** When the speech model was ready (film time); the door waits for it. */
let readyAt = -1;
let isReady: () => boolean = () => true;
/** The door opens anyway after this long: the model goes on warming up
 * behind the film (a slow first dictation is better than a long wait). */
const LONGEST = 3;
/** "Popsicle is waking up" only when the wait gets this long. */
const WAKING_AT = 1.6;
let running = false;
let fired = new Set<string>();
/* Two acts, when something has to be asked (the welcome, a permission
   missing; intro.rs): Popsicle stays out beside the fridge, talking, while a
   sheet asks it (main.ts), and melts into the bar only on `act2()`. One act
   otherwise, as before: the melt follows the wave. */
let twoActs = false;
/** The speech model's first phrase is done (main.ts asks intro.rs): until
 * then Popsicle stays beside the fridge, then melts. */
let isWarmed: () => boolean = () => true;
/** Since when Popsicle waits for it (film time), -1: not waiting. */
let drowsySince = -1;
/** It waits at most this long, then melts anyway. */
const WARM_WAIT = 25;
/** Film time act 2 began at (the wave before melting). */
let act2At = Infinity;
/** What Popsicle does while act 1 waits. */
let held: Pose | null = null;
/** Where Popsicle looks meanwhile: the sheet, on its right. */
let gaze = { x: 0.9, y: 0.15 };
/** Camera moved right (scene units) in two acts: the fridge and Popsicle a
 * little left of the middle, the sheet beside them. */
let shift = 0;
const LAND = new THREE.Vector3(1.6, FLOOR, 1.5);
// Far enough that the fridge is about a third of the screen's height.
const CAM_FROM = 31;
const CAM_TO = 28.5;

/* How smooth the film is, phase by phase (the phase is the last cue: hum,
   open, jump, land…): the time between two frames of the page, told to
   main.ts as a "frames" cue when the phase ends, which writes it in the log
   ("Popsicle intro (page): frames …"). A frame is slow when it took more
   than 1.7 times the phase's median: one or more frames of the screen
   missed. While asking it draws 15 times a second on purpose, but the
   page's frames are still measured. */
const meter = {
  phase: "start",
  gaps: [] as number[],
  push(ms: number) {
    this.gaps.push(ms);
  },
  next(phase: string) {
    this.flush();
    this.phase = phase;
  },
  flush() {
    const g = this.gaps;
    this.gaps = [];
    if (g.length < 2) return;
    const sorted = [...g].sort((a, b) => a - b);
    const median = sorted[sorted.length >> 1];
    const total = g.reduce((s, v) => s + v, 0);
    const slow = g.filter((v) => v > median * 1.7);
    const lost = slow.reduce((s, v) => s + Math.round(v / median) - 1, 0);
    // When in the phase the worst frame came (ms from its start).
    const worstAt = g.indexOf(sorted[sorted.length - 1]);
    const at = g.slice(0, worstAt).reduce((s, v) => s + v, 0);
    cue(
      "frames",
      `${this.phase}: ${g.length} in ${(total / 1000).toFixed(1)} s ` +
        `(${Math.round((g.length * 1000) / total)} fps, median ` +
        `${median.toFixed(1)} ms), ${slow.length} slow (${lost} frames ` +
        `missed), worst ${Math.round(sorted[sorted.length - 1])} ms ` +
        `at +${Math.round(at)} ms`,
    );
  },
};

function once(name: string, fn: () => void) {
  if (fired.has(name)) return;
  fired.add(name);
  fn();
}

function reset() {
  time = 0;
  drowsySince = -1;
  asking = false;
  fired = new Set();
  freezerDoor.rotation.y = 0;
  fridge.visible = true;
  fridge.position.set(0, 0, 0);
  fridge.scale.setScalar(1);
  for (const m of fridgeMats) {
    m.transparent = true;
    m.opacity = m === frostMat ? 0 : 1;
  }
  coldLight.intensity = 0;
  coldLight.color.set(evening ? 0xffc98a : 0x9fdcff);
  insideMat.m?.color.set(evening ? 0xffe0b8 : 0xffffff);
  pop.root.visible = false;
  pop.root.scale.setScalar(0.001);
  pop.root.rotation.set(0, 0.28, 0);
  pop.pose = "idle";
  melt.uMelt.value = 0;
  puddle.visible = false;
  puddleMat.opacity = 1;
  for (const d of drips) scene.remove(d.m);
  drips.length = 0;
  for (const p of puffs) scene.remove(p.s);
  puffs.length = 0;
  cam.position.set(shift, 0.3, CAM_FROM);
  cam.lookAt(shift, -0.2, 0);
  act2At = Infinity;
  held = null;
}

/** The timeline (seconds): `t` is film time, the door waiting until
 * `ready` (the speech model loaded and warmed up). */
function frame(dt: number) {
  const t = time;
  // 0 → 0.8: the fridge comes up out of the dark, humming.
  renderer.toneMappingExposure = 0.3 + 0.65 * ease(t / 0.7);
  if (readyAt < 0 && (isReady() || t > LONGEST)) {
    readyAt = t;
    // Its own phase in the log ("frames ready"): from the model ready to
    // the door opening.
    if (t > 0) cue("ready");
  }
  const waiting = readyAt < 0;
  const openAt = waiting ? Infinity : Math.max(0.8, readyAt);
  if (t < openAt) {
    fridge.position.x = t > 0.3 ? Math.sin(t * 60) * 0.005 : 0;
    frostMat.opacity = waiting
      ? Math.min(0.7, Math.max(0, (t - 0.9) / 5))
      : frostMat.opacity;
    once("hum", () => cue("hum"));
    if (waiting && t > WAKING_AT) once("waking", () => cue("waking"));
  }
  const dolly = ease(Math.min(1, t / (Math.min(openAt, t + 1) + 1.0)));
  cam.position.set(
    lerp(0, 0.3, dolly) + shift,
    lerp(0.3, 0.1, dolly),
    lerp(CAM_FROM, CAM_TO, dolly),
  );
  // The door: a click, then open with a little puff of cold.
  const o = t - openAt;
  if (o >= 0) {
    once("open", () => {
      cue("open");
      puff(6);
    });
    frostMat.opacity = Math.max(0, frostMat.opacity - dt * 1.5);
    const swing =
      o < 0.1 ? -0.04 * (o / 0.1) : -1.8 * easeOut((o - 0.1) / 0.45);
    freezerDoor.rotation.y = swing;
    coldLight.intensity = 5 * ease(o / 0.35);
  }
  // Popsicle peeks out (0.3), jumps down (0.6 → 1.1), lands.
  const P0 = new THREE.Vector3(0.15, SPLIT + 0.08, FRONT + 0.35);
  // Until it peeks out, Popsicle is drawn already, a thousandth of its size
  // where it will peek from: what its first frame on screen costs comes at
  // the start, in the dark, not as it comes out of the door (8 Dec: a pause
  // of 100–135 ms at every opening, always 300 ms into the door).
  if (o <= 0.3) {
    pop.root.visible = true;
    pop.root.position.copy(P0);
    pop.root.scale.setScalar(0.001);
    pop.pose = "happy";
  }
  if (o > 0.3) {
    pop.root.visible = true;
    const peek = ease((o - 0.3) / 0.25);
    const jump = (o - 0.6) / 0.5;
    if (jump < 0) {
      pop.root.position.copy(P0);
      pop.root.scale.setScalar(Math.max(0.001, (0.62 / TALL) * peek));
      pop.pose = "happy";
    } else if (jump < 1) {
      const k = ease(jump);
      pop.root.position.set(
        lerp(P0.x, LAND.x, k),
        lerp(P0.y, LAND.y, k) + Math.sin(k * Math.PI) * 1.1,
        lerp(P0.z, LAND.z, k),
      );
      pop.root.scale.setScalar(lerp(0.62, HERO, k) / TALL);
      pop.root.rotation.z = -Math.sin(k * Math.PI) * 0.35;
      pop.pose = "fall";
      once("jump", () => cue("jump"));
    } else {
      pop.root.position.copy(LAND);
      pop.root.rotation.z = 0;
      once("land", () => {
        pop.land(0.9);
        cue("land");
      });
    }
  }
  // A wave (1.1 → 1.7), the fridge going behind it. In two acts the wave
  // is longer, then Popsicle waits (`held`) until act 2.
  const w1 = o - 1.1;
  // In one act: on into the melt, or, the speech model still getting
  // ready, a wait beside the fridge first (calm, drawn few times a second)
  // with «Just a moment…» (main.ts).
  if (!twoActs && act2At === Infinity && w1 >= 0) {
    if (drowsySince < 0 && isWarmed()) act2At = t - w1;
    else if (drowsySince < 0) {
      drowsySince = t;
      cue("drowsy");
    } else if (isWarmed() || t - drowsySince > WARM_WAIT) {
      act2At = t;
      cue("awake");
    }
  }
  const w = t >= act2At ? t - act2At : Math.min(w1, 0.14);
  asking = t < act2At && w1 >= 1.4;
  if (t < act2At) {
    if (w1 > 0 && w1 < 1.4) pop.pose = "wave";
    else if (w1 >= 1.4) pop.pose = held ?? "idle";
    if (w1 > 0.2) pop.look = gaze;
  } else if (w > 0 && w < 0.6) {
    pop.pose = "wave";
    pop.look = { x: 0, y: 0 };
  }
  if (w > 0.15) {
    const gone = ease((w - 0.15) / 0.45);
    for (const m of fridgeMats) if (m !== frostMat) m.opacity = 1 - gone;
    fridge.scale.setScalar(1 - 0.08 * gone);
    fridge.visible = gone < 1;
  }
  // It melts (1.7 → 2.7): it sags and spreads into a puddle of its color,
  // the stick left standing in it.
  const m = w - 0.6;
  if (m > 0) {
    pop.pose = m < 0.35 ? "worried" : "happy";
    const k = ease(m / MELT);
    melt.uMelt.value = k;
    melt.uTime.value = m;
    melt.uCenter.value.set(LAND.x, LAND.z);
    pop.root.position.copy(LAND);
    pop.root.rotation.z = 0;
    const r = ease((k - 0.1) / 0.8);
    puddle.visible = r > 0;
    puddle.position.set(LAND.x, FLOOR + 0.006, LAND.z + 0.05);
    puddle.scale.set(0.12 + r * PUDDLE_X, 0.12 + r * PUDDLE_Z, 1);
    if (k > 0.1 && k < 0.8 && Math.random() < 0.25)
      drip(
        LAND.x + (Math.random() - 0.5) * 0.7,
        FLOOR + HERO * 0.55 * (1 - k),
        LAND.z + 0.25,
      );
    once("melt", () => cue("melt"));
    if (k >= 1) {
      once("puddle", () => cue("bar", handOff()));
      pop.root.visible = false;
      puddleMat.opacity = Math.max(0, puddleMat.opacity - dt * 6);
    }
  }
  for (let i = drips.length - 1; i >= 0; i--) {
    const d = drips[i];
    d.v -= 9 * dt;
    d.m.position.y += d.v * dt;
    if (d.m.position.y < FLOOR) {
      scene.remove(d.m);
      drips.splice(i, 1);
    }
  }
  cam.lookAt(
    lerp(0, LAND.x * 0.4, ease(w / 0.8)) + shift,
    lerp(-0.2, FLOOR + 1.2, ease(w / 0.8)),
    0.3,
  );
  stepPuffs(dt);
  pop.update(dt);
  renderer.render(scene, cam);
  tellHot();
}

/** How long it takes to melt (seconds). */
const MELT = 1.0;

/** Where the puddle and the stick are on the page, as the 3D ones go: the
 * page's own take over there (main.ts). */
function handOff() {
  const r = canvas.getBoundingClientRect();
  const px = (v: THREE.Vector3) => {
    v.project(cam);
    return {
      x: r.left + ((v.x + 1) / 2) * r.width,
      y: r.top + ((1 - v.y) / 2) * r.height,
    };
  };
  const at = puddle.position;
  const c = px(at.clone());
  const sx = PUDDLE_X + 0.12;
  const sz = PUDDLE_Z + 0.12;
  const left = px(new THREE.Vector3(at.x - sx, at.y, at.z));
  const right = px(new THREE.Vector3(at.x + sx, at.y, at.z));
  const back = px(new THREE.Vector3(at.x, at.y, at.z - sz));
  const front = px(new THREE.Vector3(at.x, at.y, at.z + sz));
  const wood = new THREE.Box3();
  for (const part of pop.stickParts)
    wood.union(new THREE.Box3().setFromObject(part));
  const top = px(new THREE.Vector3(LAND.x, wood.max.y, LAND.z));
  const foot = px(new THREE.Vector3(LAND.x, wood.min.y, LAND.z));
  return {
    x: c.x,
    y: c.y,
    w: Math.abs(right.x - left.x),
    h: Math.max(4, Math.abs(front.y - back.y)),
    color: `#${puddleMat.color.getHexString()}`,
    stick: {
      x: (top.x + foot.x) / 2,
      y: (top.y + foot.y) / 2,
      h: Math.abs(foot.y - top.y),
    },
  };
}

/* Where the fridge (and Popsicle, out of it) is on the page: the only
   place the opening takes clicks (intro.rs lets the rest go through). */
const box = new THREE.Box3();
const part = new THREE.Box3();
const corner = new THREE.Vector3();
let hotTold = "";
let hotEvery = 0;
function tellHot() {
  if (++hotEvery % 6) return;
  box.makeEmpty();
  for (const o of [fridge, pop.root])
    if (o.visible) box.union(part.setFromObject(o));
  let rect = { x: 0, y: 0, width: 0, height: 0 };
  if (!box.isEmpty()) {
    const w = canvas.clientWidth;
    const h = canvas.clientHeight;
    let x0 = Infinity;
    let y0 = Infinity;
    let x1 = -Infinity;
    let y1 = -Infinity;
    for (let i = 0; i < 8; i++) {
      corner
        .set(
          i & 1 ? box.max.x : box.min.x,
          i & 2 ? box.max.y : box.min.y,
          i & 4 ? box.max.z : box.min.z,
        )
        .project(cam);
      const px = ((corner.x + 1) / 2) * w;
      const py = ((1 - corner.y) / 2) * h;
      x0 = Math.min(x0, px);
      x1 = Math.max(x1, px);
      y0 = Math.min(y0, py);
      y1 = Math.max(y1, py);
    }
    rect = { x: x0, y: y0, width: x1 - x0, height: y1 - y0 };
  }
  const key = [rect.x, rect.y, rect.width, rect.height]
    // Told again only once it has moved a few points.
    .map((v) => Math.round(v / 8))
    .join(",");
  if (key === hotTold) return;
  hotTold = key;
  cue("hot", rect);
}

let last = performance.now();
/** Over: nothing more is drawn (the window is kept, hidden, intro.rs). */
let resting = false;
/** Act 1 is over and Popsicle waits beside the fridge for the sheet. */
let asking = false;
/** While asking: drawn this many times a second, not 60. The Mac is
 * busiest then (models loading, System Settings over it), and a still
 * Popsicle breathing doesn't need more. */
const WAITING_FPS = 15;
let drawnAt = 0;
let owed = 0;
function loop(now: number) {
  if (resting) return;
  requestAnimationFrame(loop);
  if (running) meter.push(now - last);
  let dt = Math.min(0.05, (now - last) / 1000) * speed;
  last = now;
  stepFlakes(dt);
  if (!running) {
    renderer.render(scene, cam);
    return;
  }
  if (asking) {
    owed += dt;
    if (now - drawnAt < 1000 / WAITING_FPS) return;
    dt = owed;
  }
  owed = 0;
  drawnAt = now;
  time += dt;
  frame(dt);
  if (act2At < Infinity && time - act2At > 6) {
    running = false;
    meter.flush();
  }
}
requestAnimationFrame(loop);
resize();
reset();
renderer.render(scene, cam);

export type FridgeOpts = {
  /** The speech model's first phrase is done: Popsicle can melt (one act;
   * in two, main.ts waits for it before `act2()`). */
  warmed?: () => boolean;
  /** Something to ask (main.ts): two acts, Popsicle waits beside the
   * fridge until `act2()`. */
  ask?: boolean;
  look?: BrandId;
  wear?: WearId[];
  stickers?: number;
  evening?: boolean;
  december?: boolean;
};

export const fridgeFilm = {
  /** Plays it; `ready` says when the speech model is ready. */
  play(opts: FridgeOpts, onCue: Cue, ready: () => boolean) {
    twoActs = !!opts.ask;
    shift = twoActs ? 2.4 : 0;
    isWarmed = opts.warmed ?? (() => true);
    evening = !!opts.evening;
    december = !!opts.december;
    snowCap.visible = december;
    speed = 1;
    const look = look3d(opts.look ?? "original");
    pop.setLook(look);
    pop.wear(opts.wear ?? []);
    makeMeltable();
    puddleMat.color.set(look.color);
    trophyStickers.forEach((d, i) => (d.visible = i < (opts.stickers ?? 0)));
    reset();
    // Everything that shows later (Popsicle, its puddle, the cold puff)
    // prepared for the GPU now, while the fridge only hums: prepared as
    // it first showed, the film stuttered right as Popsicle came out.
    pop.root.visible = true;
    puddle.visible = true;
    puff(1);
    renderer.compile(scene, cam);
    pop.root.visible = false;
    puddle.visible = false;
    isReady = ready;
    readyAt = -1;
    meter.gaps = [];
    meter.phase = "start";
    cue = (name, data) => {
      if (name !== "hot" && name !== "frames") meter.next(name);
      onCue(name, data);
    };
    running = true;
  },
  /** Act 2: Popsicle waves and melts into the bar. */
  act2() {
    if (act2At === Infinity) act2At = Math.max(time, 2.2);
  },
  /** The pose Popsicle keeps while act 1 waits (null: still). */
  hold(pose: Pose | null) {
    held = pose;
  },
  /** Where Popsicle looks while act 1 waits (-1…1, up is positive). */
  gazeAt(x: number, y: number) {
    gaze = { x, y };
  },
  /** Over: it stops drawing; its window hides and is kept for the next
   * time, when the page loads again. */
  rest() {
    if (running) meter.flush();
    running = false;
    resting = true;
  },
  /** Skipped: nothing more of it. */
  skip() {
    if (running) meter.flush();
    running = false;
    cue("hot", { x: 0, y: 0, width: 0, height: 0 });
    fridge.visible = false;
    pop.root.visible = false;
    puddle.visible = false;
    december = false;
    for (const p of puffs) scene.remove(p.s);
    puffs.length = 0;
  },
};
