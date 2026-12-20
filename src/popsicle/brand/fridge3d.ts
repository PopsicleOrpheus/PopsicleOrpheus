/*
 * Popsicle's fridge in 3D: the opening's (intro/fridge.ts) and the Freezer's
 * (freezer/film.ts). Enamel body, two doors with chrome handles, the logo
 * with its name on the freezer door, a sticker for each trophy, the room's
 * light behind the freezer door, a little puff of cold. `makeFridge` builds
 * one in a scene; its sizes in scene units are `FRIDGE`.
 */
import * as THREE from "three";
import { RoundedBoxGeometry } from "three/examples/jsm/geometries/RoundedBoxGeometry.js";
import logoUrl from "@/popsicle/brand/assets/logo.png";

/* ---------------- textures ---------------- */

function canvasTex(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
) {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  const g = c.getContext("2d")!;
  draw(g);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 4;
  return t;
}

/** A die-cut vinyl sticker: what `draw` paints, with a white border round it. */
function sticker(
  w: number,
  h: number,
  draw: (g: CanvasRenderingContext2D) => void,
  border = 14,
) {
  const inner = document.createElement("canvas");
  inner.width = w;
  inner.height = h;
  draw(inner.getContext("2d")!);
  return canvasTex(w + border * 2, h + border * 2, (g) => {
    // The white edge: the shape stamped all round, filled white.
    const edge = document.createElement("canvas");
    edge.width = w + border * 2;
    edge.height = h + border * 2;
    const e = edge.getContext("2d")!;
    for (let a = 0; a < Math.PI * 2; a += Math.PI / 16)
      e.drawImage(
        inner,
        border + Math.cos(a) * border,
        border + Math.sin(a) * border,
      );
    e.globalCompositeOperation = "source-in";
    e.fillStyle = "#ffffff";
    e.fillRect(0, 0, edge.width, edge.height);
    g.shadowColor = "rgba(0,0,0,.28)";
    g.shadowBlur = 10;
    g.shadowOffsetY = 4;
    g.drawImage(edge, 0, 0);
    g.shadowColor = "transparent";
    g.drawImage(inner, border, border);
  });
}

function popsicleShape(
  g: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  color: string,
  bite = false,
) {
  const r = w / 2;
  g.fillStyle = "#e2b884";
  g.beginPath();
  g.roundRect(x + w * 0.38, y + h * 0.72, w * 0.24, h * 0.3, w * 0.12);
  g.fill();
  g.fillStyle = color;
  g.beginPath();
  g.roundRect(x, y, w, h * 0.78, [r, r, w * 0.18, w * 0.18]);
  g.fill();
  if (bite) {
    g.globalCompositeOperation = "destination-out";
    for (const [bx, by] of [
      [0.95, 0.1],
      [1.0, 0.26],
      [0.92, 0.38],
    ]) {
      g.beginPath();
      g.arc(x + w * bx, y + h * by, w * 0.16, 0, Math.PI * 2);
      g.fill();
    }
    g.globalCompositeOperation = "source-over";
  }
  g.fillStyle = "rgba(255,255,255,.35)";
  g.beginPath();
  g.roundRect(x + w * 0.16, y + h * 0.1, w * 0.12, h * 0.45, w * 0.06);
  g.fill();
}

function face(g: CanvasRenderingContext2D, cx: number, cy: number, s: number) {
  g.fillStyle = "#16161a";
  for (const dx of [-1, 1]) {
    g.beginPath();
    g.ellipse(cx + dx * s * 0.22, cy, s * 0.08, s * 0.1, 0, 0, Math.PI * 2);
    g.fill();
  }
  g.strokeStyle = "#16161a";
  g.lineWidth = s * 0.05;
  g.lineCap = "round";
  g.beginPath();
  g.arc(cx, cy + s * 0.08, s * 0.14, 0.2, Math.PI - 0.2);
  g.stroke();
}

const STICKERS = {
  pink: sticker(120, 200, (g) => {
    popsicleShape(g, 10, 6, 100, 190, "#ff7aa8", true);
    face(g, 60, 70, 90);
  }),
  mint: sticker(110, 190, (g) => {
    popsicleShape(g, 8, 6, 94, 180, "#7fdcc0");
    face(g, 55, 66, 84);
  }),
  brrr: sticker(260, 130, (g) => {
    g.fillStyle = "#3f7cff";
    g.beginPath();
    g.roundRect(8, 8, 244, 92, 40);
    g.fill();
    g.beginPath();
    g.moveTo(60, 96);
    g.lineTo(44, 126);
    g.lineTo(96, 98);
    g.fill();
    g.fillStyle = "#ffffff";
    g.font = "900 64px ui-rounded, 'Arial Rounded MT Bold', system-ui";
    g.textAlign = "center";
    g.textBaseline = "middle";
    g.fillText("BRRR!", 130, 56);
  }),
  flake: sticker(150, 150, (g) => {
    g.translate(75, 75);
    g.strokeStyle = "#5fb8ff";
    g.lineWidth = 12;
    g.lineCap = "round";
    for (let i = 0; i < 6; i++) {
      g.rotate(Math.PI / 3);
      g.beginPath();
      g.moveTo(0, 0);
      g.lineTo(0, -64);
      g.moveTo(0, -38);
      g.lineTo(-18, -54);
      g.moveTo(0, -38);
      g.lineTo(18, -54);
      g.stroke();
    }
  }),
  star: sticker(150, 150, (g) => {
    g.translate(75, 78);
    g.fillStyle = "#ffcf3f";
    g.beginPath();
    for (let i = 0; i < 10; i++) {
      const r = i % 2 ? 30 : 70;
      const a = (i * Math.PI) / 5 - Math.PI / 2;
      g.lineTo(Math.cos(a) * r, Math.sin(a) * r);
    }
    g.closePath();
    g.fill();
    face(g, 0, 4, 70);
  }),
  cup: sticker(130, 150, (g) => {
    g.fillStyle = "#ffc23d";
    g.beginPath();
    g.moveTo(25, 10);
    g.lineTo(105, 10);
    g.quadraticCurveTo(104, 78, 65, 88);
    g.quadraticCurveTo(26, 78, 25, 10);
    g.fill();
    g.lineWidth = 9;
    g.strokeStyle = "#ffc23d";
    for (const [x, d] of [
      [25, -1],
      [105, 1],
    ]) {
      g.beginPath();
      g.arc(x + d * 4, 34, 16, -Math.PI / 2, Math.PI / 2, d < 0);
      g.stroke();
    }
    g.fillRect(58, 86, 14, 24);
    g.beginPath();
    g.roundRect(34, 108, 62, 16, 5);
    g.fill();
    g.fillStyle = "rgba(255,255,255,.45)";
    g.fillRect(40, 18, 10, 40);
  }),
  heart: sticker(130, 120, (g) => {
    g.fillStyle = "#ff5a6e";
    g.beginPath();
    g.moveTo(65, 112);
    g.bezierCurveTo(-30, 50, 20, -20, 65, 30);
    g.bezierCurveTo(110, -20, 160, 50, 65, 112);
    g.fill();
  }),
};

// The logo with its name beside it, "Popsicle Orpheus", as one sticker.
const logoTex = new Promise<THREE.Texture>((resolve) => {
  const img = new Image();
  img.onload = () => {
    const lh = 300;
    const lw = (img.width * lh) / img.height;
    // The Mac's own rounded font (SF Pro Rounded), nothing to bundle;
    // Fredoka was named here but never shipped (C, 1 Dec).
    const big = "600 124px ui-rounded, 'Arial Rounded MT Bold', system-ui";
    const small = "500 70px ui-rounded, 'Arial Rounded MT Bold', system-ui";
    const probe = document.createElement("canvas").getContext("2d")!;
    probe.font = big;
    const tw = probe.measureText("Popsicle").width;
    const w = Math.ceil(lw + 26 + tw + 8);
    resolve(
      sticker(
        w,
        lh,
        (g) => {
          g.drawImage(img, 0, 0, lw, lh);
          g.fillStyle = "#1c1c21";
          g.textBaseline = "alphabetic";
          g.font = big;
          g.fillText("Popsicle", lw + 22, lh * 0.58);
          g.font = small;
          (
            g as CanvasRenderingContext2D & { letterSpacing: string }
          ).letterSpacing = "10px";
          g.fillStyle = "#43475a";
          g.fillText("ORPHEUS", lw + 28, lh * 0.86);
        },
        18,
      ),
    );
  };
  img.src = logoUrl;
});

/* ---------------- the fridge ---------------- */

export const W = 2.3;
export const D = 1.6;
export const FLOOR = -2.2;
export const TOP = 1.75;
export const SPLIT = 0.25; // where the freezer door begins
export const FRONT = D / 2;

export const FRIDGE = { W, D, FLOOR, TOP, SPLIT, FRONT };

export function makeFridge(scene: THREE.Scene) {
  const fridge = new THREE.Group();
  scene.add(fridge);
  const fridgeMats: THREE.Material[] = [];
  function mat<T extends THREE.Material>(m: T): T {
    fridgeMats.push(m);
    return m;
  }
  const enamel = mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xe8f1fb,
      roughness: 0.32,
      clearcoat: 0.8,
      clearcoatRoughness: 0.18,
    }),
  );
  const doorMat = mat(
    new THREE.MeshPhysicalMaterial({
      color: 0xdfeaf8,
      roughness: 0.3,
      clearcoat: 0.9,
      clearcoatRoughness: 0.15,
    }),
  );
  const chrome = mat(
    new THREE.MeshStandardMaterial({
      color: 0xd9dde6,
      metalness: 1,
      roughness: 0.18,
    }),
  );
  const seam = mat(
    new THREE.MeshStandardMaterial({ color: 0x9aa7ba, roughness: 0.6 }),
  );

  const body = new THREE.Mesh(
    new RoundedBoxGeometry(W, TOP - FLOOR - 0.12, D, 6, 0.26),
    enamel,
  );
  body.position.set(0, (TOP + FLOOR + 0.12) / 2, 0);
  fridge.add(body);
  for (const x of [-0.85, 0.85]) {
    const foot = new THREE.Mesh(
      new THREE.CylinderGeometry(0.1, 0.08, 0.14, 20),
      mat(new THREE.MeshStandardMaterial({ color: 0x3a3d45, roughness: 0.6 })),
    );
    foot.position.set(x, FLOOR + 0.07, 0.4);
    fridge.add(foot);
  }

  // The freezer's inside: cold light behind the door.
  const insideMat = { m: null as THREE.MeshBasicMaterial | null };
  const inside = new THREE.Mesh(
    new THREE.PlaneGeometry(W - 0.32, TOP - SPLIT - 0.32),
    mat(
      new THREE.MeshBasicMaterial({
        map: canvasTex(512, 256, (g) => {
          const grd = g.createRadialGradient(256, 110, 10, 256, 128, 300);
          grd.addColorStop(0, "#f2fdff");
          grd.addColorStop(0.45, "#9fdcff");
          grd.addColorStop(1, "#2f6f9e");
          g.fillStyle = grd;
          g.fillRect(0, 0, 512, 256);
          // Frost in the corners, a light at the top.
          for (let i = 0; i < 260; i++) {
            const edge = Math.random() < 0.5;
            const x = edge
              ? Math.random() < 0.5
                ? Math.random() * 60
                : 452 + Math.random() * 60
              : Math.random() * 512;
            const y = edge
              ? Math.random() * 256
              : Math.random() < 0.5
                ? Math.random() * 30
                : 226 + Math.random() * 30;
            g.fillStyle = `rgba(255,255,255,${0.2 + Math.random() * 0.4})`;
            g.beginPath();
            g.arc(x, y, 1 + Math.random() * 4, 0, Math.PI * 2);
            g.fill();
          }
          g.fillStyle = "rgba(255,255,255,.9)";
          g.beginPath();
          g.roundRect(196, 6, 120, 10, 5);
          g.fill();
        }),
      }),
    ),
  );
  inside.position.set(0, (TOP + SPLIT) / 2 - 0.02, FRONT + 0.005);
  insideMat.m = inside.material as THREE.MeshBasicMaterial;
  fridge.add(inside);
  const shelf = new THREE.Mesh(
    new THREE.BoxGeometry(W - 0.32, 0.03, 0.02),
    mat(new THREE.MeshBasicMaterial({ color: 0x9fd2f0 })),
  );
  shelf.position.set(0, SPLIT + 0.45, FRONT + 0.01);
  fridge.add(shelf);

  function door(h: number, y0: number) {
    const pivot = new THREE.Group();
    pivot.position.set(-W / 2, y0 + h / 2, FRONT + 0.09);
    const slab = new THREE.Mesh(
      new RoundedBoxGeometry(W, h, 0.17, 5, 0.08),
      doorMat,
    );
    slab.position.x = W / 2;
    pivot.add(slab);
    const handle = new THREE.Mesh(
      new RoundedBoxGeometry(0.09, Math.min(0.9, h * 0.6), 0.09, 3, 0.04),
      chrome,
    );
    handle.position.set(W - 0.22, 0, 0.17);
    pivot.add(handle);
    for (const dy of [-1, 1]) {
      const post = new THREE.Mesh(
        new THREE.CylinderGeometry(0.025, 0.025, 0.12, 10),
        chrome,
      );
      post.rotation.x = Math.PI / 2;
      post.position.set(W - 0.22, (dy * Math.min(0.9, h * 0.6)) / 2.6, 0.1);
      pivot.add(post);
    }
    fridge.add(pivot);
    return pivot;
  }
  const freezerDoor = door(TOP - SPLIT - 0.06, SPLIT + 0.03);
  const fridgeDoor = door(SPLIT - FLOOR - 0.24, FLOOR + 0.2);
  const gap = new THREE.Mesh(new THREE.BoxGeometry(W - 0.1, 0.03, 0.02), seam);
  gap.position.set(0, SPLIT, FRONT + 0.19);
  fridge.add(gap);

  function decal(
    tex: THREE.Texture | Promise<THREE.Texture>,
    w: number,
    x: number,
    y: number,
    rot: number,
    on: THREE.Object3D,
  ) {
    const m = mat(
      new THREE.MeshBasicMaterial({ transparent: true, depthWrite: false }),
    );
    const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1, 1), m);
    const apply = (t: THREE.Texture) => {
      m.map = t;
      m.needsUpdate = true;
      const img = t.image as HTMLCanvasElement;
      mesh.scale.set(w, (w * img.height) / img.width, 1);
    };
    if (tex instanceof Promise) tex.then(apply);
    else apply(tex);
    mesh.position.set(x, y, 0.09);
    mesh.rotation.z = rot;
    on.add(mesh);
    return mesh;
  }
  // The logo on the freezer door; stickers on the fridge door.
  decal(logoTex, 1.62, W / 2 - 0.12, -0.02, -0.04, freezerDoor);
  // The stickers are the trophies won: one more each time (`play`'s
  // `stickers`), in this order.
  const trophyStickers = [
    decal(STICKERS.star, 0.42, 1.45, 0.78, 0.1, fridgeDoor),
    decal(STICKERS.pink, 0.4, 0.55, 0.62, -0.18, fridgeDoor),
    decal(STICKERS.flake, 0.4, 0.5, -0.45, 0.25, fridgeDoor),
    decal(STICKERS.cup, 0.36, 1.08, 0.12, -0.08, fridgeDoor),
    decal(STICKERS.mint, 0.34, 1.6, -0.25, 0.2, fridgeDoor),
    decal(STICKERS.heart, 0.28, 0.95, -0.7, -0.15, fridgeDoor),
    decal(STICKERS.brrr, 0.5, 1.5, -0.8, 0.12, fridgeDoor),
  ];

  // December: snow on top of it, and a few flakes.
  const snowMat = mat(
    new THREE.MeshPhysicalMaterial({ color: 0xffffff, roughness: 0.9 }),
  );
  const snowCap = new THREE.Group();
  const capSlab = new THREE.Mesh(
    new RoundedBoxGeometry(W + 0.08, 0.2, D + 0.06, 4, 0.1),
    snowMat,
  );
  snowCap.add(capSlab);
  for (const [x, z, r] of [
    [-0.6, 0.2, 0.32],
    [0.3, -0.1, 0.4],
    [0.85, 0.35, 0.26],
  ]) {
    const lump = new THREE.Mesh(new THREE.SphereGeometry(r, 20, 14), snowMat);
    lump.scale.y = 0.45;
    lump.position.set(x, 0.1, z);
    snowCap.add(lump);
  }
  snowCap.position.y = TOP - 0.02;
  fridge.add(snowCap);

  // Frost creeping on it while Popsicle wakes up (a slow load).
  const frostMat = mat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      opacity: 0,
      depthWrite: false,
      map: canvasTex(512, 512, (g) => {
        for (let i = 0; i < 900; i++) {
          const x = Math.random() * 512;
          const y = Math.random() * 512;
          const r = 2 + Math.random() * 9;
          const a = 0.05 + Math.random() * 0.2;
          g.fillStyle = `rgba(255,255,255,${a})`;
          g.beginPath();
          g.arc(x, y, r, 0, Math.PI * 2);
          g.fill();
        }
        const grd = g.createRadialGradient(256, 256, 60, 256, 256, 360);
        grd.addColorStop(0, "rgba(255,255,255,0)");
        grd.addColorStop(1, "rgba(235,246,255,.85)");
        g.fillStyle = grd;
        g.fillRect(0, 0, 512, 512);
      }),
    }),
  );
  const frost = new THREE.Mesh(
    new THREE.PlaneGeometry(W + 0.05, TOP - FLOOR),
    frostMat,
  );
  frost.position.set(0, (TOP + FLOOR) / 2, FRONT + 0.2);
  fridge.add(frost);

  // A soft shadow on the floor.
  const floorShadowMat = mat(
    new THREE.MeshBasicMaterial({
      transparent: true,
      depthWrite: false,
      map: canvasTex(128, 128, (g) => {
        const grd = g.createRadialGradient(64, 64, 4, 64, 64, 64);
        grd.addColorStop(0, "rgba(10,14,30,.5)");
        grd.addColorStop(1, "rgba(10,14,30,0)");
        g.fillStyle = grd;
        g.fillRect(0, 0, 128, 128);
      }),
    }),
  );
  const floorShadow = new THREE.Mesh(
    new THREE.PlaneGeometry(4.2, 2.2),
    floorShadowMat,
  );
  floorShadow.rotation.x = -Math.PI / 2;
  floorShadow.position.set(0, FLOOR + 0.01, 0.4);
  fridge.add(floorShadow);

  const coldLight = new THREE.PointLight(0x9fdcff, 0, 6, 1.6);
  coldLight.position.set(0, (TOP + SPLIT) / 2, FRONT + 0.8);
  scene.add(coldLight);

  /* ---------------- the cold puff ---------------- */

  const puffTex = canvasTex(64, 64, (g) => {
    const grd = g.createRadialGradient(32, 32, 2, 32, 32, 32);
    grd.addColorStop(0, "rgba(255,255,255,.9)");
    grd.addColorStop(1, "rgba(255,255,255,0)");
    g.fillStyle = grd;
    g.fillRect(0, 0, 64, 64);
  });
  type Puff = {
    s: THREE.Sprite;
    v: THREE.Vector3;
    life: number;
    age: number;
    grow: number;
  };
  const puffs: Puff[] = [];
  function puff(n: number) {
    for (let i = 0; i < n; i++) {
      const s = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: puffTex,
          transparent: true,
          depthWrite: false,
          opacity: 0,
        }),
      );
      s.position.set(
        (Math.random() - 0.5) * (W - 0.4),
        SPLIT + 0.2 + Math.random() * (TOP - SPLIT - 0.4),
        FRONT + 0.25,
      );
      const size = 0.4 + Math.random() * 0.6;
      s.scale.setScalar(size);
      scene.add(s);
      puffs.push({
        s,
        v: new THREE.Vector3(
          (Math.random() - 0.3) * 0.9,
          -0.35 - Math.random() * 0.6,
          0.6 + Math.random() * 0.9,
        ),
        life: 1.4 + Math.random() * 1.2,
        age: 0,
        grow: 0.6 + Math.random() * 0.9,
      });
    }
  }
  function stepPuffs(dt: number) {
    for (let i = puffs.length - 1; i >= 0; i--) {
      const p = puffs[i];
      p.age += dt;
      const k = p.age / p.life;
      if (k >= 1) {
        p.s.removeFromParent();
        puffs.splice(i, 1);
        continue;
      }
      p.s.position.addScaledVector(p.v, dt);
      p.v.multiplyScalar(1 - dt * 0.8);
      p.s.scale.multiplyScalar(1 + p.grow * dt);
      (p.s.material as THREE.SpriteMaterial).opacity =
        Math.sin(k * Math.PI) * 0.32;
    }
  }
  return {
    fridge,
    fridgeMats,
    frostMat,
    freezerDoor,
    fridgeDoor,
    coldLight,
    inside,
    insideMat,
    shelf,
    snowCap,
    trophyStickers,
    puffTex,
    puff,
    puffs,
    stepPuffs,
  };
}
