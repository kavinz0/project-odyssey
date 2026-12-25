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
import { Pace } from "./pace";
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
function Renderer({ sky, far, near, onSlow }: { sky: THREE.Scene; far: THREE.Scene; near: THREE.Scene; onSlow: (fps: number) => void }) {
  const get = useThree((s) => s.get);
  const size = useThree((s) => s.size);
  const invalidate = useThree((s) => s.invalidate);
  const farCam = useMemo(() => new THREE.PerspectiveCamera(), []);
  const [pace] = useState(() => new Pace());
  const resume = useRef<ReturnType<typeof setTimeout>>(undefined);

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
    bridge.capture = (type = "image/png", width = Infinity) => {
      const { gl, advance } = get();
      advance(performance.now() / 1000);
      draw.current();
      const c = gl.domElement;
      if (c.width <= width) return c.toDataURL(type, 0.9);
      const small = document.createElement("canvas");
      small.width = width;
      small.height = Math.round((c.height * width) / c.width);
      small.getContext("2d")!.drawImage(c, 0, 0, small.width, small.height);
      return small.toDataURL(type, 0.85);
    };
    view.invalidate = invalidate;
    if (process.env.NODE_ENV !== "production") Object.assign(window, { __scene: { view, get, useScene } });
    return () => {
      bridge.capture = null;
      view.invalidate = () => {};
    };
  }, [get, invalidate, sky, far, near, farCam]);

  useEffect(() => () => clearTimeout(resume.current), []);
  useFrame(() => {
    const now = performance.now();
    const wait = pace.wait(now);
    if (wait > 0) {
      // The canvas keeps its last picture. The newest state is drawn after the rest.
      clearTimeout(resume.current);
      resume.current = setTimeout(invalidate, wait);
      return;
    }
    const slow = pace.drawn(now);
    draw.current();
    overlay.update?.();
    bridge.frames++;
    bridge.fps = pace.fps;
    requestAnimationFrame(() => pace.ready(performance.now()));
    if (slow) onSlow(pace.fps);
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

function Content({ quality, onSlow, element }: { quality: Quality; onSlow: (fps: number) => void; element: React.RefObject<HTMLDivElement | null> }) {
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

/** What draws WebGL in this browser. Without a usable graphics card the processor does it, which is far slower. */
function graphics(): "none" | "software" | "card" {
  try {
    const gl = document.createElement("canvas").getContext("webgl2");
    if (!gl) return "none";
    const info = gl.getExtension("WEBGL_debug_renderer_info");
    const name = String(gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER));
    gl.getExtension("WEBGL_lose_context")?.loseContext();
    return /swiftshader|llvmpipe|softpipe|software|basic render/i.test(name) ? "software" : "card";
  } catch {
    return "none";
  }
}

/** Limit on pixels per screen point that also selects the low quality. */
const LOWEST = 0.99;

/** Loaded by SceneMount. */
export function SceneHost() {
  const el = useSlot();
  const [ready, setReady] = useState(false);
  const chosen = useSettings((s) => s.quality);
  const adaptive = useSettings((s) => s.adaptive);
  const [limit, setLimit] = useState<number>(9);
  const box = useRef<HTMLDivElement>(null);
  const [device] = useState(() => (typeof document === "undefined" ? "card" : graphics()));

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
  const simple = adaptive && device === "software";
  const cap = simple ? LOWEST : limit;
  const dpr = Math.min(DPR[chosen], cap, typeof devicePixelRatio === "number" ? devicePixelRatio : 1);
  const quality: Quality = cap < 1 ? "low" : chosen;
  return domPortal(
    device === "none" ? (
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
          gl={{ antialias: !simple, alpha: false, powerPreference: "high-performance", stencil: false }}
          onPointerMissed={(e) => {
            if (e.type === "click") useScene.getState().select(null);
          }}
        >
          <Content
            quality={quality}
            element={box}
            onSlow={(fps) => {
              if (adaptive) setLimit((l) => (fps < 12 ? LOWEST : l > 1.5 ? 1.5 : l > 1 ? 1 : LOWEST));
            }}
          />
        </Canvas>
        <Labels />
      </div>
    ),
    holder,
  );
}
