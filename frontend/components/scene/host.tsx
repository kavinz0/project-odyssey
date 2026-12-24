"use client";
import { Canvas, createPortal, useFrame, useThree } from "@react-three/fiber";
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from "react";
import { createPortal as domPortal } from "react-dom";
import * as THREE from "three";
import { useScene } from "@/lib/scene-store";
import { useSettings, type Quality } from "@/lib/settings";
import { bridge } from "./bridge";
import { CameraRig } from "./camera";
import { Crafts, Lighting } from "./crafts";
import { Labels, overlay } from "./labels";
import { Orbits } from "./orbits";
import { Relative } from "./relative";
import { Earth, Stars } from "./sky";
import { view } from "./view";
import { useSlot } from "./viewport";

/**
 * One WebGL canvas for the whole application. It lives in a detached element that is moved into whichever page has
 * a <Viewport>. Changing page therefore keeps shaders, textures and models. Without a viewport nothing is drawn.
 */
let holder: HTMLDivElement | null = null;

const DPR: Record<Quality, number> = { low: 1, balanced: 1.5, high: 2 };

/** Draws the three layers: sky, orbit lines, spacecraft. Depth is cleared between them because their scales differ. */
function Renderer({ sky, far, near, onSlow }: { sky: THREE.Scene; far: THREE.Scene; near: THREE.Scene; onSlow: () => void }) {
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const farCam = useMemo(() => new THREE.PerspectiveCamera(), []);
  const stats = useRef({ frames: 0, since: 0, slow: 0, last: 0 });

  useLayoutEffect(() => {
    view.width = Math.max(1, size.width);
    view.height = Math.max(1, size.height);
    invalidate();
  }, [size, invalidate]);

  const draw = useRef(() => {});
  useEffect(() => {
    draw.current = () => {
      const { gl } = get();
      const cam = view.camera;
      gl.autoClear = false;
      gl.setClearColor("#02040a", 1);
      gl.clear();
      farCam.fov = cam.fov;
      farCam.aspect = cam.aspect;
      farCam.near = 0.5;
      farCam.far = 1e9;
      farCam.quaternion.copy(cam.quaternion);
      farCam.updateProjectionMatrix();
      farCam.updateMatrixWorld();
      gl.shadowMap.autoUpdate = true;
      gl.render(sky, farCam);
      gl.render(far, farCam);
      gl.clearDepth();
      gl.render(near, cam);
    };
    bridge.capture = (type = "image/png") => {
      const { gl, advance } = get();
      advance(performance.now() / 1000);
      draw.current();
      return gl.domElement.toDataURL(type, 0.9);
    };
    view.invalidate = invalidate;
    if (process.env.NODE_ENV !== "production") Object.assign(window, { __scene: { view, get, useScene } });
    return () => {
      bridge.capture = null;
      view.invalidate = () => {};
    };
  }, [get, invalidate, sky, far, near, farCam]);

  useFrame(() => {
    draw.current();
    overlay.update?.();
    bridge.frames++;
    const now = performance.now();
    const s = stats.current;
    if (now - s.last > 250) {
      // First frame after a pause.
      s.frames = 0;
      s.since = now;
      s.slow = 0;
    } else s.frames++;
    s.last = now;
    if (now - s.since > 1000) {
      bridge.fps = Math.round((s.frames * 1000) / (now - s.since));
      s.slow = bridge.fps < 38 ? s.slow + 1 : 0;
      if (s.slow >= 3) {
        s.slow = 0;
        onSlow();
      }
      s.frames = 0;
      s.since = now;
    }
  }, 1);
  return null;
}

/** Requests a frame when anything that affects the picture changes. */
function Invalidator() {
  const invalidate = useThree((s) => s.invalidate);
  const source = useScene((s) => s.source);
  useEffect(() => source.onFrame(() => invalidate()), [source, invalidate]);
  useEffect(() => useScene.subscribe(() => invalidate()), [invalidate]);
  useEffect(() => invalidate(), [source, invalidate]);
  return null;
}

function Content({ quality, onSlow, element }: { quality: Quality; onSlow: () => void; element: React.RefObject<HTMLDivElement | null> }) {
  const [sky, far, near] = useMemo(() => [new THREE.Scene(), new THREE.Scene(), new THREE.Scene()], []);
  return (
    <>
      <CameraRig element={element} />
      <Invalidator />
      {createPortal(
        <>
          <Stars count={quality === "low" ? 2500 : 6500} />
          <Earth quality={quality} />
        </>,
        sky,
      )}
      {createPortal(<Orbits />, far)}
      {createPortal(
        <>
          <Lighting scene={near} quality={quality} />
          <Crafts />
          <Relative />
        </>,
        near,
      )}
      <Renderer sky={sky} far={far} near={near} onSlow={onSlow} />
    </>
  );
}

const noWebgl = () => {
  try {
    return !document.createElement("canvas").getContext("webgl2");
  } catch {
    return true;
  }
};

/** Loaded by SceneMount. */
export function SceneHost() {
  const el = useSlot();
  const [ready, setReady] = useState(false);
  const chosen = useSettings((s) => s.quality);
  const adaptive = useSettings((s) => s.adaptive);
  const [limit, setLimit] = useState<number>(9);
  const box = useRef<HTMLDivElement>(null);
  const [unsupported] = useState(() => typeof document !== "undefined" && noWebgl());

  // Create the canvas on the first viewport, not at start-up.
  if (el && !ready) setReady(true);

  useLayoutEffect(() => {
    if (!holder) return;
    if (el) el.appendChild(holder);
    else holder.remove();
    view.invalidate();
  }, [el, ready]);

  if (typeof document === "undefined" || !ready) return null;
  if (!holder) {
    holder = document.createElement("div");
    holder.style.cssText = "position:absolute;inset:0";
  }
  const dpr = Math.min(DPR[chosen], limit, typeof devicePixelRatio === "number" ? devicePixelRatio : 1);
  const quality: Quality = limit < 1 ? "low" : chosen;
  return domPortal(
    unsupported ? (
      <div className="flex h-full items-center justify-center bg-bg p-6 text-center text-ink-2">
        This browser does not offer WebGL 2, so the 3D view is not available. Charts and telemetry still work.
      </div>
    ) : (
      <div
        ref={box}
        tabIndex={0}
        role="application"
        aria-label="3D view of the spacecraft. Drag or use the arrow keys to turn, plus and minus to zoom, 0 to reset."
        className="absolute inset-0 touch-none outline-offset-[-2px]"
      >
        <Canvas
          frameloop="demand"
          dpr={Math.max(0.75, dpr)}
          shadows="percentage"
          gl={{ antialias: true, alpha: false, powerPreference: "high-performance", stencil: false }}
          onPointerMissed={(e) => {
            if (e.type === "click") useScene.getState().select(null);
          }}
        >
          <Content
            quality={quality}
            element={box}
            onSlow={() => {
              if (adaptive) setLimit((l) => (l > 1.5 ? 1.5 : l > 1 ? 1 : 0.99));
            }}
          />
        </Canvas>
        <Labels />
      </div>
    ),
    holder,
  );
}
