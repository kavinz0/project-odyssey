"use client";
import { Camera, Layers as LayersIcon, Maximize, Minimize, RotateCcw } from "lucide-react";
import { useEffect, useState, type ReactNode, type RefObject } from "react";
import { download, slug } from "@/lib/format";
import { CAMERA_MODES, LAYERS, useScene, type CameraMode } from "@/lib/scene-store";
import { bridge } from "../scene/bridge";
import { cx, IconButton, Menu, Select } from "../ui/basic";

/** Names on the buttons. The list for narrow views uses the longer ones. */
const SHORT: [CameraMode, string][] = [
  ["both", "Both"], ["chaser", "Tern"], ["target", "Meridian"], ["docking", "Ports"], ["dockcam", "Docking camera"],
  ["plane", "Side"], ["top", "Top-down"], ["relative", "Path"], ["earth", "Orbit"], ["free", "Free"],
];

export async function savePicture() {
  const url = bridge.capture?.("image/png");
  const { source } = useScene.getState();
  if (url) download(await (await fetch(url)).blob(), `odyssey-${slug(source.config?.name ?? "view")}-${Math.round(source.t)}s.png`);
}

/** Cameras, visible lines, picture and full screen. As buttons where there is room, otherwise as a list. */
export function CameraBar({ container, className, children }: { container: RefObject<HTMLElement | null>; className?: string; children?: ReactNode }) {
  const mode = useScene((s) => s.mode);
  const layers = useScene((s) => s.layers);
  const { setMode, resetCamera, toggleLayer } = useScene.getState();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  return (
    <div data-ui role="toolbar" aria-label="View" className={cx("over flex items-center gap-0.5 p-1", className)}>
      <div role="radiogroup" aria-label="Camera" className="hidden items-center @4xl:flex">
        {SHORT.map(([v, name]) => (
          <button
            key={v}
            type="button"
            role="radio"
            aria-checked={mode === v}
            title={CAMERA_MODES.find((m) => m.value === v)!.hint}
            onClick={() => setMode(v)}
            className={cx("h-8 rounded-sm px-2.5 whitespace-nowrap transition-colors duration-100", mode === v ? "bg-surface-3 text-ink" : "text-ink-2 hover:bg-surface-2 hover:text-ink")}
          >
            {name}
          </button>
        ))}
      </div>
      <Select<CameraMode>
        label="Camera"
        className="!h-8 !w-40 !border-0 !bg-transparent @4xl:!hidden"
        value={mode}
        onChange={setMode}
        options={CAMERA_MODES.map((m) => ({ value: m.value, label: m.label, hint: m.hint }))}
      />
      <span aria-hidden className="mx-1 h-5 w-px bg-line-strong" />
      <IconButton side="top" icon={RotateCcw} label="Reset camera (0)" onClick={resetCamera} />
      <Menu
        label="Lines and markers"
        align="center"
        trigger={
          <button type="button" aria-label="Lines and markers" title="Lines and markers" className="inline-flex size-8 items-center justify-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-ink data-[state=open]:bg-surface-3">
            <LayersIcon size={16} strokeWidth={1.75} aria-hidden />
          </button>
        }
        items={LAYERS.map((l) => ({ label: l.label, checked: layers[l.key], color: "color" in l ? l.color : undefined, onSelect: () => toggleLayer(l.key) }))}
      />
      <IconButton side="top" icon={Camera} label="Save picture" onClick={() => void savePicture()} />
      <IconButton
        side="top"
        icon={full ? Minimize : Maximize}
        label={full ? "Leave full screen" : "Full screen"}
        onClick={() => (full ? document.exitFullscreen() : container.current?.requestFullscreen?.())}
      />
      {children && (
        <>
          <span aria-hidden className="mx-1 h-5 w-px bg-line-strong" />
          {children}
        </>
      )}
    </div>
  );
}
