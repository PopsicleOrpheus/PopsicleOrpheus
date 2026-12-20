import * as THREE from "three";
import {
  crownBand,
  glossy,
  gold,
  inked,
  inkedTube,
  stripes,
} from "./popsicle3dParts";

/*
 * The bar's hats (bar/extras.tsx) in 3D, the same colors as their
 * drawings, and the seasons' (a Santa hat in December, a witch's hat at
 * Halloween, a Carnival mask, a crown of daisies in spring, a birthday
 * cake). Things that move (a cape, the antenna, the candles) have a
 * `tick` in their userData.
 *
 * The head: a slab 0.6 thick (front at z 0.30) whose top is a half disc of
 * radius 0.61 centered at y 0.25 (its top at 0.86); the eyes at (±0.2,
 * 0.05), the mouth at y −0.15.
 */

/** The head's outline: its side at mid-depth (`side`) and where its flat
 * front ends (`flat`) at height `y`. The front is flat at z 0.30 and its
 * edges round off to the side 0.13 behind (the body's bevel). */
export function headAt(y: number): { side: number; flat: number } {
  const up = Math.max(0, y - 0.25);
  return {
    side: Math.sqrt(Math.max(0, 0.61 * 0.61 - up * up)),
    flat: Math.sqrt(Math.max(0, 0.5 * 0.5 - up * up)),
  };
}

/** Round the head at `y`, `out` clear of it: its real cross-section (flat
 * in front and behind, rounded at the corners), not an ellipse, which cut
 * into the corners. From the front center, round by the right. */
export function section(y: number, out: number, n = 64): THREE.Vector3[] {
  const { side, flat } = headAt(y);
  const D = 0.3 + out;
  const W = side + out;
  const rx = Math.max(0.02, W - flat);
  const rz = 0.13 + out;
  // One quarter (front right), then mirrored.
  const q: [number, number][] = [];
  const steps = Math.max(4, Math.round(n / 4));
  for (let k = 0; k <= steps; k++) {
    const a = (k / steps) * (Math.PI / 2);
    q.push([W - rx + Math.sin(a) * rx, D - rz + Math.cos(a) * rz]);
  }
  const pts: [number, number][] = [[0, D], ...q, [W, 0]];
  const quarter = (fx: number, fz: number, rev: boolean) =>
    (rev ? [...pts].reverse() : pts).map(([x, z]) => [x * fx, z * fz] as const);
  const all = [
    ...quarter(1, 1, false),
    ...quarter(1, -1, true).slice(1),
    ...quarter(-1, -1, false).slice(1),
    ...quarter(-1, 1, true).slice(1, -1),
  ];
  return all.map(([x, z]) => new THREE.Vector3(x, y, z));
}

/** A band round the head at `y`, just clear of it. */
function band(y: number, r: number, color: string, out = 0.03): THREE.Group {
  const path = new THREE.CatmullRomCurve3(
    section(y, out + r),
    true,
    "centripetal",
  );
  return inkedTube(path, r, glossy(color), true, 160);
}

/** A hood over the top of the head down to `cut`, a little bigger than it
 * and thicker (a cowl, a helmet, a hat's crown): the head is flat in front,
 * so a dome would let it show through. Its bottom edge is `hoodEdge`. */
function hood(cut: number, r: number, mat: THREE.Material): THREE.Mesh {
  const a0 = Math.asin((cut - 0.25) / r);
  const x0 = Math.cos(a0) * r;
  const shape = new THREE.Shape();
  shape.moveTo(x0, cut);
  shape.absarc(0, 0.25, r, a0, Math.PI - a0, false);
  shape.lineTo(x0, cut);
  const depth = 0.6;
  const geo = new THREE.ExtrudeGeometry(shape, {
    depth,
    bevelEnabled: true,
    bevelThickness: 0.07,
    bevelSize: 0.05,
    bevelSegments: 6,
    curveSegments: 40,
  });
  geo.translate(0, 0, -depth / 2);
  return inked(geo, mat, 0.022);
}

/** Round the bottom of `hood(cut, r)`, `out` clear of it (a hat's brim). */
function hoodEdge(cut: number, r: number, out: number): THREE.Vector3[] {
  const a0 = Math.asin((cut - 0.25) / r);
  const W = Math.cos(a0) * r + 0.05 + out;
  const D = 0.37 + out;
  const rc = 0.07 + out;
  const pts: THREE.Vector3[] = [];
  const corner = (cx: number, cz: number, from: number) => {
    for (let k = 0; k <= 6; k++) {
      const a = from + (k / 6) * (Math.PI / 2);
      pts.push(
        new THREE.Vector3(cx + Math.sin(a) * rc, cut, cz + Math.cos(a) * rc),
      );
    }
  };
  corner(W - rc, D - rc, 0);
  corner(W - rc, -(D - rc), Math.PI / 2);
  corner(-(W - rc), -(D - rc), Math.PI);
  corner(-(W - rc), D - rc, (3 * Math.PI) / 2);
  return pts;
}

/** An arc over the head from one side to the other (a headband). */
function headband(color: string, r = 0.04): THREE.Group {
  const g = inkedTube(
    new THREE.CatmullRomCurve3(
      Array.from({ length: 17 }, (_, i) => {
        const a = Math.PI * (i / 16);
        return new THREE.Vector3(
          Math.cos(a) * 0.66,
          0.25 + Math.sin(a) * 0.66,
          0,
        );
      }),
    ),
    r,
    glossy(color),
  );
  return g;
}

/** A cone of radius `r`, `h` tall, its axis bending toward +x by `turn`
 * radians from base to tip; and where its tip ends up. */
function bentCone(
  r: number,
  h: number,
  turn: number,
): { geo: THREE.BufferGeometry; tip: THREE.Vector3 } {
  const geo = new THREE.ConeGeometry(r, h, 40, 28, true);
  const pos = geo.attributes.position;
  const v = new THREE.Vector3();
  const R = h / turn;
  const bend = (x: number, along: number) => {
    const phi = along / R;
    return [
      R * (1 - Math.cos(phi)) + x * Math.cos(phi),
      R * Math.sin(phi) - x * Math.sin(phi),
    ];
  };
  for (let i = 0; i < pos.count; i++) {
    v.fromBufferAttribute(pos, i);
    const [x, y] = bend(v.x, v.y + h / 2);
    pos.setXYZ(i, x, y, v.z);
  }
  geo.computeVertexNormals();
  const [tx, ty] = bend(0, h);
  return { geo, tip: new THREE.Vector3(tx, ty, 0) };
}

/** A soft hat that droops to one side (a nightcap, Santa's hat): a crown
 * over the top of the head, a cone on it hanging over, a fur brim and a
 * pompom. */
function droopy(
  base: string,
  stripe: string | null,
  brim: string,
  pom: string,
): THREE.Group {
  const g = new THREE.Group();
  const mat = stripe
    ? new THREE.MeshPhysicalMaterial({
        map: (() => {
          const t = stripes(base, stripe, 1);
          t.rotation = Math.PI / 2;
          t.repeat.set(1, 4);
          return t;
        })(),
        roughness: 0.75,
        side: THREE.DoubleSide,
      })
    : glossy(base, { roughness: 0.7, clearcoat: 0.2, side: THREE.DoubleSide });
  const cut = 0.5;
  const r = 0.64;
  g.add(hood(cut, r, mat));
  const { geo, tip } = bentCone(0.3, 0.8, 1.55);
  const cone = inked(geo, mat, 0.018);
  // Its base sunk in the crown's top, as wide as the crown is there.
  cone.position.set(-0.02, 0.8, 0);
  cone.scale.z = 1.15;
  g.add(cone);
  const fur = glossy(brim, { roughness: 0.95, clearcoat: 0 });
  g.add(
    inkedTube(
      new THREE.CatmullRomCurve3(hoodEdge(cut, r, 0.05), true),
      0.075,
      fur,
      true,
      120,
    ),
  );
  const ball = inked(
    new THREE.SphereGeometry(0.1, 20, 14),
    glossy(pom, { roughness: 0.95, clearcoat: 0 }),
    0.02,
  );
  ball.position.set(tip.x + 0.01, 0.8 + tip.y - 0.02, 0);
  g.add(ball);
  return g;
}

/** A cape behind it, from its shoulders to its stick, waving a little. */
function cape(color: string, lining: string): THREE.Group {
  const g = new THREE.Group();
  const geo = new THREE.PlaneGeometry(1, 1, 14, 18);
  const pos = geo.attributes.position;
  const rest = Float32Array.from(pos.array as Float32Array);
  const shape = (x: number, y: number, t: number) => {
    // y: 0.5 at the top (narrow) → −0.5 at the hem (wide).
    const k = 0.5 - y;
    // Wider than the body (1.22) so its edges show either side, wrapping
    // forward round it.
    const w = 1.36 + 0.4 * k;
    const px = x * w;
    const py = 0.34 - k * 1.25;
    const wave = 0.035 * k * Math.sin(t * 2.6 + x * 5 + k * 3);
    const pz = -0.4 - 0.12 * k + 0.2 * (x * 2) ** 2 + wave;
    return [px, py, pz] as const;
  };
  const place = (t: number) => {
    for (let i = 0; i < pos.count; i++) {
      const [x, y, z] = shape(rest[i * 3], rest[i * 3 + 1], t);
      pos.setXYZ(i, x, y, z);
    }
    pos.needsUpdate = true;
    geo.computeVertexNormals();
  };
  place(0);
  const front = new THREE.Mesh(
    geo,
    glossy(color, { roughness: 0.55, side: THREE.FrontSide }),
  );
  const back = new THREE.Mesh(
    geo,
    glossy(lining, { roughness: 0.55, side: THREE.BackSide }),
  );
  g.add(front, back);
  // Its collar, round the top of the shoulders.
  const collar = inkedTube(
    new THREE.CatmullRomCurve3(
      Array.from({ length: 9 }, (_, i) => {
        const a = -Math.PI / 2 + (Math.PI * i) / 8;
        return new THREE.Vector3(
          Math.sin(a) * 0.66,
          0.35,
          -0.2 - Math.cos(a) * 0.2,
        );
      }),
    ),
    0.035,
    glossy(color),
  );
  g.add(collar);
  let last = -1;
  g.userData.tick = (t: number) => {
    // A few times a second is plenty for cloth.
    if (Math.abs(t - last) < 1 / 30) return;
    last = t;
    place(t);
  };
  return g;
}

/** Pointed ears on a dark cowl, a yellow band, a dark cape. */
function bat(): THREE.Group {
  const g = new THREE.Group();
  const dark = glossy("#2b2d42");
  g.add(hood(0.44, 0.64, dark));
  for (const side of [-1, 1]) {
    const ear = inked(new THREE.ConeGeometry(0.15, 0.36, 4), dark);
    ear.position.set(side * 0.28, 0.98, 0);
    ear.rotation.set(0, Math.PI / 4, -side * 0.28);
    g.add(ear);
  }
  const stripe = new THREE.Mesh(
    new THREE.BoxGeometry(0.42, 0.045, 0.02),
    glossy("#ffc531"),
  );
  stripe.position.set(0, 0.56, 0.4);
  g.add(stripe);
  g.add(cape("#2b2d42", "#454867"));
  return g;
}

/** A gold tiara with a red star, a red cape. */
function hero(): THREE.Group {
  const g = new THREE.Group();
  // A strip of gold round the head's real shape, rising to a point in
  // front.
  const y = 0.55;
  const ring = section(y, 0.03, 96);
  const pos: number[] = [];
  const idx: number[] = [];
  ring.forEach((p, i) => {
    const a = Math.atan2(p.x, p.z);
    const h = 0.065 + 0.11 * Math.pow(Math.max(0, Math.cos(a)), 8);
    pos.push(p.x, y, p.z, p.x, y + h, p.z);
    const k = i * 2;
    const n = ((i + 1) % ring.length) * 2;
    idx.push(k, n, k + 1, k + 1, n, n + 1);
  });
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  g.add(new THREE.Mesh(geo, gold()));
  g.add(band(y, 0.016, "#d9a514", 0.03));
  const star = new THREE.Shape();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const r = i % 2 ? 0.05 : 0.115;
    const x = Math.sin(a) * r;
    const yy = Math.cos(a) * r;
    if (i) star.lineTo(x, yy);
    else star.moveTo(x, yy);
  }
  const s = inked(
    new THREE.ExtrudeGeometry(star, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.008,
      bevelSegments: 2,
    }),
    glossy("#e5383b", { roughness: 0.25 }),
    0.014,
  );
  s.position.set(0, y + 0.1, 0.35);
  g.add(s);
  g.add(cape("#e5383b", "#ffc531"));
  return g;
}

/** A red helmet with little white wings and a yellow bolt. */
function bolt(): THREE.Group {
  const g = new THREE.Group();
  g.add(hood(0.46, 0.65, glossy("#e5383b")));
  const wing = new THREE.Shape();
  wing.moveTo(0, 0);
  wing.quadraticCurveTo(0.12, 0.16, 0.36, 0.2);
  wing.lineTo(0.28, 0.12);
  wing.lineTo(0.38, 0.1);
  wing.lineTo(0.28, 0.04);
  wing.lineTo(0.34, -0.02);
  wing.quadraticCurveTo(0.14, -0.04, 0, -0.08);
  wing.lineTo(0, 0);
  const wingGeo = new THREE.ExtrudeGeometry(wing, {
    depth: 0.03,
    bevelEnabled: true,
    bevelThickness: 0.01,
    bevelSize: 0.01,
    bevelSegments: 2,
  });
  for (const side of [-1, 1]) {
    const w = inked(wingGeo, glossy("#ffffff", { roughness: 0.5 }), 0.016);
    w.position.set(side * 0.62, 0.6, 0);
    w.rotation.set(0, side > 0 ? 0 : Math.PI, 0.35);
    g.add(w);
  }
  const b = new THREE.Shape();
  b.moveTo(0.03, 0.17);
  b.lineTo(-0.09, -0.01);
  b.lineTo(-0.01, -0.01);
  b.lineTo(-0.05, -0.17);
  b.lineTo(0.1, 0.04);
  b.lineTo(0.02, 0.04);
  b.lineTo(0.07, 0.17);
  b.lineTo(0.03, 0.17);
  const boltMesh = inked(
    new THREE.ExtrudeGeometry(b, {
      depth: 0.03,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.008,
      bevelSegments: 2,
    }),
    glossy("#ffd23f", { roughness: 0.25 }),
    0.014,
  );
  boltMesh.position.set(0, 0.64, 0.4);
  g.add(boltMesh);
  return g;
}

/** A French beret, a little tilted, with its stalk. */
function beret(): THREE.Group {
  const g = new THREE.Group();
  const red = glossy("#d1343e", { roughness: 0.8, clearcoat: 0.1 });
  const top = inked(new THREE.SphereGeometry(0.52, 40, 20), red);
  top.scale.set(1, 0.3, 0.76);
  g.add(top);
  const rim = inked(
    new THREE.TorusGeometry(0.4, 0.035, 10, 48),
    glossy("#1d2740", { roughness: 0.7 }),
    0.012,
  );
  rim.rotation.x = Math.PI / 2;
  rim.scale.set(1, 0.72, 1);
  rim.position.y = -0.09;
  g.add(rim);
  const stalk = inked(
    new THREE.CylinderGeometry(0.018, 0.026, 0.1, 10),
    red,
    0.01,
  );
  stalk.position.y = 0.18;
  g.add(stalk);
  g.position.set(0.1, 0.8, 0);
  g.rotation.z = -0.3;
  return g;
}

/** A headband with a springy antenna and a glowing ball. */
function antenna(): THREE.Group {
  const g = new THREE.Group();
  g.add(headband("#7a8296", 0.035));
  const sway = new THREE.Group();
  sway.position.y = 0.9;
  const turns = 4.5;
  const spring = new THREE.CatmullRomCurve3(
    Array.from({ length: 73 }, (_, i) => {
      const t = i / 72;
      return new THREE.Vector3(
        Math.cos(t * turns * Math.PI * 2) * 0.035,
        t * 0.36,
        Math.sin(t * turns * Math.PI * 2) * 0.035,
      );
    }),
  );
  sway.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(spring, 160, 0.012, 8, false),
      glossy("#2b2b31", { metalness: 0.6 }),
    ),
  );
  const ball = inked(
    new THREE.SphereGeometry(0.1, 24, 16),
    glossy("#ff5a5f", { emissive: "#ff2a35", emissiveIntensity: 0.35 }),
    0.02,
  );
  ball.position.y = 0.45;
  const glint = new THREE.Mesh(
    new THREE.SphereGeometry(0.028, 10, 8),
    new THREE.MeshBasicMaterial({ color: "#ffffff" }),
  );
  glint.position.set(-0.035, 0.04, 0.08);
  ball.add(glint);
  sway.add(ball);
  g.add(sway);
  g.userData.tick = (t: number) => {
    sway.rotation.z = 0.14 * Math.sin(t * 3.1);
    sway.rotation.x = 0.06 * Math.sin(t * 2.3 + 1);
  };
  return g;
}

/** A pencil resting over the head, as if behind an ear. */
function pencil(): THREE.Group {
  const g = new THREE.Group();
  const body = inked(
    new THREE.CylinderGeometry(0.055, 0.055, 0.72, 6),
    glossy("#ffc531", { roughness: 0.5 }),
    0.016,
  );
  g.add(body);
  const wood = inked(
    new THREE.ConeGeometry(0.055, 0.14, 6),
    glossy("#f1d3a6", { roughness: 0.8, clearcoat: 0 }),
    0.014,
  );
  wood.position.y = 0.43;
  g.add(wood);
  const lead = new THREE.Mesh(
    new THREE.ConeGeometry(0.02, 0.05, 6),
    glossy("#2b2b31"),
  );
  lead.position.y = 0.485;
  g.add(lead);
  const ferrule = new THREE.Mesh(
    new THREE.CylinderGeometry(0.058, 0.058, 0.06, 12),
    glossy("#c9ccd6", { metalness: 1, roughness: 0.3 }),
  );
  ferrule.position.y = -0.39;
  g.add(ferrule);
  const eraser = inked(
    new THREE.CylinderGeometry(0.055, 0.055, 0.08, 12),
    glossy("#ff8fb8", { roughness: 0.7, clearcoat: 0 }),
    0.014,
  );
  eraser.position.y = -0.46;
  g.add(eraser);
  // Resting on the top right of the head, along its curve, tip up.
  g.position.set(0.48, 0.73, 0.14);
  g.rotation.set(0, 0, 0.785);
  return g;
}

/** A switchboard headset: one blue cup, a mic on a boom to its mouth. */
function operator(): THREE.Group {
  const g = new THREE.Group();
  g.add(headband("#2b2b31", 0.04));
  const cup = inked(
    new THREE.CylinderGeometry(0.17, 0.17, 0.12, 32),
    glossy("#2f7bff"),
  );
  cup.rotation.z = Math.PI / 2;
  cup.position.set(-0.68, 0.2, 0);
  g.add(cup);
  const boom = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-0.7, 0.14, 0.06),
    new THREE.Vector3(-0.66, -0.06, 0.3),
    new THREE.Vector3(-0.4, -0.16, 0.4),
    new THREE.Vector3(-0.17, -0.17, 0.4),
  ]);
  g.add(inkedTube(boom, 0.016, glossy("#2b2b31"), false, 48));
  const mic = inked(
    new THREE.SphereGeometry(0.055, 18, 12),
    glossy("#1d2740"),
    0.014,
  );
  mic.position.set(-0.15, -0.17, 0.4);
  g.add(mic);
  return g;
}

/** Lab goggles pushed up on the forehead. */
function goggles(): THREE.Group {
  const g = new THREE.Group();
  g.add(band(0.5, 0.03, "#4a4f63", 0.025));
  const lensGeo = new THREE.CylinderGeometry(0.13, 0.13, 0.06, 32);
  const frame = glossy("#4a4f63");
  const glass = new THREE.MeshPhysicalMaterial({
    color: "#9fe3ff",
    roughness: 0.05,
    transmission: 0.5,
    thickness: 0.1,
    clearcoat: 1,
  });
  for (const side of [-1, 1]) {
    const cup = inked(lensGeo, frame, 0.014);
    cup.rotation.x = Math.PI / 2;
    cup.scale.set(1, 1, 0.82);
    cup.position.set(side * 0.2, 0.5, 0.34);
    const lens = new THREE.Mesh(new THREE.CircleGeometry(0.105, 32), glass);
    lens.position.set(side * 0.2, 0.5, 0.375);
    const shine = new THREE.Mesh(
      new THREE.PlaneGeometry(0.1, 0.022),
      new THREE.MeshBasicMaterial({ color: "#ffffff" }),
    );
    shine.position.set(side * 0.2 - 0.02, 0.54, 0.378);
    shine.rotation.z = 0.5;
    g.add(cup, lens, shine);
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.12, 0.03, 0.03), frame);
  bridge.position.set(0, 0.5, 0.35);
  g.add(bridge);
  return g;
}

/** A droopy nightcap with stripes and a pompom. */
const nightcap = () => droopy("#6c8cff", "#ffffff", "#ffffff", "#ffffff");

/** A writer's quill tucked in a purple band. */
function quill(): THREE.Group {
  const g = new THREE.Group();
  g.add(band(0.55, 0.034, "#8a5cd1", 0.03));
  const feather = new THREE.Shape();
  feather.moveTo(0, 0);
  feather.quadraticCurveTo(0.14, 0.25, 0.04, 0.7);
  feather.quadraticCurveTo(-0.1, 0.3, 0, 0);
  const f = inked(
    new THREE.ExtrudeGeometry(feather, {
      depth: 0.012,
      bevelEnabled: true,
      bevelThickness: 0.006,
      bevelSize: 0.006,
      bevelSegments: 2,
      curveSegments: 16,
    }),
    glossy("#ffffff", { roughness: 0.6, clearcoat: 0.2 }),
    0.014,
  );
  const shaft = new THREE.Mesh(
    new THREE.TubeGeometry(
      new THREE.QuadraticBezierCurve3(
        new THREE.Vector3(0, -0.05, 0.012),
        new THREE.Vector3(0.05, 0.3, 0.014),
        new THREE.Vector3(0.04, 0.7, 0.014),
      ),
      20,
      0.008,
      6,
    ),
    glossy("#b8bccb"),
  );
  f.add(shaft);
  // Tucked in the band on its right side, standing up and leaning back.
  f.position.set(headAt(0.55).side + 0.06, 0.5, 0.02);
  f.rotation.set(0, -Math.PI / 2 + 0.25, -0.25);
  g.add(f);
  return g;
}

/** Santa's hat: red, droopy, a white brim and pompom. */
const santa = () => droopy("#e23b3b", null, "#ffffff", "#ffffff");

/** A witch's hat: a crown over the head, a wide brim round it, a bent
 * cone on top, an orange band. */
function witch(): THREE.Group {
  const g = new THREE.Group();
  const purple = glossy("#3b2a5c", { roughness: 0.6, side: THREE.DoubleSide });
  const cut = 0.54;
  const r = 0.64;
  g.add(hood(cut, r, purple));
  // The brim: a ring from the crown's edge outward, with a hole its shape.
  const edge = hoodEdge(cut, r, 0);
  const brim = new THREE.Shape();
  brim.absellipse(0, 0, 0.92, 0.62, 0, Math.PI * 2, false, 0);
  const hole = new THREE.Path();
  edge
    .slice()
    .reverse()
    .forEach((p, i) => (i ? hole.lineTo(p.x, -p.z) : hole.moveTo(p.x, -p.z)));
  brim.holes.push(hole);
  const brimMesh = inked(
    new THREE.ExtrudeGeometry(brim, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.008,
      bevelSize: 0.008,
      bevelSegments: 2,
      curveSegments: 48,
    }),
    purple,
    0.012,
  );
  brimMesh.rotation.x = -Math.PI / 2;
  brimMesh.position.y = cut - 0.01;
  g.add(brimMesh);
  const { geo } = bentCone(0.32, 0.72, 0.9);
  const cone = inked(geo, purple);
  cone.position.set(-0.03, 0.8, 0);
  cone.rotation.y = Math.PI;
  cone.scale.z = 1.1;
  g.add(cone);
  const ribbon = inked(
    new THREE.TorusGeometry(0.3, 0.045, 12, 48),
    glossy("#ff9f1c"),
    0.012,
  );
  ribbon.rotation.x = Math.PI / 2;
  ribbon.scale.set(1, 1.1, 1);
  ribbon.position.set(-0.04, 0.86, 0);
  g.add(ribbon);
  return g;
}

/** A Carnival mask over the eyes (holes for them), a feather. */
function mask(): THREE.Group {
  const g = new THREE.Group();
  const s = new THREE.Shape();
  s.moveTo(-0.42, 0.04);
  s.bezierCurveTo(-0.38, 0.2, -0.16, 0.22, -0.06, 0.13);
  s.quadraticCurveTo(0, 0.1, 0.06, 0.13);
  s.bezierCurveTo(0.16, 0.22, 0.38, 0.2, 0.42, 0.04);
  s.bezierCurveTo(0.36, -0.14, 0.16, -0.16, 0.06, -0.06);
  s.quadraticCurveTo(0, -0.03, -0.06, -0.06);
  s.bezierCurveTo(-0.16, -0.16, -0.36, -0.14, -0.42, 0.04);
  for (const x of [-0.2, 0.2]) {
    const hole = new THREE.Path();
    hole.absellipse(x, 0.02, 0.12, 0.13, 0, Math.PI * 2, false, 0);
    s.holes.push(hole);
  }
  const m = inked(
    new THREE.ExtrudeGeometry(s, {
      depth: 0.025,
      bevelEnabled: true,
      bevelThickness: 0.01,
      bevelSize: 0.01,
      bevelSegments: 2,
      curveSegments: 24,
    }),
    glossy("#c03dd6", { roughness: 0.3 }),
    0.012,
  );
  m.position.set(0, 0.05, 0.31);
  g.add(m);
  const feather = new THREE.Shape();
  feather.moveTo(0, 0);
  feather.quadraticCurveTo(0.12, 0.2, 0.08, 0.5);
  feather.quadraticCurveTo(-0.04, 0.24, 0, 0);
  const f = inked(
    new THREE.ExtrudeGeometry(feather, {
      depth: 0.01,
      bevelEnabled: true,
      bevelThickness: 0.005,
      bevelSize: 0.005,
      bevelSegments: 2,
    }),
    glossy("#ffc531"),
    0.012,
  );
  f.position.set(0.38, 0.12, 0.33);
  f.rotation.z = -0.35;
  g.add(f);
  return g;
}

/** A crown of daisies, round the head's real shape. */
function flowers(): THREE.Group {
  const g = new THREE.Group();
  const y = 0.56;
  g.add(band(y, 0.026, "#5fae47", 0.03));
  const ring = section(y, 0.09, 96);
  const petal = new THREE.SphereGeometry(0.05, 12, 8);
  const colors = [
    "#ffffff",
    "#ff8fb8",
    "#ffffff",
    "#ffd23f",
    "#ffffff",
    "#ff8fb8",
  ];
  // Spread over the front and the sides (by index round the section).
  const at = [0, 7, 14, 21, 30, 66, 75, 82, 89];
  at.forEach((idx, i) => {
    const p = ring[idx % ring.length];
    const flower = new THREE.Group();
    const mat = glossy(colors[i % colors.length], { roughness: 0.5 });
    for (let k = 0; k < 7; k++) {
      const m = new THREE.Mesh(petal, mat);
      const ang = (k / 7) * Math.PI * 2;
      m.position.set(Math.cos(ang) * 0.06, Math.sin(ang) * 0.06, 0);
      m.scale.set(1, 0.6, 0.35);
      m.rotation.z = ang;
      flower.add(m);
    }
    const heart = new THREE.Mesh(
      new THREE.SphereGeometry(0.035, 12, 8),
      glossy("#ffb31a"),
    );
    heart.scale.z = 0.6;
    heart.position.z = 0.015;
    flower.add(heart);
    flower.position.copy(p);
    flower.position.y += 0.02;
    // Facing out from the head.
    flower.lookAt(p.x * 2, p.y + 0.3, p.z * 2);
    g.add(flower);
  });
  return g;
}

/** A birthday cake on its head, candles flickering. */
function cake(): THREE.Group {
  const g = new THREE.Group();
  const sponge = inked(
    new THREE.CylinderGeometry(0.3, 0.3, 0.2, 40),
    glossy("#ff9ec4", { roughness: 0.6, clearcoat: 0.3 }),
  );
  g.add(sponge);
  const icing = inked(
    new THREE.CylinderGeometry(0.31, 0.31, 0.06, 40),
    glossy("#ffffff", { roughness: 0.4 }),
    0.012,
  );
  icing.position.y = 0.11;
  g.add(icing);
  // Drips of icing down its side.
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2;
    const drip = new THREE.Mesh(
      new THREE.CapsuleGeometry(0.03, 0.04 + (i % 3) * 0.03, 4, 8),
      glossy("#ffffff", { roughness: 0.4 }),
    );
    drip.position.set(
      Math.sin(a) * 0.305,
      0.06 - (i % 3) * 0.015,
      Math.cos(a) * 0.305,
    );
    g.add(drip);
  }
  const flames: THREE.Mesh[] = [];
  const flameMat = new THREE.MeshBasicMaterial({ color: "#ffb02e" });
  [-0.13, 0, 0.13].forEach((x, i) => {
    const candle = new THREE.Mesh(
      new THREE.CylinderGeometry(0.022, 0.022, 0.18, 10),
      new THREE.MeshPhysicalMaterial({
        map: stripes(["#6cc4ff", "#ffd23f", "#7ee08a"][i], "#ffffff", 4),
        roughness: 0.5,
      }),
    );
    candle.position.set(x, 0.23, i === 1 ? 0.04 : -0.03);
    const flame = new THREE.Mesh(
      new THREE.SphereGeometry(0.03, 10, 8),
      flameMat,
    );
    flame.scale.set(0.8, 1.6, 0.8);
    flame.position.set(x, 0.36, candle.position.z);
    flames.push(flame);
    g.add(candle, flame);
  });
  g.position.set(0, 0.92, 0);
  g.scale.set(1, 1, 0.85);
  g.userData.tick = (t: number) => {
    flames.forEach((f, i) => {
      const k =
        1 + 0.18 * Math.sin(t * 17 + i * 2) + 0.1 * Math.sin(t * 29 + i);
      f.scale.set(0.8, 1.6 * k, 0.8);
    });
  };
  return g;
}

export const HATS_3D = {
  bat,
  hero,
  bolt,
  beret,
  antenna,
  pencil,
  operator,
  goggles,
  nightcap,
  quill,
  santa,
  witch,
  mask,
  flowers,
  cake,
};
