"use client";
import dynamic from "next/dynamic";
import { useLayoutEffect, useRef, useState, useSyncExternalStore, type ReactNode } from "react";
import type { Playback } from "@/lib/playback";
import { useScene, type CameraMode, type Layers, DEFAULT_LAYERS } from "@/lib/scene-store";

/** Element of the page that currently shows the shared canvas. */
let slot: HTMLElement | null = null;
const slotSubs = new Set<() => void>();
const setSlot = (el: HTMLElement | null) => {
  slot = el;
  slotSubs.forEach((f) => f());
};
export const useSlot = () =>
  useSyncExternalStore(
    (f) => {
      slotSubs.add(f);
      return () => slotSubs.delete(f);
    },
    () => slot,
    () => null,
  );

const SceneHost = dynamic(() => import("./host").then((m) => m.SceneHost), { ssr: false });

/** Mounted once in the shell. three.js is downloaded when the first viewport appears, not at start-up. */
export function SceneMount() {
  const el = useSlot();
  const [wanted, setWanted] = useState(false);
  if (el && !wanted) setWanted(true);
  return wanted ? <SceneHost /> : null;
}

/** Place for the shared canvas. Only one can be on screen at a time. */
export function Viewport({ source, mode, layers, children, className }: { source: Playback; mode: CameraMode; layers?: Partial<Layers>; children?: ReactNode; className?: string }) {
  const ref = useRef<HTMLDivElement>(null);
  const initial = useRef({ mode, layers });
  useLayoutEffect(() => {
    const s = useScene.getState();
    s.setSource(source);
  }, [source]);
  useLayoutEffect(() => {
    const el = ref.current!;
    const s = useScene.getState();
    s.setLayers({ ...DEFAULT_LAYERS, ...initial.current.layers });
    s.setMode(initial.current.mode);
    useScene.setState({ selection: null, hover: null });
    setSlot(el);
    return () => {
      if (slot === el) setSlot(null);
    };
  }, []);
  return (
    <div className={`relative overflow-hidden bg-[#02040a] ${className ?? ""}`}>
      {/* The canvas covers this as soon as it is there. */}
      <p aria-hidden className="absolute inset-0 grid place-items-center text-ink-3">Loading the 3D view</p>
      <div ref={ref} className="absolute inset-0" />
      {children}
    </div>
  );
}
