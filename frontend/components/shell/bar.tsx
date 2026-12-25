"use client";
import { Bell, Pause, Play, Search, Settings as Cog } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { useState } from "react";
import { runState, when } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { usePlayback } from "@/lib/playback";
import { useApp } from "@/lib/app-store";
import { useEngineering, useSettings, type Mode } from "@/lib/settings";
import type { Severity } from "@/lib/types";
import { SpeedSelect } from "../mission/transport";
import { Button, IconButton, Menu, Segmented, Status, type Tone } from "../ui/basic";

export const SEVERITY: Record<Severity, { tone: Tone; label: string }> = {
  info: { tone: "neutral", label: "Info" },
  caution: { tone: "limit", label: "Caution" },
  warning: { tone: "limit", label: "Warning" },
  critical: { tone: "fail", label: "Critical" },
  success: { tone: "ok", label: "Success" },
};

/** The mark: two orbits meeting at one point. */
export function Mark({ size = 18 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" aria-hidden>
      <circle cx="12" cy="12" r="9.5" stroke="var(--color-target)" strokeWidth="1.75" />
      <circle cx="12" cy="14.75" r="6.75" stroke="var(--color-chaser)" strokeWidth="1.75" />
      <circle cx="12" cy="21.5" r="2.1" fill="var(--color-ink)" />
    </svg>
  );
}

function MissionState() {
  const run = useMission((s) => s.run);
  const halted = useMission((s) => !!s.status?.halted);
  const end = usePlayback(mission, (p) => p.atEnd);
  const playing = usePlayback(mission, (p) => p.playing);
  if (!run) return <span className="hidden truncate text-ink-3 sm:inline">No mission loaded</span>;
  const state = runState(run);
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Link href="/flight" className="truncate font-medium text-ink hover:underline" title={run.name}>
        {run.name}
      </Link>
      <span className="hidden shrink-0 md:inline">
        <Status tone={end ? state.tone : halted ? "limit" : playing ? "ok" : "neutral"} className="text-ink-2">
          {end ? state.label : halted ? "Held at a limit" : playing ? "Simulation running" : "Paused"}
        </Status>
      </span>
    </div>
  );
}

function MiniTransport() {
  const run = useMission((s) => s.run);
  const playing = usePlayback(mission, (p) => p.playing);
  const speed = usePlayback(mission, (p) => p.speed);
  const { toggle } = useMission.getState();
  if (!run) return null;
  return (
    <div className="hidden items-center gap-1 md:flex" role="group" aria-label="Simulation controls">
      <IconButton icon={playing ? Pause : Play} label={playing ? "Pause (Space)" : "Play (Space)"} onClick={toggle} />
      <SpeedSelect value={speed} onChange={(s) => mission.setSpeed(s)} />
    </div>
  );
}

function SaveState() {
  const run = useMission((s) => s.run);
  const error = useMission((s) => s.error);
  const online = useApp((s) => s.online);
  const engineering = useEngineering();
  if (online === false) return <Status tone="fail">Engine offline</Status>;
  if (error) return <Status tone="fail">Not saved</Status>;
  if (!run || !engineering) return null;
  return (
    <span className="text-ink-3" title="Every computed step of this run is stored by the engine">
      Saved
    </span>
  );
}

function Notices() {
  const { notices, unread, readAll, clearNotices } = useApp();
  const [open, setOpen] = useState(false);
  return (
    <Popover.Root
      open={open}
      onOpenChange={(o) => {
        setOpen(o);
        if (!o) readAll();
      }}
    >
      <Popover.Trigger asChild>
        <button type="button" aria-label={`Notifications, ${unread} new`} className="relative inline-flex size-8 items-center justify-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-ink">
          <Bell size={16} strokeWidth={1.75} aria-hidden />
          {unread > 0 && <span aria-hidden className="absolute top-1 right-1 size-1.5 rounded-full bg-limit" />}
        </button>
      </Popover.Trigger>
      <Popover.Portal>
        <Popover.Content align="end" sideOffset={6} collisionPadding={8} className="animate-pop z-60 w-88 max-w-[94vw] rounded-sm border border-line-strong bg-surface">
          <div className="flex h-9 items-center justify-between border-b border-line-strong pr-1.5 pl-3">
            <h2 className="font-medium">Notifications</h2>
            {notices.length > 0 && (
              <Button size="sm" variant="ghost" onClick={clearNotices}>
                Clear
              </Button>
            )}
          </div>
          {notices.length ? (
            <ul className="max-h-96 overflow-auto">
              {notices.map((n) => (
                <li key={n.id} className="border-b px-3 py-2 last:border-0">
                  <div className="flex items-start justify-between gap-3">
                    <span className="flex items-baseline gap-2">
                      <Status tone={SEVERITY[n.severity].tone}>
                        <span className="sr-only">{SEVERITY[n.severity].label}</span>
                      </Status>
                      {n.link ? (
                        <Link href={n.link} onClick={() => setOpen(false)} className="hover:underline">
                          {n.title}
                        </Link>
                      ) : (
                        n.title
                      )}
                    </span>
                    <span className="shrink-0 text-sm text-ink-3">{when(new Date(n.at).toISOString())}</span>
                  </div>
                  {n.detail && <p className="mt-0.5 pl-4 text-ink-2">{n.detail}</p>}
                </li>
              ))}
            </ul>
          ) : (
            <p className="px-3 py-4 text-ink-2">Finished runs, limit violations and engine problems appear here.</p>
          )}
        </Popover.Content>
      </Popover.Portal>
    </Popover.Root>
  );
}

function ModeSwitch() {
  const mode = useSettings((s) => s.mode);
  const set = useSettings((s) => s.set);
  return (
    <Segmented<Mode>
      label="Interface mode"
      value={mode}
      onChange={(m) => set({ mode: m })}
      options={[
        { value: "guided", label: "Guided", hint: "Goals, plain words and the values that matter most" },
        { value: "engineering", label: "Engineering", hint: "All telemetry, settings and events of the same simulation" },
      ]}
    />
  );
}

export function CommandBar() {
  const router = useRouter();
  const { setSearch } = useApp.getState();
  const { quality, mode, set } = useSettings();
  return (
    <header className="pane flex h-12 shrink-0 items-center gap-3 border-b pr-2 pl-3.5 md:pl-7">
      <Link href="/" className="flex shrink-0 items-center gap-2.5 font-medium" aria-label="Project Odyssey, missions">
        <Mark size={24} />
        <span className="hidden lg:inline">Project Odyssey</span>
      </Link>
      <span aria-hidden className="mx-1 h-5 w-px shrink-0 bg-line-strong" />
      <MissionState />
      <MiniTransport />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <span className="mr-2 hidden sm:inline">
          <SaveState />
        </span>
        <IconButton icon={Search} label="Search pages, runs and references (⌘K)" onClick={() => setSearch(true)} />
        <Notices />
        <Menu
          align="end"
          label="Settings"
          trigger={
            <button type="button" aria-label="Settings menu" className="inline-flex size-8 items-center justify-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-ink">
              <Cog size={16} strokeWidth={1.75} aria-hidden />
            </button>
          }
          items={[
            { label: "Engineering mode", checked: mode === "engineering", onSelect: () => set({ mode: mode === "engineering" ? "guided" : "engineering" }) },
            { label: "sep0", separator: true },
            ...(["high", "balanced", "low"] as const).map((q) => ({
              label: `${q[0].toUpperCase()}${q.slice(1)} graphics`,
              checked: quality === q,
              onSelect: () => set({ quality: q }),
            })),
            { label: "sep", separator: true },
            { label: "All settings", icon: Cog, onSelect: () => router.push("/settings") },
          ]}
        />
        <span className="ml-1.5 hidden sm:inline">
          <ModeSwitch />
        </span>
      </div>
    </header>
  );
}
