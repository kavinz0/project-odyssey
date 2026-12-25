"use client";
import { PanelLeft, PanelRight, Play } from "lucide-react";
import Link from "next/link";
import { useEffect, useRef, useState, type ReactNode } from "react";
import { Group, Panel, usePanelRef } from "react-resizable-panels";
import { api } from "@/lib/api";
import { runState, when } from "@/lib/format";
import { useEnsureRun, useMedia } from "@/lib/hooks";
import { mission, useMission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import { useEngineering } from "@/lib/settings";
import { refresh, useApi } from "@/lib/use-api";
import { Handle } from "../ui/handle";
import { Transport } from "../mission/transport";
import { Button, cx, Drawer, Empty, IconButton, Segmented, Select } from "../ui/basic";

/** What a page is about, in a question and one or two plain sentences. Shown in Guided mode. */
export interface About {
  ask: string;
  text: string;
  lesson?: string;
}

/** Guided mode starts with the charts that answer the question; everything else is one click away. */
export function useDepth() {
  const engineering = useEngineering();
  const [more, setMore] = useState(false);
  return {
    all: engineering || more,
    control: engineering ? null : (
      <Segmented
        label="Charts shown"
        value={more ? "all" : "main"}
        onChange={(v) => setMore(v === "all")}
        options={[{ value: "main", label: "Main charts" }, { value: "all", label: "All charts" }]}
      />
    ),
  };
}

interface Side {
  title: string;
  /** Name on the button in Guided mode, where the title would be too long. */
  short?: string;
  body: ReactNode;
  size?: number;
}

/** Page frame of the analysis tools: a bar, up to two side panes, the work area and the shared timeline. */
export function Workbench({ id, title, about, bar, left, right, children, timeline = true, open = false }: { id: string; title: string; about?: About; bar?: ReactNode; left?: Side; right?: Side; children: ReactNode; timeline?: boolean; /** The side panes are the point of the page, so they are open in both modes. */ open?: boolean }) {
  const wide = useMedia("(min-width: 1100px)");
  const [drawer, setDrawer] = useState<"left" | "right" | null>(null);
  const l = usePanelRef();
  const r = usePanelRef();
  const flip = (p: typeof l) => () => {
    const c = p.current;
    if (!c) return;
    if (!c.isCollapsed()) return c.collapse();
    c.expand();
    // A pane that started closed has no earlier size to go back to.
    if (c.getSize().inPixels < 260) c.resize(p === l ? 300 : 312);
  };
  const engineering = useEngineering();
  const shown = engineering || open;
  // A closed pane keeps its place beside the page with a width of zero. Its controls must not be reachable there,
  // and "relative" keeps its hidden text from widening the page.
  const [closed, setClosed] = useState<{ left?: boolean; right?: boolean }>({});
  const watch = (side: "left" | "right") => (size: { inPixels: number }) => setClosed((c) => (c[side] === size.inPixels < 1 ? c : { ...c, [side]: size.inPixels < 1 }));
  if (wide === null) return null;
  const toggle = ({ icon, side, title: name, act }: { icon: typeof PanelLeft; side: Side; title: string; act: () => void }) =>
    engineering ? (
      <IconButton icon={icon} label={side.title} onClick={act} />
    ) : (
      <Button size="sm" icon={icon} title={side.title} onClick={act}>
        {name}
      </Button>
    );
  const pane = (s: Side, side: "left" | "right") => (
    <div className="pane relative h-full overflow-auto" inert={closed[side] ?? !shown}>
      {s.body}
    </div>
  );
  return (
    <div className="flex h-full flex-col bg-bg">
      <header className="flex min-h-10 shrink-0 flex-wrap items-center gap-x-4 gap-y-1.5 border-b bg-bg-2 py-1.5 pr-1.5 pl-3">
        <h1 className="sr-only">{title}</h1>
        <div className="flex min-w-0 flex-1 flex-wrap items-center gap-2 max-sm:basis-full max-sm:pr-1.5 empty:hidden">{bar}</div>
        <div className={cx("ml-auto flex", engineering ? "gap-0.5" : "gap-2 pr-1.5")}>
          {left && toggle({ icon: PanelLeft, side: left, title: left.short ?? "Settings", act: wide ? flip(l) : () => setDrawer("left") })}
          {right && toggle({ icon: PanelRight, side: right, title: right.short ?? "Readings", act: wide ? flip(r) : () => setDrawer("right") })}
        </div>
      </header>
      {about && !engineering && (
        <p className="shrink-0 border-b bg-bg-2 px-3 py-2.5 text-ink-2">
          <span className="font-medium text-ink">{about.ask}</span> {about.text}{" "}
          {about.lesson && (
            <Link href={`/lab/learn/${about.lesson}`} className="whitespace-nowrap text-link hover:underline">
              Read the lesson
            </Link>
          )}
        </p>
      )}
      {wide ? (
        <Group orientation="horizontal" className="min-h-0 flex-1" key={engineering ? "e" : "g"} id={`${id}-columns-${engineering ? "e" : "g"}`}>
          {left && (
            <>
              <Panel id="left" panelRef={l} onResize={watch("left")} defaultSize={shown ? (left.size ?? 300) : 0} minSize={250} maxSize={440} collapsible collapsedSize={0} groupResizeBehavior="preserve-pixel-size">
                {pane(left, "left")}
              </Panel>
              <Handle />
            </>
          )}
          <Panel id="main" minSize="35%">
            <div className="h-full overflow-auto">{children}</div>
          </Panel>
          {right && (
            <>
              <Handle />
              <Panel id="right" panelRef={r} onResize={watch("right")} defaultSize={shown ? (right.size ?? 312) : 0} minSize={260} maxSize={480} collapsible collapsedSize={0} groupResizeBehavior="preserve-pixel-size">
                {pane(right, "right")}
              </Panel>
            </>
          )}
        </Group>
      ) : (
        <div className="min-h-0 flex-1 overflow-auto">{children}</div>
      )}
      {timeline && <Transport compact />}
      {!wide && drawer && (
        <Drawer open onClose={() => setDrawer(null)} title={(drawer === "left" ? left : right)!.title} side={drawer}>
          {(drawer === "left" ? left : right)!.body}
        </Drawer>
      )}
    </div>
  );
}

/** Height of a chart cell: fixed in the stack, given by the row in the grid. */
export const CELL = "h-[17rem] lg:h-full";

/** Cells separated by hairlines. A grid that fills the height on a desktop, a scrolling stack below that. */
export function Cells({ children, className }: { children: ReactNode; className?: string }) {
  return <div className={cx("flex flex-col gap-px bg-line *:min-w-0 *:shrink-0 *:bg-bg-2 lg:grid lg:h-full lg:*:shrink", className)}>{children}</div>;
}

/** Chooses which stored run the page looks at. */
export function RunSelect() {
  const run = useMission((s) => s.run);
  const runs = useApi("runs", api.runs);
  const list = runs.data ?? [];
  if (!run) return null;
  const options = [...list, ...(list.some((r) => r.id === run.id) ? [] : [run])].slice(0, 40).map((r) => ({
    value: r.id,
    label: r.name,
    hint: `${runState(r).label}, ${when(r.created)}`,
  }));
  return (
    <Select
      label="Run shown on this page"
      className="w-64! max-w-full"
      value={run.id}
      options={options}
      onChange={(id) => void useMission.getState().open(id)}
    />
  );
}

/** Shows the page once a run with data is open, otherwise how to get one. */
export function RunGate({ need, children }: { need?: "guided"; children: ReactNode }) {
  const { ready } = useEnsureRun();
  const run = useMission((s) => s.run);
  const loading = useMission((s) => s.loading);
  const rows = usePlayback(mission, (p) => p.history.rows > 0);
  const presets = useApi("presets", api.presets, 1e9);
  const { launch } = useMission.getState();
  // A stored flight opens at its start. To analyse it, its end says more; the timeline still leads anywhere.
  const finished = run && rows && run.status === "finished" ? run.id : null;
  useEffect(() => {
    if (finished && mission.t === 0 && !mission.playing) mission.seek(Infinity);
  }, [finished]);
  if (run && rows) {
    if (need === "guided" && run.objective === "free_drift")
      return (
        <Empty
          title="This run is a free drift"
          action={<RunSelect />}
        >
          It has no sensor, filter or control law, so there is nothing to show here. Choose a run with guidance.
        </Empty>
      );
    return children;
  }
  if (!ready || loading)
    return (
      <div className="grid h-full grid-rows-2 gap-px p-3" aria-busy="true" aria-label="Loading the run">
        <div className="skeleton m-1.5" />
        <div className="grid grid-cols-3 gap-3 p-1.5">
          <div className="skeleton" />
          <div className="skeleton" />
          <div className="skeleton" />
        </div>
      </div>
    );
  const full = presets.data?.find((p) => p.id === "full-mission");
  return (
    <Empty
      title={presets.error ? "The simulation engine is not running" : "No run yet"}
      action={
        presets.error ? (
          <Button onClick={presets.retry}>Try again</Button>
        ) : (
          <>
            <Button variant="primary" icon={Play} disabled={!full} onClick={() => full && void launch(full.config, full.config.name, "preset:full-mission").then(() => refresh("runs", "overview"))}>
              Run the example mission
            </Button>
            <Link href="/lab/scenarios" className="inline-flex h-7 items-center rounded-sm border border-line-strong px-2.5 hover:bg-surface-2">
              Build a scenario
            </Link>
          </>
        )
      }
    >
      {presets.error ? presets.error.message : "This page analyses a mission. Start one and it fills in while the engine computes."}
    </Empty>
  );
}

/** A ref for components that need the element for full screen. */
export const useBox = () => useRef<HTMLDivElement>(null);
