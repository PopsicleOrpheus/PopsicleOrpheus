import * as THREE from "three";

/*
 * Shared bits for what the 3D Popsicle wears (popsicle3dWear.ts,
 * popsicle3dHats.ts): the logo's dark outline, glossy and gold materials,
 * tubes, stripes, a crown's band.
 */

export const ink = new THREE.MeshBasicMaterial({
  color: 0x060607,
  side: THREE.BackSide,
});

/** A tube along `curve`, with its outline (a thicker tube behind it). */
export function inkedTube(
  curve: THREE.Curve<THREE.Vector3>,
  radius: number,
  mat: THREE.Material,
  closed = false,
  segments = 96,
): THREE.Group {
  const g = new THREE.Group();
  g.add(
    new THREE.Mesh(
      new THREE.TubeGeometry(curve, segments, radius + 0.02, 14, closed),
      ink,
    ),
    new THREE.Mesh(
      new THREE.TubeGeometry(curve, segments, radius, 14, closed),
      mat,
    ),
  );
  return g;
}

/** Stripes across a tube (its length is the texture's width). */
export function stripes(
  base: string,
  line: string,
  count: number,
): THREE.Texture {
  const c = document.createElement("canvas");
  c.width = 64;
  c.height = 8;
  const g = c.getContext("2d");
  if (g) {
    g.fillStyle = base;
    g.fillRect(0, 0, 64, 8);
    g.fillStyle = line;
    g.fillRect(40, 0, 12, 8);
  }
  const tex = new THREE.CanvasTexture(c);
  tex.colorSpace = THREE.SRGBColorSpace;
  tex.wrapS = tex.wrapT = THREE.RepeatWrapping;
  tex.repeat.set(count, 1);
  return tex;
}

/** A mesh with the outline behind it, `t` thick. */
export function inked(
  geo: THREE.BufferGeometry,
  mat: THREE.Material,
  t = 0.022,
): THREE.Mesh {
  const m = new THREE.Mesh(geo, mat);
  geo.computeBoundingBox();
  const size = new THREE.Vector3();
  geo.boundingBox?.getSize(size);
  const hull = new THREE.Mesh(geo, ink);
  hull.scale.set(
    1 + (2 * t) / Math.max(size.x, 0.05),
    1 + (2 * t) / Math.max(size.y, 0.05),
    1 + (2 * t) / Math.max(size.z, 0.05),
  );
  m.add(hull);
  return m;
}

export const glossy = (
  color: string,
  extra: Partial<THREE.MeshPhysicalMaterialParameters> = {},
) =>
  new THREE.MeshPhysicalMaterial({
    color,
    roughness: 0.38,
    clearcoat: 0.8,
    clearcoatRoughness: 0.2,
    ...extra,
  });

export const gold = () =>
  glossy("#f2c230", { metalness: 1, roughness: 0.22, side: THREE.DoubleSide });

/** A band of gold whose top rises in `points` peaks (bent round, like a
 * crown cut from a strip). */
export function crownBand(
  r: number,
  base: number,
  peak: number,
  points: number,
) {
  const seg = 200;
  const pos: number[] = [];
  const idx: number[] = [];
  for (let i = 0; i <= seg; i++) {
    const a = (i / seg) * Math.PI * 2;
    // A peak right in front (a = 0).
    const ph = ((i / seg) * points + 0.5) % 1;
    const tri = 1 - Math.abs(ph * 2 - 1);
    const top = base + peak * Math.pow(tri, 1.8);
    const rt = r * 1.07;
    pos.push(Math.sin(a) * r, 0, Math.cos(a) * r);
    pos.push(Math.sin(a) * rt, top, Math.cos(a) * rt);
    if (i < seg) {
      const k = i * 2;
      idx.push(k, k + 2, k + 1, k + 1, k + 2, k + 3);
    }
  }
  const geo = new THREE.BufferGeometry();
  geo.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
  geo.setIndex(idx);
  geo.computeVertexNormals();
  return geo;
}
