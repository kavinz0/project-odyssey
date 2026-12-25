"use client";
import { ArrowRight, ChartLine, Gauge, Play, SlidersHorizontal } from "lucide-react";
import { useSearchParams } from "next/navigation";
import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from "react";
import { Group, Panel, usePanelRef } from "react-resizable-panels";
import { api } from "@/lib/api";
import { useEnsureRun, useMedia } from "@/lib/hooks";
import { mission, useMission } from "@/lib/mission";
import { missionOfSource } from "@/lib/missions";
import { usePlayback } from "@/lib/playback";
import { recommended, useProgress } from "@/lib/progress";
import { DEFAULT_LAYERS, useScene } from "@/lib/scene-store";
import { useEngineering } from "@/lib/settings";
import { refresh, useApi } from "@/lib/use-api";
import { ChartDock } from "../mission/chart-dock";
import { ConfigPane } from "../mission/config-pane";
import { Telemetry } from "../mission/telemetry";
import { Transport } from "../mission/transport";
import { PartInfo } from "../mission/viewport-tools";
import { Rings } from "../missions/rings";
import { Viewport } from "../scene/viewport";
import { Button, Drawer, IconButton, LinkButton } from "../ui/basic";
import { Handle } from "../ui/handle";
import { CameraBar } from "./camera-bar";
import { Essentials } from "./essentials";
import { Objective } from "./objective";
import { Review, useReview } from "./review";

/** Shown over the empty scene when nothing is loaded. */
function Start() {
  const presets = useApi("presets", api.presets, 1e9);
  const loading = useMission((s) => s.loading);
  const records = useProgress((s) => s.records);
  const next = recommended(records);
  const { launch, setDraft } = useMission.getState();
  if (presets.error)
    return (
      <div className="absolute inset-0 z-10 flex items-center justify-center p-6">
        <div className="over max-w-sm px-5 py-4">
          <p className="text-md font-medium">The simulation engine is not running</p>
          <p className="mt-1 text-ink-2">{presets.error.message}</p>
          <Button className="mt-3" onClick={presets.retry}>
            Try again
          </Button>
        </div>
      </div>
    );
  return (
    <div className="absolute inset-0 z-10 overflow-auto p-6">
      <div className="mx-auto flex min-h-full max-w-md flex-col justify-center">
        <h2 className="text-xl">Nothing is flying yet</h2>
        {next && (
          <div className="mt-4 flex items-center gap-4">
            <Rings done={false} size={30} />
            <div className="min-w-0 flex-1">
              <p className="font-medium">
                Mission {next.number}: {next.name}
              </p>
              <p className="text-ink-2">{next.tagline}</p>
            </div>
            <LinkButton variant="primary" icon={ArrowRight} href={`/missions/${next.id}`}>
              Prepare
            </LinkButton>
          </div>
        )}
        <h3 className="mt-7 text-ink-2">Or watch an example flight</h3>
        <ul className="mt-2 border-t border-line-strong">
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

const SIZE = { setup: 300, charts: 220, readings: 320 };
type Pane = keyof typeof SIZE;

/** A pane that is open or closed by state, and tells the state when it is dragged shut. */
function useSync(ref: ReturnType<typeof usePanelRef>, open: boolean, size: number) {
  useLayoutEffect(() => {
    const p = ref.current;
    if (!p || p.isCollapsed() === !open) return;
    if (open) p.resize(size);
    else p.collapse();
  }, [ref, open, size]);
}

function Stage({ box, panes, flip, wide }: { box: RefObject<HTMLDivElement | null>; panes: Record<Pane, boolean>; flip: (p: Pane) => void; wide: boolean }) {
  const { ready } = useEnsureRun(useSearchParams().get("run"));
  const run = useMission((s) => s.run);
  const rows = usePlayback(mission, (p) => p.history.rows > 0);
  const review = useReview();
  const [closed, setClosed] = useState<string | null>(null);
  const first = useProgress((s) => Object.keys(s.records).length === 0);
  const id = run?.id;
  const source = run?.source;
  // Every run starts with the view that shows its point. After that the camera belongs to the student.
  useEffect(() => {
    if (!id) return;
    const m = missionOfSource(source);
    const s = useScene.getState();
    s.setLayers({ ...DEFAULT_LAYERS, ...m?.layers });
    s.setMode(m?.camera ?? "both");
  }, [id, source]);
  const showReview = review && closed !== id;
  return (
    <Viewport source={mission} mode="both" className="@container h-full w-full">
      {ready && !run && <Start />}
      {rows && wide && (
        <>
          <div className="pointer-events-none absolute inset-x-3 top-3 bottom-16 z-10 flex items-start justify-between gap-3 *:pointer-events-auto">
            {showReview ? (
              <Review m={review.m} result={review.result} onClose={() => setClosed(id!)} className="max-h-full w-[27rem] max-w-full shrink-0" />
            ) : (
              <div className="grid w-80 shrink-0 gap-2">
                <Objective />
                {review && (
                  <Button className="justify-self-start" onClick={() => setClosed(null)}>
                    Show the review
                  </Button>
                )}
              </div>
            )}
            {!panes.readings && <Essentials className="w-72 shrink-0 @max-2xl:hidden" onAll={() => flip("readings")} />}
          </div>
          <div className="pointer-events-none absolute inset-x-3 bottom-3 z-10 flex flex-col items-center gap-2 *:pointer-events-auto">
            {first && <p className="rounded-sm bg-bg/75 px-2 py-0.5 text-sm text-ink-2">Drag to look around, scroll to zoom, click a spacecraft part to learn what it is</p>}
            <CameraBar container={box}>
              <IconButton side="top" icon={SlidersHorizontal} label="Setup and commands" active={panes.setup} onClick={() => flip("setup")} />
              <IconButton side="top" icon={ChartLine} label="Charts and events" active={panes.charts} onClick={() => flip("charts")} />
              <IconButton side="top" icon={Gauge} label="All readings" active={panes.readings} onClick={() => flip("readings")} />
            </CameraBar>
          </div>
        </>
      )}
      {rows && !wide && (
        <div className="absolute inset-x-2 top-2 z-10 flex justify-center">
          <CameraBar container={box} />
        </div>
      )}
      {rows && <PartInfo className={wide ? "bottom-16" : undefined} />}
    </Viewport>
  );
}

/** Below the 3D view on small screens: the same cards, stacked. */
function Stack({ onOpen }: { onOpen: (p: "setup" | "readings") => void }) {
  const review = useReview();
  const id = useMission((s) => s.run?.id);
  if (!id) return null;
  return (
    <div className="grid content-start gap-2 p-2">
      {review ? <Review m={review.m} result={review.result} /> : <Objective />}
      <Essentials onAll={() => onOpen("readings")} />
      <Button icon={SlidersHorizontal} onClick={() => onOpen("setup")} className="justify-self-start">
        Setup and commands
      </Button>
    </div>
  );
}

export function FlightPage() {
  const wide = useMedia("(min-width: 1100px)");
  const tall = useMedia("(min-height: 780px)");
  const engineering = useEngineering();
  const box = useRef<HTMLDivElement>(null);
  const flying = useMission((s) => !!s.run || s.loading);
  const refs = { setup: usePanelRef(), charts: usePanelRef(), readings: usePanelRef() };
  const [drawer, setDrawer] = useState<"setup" | "readings" | null>(null);
  // Guided mode starts with the 3D view alone, Engineering mode with everything. Panes that were opened or closed by hand are kept per mode.
  const [byHand, setByHand] = useState<Record<"guided" | "engineering", Partial<Record<Pane, boolean>>>>({ guided: {}, engineering: {} });
  const mode = engineering ? "engineering" : "guided";
  const open = (p: Pane) => byHand[mode][p] ?? (engineering && (p !== "charts" || tall !== false));
  const panes = { setup: open("setup"), charts: open("charts"), readings: open("readings") };
  const put = (p: Pane, v: boolean) => setByHand((s) => (((s[mode][p] ?? null) === v) ? s : { ...s, [mode]: { ...s[mode], [p]: v } }));
  useSync(refs.setup, panes.setup, SIZE.setup);
  useSync(refs.charts, panes.charts, SIZE.charts);
  useSync(refs.readings, panes.readings, SIZE.readings);
  if (wide === null) return null;

  const pane = (p: Pane) => ({
    panelRef: refs[p],
    defaultSize: panes[p] ? SIZE[p] : 0,
    collapsible: true,
    collapsedSize: 0,
    groupResizeBehavior: "preserve-pixel-size" as const,
    onResize: (now: { inPixels: number }, _id: unknown, before: { inPixels: number } | undefined) => {
      // Only a pane dragged shut or open changes the state; the first layout does not.
      if (before && now.inPixels > 1 !== before.inPixels > 1) put(p, now.inPixels > 1);
    },
  });
  const stage = <Stage box={box} panes={panes} flip={(p) => put(p, !panes[p])} wide={wide} />;

  return (
    <div ref={box} className="flex h-full flex-col bg-bg">
      <h1 className="sr-only">Flight</h1>
      {wide ? (
        <Group orientation="horizontal" className="min-h-0 flex-1" id="flight-columns">
          <Panel id="setup" minSize={260} maxSize={420} {...pane("setup")}>
            {panes.setup && <ConfigPane />}
          </Panel>
          <Handle />
          <Panel id="stage" minSize="35%">
            <Group orientation="vertical" id="flight-rows">
              <Panel id="view" minSize={180}>
                {stage}
              </Panel>
              <Handle vertical />
              <Panel id="charts" minSize={150} maxSize="60%" {...pane("charts")}>
                {panes.charts && <ChartDock playback={mission} />}
              </Panel>
            </Group>
          </Panel>
          <Handle />
          <Panel id="readings" minSize={270} maxSize={460} {...pane("readings")}>
            {panes.readings && <Telemetry playback={mission} />}
          </Panel>
        </Group>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">
          <div className={flying ? "h-[56%] min-h-72" : "h-full"}>{stage}</div>
          {flying && <Stack onOpen={setDrawer} />}
          {flying && engineering && (
            <div className="h-[36rem] border-t">
              <ChartDock playback={mission} />
            </div>
          )}
        </div>
      )}
      <Transport />
      {!wide && (
        <Drawer open={!!drawer} onClose={() => setDrawer(null)} title={drawer === "setup" ? "Setup and commands" : "All readings"} side={drawer === "setup" ? "left" : "right"}>
          {drawer === "setup" ? <ConfigPane onLaunch={() => setDrawer(null)} /> : <Telemetry playback={mission} />}
        </Drawer>
      )}
    </div>
  );
}
