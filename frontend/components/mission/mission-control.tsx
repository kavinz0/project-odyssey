"use client";
import { Activity, ChartLine, PanelLeft, PanelRight, Play, SlidersHorizontal } from "lucide-react";
import { useRef, useState } from "react";
import { Group, Panel, Separator, usePanelRef } from "react-resizable-panels";
import { useSearchParams } from "next/navigation";
import { useEnsureRun, useMedia } from "@/lib/hooks";
import { api } from "@/lib/api";
import { mission, useMission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import { refresh, useApi } from "@/lib/use-api";
import { Viewport } from "../scene/viewport";
import { Button, Drawer, IconButton } from "../ui/basic";
import { ChartDock } from "./chart-dock";
import { ConfigPane } from "./config-pane";
import { Telemetry } from "./telemetry";
import { Transport } from "./transport";
import { PartInfo, ViewportTools } from "./viewport-tools";

export const Handle = ({ vertical }: { vertical?: boolean }) => (
  <Separator
    className={
      vertical
        ? "h-px bg-line outline-none after:absolute after:inset-x-0 after:-top-1 after:h-2 hover:bg-chaser focus-visible:bg-chaser data-[separator=active]:bg-chaser relative"
        : "relative w-px bg-line outline-none after:absolute after:inset-y-0 after:-left-1 after:w-2 hover:bg-chaser focus-visible:bg-chaser data-[separator=active]:bg-chaser"
    }
  />
);

/** Shown over an empty scene: the three quickest ways to start. */
function Start() {
  const presets = useApi("presets", api.presets, 1e9);
  const loading = useMission((s) => s.loading);
  const { launch, setDraft } = useMission.getState();
  if (presets.error)
    return (
      <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
        <div className="max-w-sm">
          <p className="text-md font-medium">The simulation engine is not running</p>
          <p className="mt-1 text-ink-2">{presets.error.message}</p>
          <Button className="mt-3" onClick={presets.retry}>
            Try again
          </Button>
        </div>
      </div>
    );
  return (
    <div className="absolute inset-0 z-10 flex items-center justify-center overflow-auto p-6">
      <div className="w-full max-w-md">
        <h2 className="text-lg">Start a mission</h2>
        <p className="mt-1 text-ink-2">Pick an example, or set up your own in the configuration pane.</p>
        <ul className="mt-3 border-t border-line-strong">
          {(presets.data ?? []).slice(0, 5).map((p) => (
            <li key={p.id} className="border-b border-line-strong">
              <button
                type="button"
                disabled={loading}
                onClick={() => {
                  setDraft(p.config, `preset:${p.id}`);
                  void launch(p.config, p.config.name, `preset:${p.id}`).then(() => refresh("runs", "overview"));
                }}
                className="flex w-full items-center gap-3 px-1 py-2 text-left hover:bg-surface"
              >
                <Play size={14} className="shrink-0 text-ink-3" aria-hidden />
                <span className="min-w-0">
                  <span className="block">{p.config.name}</span>
                  <span className="block truncate text-sm text-ink-3">{p.config.description}</span>
                </span>
              </button>
            </li>
          ))}
        </ul>
      </div>
    </div>
  );
}

export function MissionControl() {
  const { ready } = useEnsureRun(useSearchParams().get("run"));
  const wide = useMedia("(min-width: 1100px)");
  const tall = useMedia("(min-height: 780px)");
  const run = useMission((s) => s.run);
  const rows = usePlayback(mission, (p) => p.history.rows > 0);
  const box = useRef<HTMLDivElement>(null);
  const left = usePanelRef();
  const right = usePanelRef();
  const bottom = usePanelRef();
  const [drawer, setDrawer] = useState<"config" | "telemetry" | null>(null);
  const flip = (r: typeof left) => () => (r.current?.isCollapsed() ? r.current.expand() : r.current?.collapse());

  if (wide === null) return null;

  const stage = (
    <Viewport source={mission} mode="both" className="h-full w-full">
      {rows && <ViewportTools container={box} />}
      {rows && <PartInfo />}
      {ready && !run && <Start />}
      <div data-ui className="absolute top-2 right-2 z-10 flex gap-0.5 rounded-sm border border-line-strong bg-bg-2 p-0.5">
        {wide ? (
          <>
            <IconButton icon={PanelLeft} label="Configuration pane" onClick={flip(left)} />
            <IconButton icon={ChartLine} label="Charts and events" onClick={flip(bottom)} />
            <IconButton icon={PanelRight} label="Telemetry pane" onClick={flip(right)} />
          </>
        ) : (
          <>
            <IconButton icon={SlidersHorizontal} label="Configuration" onClick={() => setDrawer("config")} />
            <IconButton icon={Activity} label="Telemetry" onClick={() => setDrawer("telemetry")} />
          </>
        )}
      </div>
    </Viewport>
  );

  return (
    <div ref={box} className="flex h-full flex-col bg-bg">
      <h1 className="sr-only">Mission Control</h1>
      {wide ? (
        <Group orientation="horizontal" className="min-h-0 flex-1" id="mission-columns">
          <Panel id="config" panelRef={left} defaultSize={300} minSize={260} maxSize={420} collapsible collapsedSize={0} groupResizeBehavior="preserve-pixel-size">
            <ConfigPane />
          </Panel>
          <Handle />
          <Panel id="stage" minSize="35%">
            <Group orientation="vertical" id="mission-rows">
              <Panel id="view" minSize={180}>
                {stage}
              </Panel>
              <Handle vertical />
              <Panel id="charts" panelRef={bottom} defaultSize={tall ? 210 : 0} minSize={140} maxSize="60%" collapsible collapsedSize={0} groupResizeBehavior="preserve-pixel-size">
                <ChartDock playback={mission} />
              </Panel>
            </Group>
          </Panel>
          <Handle />
          <Panel id="telemetry" panelRef={right} defaultSize={312} minSize={270} maxSize={460} collapsible collapsedSize={0} groupResizeBehavior="preserve-pixel-size">
            <Telemetry playback={mission} />
          </Panel>
        </Group>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className="h-[56%] min-h-72">{stage}</div>
          <div className="h-[36rem] border-t">
            <ChartDock playback={mission} />
          </div>
        </div>
      )}
      <Transport />
      {!wide && (
        <Drawer open={!!drawer} onClose={() => setDrawer(null)} title={drawer === "config" ? "Mission setup" : "Mission state"} side={drawer === "config" ? "left" : "right"}>
          {drawer === "config" ? <ConfigPane onLaunch={() => setDrawer(null)} /> : <Telemetry playback={mission} />}
        </Drawer>
      )}
    </div>
  );
}
