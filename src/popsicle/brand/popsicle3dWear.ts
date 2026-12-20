import * as THREE from "three";
import {
  crownBand,
  glossy,
  gold,
  inked,
  inkedTube,
  stripes,
} from "./popsicle3dParts";
import { HATS_3D, section } from "./popsicle3dHats";
import { SLOT_OF, type Slot, type WearId } from "./wear";

export { SLOT_OF, WARDROBE, SEASONAL, type Slot, type WearId } from "./wear";

/*
 * What the 3D Popsicle wears (brand/popsicle3d.ts), one thing per place:
 * on its head, on its face, over its ears, round its neck, around it. They go
 * together (a cap, shades and a scarf), each with the logo's dark outline.
 * The ids are the hats' (bar/extras.tsx) where there's one, so what was won
 * on the bar is the same thing here. Some come with a look (Bat's ears,
 * Orpheus's laurel, Galaxy's ring, popsicle3dLooks.ts) and fill a place
 * left empty. A thing that moves (the ring) has a `tick` in its userData.
 *
 * Units are the model's: the body 1 wide, the top of its head at y 0.86,
 * its front at z 0.30.
 */

function cap(): THREE.Group {
  const g = new THREE.Group();
  const red = glossy("#e64a3b");
  const dome = inked(
    new THREE.SphereGeometry(0.66, 40, 20, 0, Math.PI * 2, 0, Math.PI / 2),
    red,
  );
  // Over the top of its head, the crown well above it.
  dome.scale.set(1, 0.62, 0.66);
  dome.position.set(0, 0.57, 0);
  const brim = inked(new THREE.CylinderGeometry(0.34, 0.34, 0.035, 40), red);
  brim.scale.set(1, 1, 0.75);
  brim.position.set(0, 0.6, 0.38);
  brim.rotation.x = 0.12;
  const button = new THREE.Mesh(
    new THREE.SphereGeometry(0.05, 16, 12),
    glossy("#ffffff"),
  );
  button.position.set(0, 0.98, 0);
  g.add(dome, brim, button);
  g.rotation.z = -0.08;
  return g;
}

function party(): THREE.Group {
  const g = new THREE.Group();
  const cone = inked(new THREE.ConeGeometry(0.21, 0.6, 40), glossy("#ff5fa2"));
  cone.position.y = 0.3;
  g.add(cone);
  for (const [y, r] of [
    [0.12, 0.17],
    [0.3, 0.11],
  ]) {
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(r, 0.025, 10, 32),
      glossy("#ffd23f"),
    );
    ring.rotation.x = Math.PI / 2;
    ring.position.y = y;
    g.add(ring);
  }
  const pom = inked(new THREE.SphereGeometry(0.085, 18, 14), glossy("#ffd23f"));
  pom.position.y = 0.62;
  g.add(pom);
  g.position.set(0.12, 0.8, 0);
  g.rotation.z = -0.24;
  return g;
}

function crown(): THREE.Group {
  const g = new THREE.Group();
  const metal = gold();
  // Wide enough to clear the head's corners (the body is squarish seen
  // from above: 0.28 to its sides and 0.30 to its front up here).
  const r = 0.44;
  const points = 5;
  const base = 0.14;
  const peak = 0.23;
  g.add(new THREE.Mesh(crownBand(r, base, peak, points), metal));
  // A rolled rim at the bottom, and one along the band's middle.
  const rim = new THREE.Mesh(new THREE.TorusGeometry(r, 0.03, 12, 72), metal);
  rim.rotation.x = Math.PI / 2;
  g.add(rim);
  const rim2 = new THREE.Mesh(
    new THREE.TorusGeometry(r * 1.03, 0.016, 10, 72),
    metal,
  );
  rim2.rotation.x = Math.PI / 2;
  rim2.position.y = base * 0.75;
  g.add(rim2);
  // Red velvet inside, showing between the peaks.
  const velvet = new THREE.Mesh(
    new THREE.SphereGeometry(r * 0.97, 32, 16, 0, Math.PI * 2, 0, Math.PI / 2),
    glossy("#b3162c", { roughness: 0.8, clearcoat: 0 }),
  );
  velvet.scale.set(1, 0.55, 1);
  velvet.position.y = 0.04;
  g.add(velvet);
  // Pearls on the peaks.
  const pearl = glossy("#fbf6ee", { roughness: 0.18, clearcoat: 1 });
  for (let k = 0; k < points; k++) {
    const a = (k / points) * Math.PI * 2;
    const rt = r * 1.07;
    const ball = new THREE.Mesh(new THREE.SphereGeometry(0.042, 16, 12), pearl);
    ball.position.set(Math.sin(a) * rt, base + peak + 0.03, Math.cos(a) * rt);
    g.add(ball);
  }
  // Gems along the band: a big ruby in front, a sapphire and an emerald.
  const gems: [number, string, number][] = [
    [0, "#e0193a", 0.058],
    [-0.75, "#2f7bff", 0.042],
    [0.75, "#17b07a", 0.042],
  ];
  for (const [a, color, size] of gems) {
    const gem = new THREE.Mesh(
      new THREE.OctahedronGeometry(size, 0),
      glossy(color, { roughness: 0.05, clearcoat: 1 }),
    );
    gem.scale.set(1, 1.2, 0.55);
    gem.position.set(
      Math.sin(a) * r * 1.05,
      base * 0.45,
      Math.cos(a) * r * 1.05,
    );
    gem.rotation.y = a;
    g.add(gem);
  }
  g.position.set(0.02, 0.82, 0);
  g.rotation.set(0.04, 0, 0.06);
  return g;
}

function headphones(): THREE.Group {
  const g = new THREE.Group();
  const band = inked(
    new THREE.TorusGeometry(0.67, 0.045, 12, 48, Math.PI),
    glossy("#2b2b31"),
  );
  band.position.y = 0.22;
  g.add(band);
  for (const side of [-1, 1]) {
    const cup = inked(
      new THREE.CylinderGeometry(0.17, 0.17, 0.13, 32),
      glossy("#f4f4f6"),
    );
    cup.rotation.z = Math.PI / 2;
    cup.position.set(side * 0.66, 0.2, 0);
    const ring = new THREE.Mesh(
      new THREE.TorusGeometry(0.13, 0.03, 10, 32),
      glossy("#ff5a5f"),
    );
    ring.rotation.y = Math.PI / 2;
    ring.position.set(side * 0.735, 0.2, 0);
    g.add(cup, ring);
  }
  return g;
}

function shades(): THREE.Group {
  const g = new THREE.Group();
  const glass = glossy("#0e0e12", {
    metalness: 0.4,
    roughness: 0.05,
    clearcoat: 1,
  });
  const lens = new THREE.Shape();
  const w = 0.17;
  const h = 0.11;
  lens.moveTo(-w, h);
  lens.lineTo(w, h);
  lens.quadraticCurveTo(w + 0.02, -h * 0.4, w * 0.4, -h);
  lens.lineTo(-w * 0.4, -h);
  lens.quadraticCurveTo(-w - 0.02, -h * 0.4, -w, h);
  for (const side of [-1, 1]) {
    const l = inked(
      new THREE.ExtrudeGeometry(lens, {
        depth: 0.03,
        bevelEnabled: true,
        bevelThickness: 0.01,
        bevelSize: 0.01,
        bevelSegments: 3,
      }),
      glass,
      0.018,
    );
    l.position.set(side * 0.22, 0.06, 0.34);
    g.add(l);
  }
  // The arms: from the lenses' outer edges round the head's corners to its
  // sides, just clear of it (straight, they went through the head).
  const ring = section(0.12, 0.035, 96);
  for (const side of [-1, 1]) {
    const pts = [new THREE.Vector3(side * 0.38, 0.12, 0.345)];
    for (const p of ring)
      if (p.x * side > 0.4 && p.z > -0.12) pts.push(p.clone());
    pts.sort((a, b) => b.z - a.z);
    g.add(
      new THREE.Mesh(
        new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts), 40, 0.016, 8),
        glass,
      ),
    );
  }
  const bridge = new THREE.Mesh(new THREE.BoxGeometry(0.1, 0.03, 0.03), glass);
  bridge.position.set(0, 0.14, 0.36);
  g.add(bridge);
  return g;
}

function scarf(): THREE.Group {
  const g = new THREE.Group();
  const wool = new THREE.MeshPhysicalMaterial({
    map: stripes("#e64a3b", "#ffffff", 14),
    roughness: 0.85,
  });
  // Round the body low down (it has no neck), clear of it: the body is
  // 0.61 to its sides and 0.30 to its front and back.
  const a = 0.74;
  const b = 0.43;
  const y = -0.47;
  const path = new THREE.CatmullRomCurve3(
    Array.from({ length: 24 }, (_, i) => {
      const t = (i / 24) * Math.PI * 2;
      // A little lower in front, where it hangs.
      return new THREE.Vector3(
        Math.sin(t) * a,
        y - 0.03 * Math.cos(t),
        Math.cos(t) * b,
      );
    }),
    true,
  );
  g.add(inkedTube(path, 0.085, wool, true));
  // The knot, in front on one side, and the two ends hanging from it.
  const knotAt = new THREE.Vector3(
    Math.sin(0.6) * a,
    y - 0.03,
    Math.cos(0.6) * b + 0.03,
  );
  const knot = inked(new THREE.SphereGeometry(0.1, 20, 14), wool, 0.02);
  knot.scale.set(1, 0.85, 0.75);
  knot.position.copy(knotAt);
  g.add(knot);
  const endShape = new THREE.Shape();
  endShape.moveTo(-0.065, 0);
  endShape.lineTo(0.065, 0);
  endShape.lineTo(0.085, -0.36);
  endShape.lineTo(-0.085, -0.36);
  endShape.lineTo(-0.065, 0);
  const fringe = glossy("#ffffff", { roughness: 0.9, clearcoat: 0 });
  [0, 1].forEach((i) => {
    const end = inked(
      new THREE.ExtrudeGeometry(endShape, {
        depth: 0.04,
        bevelEnabled: true,
        bevelThickness: 0.012,
        bevelSize: 0.012,
        bevelSegments: 3,
      }),
      wool,
      0.016,
    );
    end.position.set(
      knotAt.x - 0.03 + i * 0.1,
      knotAt.y - 0.02,
      knotAt.z + 0.02 + i * 0.03,
    );
    end.rotation.set(-0.18, 0, -0.08 + i * 0.28);
    for (let f = 0; f < 5; f++) {
      const thread = new THREE.Mesh(
        new THREE.CylinderGeometry(0.009, 0.009, 0.06, 6),
        fringe,
      );
      thread.position.set(-0.068 + f * 0.034, -0.39, 0.02);
      end.add(thread);
    }
    g.add(end);
  });
  return g;
}

/** An almond leaf, pointing up its y, flat in its x-y plane. */
function leafGeo(): THREE.ExtrudeGeometry {
  const sh = new THREE.Shape();
  sh.moveTo(0, 0);
  sh.quadraticCurveTo(0.055, 0.07, 0, 0.17);
  sh.quadraticCurveTo(-0.055, 0.07, 0, 0);
  return new THREE.ExtrudeGeometry(sh, {
    depth: 0.008,
    bevelEnabled: true,
    bevelThickness: 0.006,
    bevelSize: 0.006,
    bevelSegments: 2,
    curveSegments: 10,
  });
}

/** Two branches round its head from the back, meeting in front, leaves in
 * pairs along them: a laurel wreath. */
function laurel(): THREE.Group {
  const g = new THREE.Group();
  const leaves = [
    glossy("#7fb446", { roughness: 0.45 }),
    glossy("#5e9332", { roughness: 0.45 }),
  ];
  const stem = glossy("#c9a441", { metalness: 0.6, roughness: 0.3 });
  const geo = leafGeo();
  const R = 0.56;
  const y = 0.62;
  for (const side of [-1, 1]) {
    // From behind (a = ±(π − 0.25)) to just short of the front (±0.32).
    const from = side * (Math.PI - 0.25);
    const to = side * 0.32;
    const at = (t: number) => {
      const a = from + (to - from) * t;
      return new THREE.Vector3(
        Math.sin(a) * R,
        y + 0.04 * Math.sin(t * Math.PI),
        Math.cos(a) * R,
      );
    };
    const curve = new THREE.CatmullRomCurve3(
      Array.from({ length: 9 }, (_, i) => at(i / 8)),
    );
    g.add(
      new THREE.Mesh(new THREE.TubeGeometry(curve, 40, 0.014, 8, false), stem),
    );
    const n = 9;
    for (let i = 0; i < n; i++) {
      const t = (i + 0.5) / n;
      const p = at(t);
      const tangent = curve.getTangent(t).normalize();
      const out = new THREE.Vector3(p.x, 0, p.z).normalize();
      for (const lift of [-1, 1]) {
        // Pointing forward along the branch, tipped up or down, its face out.
        const dir = tangent
          .clone()
          .multiplyScalar(Math.cos(0.65))
          .add(new THREE.Vector3(0, lift * Math.sin(0.65), 0))
          .normalize();
        const xAxis = new THREE.Vector3().crossVectors(dir, out).normalize();
        const zAxis = new THREE.Vector3().crossVectors(xAxis, dir).normalize();
        const leaf = new THREE.Mesh(geo, leaves[(i + (lift > 0 ? 0 : 1)) % 2]);
        leaf.matrixAutoUpdate = false;
        leaf.matrix.makeBasis(xAxis, dir, zAxis);
        const scale = 1.05 + 0.45 * (1 - t);
        leaf.matrix.scale(new THREE.Vector3(scale, scale, scale));
        leaf.matrix.setPosition(p);
        g.add(leaf);
      }
    }
  }
  // Level on its head, just tipped toward the front so it shows.
  g.rotation.set(0.18, 0, -0.05);
  g.position.set(0, 0.06, 0);
  return g;
}

/** Galaxy's ring, like a planet's, tilted round it; little lights go round
 * on it. */
function galaxyRing(): THREE.Group {
  const g = new THREE.Group();
  const band = (r1: number, r2: number, color: string, opacity: number) =>
    new THREE.Mesh(
      new THREE.RingGeometry(r1, r2, 120, 1),
      new THREE.MeshBasicMaterial({
        color,
        transparent: true,
        opacity,
        side: THREE.DoubleSide,
        depthWrite: false,
      }),
    );
  // Wider than the body every way, so it never goes through it.
  g.add(
    band(0.8, 0.86, "#ff9be3", 0.55),
    band(0.88, 1.0, "#a77bff", 0.6),
    band(1.02, 1.1, "#e9dcff", 0.4),
  );
  const orbit = new THREE.Group();
  const light = new THREE.MeshBasicMaterial({ color: "#ffffff" });
  const pink = new THREE.MeshBasicMaterial({ color: "#ffc4f0" });
  for (let i = 0; i < 14; i++) {
    const a = (i / 14) * Math.PI * 2 + (i % 3) * 0.2;
    const r = 0.83 + ((i * 37) % 25) / 100;
    const big = i % 5 === 0;
    const dot = new THREE.Mesh(
      new THREE.SphereGeometry(big ? 0.035 : 0.018, 10, 8),
      i % 2 ? pink : light,
    );
    dot.position.set(Math.cos(a) * r, Math.sin(a) * r, 0.01);
    orbit.add(dot);
  }
  g.add(orbit);
  g.rotation.set(Math.PI / 2 - 0.38, 0, 0.32);
  g.position.y = 0.02;
  g.userData.tick = (t: number) => {
    orbit.rotation.z = t * 0.5;
  };
  return g;
}

function batEars(): THREE.Group {
  const g = new THREE.Group();
  const dark = glossy("#16171b");
  const pink = glossy("#ff8aa8", { roughness: 0.6 });
  for (const side of [-1, 1]) {
    const ear = inked(new THREE.ConeGeometry(0.17, 0.36, 4), dark);
    ear.position.set(side * 0.3, 0.92, 0);
    ear.rotation.set(0, Math.PI / 4, -side * 0.32);
    const inner = new THREE.Mesh(new THREE.ConeGeometry(0.09, 0.22, 4), pink);
    inner.position.set(0, -0.03, 0.06);
    ear.add(inner);
    g.add(ear);
  }
  return g;
}

const BUILD: Record<WearId, () => THREE.Group> = {
  cap,
  party,
  crown,
  headphones,
  shades,
  scarf,
  laurel,
  batEars,
  galaxyRing,
  ...HATS_3D,
};

/** What it has on: what was chosen, one per place, and the look's own
 * things where nothing was chosen. */
export function dressed(chosen: WearId[], fromLook: WearId[]): WearId[] {
  const bySlot = new Map<Slot, WearId>();
  for (const id of fromLook) bySlot.set(SLOT_OF[id], id);
  for (const id of chosen) bySlot.set(SLOT_OF[id], id);
  return [...bySlot.values()];
}

export function buildWear(id: WearId): THREE.Group {
  const g = BUILD[id]();
  g.name = id;
  return g;
}
