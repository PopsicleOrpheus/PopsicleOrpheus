import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import { patternMaps, type Look3D } from "./popsicle3dLooks";
import { buildWear, dressed, type WearId } from "./popsicle3dWear";

/*
 * Popsicle in 3D: the logo's black popsicle (glossy body with its six
 * grooves, eyes with glints, the open mouth, the waving arm and the one on
 * the hip, the stick, a dark outline like the drawing), built from simple
 * shapes, with its faces and poses. Tried in docs/mockups (the "Popsicle in
 * 3D" page, 18 Nov); used by the buddy on the screen (buddy/).
 *
 * Units: the body is 1 wide. `FEET` and `HEAD` are the stick's end and the
 * top of the head from the body's center; `TALL` all of it.
 */

export const FEET = 1.31;
export const HEAD = 0.86;
export const TALL = FEET + HEAD;

export type Pose =
  | "wave"
  | "happy"
  | "idle"
  | "peek"
  | "talk"
  | "think"
  | "worried"
  | "dangle"
  | "fall"
  | "hungry"
  | "chew"
  | "sleep"
  // A trophy: a big jump and a spin, arms up.
  | "cheer"
  // Evening: a long yawn, arms stretched up.
  | "yawn"
  // A break after a long while at work: a slow stretch side to side.
  | "stretch"
  // Grumpy, as much as `anger` (0…1): the more you type by hand, the
  // more (popsicle/habits.rs). In steps: frowning brows; red rising up its
  // face and a frown; taps its foot and shakes its fist; all red, shaking,
  // steam from its head.
  | "grumpy";

type ArmName = "rUp" | "rDown" | "rChin" | "lHip" | "lUp" | "lDown";
type MouthName =
  | "smile"
  | "calm"
  | "o"
  | "line"
  | "laugh"
  | "wavy"
  | "grin"
  | "frown";

/**
 * Its everyday smile (docs/mockups/popsicle-sorriso.html; Paolo, 19 Nov:
 * the logo's open grin with teeth, always on, felt a bit unsettling):
 * "logo" the drawing's open mouth with teeth and tongue; "noTeeth" the same
 * without the teeth; "small" a smaller open smile, no teeth; "closed" a
 * closed smile, a curve. Laughing (happy) it always opens, without teeth
 * except in "logo".
 */
export type SmileStyle = "logo" | "noTeeth" | "small" | "closed";
export const SMILE: SmileStyle = "logo";
type EyeName = "open" | "happy" | "closed";

const C = {
  body: 0x222227,
  groove: 0x34343b,
  eye: 0x000000,
  stick: 0xe6bf8e,
  grain: 0xcfa070,
  mouth: 0x5a1220,
  tongue: 0xff6b84,
  lip: 0xe06f86,
  line: 0x060607,
};

const reduce =
  typeof window !== "undefined" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function capsule(w: number, h: number): THREE.Shape {
  const s = new THREE.Shape();
  const r = w / 2;
  s.moveTo(-r, -h / 2 + r);
  s.lineTo(-r, h / 2 - r);
  s.absarc(0, h / 2 - r, r, Math.PI, 0, true);
  s.lineTo(r, -h / 2 + r);
  s.absarc(0, -h / 2 + r, r, 0, Math.PI, true);
  return s;
}

/** The body: round on top, softly squared at the bottom. */
function bodyShape(w: number, h: number, r: number): THREE.Shape {
  const s = new THREE.Shape();
  const hw = w / 2;
  s.moveTo(-hw, -h / 2 + r);
  s.lineTo(-hw, h / 2 - hw);
  s.absarc(0, h / 2 - hw, hw, Math.PI, 0, true);
  s.lineTo(hw, -h / 2 + r);
  s.quadraticCurveTo(hw, -h / 2, hw - r, -h / 2);
  s.lineTo(-hw + r, -h / 2);
  s.quadraticCurveTo(-hw, -h / 2, -hw, -h / 2 + r);
  return s;
}

function extrudeGeo(
  shape: THREE.Shape,
  depth: number,
  bevel: number,
): THREE.ExtrudeGeometry {
  const g = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: bevel > 0,
    bevelThickness: bevel,
    bevelSize: bevel * 0.85,
    bevelSegments: 8,
    curveSegments: 40,
  });
  g.translate(0, 0, -depth / 2);
  return g;
}

const lineMat = new THREE.MeshBasicMaterial({
  color: C.line,
  side: THREE.BackSide,
});

/** A mesh and, behind it, a slightly bigger dark copy: the outline. */
function outlined(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  t = 0.028,
): THREE.Group {
  geo.computeBoundingBox();
  const box = geo.boundingBox ?? new THREE.Box3();
  const c = new THREE.Vector3();
  const size = new THREE.Vector3();
  box.getCenter(c);
  box.getSize(size);
  geo.translate(-c.x, -c.y, -c.z);
  const g = new THREE.Group();
  const hull = new THREE.Mesh(geo, lineMat);
  hull.scale.set(
    1 + (2 * t) / size.x,
    1 + (2 * t) / size.y,
    1 + (2 * t) / Math.max(size.z, 0.2),
  );
  g.add(hull, new THREE.Mesh(geo, mat));
  g.position.copy(c);
  return g;
}

function arm(points: [number, number, number][], mat: THREE.Material) {
  const curve = new THREE.CatmullRomCurve3(
    points.map((p) => new THREE.Vector3(...p)),
  );
  const g = new THREE.Group();
  const end = points[points.length - 1];
  const hand = new THREE.Mesh(new THREE.SphereGeometry(0.098, 20, 16), mat);
  const handHull = new THREE.Mesh(
    new THREE.SphereGeometry(0.122, 20, 16),
    lineMat,
  );
  hand.position.set(...end);
  handHull.position.set(...end);
  g.add(
    new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.11, 14, false), lineMat),
    handHull,
    new THREE.Mesh(new THREE.TubeGeometry(curve, 24, 0.085, 14, false), mat),
    hand,
    new THREE.Mesh(new THREE.SphereGeometry(0.085, 16, 12), mat),
  );
  return g;
}

interface EyeParts {
  open: THREE.Group;
  happy: THREE.Mesh;
  closed: THREE.Mesh;
  glint: THREE.Mesh;
}

export class Popsicle {
  /** Where it's held (`anchor` "head") or stands ("feet"). */
  readonly root = new THREE.Group();
  /** Dangling or leaning: its rotation. */
  readonly swing = new THREE.Group();
  /** At its body's center, swinging with it but not squashed or spun:
   * for what happens around it (popsicle3dFx.ts). */
  readonly center = new THREE.Group();
  private readonly squashG = new THREE.Group();
  private readonly inner = new THREE.Group();
  anchor: "feet" | "head" = "feet";
  pose: Pose = "idle";
  /** How grumpy it is in the "grumpy" pose, 0…1. */
  anger = 0;
  /** Where its eyes look, -1…1 each way (y up). */
  look = { x: 0, y: 0 };
  private lookNow = { x: 0, y: 0 };
  private t = 0;
  /** Time in the current pose (a jump, a yawn play once from its start). */
  private poseT = 0;
  private posed: Pose = "idle";
  private blinkIn = 2.5;
  private blink = 0;
  private squash = 9;
  private squashAmp = 0;
  private eyes = new THREE.Group();
  private eyeParts: EyeParts[] = [];
  private mouth = new THREE.Group();
  private mouths = {} as Record<MouthName, THREE.Object3D>;
  private armR = new THREE.Group();
  private armL = new THREE.Group();
  private arms = {} as Record<ArmName, THREE.Group>;
  private cheekMat = new THREE.MeshBasicMaterial({
    color: 0xff7a95,
    transparent: true,
    opacity: 0,
    depthWrite: false,
  });
  private sweat = new THREE.Group();
  /** Grumpy: the brows, the red that rises up its face, the steam. */
  private brows: THREE.Group[] = [];
  private flushMat = new THREE.ShaderMaterial({
    uniforms: { level: { value: -1 }, strength: { value: 0 } },
    vertexShader: `
      varying vec2 vPos;
      void main() {
        vPos = position.xy;
        gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
      }`,
    // Red from the chin up to `level`, softly, fading at the sides.
    fragmentShader: `
      uniform float level;
      uniform float strength;
      varying vec2 vPos;
      void main() {
        float up = smoothstep(level + 0.22, level - 0.22, vPos.y);
        float side = smoothstep(0.42, 0.3, abs(vPos.x));
        gl_FragColor = vec4(1.0, 0.12, 0.08, up * side * strength);
      }`,
    transparent: true,
    depthWrite: false,
  });
  private flushNow = 0;
  private steam = new THREE.Group();
  /** The stick and its grain: wood, which doesn't melt (intro/fridge.ts). */
  readonly stickParts: THREE.Object3D[] = [];
  /** Its body's material (the arms share it) and the grooves': the look. */
  private bodyMat!: THREE.MeshPhysicalMaterial;
  private grooveMat!: THREE.MeshPhysicalMaterial;
  /** What it wears (popsicle3dWear.ts). */
  private readonly wearG = new THREE.Group();
  private chosen: WearId[] = [];
  private lookExtras: WearId[] = [];
  private readonly smileStyle: SmileStyle;

  constructor(opts: { smile?: SmileStyle } = {}) {
    this.smileStyle = opts.smile ?? SMILE;
    this.root.add(this.swing);
    this.swing.add(this.squashG, this.center);
    this.squashG.add(this.inner);
    this.build();
    this.setAnchor("feet");
  }

  private build() {
    const bodyMat = (this.bodyMat = new THREE.MeshPhysicalMaterial({
      color: C.body,
      roughness: 0.42,
      clearcoat: 1,
      clearcoatRoughness: 0.16,
    }));
    const grooveMat = (this.grooveMat = new THREE.MeshPhysicalMaterial({
      color: C.groove,
      roughness: 0.75,
      clearcoat: 0.3,
      clearcoatRoughness: 0.5,
    }));
    const eyeMat = new THREE.MeshPhysicalMaterial({
      color: C.eye,
      roughness: 0.15,
      clearcoat: 1,
    });
    const white = new THREE.MeshBasicMaterial({ color: 0xffffff });
    const stickMat = new THREE.MeshStandardMaterial({
      color: C.stick,
      roughness: 0.75,
    });
    const grainMat = new THREE.MeshStandardMaterial({
      color: C.grain,
      roughness: 0.8,
    });
    const mouthMat = new THREE.MeshStandardMaterial({
      color: C.mouth,
      roughness: 0.6,
    });
    const tongueMat = new THREE.MeshStandardMaterial({
      color: C.tongue,
      roughness: 0.5,
    });
    const lipMat = new THREE.MeshStandardMaterial({
      color: C.lip,
      roughness: 0.5,
    });
    const inkMat = new THREE.MeshBasicMaterial({ color: C.line });

    this.inner.add(
      outlined(extrudeGeo(bodyShape(1, 1.5, 0.2), 0.34, 0.13), bodyMat, 0.03),
    );
    const FRONT = 0.3;
    // The six grooves: three over the eyes, three under the mouth; and the
    // same behind, as on a real popsicle (seen from behind it was a plain
    // slab).
    for (const [cy, h] of [
      [0.34, 0.32],
      [-0.47, 0.3],
    ]) {
      for (const x of [-0.24, 0, 0.24]) {
        for (const side of [1, -1]) {
          const g = new THREE.Mesh(
            extrudeGeo(capsule(0.15, h), 0.012, 0.006),
            grooveMat,
          );
          g.position.set(x, cy, side * (FRONT + 0.002));
          this.inner.add(g);
        }
      }
    }

    // Eyes: open with glints; glad "^"; closed (asleep) "u".
    const arcGeo = new THREE.TorusGeometry(0.078, 0.034, 12, 28, Math.PI);
    for (const x of [-0.2, 0.2]) {
      const e = new THREE.Group();
      const open = new THREE.Group();
      const ball = new THREE.Mesh(
        new THREE.SphereGeometry(0.105, 28, 20),
        eyeMat,
      );
      ball.scale.set(1, 1.06, 0.45);
      const glint = new THREE.Mesh(
        new THREE.SphereGeometry(0.03, 14, 10),
        white,
      );
      glint.position.set(0.036, 0.045, 0.048);
      const glint2 = new THREE.Mesh(
        new THREE.SphereGeometry(0.014, 10, 8),
        white,
      );
      glint2.position.set(-0.03, -0.035, 0.047);
      open.add(ball, glint, glint2);
      const happy = new THREE.Mesh(arcGeo, eyeMat);
      happy.position.set(0, -0.03, 0.03);
      const closed = new THREE.Mesh(arcGeo, eyeMat);
      closed.rotation.z = Math.PI;
      closed.position.set(0, 0.03, 0.03);
      e.add(open, happy, closed);
      e.position.set(x, 0.05, FRONT + 0.01);
      this.eyes.add(e);
      this.eyeParts.push({ open, happy, closed, glint });
    }
    this.inner.add(this.eyes);

    // Cheeks, glad or flustered.
    for (const x of [-0.31, 0.33]) {
      const c = new THREE.Mesh(
        new THREE.CircleGeometry(0.065, 24),
        this.cheekMat,
      );
      c.scale.set(1.25, 0.7, 1);
      c.position.set(x, -0.08, FRONT + 0.012);
      this.inner.add(c);
    }

    // Grumpy brows, slanted down toward the middle; dark and glossy as the
    // eyes, with a light edge so they show on the black look too.
    const browMat = new THREE.MeshPhysicalMaterial({
      color: C.eye,
      roughness: 0.2,
      clearcoat: 1,
    });
    const browEdge = new THREE.MeshBasicMaterial({ color: 0xffffff });
    for (const x of [-0.2, 0.2]) {
      const b = new THREE.Group();
      const edge = new THREE.Mesh(
        extrudeGeo(capsule(0.07, 0.25), 0.012, 0),
        browEdge,
      );
      edge.rotation.z = Math.PI / 2;
      const brow = new THREE.Mesh(
        extrudeGeo(capsule(0.05, 0.23), 0.02, 0.008),
        browMat,
      );
      brow.rotation.z = Math.PI / 2;
      brow.position.z = 0.012;
      b.add(edge, brow);
      b.position.set(x, 0.21, FRONT + 0.02);
      b.visible = false;
      this.brows.push(b);
      this.inner.add(b);
    }

    // The red rising up its face, over the body under the eyes.
    const flush = new THREE.Mesh(
      new THREE.ShapeGeometry(bodyShape(0.84, 1.34, 0.12), 24),
      this.flushMat,
    );
    flush.position.z = FRONT + 0.004;
    flush.renderOrder = 1;
    this.inner.add(flush);

    // Steam from the top of its head, at its angriest: puffs on each side.
    const puffMat = new THREE.MeshBasicMaterial({
      color: 0xffffff,
      transparent: true,
      opacity: 0.85,
      depthWrite: false,
    });
    for (const side of [-1, 1]) {
      for (let i = 0; i < 3; i++) {
        const puff = new THREE.Mesh(
          new THREE.SphereGeometry(0.07, 14, 10),
          puffMat.clone(),
        );
        puff.userData = { side, phase: i / 3 };
        this.steam.add(puff);
      }
    }
    this.steam.visible = false;
    this.inner.add(this.steam);

    // A drop of sweat on its temple, worried.
    const dropMat = new THREE.MeshPhysicalMaterial({
      color: 0x9fd8ff,
      roughness: 0.05,
      clearcoat: 1,
      transparent: true,
      opacity: 0.92,
    });
    const tip = new THREE.Mesh(new THREE.ConeGeometry(0.055, 0.1, 18), dropMat);
    tip.position.y = 0.062;
    this.sweat.add(
      new THREE.Mesh(new THREE.SphereGeometry(0.062, 18, 14), dropMat),
      tip,
    );
    this.sweat.position.set(0.53, 0.38, 0.3);
    this.inner.add(this.sweat);

    // Mouths: the logo's open smile, a laugh, "o", closed ones in pink.
    this.mouth.position.set(0.02, -0.15, FRONT + 0.008);
    this.mouth.rotation.z = -0.08;
    const d = new THREE.Shape();
    d.moveTo(-0.125, 0);
    d.lineTo(0.125, 0);
    d.absarc(0, 0, 0.125, 0, Math.PI, true);
    const smile = new THREE.Group();
    const smileLine = new THREE.Mesh(extrudeGeo(d, 0.01, 0), inkMat);
    smileLine.scale.set(1.18, 1.22, 1);
    smileLine.position.set(0, 0.012, -0.004);
    const teeth = new THREE.Mesh(
      new THREE.BoxGeometry(0.17, 0.026, 0.01),
      white,
    );
    teeth.position.set(0, -0.017, 0.012);
    const tongue = new THREE.Mesh(
      new THREE.CircleGeometry(0.07, 28),
      tongueMat,
    );
    tongue.scale.set(1, 0.5, 1);
    tongue.position.set(0, -0.087, 0.009);
    smile.add(
      smileLine,
      new THREE.Mesh(extrudeGeo(d, 0.012, 0), mouthMat),
      teeth,
      tongue,
    );
    const style = this.smileStyle;
    if (style !== "logo") {
      smile.remove(teeth);
      // Without the teeth the tongue fills the mouth's bottom a bit more.
      tongue.scale.set(1.1, 0.62, 1);
      tongue.position.y = -0.078;
    }
    const laugh = smile.clone();
    laugh.scale.set(1.25, 1.35, 1);
    // Standing and waving: a smaller open smile without the teeth (C in
    // docs/mockups/popsicle-sorriso.html; Paolo, 19 Nov: the open grin with
    // teeth, always on, was a bit unsettling). The other faces keep theirs.
    const calm = smile.clone();
    const calmTeeth = calm.children[smile.children.indexOf(teeth)];
    if (calmTeeth) calm.remove(calmTeeth);
    const calmTongue = calm.children.find(
      (c) => (c as THREE.Mesh).material === tongueMat,
    );
    calmTongue?.scale.set(1.1, 0.62, 1);
    calmTongue?.position.setY(-0.078);
    calm.scale.set(0.72, 0.6, 1);
    calm.position.y = 0.012;
    let everyday: THREE.Object3D = smile;
    if (style === "small") {
      smile.scale.set(0.72, 0.6, 1);
      smile.position.y = 0.012;
    } else if (style === "closed") {
      // A closed smile: a pink curve, like its other closed mouths (ink
      // on its black body didn't show).
      const curve = new THREE.Mesh(
        new THREE.TorusGeometry(0.1, 0.021, 10, 36, Math.PI),
        lipMat,
      );
      curve.rotation.z = Math.PI;
      curve.scale.set(1.05, 0.8, 1);
      curve.position.y = 0.03;
      const shut = new THREE.Group();
      shut.add(curve);
      everyday = shut;
    }
    const o = new THREE.Group();
    const ring = new THREE.Mesh(new THREE.CircleGeometry(0.085, 32), inkMat);
    ring.scale.set(0.85, 1, 1);
    ring.position.z = -0.002;
    const hole = new THREE.Mesh(new THREE.CircleGeometry(0.068, 32), mouthMat);
    hole.scale.set(0.82, 1, 1);
    const t2 = new THREE.Mesh(new THREE.CircleGeometry(0.04, 20), tongueMat);
    t2.scale.set(1, 0.55, 1);
    t2.position.set(0, -0.035, 0.002);
    o.add(ring, hole, t2);
    o.position.y = -0.04;
    const line = new THREE.Mesh(
      extrudeGeo(capsule(0.03, 0.13), 0.01, 0),
      lipMat,
    );
    line.rotation.z = Math.PI / 2;
    line.position.y = -0.03;
    const wave = new THREE.CatmullRomCurve3(
      [-0.08, -0.04, 0, 0.04, 0.08].map(
        (x, i) => new THREE.Vector3(x, i % 2 ? 0.018 : -0.012, 0),
      ),
    );
    const wavy = new THREE.Mesh(
      new THREE.TubeGeometry(wave, 30, 0.014, 8, false),
      lipMat,
    );
    wavy.position.y = -0.03;
    const grin = new THREE.Mesh(
      new THREE.TorusGeometry(0.06, 0.016, 8, 24, Math.PI),
      lipMat,
    );
    grin.rotation.z = Math.PI;
    grin.position.y = -0.01;
    const frown = new THREE.Mesh(
      new THREE.TorusGeometry(0.06, 0.018, 8, 24, Math.PI),
      lipMat,
    );
    frown.position.y = -0.07;
    this.mouths = { smile: everyday, calm, o, line, laugh, wavy, grin, frown };
    this.mouth.add(everyday, calm, o, line, laugh, wavy, grin, frown);
    this.inner.add(this.mouth);

    // Arms, the ways they go.
    this.armR.position.set(0.47, -0.1, 0.02);
    this.armL.position.set(-0.47, -0.1, 0.02);
    this.arms = {
      rUp: arm(
        [
          [0, 0, 0],
          [0.14, 0.01, 0],
          [0.25, 0.11, 0],
          [0.29, 0.28, 0],
        ],
        bodyMat,
      ),
      rDown: arm(
        [
          [0, 0, 0],
          [0.11, -0.06, 0],
          [0.15, -0.2, 0],
          [0.12, -0.33, 0],
        ],
        bodyMat,
      ),
      rChin: arm(
        [
          [0, 0, 0],
          [0.09, -0.06, 0.1],
          [-0.02, -0.12, 0.3],
          [-0.24, -0.15, 0.34],
        ],
        bodyMat,
      ),
      lHip: arm(
        [
          [0, 0, 0],
          [-0.14, 0.01, 0],
          [-0.24, -0.09, 0],
          [-0.17, -0.22, 0],
        ],
        bodyMat,
      ),
      lUp: arm(
        [
          [0, 0, 0],
          [-0.14, 0.01, 0],
          [-0.25, 0.11, 0],
          [-0.29, 0.28, 0],
        ],
        bodyMat,
      ),
      lDown: arm(
        [
          [0, 0, 0],
          [-0.11, -0.06, 0],
          [-0.15, -0.2, 0],
          [-0.12, -0.33, 0],
        ],
        bodyMat,
      ),
    };
    this.armR.add(this.arms.rUp, this.arms.rDown, this.arms.rChin);
    this.armL.add(this.arms.lHip, this.arms.lUp, this.arms.lDown);
    this.inner.add(this.armR, this.armL);

    // The stick, with a little grain; round at both ends (the top shows
    // when it melts, intro/fridge.ts).
    const sh = new THREE.Shape();
    sh.moveTo(-0.12, 0);
    sh.absarc(0, 0, 0.12, Math.PI, 0, true);
    sh.lineTo(0.12, -0.45);
    sh.absarc(0, -0.45, 0.12, 0, Math.PI, true);
    sh.lineTo(-0.12, 0);
    const stick = outlined(extrudeGeo(sh, 0.09, 0.03), stickMat, 0.026);
    stick.position.y -= 0.68;
    for (const x of [-0.035, 0.04]) {
      const gr = new THREE.Mesh(
        extrudeGeo(capsule(0.018, 0.3), 0.005, 0),
        grainMat,
      );
      gr.position.set(x, -0.98, 0.08);
      this.inner.add(gr);
      this.stickParts.push(gr);
    }
    this.inner.add(stick);
    this.stickParts.push(stick);
    this.inner.add(this.wearG);
  }

  /** Held by the head, or standing on its feet. */
  /** The app's look (popsicle3dLooks.ts): its color and material, and
   * what the look puts on it. */
  setLook(look: Look3D) {
    const m = this.bodyMat;
    const { map, glow } = patternMaps(look);
    m.map?.dispose();
    m.emissiveMap?.dispose();
    m.color.set(map ? "#ffffff" : look.color);
    m.map = map;
    m.emissiveMap = glow;
    m.emissive.set(glow ? "#ffffff" : "#000000");
    m.emissiveIntensity = glow ? 0.9 : 0;
    m.metalness = look.metalness;
    m.roughness = look.roughness;
    m.clearcoat = look.clearcoat;
    m.transmission = look.transmission;
    m.thickness = look.transmission ? 0.6 : 0;
    m.ior = 1.31;
    m.needsUpdate = true;
    this.grooveMat.color.set(look.groove);
    // On metal, the grooves are metal too (matte, they looked white).
    this.grooveMat.metalness = look.metalness;
    this.grooveMat.roughness = look.metalness ? 0.35 : 0.75;
    this.grooveMat.transmission = look.transmission * 0.8;
    this.grooveMat.needsUpdate = true;
    this.lookExtras = look.extras as WearId[];
    this.dress();
  }

  /** What it wears, one thing per place (popsicle3dWear.ts). */
  wear(items: WearId[]) {
    this.chosen = items;
    this.dress();
  }

  private dress() {
    for (const child of [...this.wearG.children]) {
      this.wearG.remove(child);
      child.traverse((o) => {
        if (o instanceof THREE.Mesh) o.geometry.dispose();
      });
    }
    for (const id of dressed(this.chosen, this.lookExtras))
      this.wearG.add(buildWear(id));
  }

  setAnchor(which: "feet" | "head") {
    this.anchor = which;
    this.inner.position.y = which === "feet" ? FEET : -HEAD;
    this.center.position.y = this.inner.position.y;
  }

  /** Just landed: it squashes, as hard as `strength` (0…1). */
  land(strength: number) {
    this.squash = 0;
    this.squashAmp = Math.min(1, Math.max(0, strength));
  }

  private show(arms: ArmName[], mouth: MouthName, eyes: EyeName = "open") {
    for (const [k, m] of Object.entries(this.arms))
      m.visible = arms.includes(k as ArmName);
    for (const [k, m] of Object.entries(this.mouths)) m.visible = k === mouth;
    for (const e of this.eyeParts) {
      e.open.visible = eyes === "open";
      e.happy.visible = eyes === "happy";
      e.closed.visible = eyes === "closed";
    }
  }

  /** One frame: the pose's face and gestures, blinks, breathing, squash. */
  update(dt: number) {
    this.t += dt;
    const t = this.t;
    const p = this.pose;
    if (p !== this.posed) {
      this.posed = p;
      this.poseT = 0;
    }
    this.poseT += dt;
    const pt = this.poseT;
    let spin = 0;
    this.blinkIn -= dt;
    if (this.blinkIn < 0) {
      this.blink = 0.15;
      // Sometimes twice.
      this.blinkIn = Math.random() < 0.25 ? 0.28 : 2 + Math.random() * 3.2;
    }
    this.blink = Math.max(0, this.blink - dt);
    let eyeY = this.blink > 0 ? 0.1 : 1;
    let eyeS = 1;
    let eyeR = 1;
    let glintS = 1.45;
    let wave = 0;
    let sway = 0;
    let bob = 0;
    let mouthS = 1;
    let cheeks = 0;
    let sweat = false;
    let brows = 0;
    let flush = 0;
    let steam = false;
    let hop = 0;
    let tilt = 0;
    this.armR.rotation.z = 0;
    this.armL.rotation.z = 0;
    const lean = -this.lookNow.x * 0.05;
    switch (p) {
      case "wave":
        this.show(["rUp", "lHip"], "calm");
        wave = 0.45 * Math.sin(t * 7.5);
        tilt = 0.06 * Math.sin(t * 2.3) + lean;
        cheeks = 0.25;
        break;
      case "happy":
        this.show(["rUp", "lUp"], "laugh", "happy");
        cheeks = 0.6;
        wave = 0.3 * Math.sin(t * 9);
        this.armL.rotation.z = -0.3 * Math.sin(t * 9 + 0.6);
        hop = Math.max(0, Math.sin(t * 7.5)) * 0.12;
        break;
      case "peek":
        this.show(["rUp", "lDown"], "smile");
        wave = 0.3 * Math.sin(t * 3.5);
        cheeks = 0.25;
        break;
      case "talk": {
        const v = Math.abs(Math.sin(t * 11) * Math.sin(t * 3.3));
        this.show(["rDown", "lDown"], v > 0.35 ? "o" : "smile");
        mouthS = 0.8 + v * 0.5;
        bob = 0.025 * Math.sin(t * 9);
        tilt = 0.12 + 0.03 * Math.sin(t * 2);
        eyeS = 1 + 0.08 * Math.max(0, Math.sin(t * 1.7));
        break;
      }
      case "think":
        this.show(["rChin", "lHip"], "line");
        this.look = { x: -0.5, y: 0.8 };
        eyeR = 0.6;
        tilt = -0.08 + 0.03 * Math.sin(t * 1.6);
        break;
      case "grumpy": {
        // Four clear steps, each one plain to see (Paolo, 25 Nov).
        const a = Math.max(0, Math.min(1, this.anger));
        const step = a < 0.4 ? 1 : a < 0.65 ? 2 : a < 0.85 ? 3 : 4;
        this.show(["rDown", "lHip"], step === 1 ? "line" : "frown");
        if (this.blink <= 0) eyeY = [1, 0.8, 0.65, 0.55, 0.5][step];
        brows = [0, 0.25, 0.45, 0.6, 0.7][step];
        flush = [0, 0, 0.45, 0.8, 1][step];
        mouthS = step >= 3 ? 1.35 : 1.15;
        cheeks = step === 1 ? 0.45 : 0;
        tilt = -0.05 - 0.02 * step + lean;
        this.armR.rotation.z = 0.15 + 0.1 * step;
        // Taps its foot; then shakes its fist; then all of it shakes.
        if (step >= 2) bob = 0.03 * Math.abs(Math.sin(t * 9));
        if (step >= 3) this.armR.rotation.z = 1.4 + 0.35 * Math.sin(t * 16);
        if (step >= 3) sway = (step === 4 ? 0.03 : 0.012) * Math.sin(t * 34);
        steam = step === 4;
        break;
      }
      case "worried":
        this.show(["rDown", "lDown"], "wavy");
        eyeS = 0.88;
        glintS = 2.1;
        sweat = true;
        sway = 0.018 * Math.sin(t * 32);
        this.armR.rotation.z = 0.25;
        this.armL.rotation.z = -0.25;
        break;
      case "dangle":
      case "fall":
        this.show(["rUp", "lUp"], "o");
        eyeS = 1.3;
        glintS = 1.9;
        cheeks = 0.35;
        mouthS = 1.1 + 0.18 * Math.sin(t * 18);
        this.armR.rotation.z = 0.35 * Math.sin(t * 15);
        this.armL.rotation.z = -0.35 * Math.sin(t * 15 + 1);
        break;
      case "hungry":
        this.show(["rUp", "lUp"], "o");
        eyeS = 1.28;
        glintS = 2;
        mouthS = 1.6;
        cheeks = 0.3;
        bob = 0.02 * Math.sin(t * 12);
        this.armR.rotation.z = 0.15 * Math.sin(t * 10);
        this.armL.rotation.z = -0.15 * Math.sin(t * 10);
        break;
      case "chew": {
        const shut = Math.sin(t * 18) > 0;
        this.show(["rDown", "lHip"], shut ? "grin" : "smile", "happy");
        cheeks = 0.65;
        bob = 0.02 * Math.abs(Math.sin(t * 18));
        mouthS = shut ? 1 : 0.8;
        break;
      }
      case "sleep":
        this.show(["rDown", "lDown"], "o", "closed");
        mouthS = 0.45 + 0.1 * Math.sin(t * 1.4);
        sway = 0.14 + 0.02 * Math.sin(t * 1.4);
        cheeks = 0.3;
        break;
      case "cheer": {
        this.show(["rUp", "lUp"], "laugh", "happy");
        cheeks = 0.7;
        // Up, a full turn in the air, down; then little hops.
        const jump = Math.min(1, pt / 0.75);
        hop =
          pt < 0.75
            ? Math.sin(jump * Math.PI) * 0.55
            : Math.max(0, Math.sin((pt - 0.75) * 9)) * 0.1;
        spin = pt < 0.75 ? (1 - Math.cos(jump * Math.PI)) * Math.PI : 0;
        wave = 0.35 * Math.sin(t * 11);
        this.armL.rotation.z = -0.35 * Math.sin(t * 11 + 0.8);
        break;
      }
      case "yawn": {
        // Opens slowly, holds, closes: 2.4 s.
        const k = Math.min(1, pt / 2.4);
        const open = Math.sin(Math.min(1, k * 1.15) * Math.PI);
        this.show(["rUp", "lUp"], "o", open > 0.25 ? "closed" : "open");
        mouthS = 0.7 + 1.5 * open;
        eyeY = open > 0.25 ? 1 : 1 - open * 2;
        this.armR.rotation.z = 0.25 * open;
        this.armL.rotation.z = -0.25 * open;
        tilt = -0.1 * open;
        bob = 0.03 * open;
        break;
      }
      case "stretch":
        this.show(["rUp", "lUp"], "calm", "happy");
        cheeks = 0.3;
        tilt = 0.22 * Math.sin(t * 1.6);
        this.armR.rotation.z = 0.2 + 0.15 * Math.sin(t * 1.6);
        this.armL.rotation.z = -0.2 + 0.15 * Math.sin(t * 1.6);
        bob = 0.02 * Math.sin(t * 3.2);
        break;
      default:
        this.show(["rDown", "lHip"], "calm");
        tilt = lean;
        cheeks = 0.15;
    }
    this.armR.rotation.z += wave;
    // What it wears that moves (Galaxy's ring).
    for (const w of this.wearG.children) {
      const tick = w.userData.tick as ((t: number) => void) | undefined;
      tick?.(t);
    }
    this.eyes.children.forEach((e, i) => {
      e.scale.set(eyeS, eyeY * eyeS * (i === 1 ? eyeR : 1), 1);
      this.eyeParts[i].glint.scale.setScalar(glintS);
    });
    this.mouth.scale.setScalar(1.45 * mouthS);
    this.cheekMat.opacity +=
      (cheeks - this.cheekMat.opacity) * Math.min(1, dt * 8);
    this.sweat.visible = sweat;
    if (sweat) this.sweat.position.y = 0.5 - ((t * 0.5) % 1) * 0.3;
    // Grumpy: brows slanted down to the middle, the red rising, the steam.
    this.brows.forEach((b, i) => {
      b.visible = brows > 0;
      b.rotation.z = (i === 0 ? -1 : 1) * brows;
      b.position.y = 0.21 - 0.05 * brows;
    });
    this.flushNow += (flush - this.flushNow) * Math.min(1, dt * 3);
    if (this.flushNow < 0.01) this.flushNow = 0;
    // The red's top, from below the chin (-0.7) up to the brows (0.3).
    this.flushMat.uniforms.level.value = -0.7 + this.flushNow;
    this.flushMat.uniforms.strength.value = Math.min(0.75, this.flushNow * 1.5);
    this.steam.visible = steam;
    if (steam)
      for (const puff of this.steam.children as THREE.Mesh[]) {
        const { side, phase } = puff.userData as {
          side: number;
          phase: number;
        };
        const k = (t * 1.6 + phase) % 1;
        puff.position.set(side * (0.3 + 0.18 * k), 0.72 + 0.45 * k, 0.05);
        puff.scale.setScalar(0.6 + 1.2 * k);
        (puff.material as THREE.MeshBasicMaterial).opacity = 0.9 * (1 - k);
      }
    // Eyes follow what it looks at.
    const k = Math.min(1, Math.max(0, 1 - Math.exp(-dt * 10)));
    this.lookNow.x += (this.look.x - this.lookNow.x) * k;
    this.lookNow.y += (this.look.y - this.lookNow.y) * k;
    this.eyes.position.set(this.lookNow.x * 0.06, this.lookNow.y * 0.045, 0);
    // Breathing, bobbing, hops, and the squash of a landing (standing).
    this.squash += dt;
    const sq =
      this.anchor === "feet" && !reduce
        ? this.squashAmp *
          Math.exp(-this.squash * 7) *
          Math.cos(this.squash * 22)
        : 0;
    const breathe = 1 + 0.014 * Math.sin(t * 2.2);
    this.squashG.scale.set(
      1 + 0.28 * sq,
      breathe * (1 - 0.3 * sq),
      1 + 0.2 * sq,
    );
    this.inner.rotation.z = sway + tilt;
    this.inner.rotation.y = spin;
    this.squashG.position.y = bob + (this.anchor === "feet" ? hop : 0);
  }

  /** In the middle of a blink (worth drawing those frames). */
  get blinking(): boolean {
    return this.blink > 0;
  }

  /** Something that moves: worth drawing every frame (not idle). */
  get lively(): boolean {
    return (
      this.pose !== "idle" && this.pose !== "peek" && this.pose !== "sleep"
    );
  }
}

/** A clear renderer, colors and tones as the mockup's. */
export function makeRenderer(canvas: HTMLCanvasElement): THREE.WebGLRenderer {
  const r = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
  r.setPixelRatio(Math.min(2, window.devicePixelRatio));
  r.outputColorSpace = THREE.SRGBColorSpace;
  r.toneMapping = THREE.ACESFilmicToneMapping;
  r.toneMappingExposure = 0.95;
  return r;
}

/** A soft room's light for the gloss, a key from the top left, a cool rim. */
export function lightScene(scene: THREE.Scene, renderer: THREE.WebGLRenderer) {
  const pm = new THREE.PMREMGenerator(renderer);
  scene.environment = pm.fromScene(new RoomEnvironment(renderer), 0.04).texture;
  const key = new THREE.DirectionalLight(0xffffff, 2.2);
  key.position.set(-3, 5, 6);
  const rim = new THREE.DirectionalLight(0x9fc4ff, 1.4);
  rim.position.set(4, 2, -4);
  scene.add(key, rim, new THREE.HemisphereLight(0xffffff, 0x445066, 0.5));
}
