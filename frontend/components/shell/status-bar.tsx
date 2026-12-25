"use client";
import { useEffect, useState } from "react";
import { useApp } from "@/lib/app-store";
import { met, utc } from "@/lib/format";
import { mission, useMission } from "@/lib/mission";
import { useTick } from "@/lib/playback";
import { useSettings } from "@/lib/settings";
import { useScene } from "@/lib/scene-store";
import { Status } from "../ui/basic";
import { bridge } from "../scene/bridge";

function useFps() {
  const [fps, setFps] = useState<number | null>(null);
  useEffect(() => {
    let last = 0;
    const id = setInterval(() => {
      // The scene draws on demand: without new frames there is no rate to report.
      setFps(bridge.frames !== last ? bridge.fps : null);
      last = bridge.frames;
    }, 1000);
    return () => clearInterval(id);
  }, []);
  return fps;
}

export function StatusBar() {
  useTick(mission);
  const fps = useFps();
  const run = useMission((s) => s.run);
  const online = useApp((s) => s.online);
  const health = useApp((s) => s.health);
  const time = useSettings((s) => s.timeFormat);
  const mode = useScene((s) => s.mode);
  const rate = mission.playing ? mission.rate : 0;
  return (
    <footer className="pane flex h-7 shrink-0 items-center gap-5 overflow-hidden border-t px-3 text-sm whitespace-nowrap text-ink-3">
      <span title="Time in the simulation, not the clock on the wall">
        Sim time{" "}
        <span className="num text-ink-2">
          {!run ? "–" : time === "utc" && mission.config ? `${utc(mission.config.epoch, mission.t)} UTC` : met(mission.t)}
        </span>
      </span>
      <span className="hidden sm:inline">
        Rate <span className="num text-ink-2">{rate ? `${rate < 10 ? rate : Math.round(rate)}×` : "paused"}</span>
      </span>
      <span className="hidden md:inline" title="The 3D view draws only when something changes">
        3D <span className="num text-ink-2">{fps ? `${fps} fps` : "idle"}</span>
      </span>
      <span className="hidden lg:inline">
        View frame <span className="text-ink-2">{mode === "earth" ? "ECI" : "LVLH"}</span>
      </span>
      <span className="ml-auto" />
      <span className="hidden lg:inline">Educational model, not for real spacecraft</span>
      <Status tone={online === false ? "fail" : online ? "ok" : "neutral"}>
        {online === false ? "Engine offline" : online ? "Simulation engine online" : "Connecting"}
      </Status>
      {health && <span className="num hidden sm:inline">model {health.model_version}</span>}
    </footer>
  );
}
