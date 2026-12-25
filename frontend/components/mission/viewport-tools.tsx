"use client";
import { Camera, Crosshair, Layers as LayersIcon, Maximize, Minimize, RotateCcw, X } from "lucide-react";
import { useEffect, useState, type RefObject } from "react";
import { download, slug } from "@/lib/format";
import { CAMERA_MODES, LAYERS, useScene, type CameraMode } from "@/lib/scene-store";
import { cx, IconButton, Menu, Select } from "../ui/basic";
import { PART_INFO } from "../scene/craft/parts";
import { bridge } from "../scene/bridge";

export const CRAFT_NAME = { target: "Target, Meridian", chaser: "Chaser, Tern" } as const;

/** Toolbar over the 3D view. It uses a plain surface so that it stays readable over a bright Earth. */
export function ViewportTools({ container, modes, className }: { container: RefObject<HTMLElement | null>; modes?: CameraMode[]; className?: string }) {
  const mode = useScene((s) => s.mode);
  const layers = useScene((s) => s.layers);
  const selection = useScene((s) => s.selection);
  const { setMode, resetCamera, toggleLayer } = useScene.getState();
  const [full, setFull] = useState(false);
  useEffect(() => {
    const on = () => setFull(!!document.fullscreenElement);
    document.addEventListener("fullscreenchange", on);
    return () => document.removeEventListener("fullscreenchange", on);
  }, []);
  const list = CAMERA_MODES.filter((m) => !modes || modes.includes(m.value));
  return (
    <div data-ui className={cx("absolute top-2 left-2 z-10 flex items-center gap-0.5 rounded-sm border border-line-strong bg-bg-2 p-0.5", className)}>
      <Select<CameraMode>
        label="Camera"
        className="!h-7 !w-40 !border-0 !bg-transparent"
        value={mode}
        onChange={setMode}
        options={list.map((m) => ({ value: m.value, label: m.label, hint: m.hint }))}
      />
      <span aria-hidden className="mx-0.5 h-4 w-px bg-line-strong" />
      <IconButton icon={RotateCcw} label="Reset camera (0)" onClick={resetCamera} />
      <IconButton
        icon={Crosshair}
        label={selection ? `Focus ${selection.craft}` : "Focus chaser"}
        onClick={() => setMode(selection?.craft === "target" ? "target" : "chaser")}
      />
      <Menu
        label="Layers"
        trigger={
          <button type="button" aria-label="Layers" title="Layers" className="inline-flex size-7 items-center justify-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-ink data-[state=open]:bg-surface-3">
            <LayersIcon size={15} strokeWidth={1.75} aria-hidden />
          </button>
        }
        items={LAYERS.map((l) => ({ label: l.label, checked: layers[l.key], color: "color" in l ? l.color : undefined, onSelect: () => toggleLayer(l.key) }))}
      />
      <IconButton
        icon={Camera}
        label="Save picture"
        onClick={async () => {
          const url = bridge.capture?.("image/png");
          const { source } = useScene.getState();
          if (url) download(await (await fetch(url)).blob(), `odyssey-${slug(source.config?.name ?? "view")}-${Math.round(source.t)}s.png`);
        }}
      />
      <IconButton
        icon={full ? Minimize : Maximize}
        label={full ? "Leave full screen" : "Full screen"}
        onClick={() => (full ? document.exitFullscreen() : container.current?.requestFullscreen?.())}
      />
    </div>
  );
}

/** Name and note of the hovered or selected component. */
export function PartInfo({ className = "bottom-2" }: { className?: string }) {
  const hover = useScene((s) => s.hover);
  const selection = useScene((s) => s.selection);
  const it = selection ?? hover;
  const info = it?.part ? PART_INFO[it.part] : null;
  if (!it || !info) return null;
  return (
    <div data-ui className={cx("absolute right-2 z-10 w-64 rounded-sm border border-line-strong bg-bg-2 px-3 py-2", className, !selection && "pointer-events-none")} role="status">
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="font-medium">{info.name}</p>
          <p className="text-sm text-ink-3">{CRAFT_NAME[it.craft]}</p>
        </div>
        {selection && (
          <button type="button" aria-label="Clear selection" onClick={() => useScene.getState().select(null)} className="rounded-sm p-0.5 text-ink-3 hover:text-ink">
            <X size={14} aria-hidden />
          </button>
        )}
      </div>
      <p className="mt-1 text-ink-2">{info.text}</p>
    </div>
  );
}
