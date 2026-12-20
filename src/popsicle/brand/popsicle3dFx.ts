import * as THREE from "three";
import { gold, glossy, inked } from "./popsicle3dParts";

/*
 * What happens around the 3D Popsicle (brand/popsicle3d.ts): a trophy's
 * party (confetti and a gold cup over its head) and the seasons' (snow in
 * December, fireworks at New Year, confetti at Carnival, a bee in spring,
 * drops as it melts in summer, little bats at Halloween). In the model's
 * units, round its body's center: add `group` to Popsicle's `center`.
 */

export type SeasonFx =
  | "snow"
  | "fireworks"
  | "confetti"
  | "bee"
  | "melt"
  | "bats"
  | null;

const CONFETTI = [
  "#ff5a5f",
  "#ffd23f",
  "#2f7bff",
  "#3ecf8e",
  "#c03dd6",
  "#ff9f1c",
];

interface Bit {
  mesh: THREE.Object3D;
  v: THREE.Vector3;
  spin: THREE.Vector3;
  life: number;
  age: number;
  /** Falls (confetti) or floats (sparks). */
  g: number;
}

export class PopsicleFx {
  readonly group = new THREE.Group();
  private bits: Bit[] = [];
  private season: SeasonFx = null;
  private seasonG = new THREE.Group();
  private cup: THREE.Group | null = null;
  private cupAge = 0;
  private t = 0;
  private nextSpark = 0;
  private bee: THREE.Group | null = null;
  private drops: THREE.Mesh[] = [];
  private bats: THREE.Group[] = [];
  private flakes: THREE.Mesh[] = [];
  private readonly confettiGeo = new THREE.PlaneGeometry(0.07, 0.035);
  private readonly sparkGeo = new THREE.SphereGeometry(0.025, 6, 4);

  constructor() {
    this.group.add(this.seasonG);
  }

  /** A burst going on (confetti, sparks, the cup): worth every frame. */
  get bursting(): boolean {
    return this.bits.length > 0 || this.cup !== null;
  }

  /** The season's effect is on (snow falls, the bee flies…). */
  get ambient(): boolean {
    return this.season !== null;
  }

  /** A trophy: confetti bursts out and a gold cup rises over its head. */
  celebrate() {
    for (let i = 0; i < 70; i++) {
      const mat = new THREE.MeshBasicMaterial({
        color: CONFETTI[i % CONFETTI.length],
        side: THREE.DoubleSide,
        transparent: true,
      });
      const m = new THREE.Mesh(this.confettiGeo, mat);
      const a = Math.random() * Math.PI * 2;
      const up = 2.6 + Math.random() * 2.6;
      m.position.set(0, 0.9, 0.1);
      this.add(m, {
        v: new THREE.Vector3(
          Math.cos(a) * (0.8 + Math.random() * 1.6),
          up,
          Math.sin(a) * 0.8,
        ),
        life: 2.4 + Math.random() * 0.8,
        g: 5.5,
      });
    }
    this.cup?.removeFromParent();
    this.cup = trophyCup();
    this.cupAge = 0;
    this.group.add(this.cup);
  }

  /** The season's own effect, on until changed. */
  setSeason(kind: SeasonFx) {
    if (kind === this.season) return;
    this.season = kind;
    for (const c of [...this.seasonG.children]) this.seasonG.remove(c);
    this.bee = null;
    this.drops = [];
    this.bats = [];
    this.flakes = [];
    if (kind === "snow") {
      const mat = new THREE.MeshBasicMaterial({
        color: "#ffffff",
        transparent: true,
        opacity: 0.95,
      });
      const geo = new THREE.SphereGeometry(0.035, 8, 6);
      for (let i = 0; i < 26; i++) {
        const f = new THREE.Mesh(geo, mat);
        f.position.set(
          (Math.random() - 0.5) * 3.2,
          Math.random() * 3.6 - 1.4,
          (Math.random() - 0.5) * 0.8,
        );
        f.userData.speed = 0.35 + Math.random() * 0.35;
        f.userData.phase = Math.random() * 6;
        f.scale.setScalar(0.6 + Math.random() * 0.8);
        this.flakes.push(f);
        this.seasonG.add(f);
      }
      // A little snow on its head.
      const cap = new THREE.Mesh(
        new THREE.SphereGeometry(0.42, 28, 10, 0, Math.PI * 2, 0, Math.PI / 2),
        glossy("#ffffff", { roughness: 0.9, clearcoat: 0 }),
      );
      cap.scale.set(1, 0.22, 0.75);
      cap.position.y = 0.82;
      this.seasonG.add(cap);
    } else if (kind === "bee") {
      this.bee = bee();
      this.seasonG.add(this.bee);
    } else if (kind === "melt") {
      const mat = new THREE.MeshPhysicalMaterial({
        color: "#3a3a44",
        roughness: 0.1,
        clearcoat: 1,
      });
      for (let i = 0; i < 3; i++) {
        const d = new THREE.Mesh(new THREE.SphereGeometry(0.05, 14, 10), mat);
        d.userData.x = [-0.36, 0.1, 0.42][i];
        d.userData.phase = i * 0.9;
        this.drops.push(d);
        this.seasonG.add(d);
      }
    } else if (kind === "bats") {
      for (let i = 0; i < 3; i++) {
        const b = bat();
        b.userData.phase = (i / 3) * Math.PI * 2;
        b.userData.r = 1.05 + i * 0.18;
        this.bats.push(b);
        this.seasonG.add(b);
      }
    }
  }

  update(dt: number) {
    this.t += dt;
    const t = this.t;
    // Confetti and sparks.
    for (const b of this.bits) {
      b.age += dt;
      b.v.y -= b.g * dt;
      b.v.multiplyScalar(1 - 1.6 * dt);
      b.mesh.position.addScaledVector(b.v, dt);
      b.mesh.rotation.x += b.spin.x * dt;
      b.mesh.rotation.y += b.spin.y * dt;
      const mat = (b.mesh as THREE.Mesh).material as THREE.MeshBasicMaterial;
      mat.opacity = Math.min(1, 3 * (1 - b.age / b.life));
    }
    for (const b of this.bits.filter((x) => x.age >= x.life)) {
      b.mesh.removeFromParent();
      ((b.mesh as THREE.Mesh).material as THREE.Material).dispose();
    }
    this.bits = this.bits.filter((x) => x.age < x.life);
    // The cup: up, a shine, then gone.
    if (this.cup) {
      this.cupAge += dt;
      const a = this.cupAge;
      const rise = 1 - Math.exp(-a * 5);
      this.cup.position.set(0, 1.0 + 0.55 * rise, 0.1);
      this.cup.rotation.y = Math.sin(a * 3) * 0.5;
      this.cup.scale.setScalar(
        Math.min(1, a * 4) * (a > 2.6 ? Math.max(0, 1 - (a - 2.6) * 3) : 1),
      );
      if (a > 3) {
        this.cup.removeFromParent();
        this.cup = null;
      }
    }
    // The season.
    switch (this.season) {
      case "snow":
        for (const f of this.flakes) {
          f.position.y -= f.userData.speed * dt;
          f.position.x += Math.sin(t * 1.3 + f.userData.phase) * 0.12 * dt;
          if (f.position.y < -1.5) f.position.y = 2.2;
        }
        break;
      case "fireworks":
      case "confetti":
        if (t > this.nextSpark) {
          this.nextSpark = t + (this.season === "fireworks" ? 1.3 : 0.25);
          if (this.season === "fireworks") this.firework();
          else this.flutter();
        }
        break;
      case "bee":
        if (this.bee) {
          const a = t * 1.4;
          this.bee.position.set(
            Math.cos(a) * 0.95,
            0.75 + 0.18 * Math.sin(t * 3.1),
            Math.sin(a) * 0.55,
          );
          this.bee.rotation.y = -a + Math.PI;
          this.bee.children[0].rotation.x = 0.6 * Math.sin(t * 60);
          this.bee.children[1].rotation.x = -0.6 * Math.sin(t * 60);
        }
        break;
      case "melt":
        for (const d of this.drops) {
          // Grows under its edge, drops, again.
          const k = ((t * 0.45 + d.userData.phase) % 2) / 2;
          const grow = Math.min(1, k * 2.2);
          const fall = Math.max(0, k - 0.45) / 0.55;
          d.scale.set(0.5 + 0.6 * grow, 0.6 + 0.9 * grow, 0.6 + 0.6 * grow);
          d.position.set(d.userData.x, -0.88 - 2.4 * fall * fall, 0.18);
          d.visible = fall < 0.9;
        }
        break;
      case "bats":
        for (const b of this.bats) {
          const a = t * 0.9 + b.userData.phase;
          const r = b.userData.r as number;
          b.position.set(
            Math.cos(a) * r,
            0.95 + 0.25 * Math.sin(t * 2 + r),
            Math.sin(a) * r * 0.5,
          );
          b.rotation.y = -a;
          const flap = Math.sin(t * 18 + r * 5) * 0.7;
          b.children[0].rotation.z = flap;
          b.children[1].rotation.z = -flap;
        }
        break;
    }
  }

  private add(
    mesh: THREE.Object3D,
    o: { v: THREE.Vector3; life: number; g: number },
  ) {
    this.group.add(mesh);
    this.bits.push({
      mesh,
      v: o.v,
      spin: new THREE.Vector3(Math.random() * 12, Math.random() * 12, 0),
      life: o.life,
      age: 0,
      g: o.g,
    });
  }

  /** A burst of sparks above and beside it. */
  private firework() {
    const at = new THREE.Vector3(
      (Math.random() - 0.5) * 2.4,
      1.3 + Math.random() * 0.7,
      -0.3,
    );
    const color = CONFETTI[Math.floor(Math.random() * CONFETTI.length)];
    for (let i = 0; i < 22; i++) {
      const m = new THREE.Mesh(
        this.sparkGeo,
        new THREE.MeshBasicMaterial({ color, transparent: true }),
      );
      m.position.copy(at);
      const a = (i / 22) * Math.PI * 2;
      this.add(m, {
        v: new THREE.Vector3(Math.cos(a) * 1.4, Math.sin(a) * 1.4, 0),
        life: 0.9,
        g: 1.2,
      });
    }
  }

  /** A few confetti drifting down from above. */
  private flutter() {
    const mat = new THREE.MeshBasicMaterial({
      color: CONFETTI[Math.floor(Math.random() * CONFETTI.length)],
      side: THREE.DoubleSide,
      transparent: true,
    });
    const m = new THREE.Mesh(this.confettiGeo, mat);
    m.position.set(
      (Math.random() - 0.5) * 2.6,
      2.1,
      (Math.random() - 0.5) * 0.6,
    );
    this.add(m, {
      v: new THREE.Vector3((Math.random() - 0.5) * 0.3, -0.5, 0),
      life: 4,
      g: 0.15,
    });
  }
}

/** A small gold cup with two handles on a dark base. */
function trophyCup(): THREE.Group {
  const g = new THREE.Group();
  const metal = gold();
  const bowl = inked(
    new THREE.LatheGeometry(
      [
        new THREE.Vector2(0.02, 0),
        new THREE.Vector2(0.06, 0.02),
        new THREE.Vector2(0.15, 0.1),
        new THREE.Vector2(0.19, 0.24),
        new THREE.Vector2(0.2, 0.3),
      ],
      32,
    ),
    metal,
    0.015,
  );
  bowl.position.y = 0.12;
  g.add(bowl);
  for (const side of [-1, 1]) {
    const handle = new THREE.Mesh(
      new THREE.TorusGeometry(0.07, 0.018, 8, 20, Math.PI),
      metal,
    );
    handle.position.set(side * 0.2, 0.32, 0);
    handle.rotation.z = side > 0 ? -Math.PI / 2 : Math.PI / 2;
    g.add(handle);
  }
  const stem = new THREE.Mesh(
    new THREE.CylinderGeometry(0.03, 0.05, 0.1, 12),
    metal,
  );
  stem.position.y = 0.07;
  g.add(stem);
  const base = inked(
    new THREE.BoxGeometry(0.22, 0.06, 0.16),
    glossy("#2b2b31"),
    0.014,
  );
  g.add(base);
  const star = new THREE.Mesh(
    new THREE.CircleGeometry(0.045, 5),
    new THREE.MeshBasicMaterial({ color: "#fff4c2" }),
  );
  star.position.set(0, 0.3, 0.2);
  g.add(star);
  return g;
}

function bee(): THREE.Group {
  const g = new THREE.Group();
  const wingMat = new THREE.MeshBasicMaterial({
    color: "#e8f4ff",
    transparent: true,
    opacity: 0.8,
    side: THREE.DoubleSide,
  });
  for (const side of [-1, 1]) {
    const w = new THREE.Mesh(new THREE.CircleGeometry(0.05, 12), wingMat);
    w.scale.set(1, 0.6, 1);
    w.position.set(0, 0.05, side * 0.03);
    w.rotation.y = Math.PI / 2;
    g.add(w);
  }
  const body = inked(
    new THREE.SphereGeometry(0.06, 16, 12),
    glossy("#ffd23f", { roughness: 0.5 }),
    0.012,
  );
  body.scale.set(1.35, 1, 1);
  g.add(body);
  const stripe = new THREE.Mesh(
    new THREE.TorusGeometry(0.058, 0.012, 6, 20),
    glossy("#1d1d22"),
  );
  stripe.rotation.y = Math.PI / 2;
  g.add(stripe);
  return g;
}

function bat(): THREE.Group {
  const g = new THREE.Group();
  const dark = glossy("#1d1d22", { side: THREE.DoubleSide });
  const wing = new THREE.Shape();
  wing.moveTo(0, 0);
  wing.lineTo(0.16, 0.06);
  wing.lineTo(0.13, 0.0);
  wing.lineTo(0.16, -0.04);
  wing.lineTo(0.08, -0.03);
  wing.lineTo(0, -0.04);
  const geo = new THREE.ShapeGeometry(wing);
  for (const side of [-1, 1]) {
    const w = new THREE.Mesh(geo, dark);
    w.scale.x = side;
    g.add(w);
  }
  const body = new THREE.Mesh(new THREE.SphereGeometry(0.035, 10, 8), dark);
  g.add(body);
  return g;
}
