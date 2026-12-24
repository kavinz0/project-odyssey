"use client";
import { Bell, Menu as MenuIcon, Pause, Play, RotateCcw, Search, Settings as Cog, SkipForward } from "lucide-react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { Popover } from "radix-ui";
import { useState } from "react";
import { PHASE_LABEL } from "@/lib/columns";
import { met, runState, when } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { usePlayback, useTick } from "@/lib/playback";
import { useApp } from "@/lib/app-store";
import { useSettings } from "@/lib/settings";
import type { Severity } from "@/lib/types";
import { Button, IconButton, Menu, Status, type Tone } from "../ui/basic";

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
  useTick(mission);
  if (!run) return <span className="hidden text-ink-3 sm:inline">No mission loaded</span>;
  const state = runState(run);
  const phase = mission.phase;
  const live = !mission.atEnd;
  return (
    <div className="flex min-w-0 items-center gap-3">
      <Link href="/mission" className="truncate text-ink hover:underline" title={run.name}>
        {run.name}
      </Link>
      <Status tone={live ? (phase === 7 ? "limit" : phase === 8 ? "fail" : phase === 6 ? "ok" : "chaser") : state.tone} className="hidden text-ink-2 sm:inline-flex">
        {live ? PHASE_LABEL[phase] : state.label}
      </Status>
    </div>
  );
}

function MiniTransport() {
  const run = useMission((s) => s.run);
  const playing = usePlayback(mission, (p) => p.playing);
  const { toggle, reset, stepBy } = useMission.getState();
  useTick(mission);
  if (!run) return null;
  return (
    <div className="hidden items-center gap-0.5 md:flex" role="group" aria-label="Simulation controls">
      <IconButton icon={RotateCcw} label="Back to start" onClick={reset} />
      <IconButton icon={playing ? Pause : Play} label={playing ? "Pause (Space)" : "Play (Space)"} onClick={toggle} />
      <IconButton icon={SkipForward} label="Step forward (.)" onClick={() => void stepBy(1)} />
      <span className="num ml-1.5 w-15 text-ink" title="Simulated mission time">
        {met(mission.t)}
      </span>
    </div>
  );
}

function SaveState() {
  const run = useMission((s) => s.run);
  const error = useMission((s) => s.error);
  const online = useApp((s) => s.online);
  if (online === false) return <Status tone="fail">Engine offline</Status>;
  if (error) return <Status tone="fail">Not saved</Status>;
  if (!run) return null;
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
        <button type="button" aria-label={`Notifications, ${unread} new`} className="relative inline-flex size-7 items-center justify-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-ink">
          <Bell size={15} strokeWidth={1.75} aria-hidden />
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

export function CommandBar() {
  const router = useRouter();
  const { setSearch, setNav } = useApp.getState();
  const { quality, set } = useSettings();
  return (
    <header className="pane flex h-10 shrink-0 items-center gap-3 border-b pr-1.5 pl-3">
      <IconButton icon={MenuIcon} label="Open navigation" className="-ml-1.5 md:hidden" onClick={() => setNav(true)} />
      <Link href="/" className="flex shrink-0 items-center gap-2 font-medium" aria-label="Project Odyssey, overview">
        <Mark />
        <span className="hidden lg:inline">Project Odyssey</span>
      </Link>
      <span aria-hidden className="h-4 w-px bg-line-strong" />
      <MissionState />
      <span aria-hidden className="hidden h-4 w-px bg-line-strong md:block" />
      <MiniTransport />
      <div className="ml-auto flex shrink-0 items-center gap-1">
        <button
          type="button"
          onClick={() => setSearch(true)}
          aria-label="Search pages, runs and references"
          className="mr-1 flex h-7 items-center gap-2 rounded-sm border border-line-strong bg-bg-3 px-2 text-ink-3 hover:text-ink lg:w-52"
        >
          <Search size={13} aria-hidden />
          <span className="hidden flex-1 text-left lg:inline">Search</span>
          <kbd className="num hidden text-sm lg:inline">⌘K</kbd>
        </button>
        <span className="mx-1.5 hidden sm:inline">
          <SaveState />
        </span>
        <Notices />
        <Menu
          align="end"
          label="Settings"
          trigger={
            <button type="button" aria-label="Settings menu" className="inline-flex size-7 items-center justify-center rounded-sm text-ink-2 hover:bg-surface-2 hover:text-ink">
              <Cog size={15} strokeWidth={1.75} aria-hidden />
            </button>
          }
          items={[
            ...(["high", "balanced", "low"] as const).map((q) => ({
              label: `${q[0].toUpperCase()}${q.slice(1)} graphics`,
              checked: quality === q,
              onSelect: () => set({ quality: q }),
            })),
            { label: "sep", separator: true },
            { label: "All settings", icon: Cog, onSelect: () => router.push("/settings") },
          ]}
        />
      </div>
    </header>
  );
}
