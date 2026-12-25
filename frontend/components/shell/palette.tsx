"use client";
import { Command } from "cmdk";
import { FileText, FlaskConical, Pause, Play, RotateCcw, SkipForward, StepForward } from "lucide-react";
import { useRouter } from "next/navigation";
import { Dialog } from "radix-ui";
import type { ReactNode } from "react";
import { api } from "@/lib/api";
import { useApp } from "@/lib/app-store";
import { LESSONS } from "@/lib/lessons";
import { runState, when } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { useApi } from "@/lib/use-api";
import { ALL_NAV } from "./nav";

const item = "flex cursor-default items-center gap-2.5 rounded-sm px-2 py-1.5 data-[selected=true]:bg-surface-3";

function Group({ heading, children }: { heading: string; children: ReactNode }) {
  return (
    <Command.Group heading={heading} className="[&_[cmdk-group-heading]]:px-2 [&_[cmdk-group-heading]]:pt-2 [&_[cmdk-group-heading]]:pb-1 [&_[cmdk-group-heading]]:text-sm [&_[cmdk-group-heading]]:text-ink-3">
      {children}
    </Command.Group>
  );
}

/** Search over pages, simulation controls, runs, scenarios, documentation and references. */
export function Palette() {
  const open = useApp((s) => s.search);
  const close = () => useApp.getState().setSearch(false);
  return (
    <Dialog.Root open={open} onOpenChange={(o) => !o && close()}>
      <Dialog.Portal>
        <Dialog.Overlay className="fixed inset-0 z-50 bg-bg/70" />
        <Dialog.Content aria-describedby="" className="animate-pop fixed inset-x-3 top-[14vh] z-50 mx-auto max-w-xl overflow-hidden rounded-md border border-line-strong bg-surface">
          <Dialog.Title className="sr-only">Search</Dialog.Title>
          <Body close={close} />
        </Dialog.Content>
      </Dialog.Portal>
    </Dialog.Root>
  );
}

function Body({ close }: { close: () => void }) {
  const router = useRouter();
  const run = useMission((s) => s.run);
  const runs = useApi("runs", api.runs).data;
  const scenarios = useApi("scenarios", api.scenarios).data;
  const presets = useApi("presets", api.presets, 1e9).data;
  const refs = useApi("library", api.library, 1e9).data;
  const act = (fn: () => void) => () => {
    close();
    fn();
  };
  const go = (href: string) => act(() => router.push(href));
  const { toggle, reset, stepBy, computeToEnd, launch } = useMission.getState();
  return (
    <Command loop label="Search" filter={(value, search) => (search.toLowerCase().split(/\s+/).every((w) => value.toLowerCase().includes(w)) ? 1 : 0)}>
      <Command.Input
        autoFocus
        placeholder="Search pages, runs, scenarios, topics and references"
        className="h-11 w-full border-b border-line-strong bg-transparent px-3 text-md outline-none placeholder:text-ink-3"
      />
      <Command.List className="max-h-[56vh] overflow-auto p-1.5">
        <Command.Empty className="px-2 py-6 text-ink-2">Nothing matches. Try a page name, a run or an author.</Command.Empty>
        <Group heading="Pages">
          {ALL_NAV.map((n) => (
            <Command.Item key={n.href} value={`page ${n.label} ${n.hint}`} onSelect={go(n.href)} className={item}>
              <n.icon size={15} strokeWidth={1.6} className="shrink-0 text-ink-3" aria-hidden />
              <span className="shrink-0">{n.label}</span>
              <span className="truncate text-ink-3">{n.hint}</span>
            </Command.Item>
          ))}
        </Group>
        {run && (
          <Group heading="Current mission">
            {(
              [
                [mission.playing ? "Pause" : "Play", mission.playing ? Pause : Play, toggle],
                ["Step forward", StepForward, () => void stepBy(1)],
                ["Back to start", RotateCcw, reset],
                ...(mission.complete ? [] : [["Compute to the end", SkipForward, () => void computeToEnd()] as const]),
              ] as const
            ).map(([label, Icon, fn]) => (
              <Command.Item key={label} value={`control ${label}`} onSelect={act(fn)} className={item}>
                <Icon size={15} strokeWidth={1.6} className="text-ink-3" aria-hidden />
                {label}
              </Command.Item>
            ))}
          </Group>
        )}
        {!!presets?.length && (
          <Group heading="Start an example mission">
            {presets.map((p) => (
              <Command.Item
                key={p.id}
                value={`start example ${p.config.name} ${p.config.description}`}
                onSelect={act(() => {
                  router.push("/flight");
                  void launch(p.config, p.config.name, `preset:${p.id}`);
                })}
                className={item}
              >
                <Play size={15} strokeWidth={1.6} className="shrink-0 text-ink-3" aria-hidden />
                <span className="truncate">{p.config.name}</span>
              </Command.Item>
            ))}
          </Group>
        )}
        {!!runs?.length && (
          <Group heading="Stored runs">
            {runs.slice(0, 40).map((r) => (
              <Command.Item key={r.id} value={`run ${r.name} ${r.scenario_name} ${runState(r).label} ${r.id}`} onSelect={go(`/lab/results/${r.id}`)} className={item}>
                <span className="truncate">{r.name}</span>
                <span className="ml-auto shrink-0 text-ink-3">
                  {runState(r).label}, {when(r.created)}
                </span>
              </Command.Item>
            ))}
          </Group>
        )}
        {!!scenarios?.length && (
          <Group heading="Saved scenarios">
            {scenarios.map((s) => (
              <Command.Item key={s.id} value={`scenario ${s.name} ${s.id}`} onSelect={go(`/lab/scenarios?open=${s.id}`)} className={item}>
                <FlaskConical size={15} strokeWidth={1.6} className="shrink-0 text-ink-3" aria-hidden />
                <span className="truncate">{s.name}</span>
              </Command.Item>
            ))}
          </Group>
        )}
        <Group heading="Documentation">
          {LESSONS.map((l) => (
            <Command.Item key={l.slug} value={`documentation ${l.title} ${l.summary}`} onSelect={go(`/lab/learn/${l.slug}`)} className={item}>
              <span className="shrink-0">{l.title}</span>
              <span className="truncate text-ink-3">{l.summary}</span>
            </Command.Item>
          ))}
        </Group>
        {!!refs?.length && (
          <Group heading="References">
            {refs.map((r) => (
              <Command.Item key={r.key} value={`reference ${r.title} ${[r.authors].flat().join(" ")} ${r.year}`} onSelect={go(`/lab/library?ref=${r.key}`)} className={item}>
                <FileText size={15} strokeWidth={1.6} className="shrink-0 text-ink-3" aria-hidden />
                <span className="truncate">{r.title}</span>
                <span className="num ml-auto shrink-0 text-ink-3">{r.year}</span>
              </Command.Item>
            ))}
          </Group>
        )}
      </Command.List>
    </Command>
  );
}
