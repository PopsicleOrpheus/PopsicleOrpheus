import { useEffect, useRef, useState, type ReactNode } from "react";
import { invoke } from "@tauri-apps/api/core";
import * as THREE from "three";
import {
  FEET,
  Popsicle,
  lightScene,
  makeRenderer,
  type Pose,
} from "@/popsicle/brand/popsicle3d";
import { look3d } from "@/popsicle/brand/popsicle3dLooks";
import { buildWear, type WearId } from "@/popsicle/brand/popsicle3dWear";
import type { BrandId } from "@/popsicle/brand/themes";
import "./closeup.css";

/*
 * What opens when a thing in the Freezer is touched: the thing itself, up
 * close (Paolo, 23 Nov: the rooms are beautiful, the white sheets over them
 * weren't). The room goes out of focus behind, and what's yours lies where it
 * would: hats on the wardrobe's shelves, cups behind the cabinet's glass,
 * records in their covers. Little else (Paolo, 24 Nov: too much in each
 * panel): nothing to confirm, hardly a word. The Freezer's ✕ goes back, or a
 * click beside the thing.
 */

/** Where each thing is in its room, so it grows from there. */
export type CloseupOf =
  | "wardrobe"
  | "gallery"
  | "cabinet"
  | "sounds"
  | "album"
  | "diary"
  | "year";

export function Closeup({
  of,
  title,
  head,
  onClose,
  children,
}: {
  of: CloseupOf;
  title: string;
  /** On top instead of the title (the trophies' kinds, the weeks). */
  head?: ReactNode;
  onClose: () => void;
  children: ReactNode;
}) {
  return (
    <section className="cu" data-of={of} aria-label={title}>
      {/* Stepping back: anywhere beside the thing. */}
      <div className="cu-veil" onClick={onClose} />
      {/* Dragged where there's no key, bar and Freezer move (carry.rs). */}
      <header
        className="cu-head"
        onPointerDown={(event) => {
          if (event.button !== 0) return;
          if ((event.target as Element).closest("button")) return;
          event.preventDefault();
          invoke("popsicle_carry").catch(() => {});
        }}
      >
        {head ?? <h2>{title}</h2>}
      </header>
      <div className="cu-body">{children}</div>
    </section>
  );
}

/* ---------------- the 3D Popsicle, turning or in pictures ---------------- */

/** Popsicle turning slowly (by the wardrobe, in its painting), in a look
 * and dressed; it gives a little squash when something is put on. */
export function Popsicle3DView({
  look,
  wear,
  className,
  pose = "wave",
}: {
  look: BrandId;
  wear: WearId[];
  className: string;
  pose?: Pose;
}) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const popRef = useRef<Popsicle | null>(null);
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = makeRenderer(canvas);
    } catch {
      return;
    }
    const scene = new THREE.Scene();
    lightScene(scene, renderer);
    const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    const fit = () => {
      const w = canvas.clientWidth || 200;
      const h = canvas.clientHeight || 280;
      renderer.setSize(w, h, false);
      cam.aspect = w / h;
      // All of it, its waving arm and a hat included, however narrow.
      const z = Math.max(7.4, (2.35 / cam.aspect) * 2.16);
      cam.position.set(0, 0.16, z);
      cam.updateProjectionMatrix();
    };
    fit();
    const ro = new ResizeObserver(fit);
    ro.observe(canvas);
    const pop = new Popsicle();
    popRef.current = pop;
    pop.root.position.y = -FEET + 0.05;
    pop.pose = pose;
    pop.setLook(look3d(look));
    pop.wear(wear);
    scene.add(pop.root);
    let raf = 0;
    let last = performance.now();
    const frame = (now: number) => {
      raf = requestAnimationFrame(frame);
      const dt = Math.max(0, Math.min(0.05, (now - last) / 1000));
      last = Math.max(last, now);
      pop.root.rotation.y = Math.sin(now / 2200) * 0.6;
      pop.update(dt);
      renderer.render(scene, cam);
    };
    raf = requestAnimationFrame(frame);
    return () => {
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.dispose();
      // The context goes now, not when the page gets round to it: WebKit
      // keeps only so many, and after a dozen wardrobes and paintings it
      // dropped the house's, with Popsicle in it (G, 1 Dec).
      renderer.forceContextLoss();
      popRef.current = null;
    };
    // Made once: the look and what it wears follow below.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  useEffect(() => {
    popRef.current?.setLook(look3d(look));
  }, [look]);
  const worn = wear.join();
  const wornRef = useRef(worn);
  useEffect(() => {
    if (wornRef.current === worn) return;
    wornRef.current = worn;
    popRef.current?.wear(wear);
    popRef.current?.land(0.55);
  }, [worn, wear]);
  return <canvas ref={canvasRef} className={className} aria-hidden="true" />;
}

/** A renderer and a scene of their own, for pictures taken once; `take` is
 * called a few times a frame until it says there's nothing left. */
function usePictures(
  plan: string,
  take: (
    scene: THREE.Scene,
    cam: THREE.PerspectiveCamera,
    i: number,
    list: unknown[],
  ) => string,
): Record<string, string> {
  const [pics, setPics] = useState<Record<string, string>>({});
  useEffect(() => {
    const list = JSON.parse(plan) as unknown[];
    const canvas = document.createElement("canvas");
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = makeRenderer(canvas);
    } catch {
      return;
    }
    renderer.setPixelRatio(1);
    renderer.setSize(200, 200, false);
    // Near the light: without this, reds come out pink.
    renderer.toneMappingExposure = 0.66;
    const scene = new THREE.Scene();
    lightScene(scene, renderer);
    const cam = new THREE.PerspectiveCamera(26, 1, 0.1, 50);
    const out: Record<string, string> = {};
    let gone = false;
    let freed = false;
    const free = () => {
      if (freed) return;
      freed = true;
      renderer.dispose();
      renderer.forceContextLoss();
    };
    let i = 0;
    const step = () => {
      if (gone) return;
      for (let k = 0; k < 4 && i < list.length; k++, i++) {
        const key = take(scene, cam, i, list);
        renderer.render(scene, cam);
        out[key] = canvas.toDataURL("image/png");
      }
      setPics({ ...out });
      if (i < list.length) requestAnimationFrame(step);
      else free();
    };
    requestAnimationFrame(step);
    return () => {
      gone = true;
      free();
    };
    // `take` only reads the plan.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [plan]);
  return pics;
}

/** A picture to take of Popsicle: in a look, wearing something. */
export interface Shot {
  key: string;
  look: BrandId;
  wear: WearId[];
}

/** Pictures of Popsicle, from its waist up. */
export function useShots(shots: Shot[]): Record<string, string> {
  const popRef = useRef<Popsicle | null>(null);
  return usePictures(JSON.stringify(shots), (scene, cam, i, list) => {
    const shot = list[i] as Shot;
    if (i === 0 || !popRef.current) {
      const pop = new Popsicle();
      pop.pose = "idle";
      pop.root.rotation.y = 0.3;
      scene.add(pop.root);
      popRef.current = pop;
    }
    const pop = popRef.current;
    pop.setLook(look3d(shot.look));
    pop.wear(shot.wear);
    pop.update(0.016);
    cam.position.set(0, 1.72, 4.9);
    cam.lookAt(0, 1.62, 0);
    return shot.key;
  });
}

/** Pictures of the things themselves, as they'd lie on a shelf: each one
 * alone, filling its picture, its foot on the bottom edge. */
export function useThings(ids: WearId[]): Record<string, string> {
  const onRef = useRef<THREE.Object3D | null>(null);
  return usePictures(JSON.stringify(ids), (scene, cam, i, list) => {
    const id = list[i] as WearId;
    if (onRef.current) scene.remove(onRef.current);
    const thing = buildWear(id);
    const turn = new THREE.Group();
    turn.add(thing);
    turn.rotation.y = 0.5;
    scene.add(turn);
    onRef.current = turn;
    turn.updateMatrixWorld(true);
    const box = new THREE.Box3().setFromObject(turn);
    const size = box.getSize(new THREE.Vector3());
    const at = box.getCenter(new THREE.Vector3());
    const half = Math.max(size.x, size.y) / 2;
    const dist = (half * 1.02) / Math.tan((13 * Math.PI) / 180) + size.z * 0.3;
    // Its foot on the picture's bottom.
    const y = box.min.y + half;
    cam.position.set(at.x, y + dist * 0.14, at.z + dist);
    cam.lookAt(at.x, y, at.z);
    return id;
  });
}

/** A picture, or nothing yet while it's being taken. */
export const Pic = ({ src }: { src?: string }) =>
  src ? <img src={src} alt="" draggable={false} /> : null;
