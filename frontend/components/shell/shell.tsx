"use client";
import { Tooltip } from "radix-ui";
import { useEffect, type ReactNode } from "react";
import { Toaster } from "sonner";
import { useApp } from "@/lib/app-store";
import { lastRun } from "@/lib/last-run";
import { mission, useMission } from "@/lib/mission";
import { runState } from "@/lib/format";
import { refresh } from "@/lib/use-api";
import { SceneMount } from "../scene/viewport";
import { Drawer } from "../ui/basic";
import { CommandBar } from "./bar";
import { Palette } from "./palette";
import { NavList, Rail } from "./rail";
import { StatusBar } from "./status-bar";

const editable = (t: EventTarget | null) =>
  t instanceof HTMLElement && (t.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(t.tagName));

/** Space, period, comma and Command-K, anywhere in the application. */
function useKeys() {
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") {
        e.preventDefault();
        useApp.getState().setSearch(!useApp.getState().search);
        return;
      }
      if (e.metaKey || e.ctrlKey || e.altKey || editable(e.target) || document.querySelector('[role="dialog"],[role="menu"],[role="listbox"]')) return;
      const { run, toggle, stepBy } = useMission.getState();
      if (!run) return;
      const el = e.target as HTMLElement | null;
      if (e.key === " " && !el?.closest("button,a,[role=button],[role=switch],[role=radio],summary")) {
        e.preventDefault();
        toggle();
      } else if (e.key === ".") void stepBy(1);
      else if (e.key === ",") void stepBy(-1);
    };
    window.addEventListener("keydown", on);
    return () => window.removeEventListener("keydown", on);
  }, []);
}

/** Turns mission events into notifications as the playhead passes them. */
function useNotices() {
  useEffect(() => {
    let id = "";
    let last = 0;
    const off = mission.subscribe(() => {
      const run = useMission.getState().run;
      if (!run) return;
      if (run.id !== id) {
        id = run.id;
        last = mission.t;
        return;
      }
      if (mission.t > last && mission.playing)
        for (const e of mission.events)
          if (e.t > last && e.t <= mission.t && (e.severity === "warning" || e.severity === "critical" || e.severity === "success"))
            useApp.getState().notify({ severity: e.severity, title: e.title, detail: e.detail, link: "/mission" });
      last = mission.t;
    });
    mission.onEnd = () => {
      const run = useMission.getState().run;
      if (!run?.outcome) return;
      const s = runState(run);
      useApp.getState().notify({
        severity: s.tone === "ok" ? "success" : s.tone === "fail" ? "critical" : s.tone === "limit" ? "caution" : "info",
        title: `${run.name}: ${s.label.toLowerCase()}`,
        detail: run.outcome_reasons[0],
        link: `/results/${run.id}`,
      });
      refresh("runs", "overview");
    };
    return () => {
      off();
      mission.onEnd = null;
    };
  }, []);
}

function useHealth() {
  useEffect(() => {
    const ping = () => document.visibilityState === "visible" && void useApp.getState().ping();
    void useApp.getState().ping();
    const id = setInterval(ping, 15_000);
    return () => clearInterval(id);
  }, []);
}

function useLastRun() {
  useEffect(
    () =>
      useMission.subscribe((s, p) => {
        if (s.run?.id !== p.run?.id) lastRun.set(s.run?.id ?? null);
      }),
    [],
  );
}

export function Shell({ children }: { children: ReactNode }) {
  const nav = useApp((s) => s.nav);
  const setNav = useApp((s) => s.setNav);
  useKeys();
  useNotices();
  useHealth();
  useLastRun();
  return (
    <Tooltip.Provider delayDuration={350} skipDelayDuration={200}>
      <a href="#main" className="sr-only focus:not-sr-only focus:fixed focus:top-2 focus:left-2 focus:z-70 focus:bg-surface focus:px-3 focus:py-2">
        Skip to content
      </a>
      <div className="flex h-dvh flex-col">
        <CommandBar />
        <div className="flex min-h-0 flex-1">
          <Rail />
          <main id="main" className="relative min-h-0 min-w-0 flex-1" tabIndex={-1}>
            {children}
          </main>
        </div>
        <StatusBar />
      </div>
      <Drawer open={nav} onClose={() => setNav(false)} title="Project Odyssey">
        <NavList open onNavigate={() => setNav(false)} />
      </Drawer>
      <Palette />
      <SceneMount />
      <Toaster
        position="bottom-right"
        offset={{ bottom: 36, right: 12 }}
        theme="dark"
        toastOptions={{
          style: { background: "var(--color-surface)", border: "1px solid var(--color-line-strong)", borderRadius: 4, color: "var(--color-ink)", fontFamily: "var(--font-sans)", fontSize: 13, boxShadow: "none" },
          classNames: { description: "!text-ink-2" },
        }}
      />
    </Tooltip.Provider>
  );
}
