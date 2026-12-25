"use client";
import Link from "next/link";
import { useState, type ReactNode } from "react";
import { toast } from "sonner";
import { api } from "@/lib/api";
import { useKept } from "@/lib/kept";
import { useApp } from "@/lib/app-store";
import { useSettings, type Quality } from "@/lib/settings";
import { useApi } from "@/lib/use-api";
import { Button, Confirm, Segmented, Status, Switch } from "../ui/basic";
import { Row, Rows } from "../ui/readout";

const QUALITY: { value: Quality; label: string; hint: string }[] = [
  { value: "low", label: "Low", hint: "2K Earth, fewer stars, no shadows between parts, one pixel per screen point. For older laptops and battery use." },
  { value: "balanced", label: "Balanced", hint: "4K Earth, finer cloud detail and shadows, up to 1.5 pixels per screen point." },
  { value: "high", label: "High", hint: "8K Earth, sharper shadows, up to two pixels per screen point." },
];

const KEYS: [string, string][] = [
  ["⌘ K or Ctrl K", "Search pages, runs, scenarios and sources"],
  ["Space", "Play or pause the mission"],
  [". and ,", "One step forward or back"],
  ["Arrow keys", "Turn the 3D view, when it has the focus"],
  ["+ and −", "Zoom the 3D view"],
  ["0", "Reset the camera"],
  ["Shift and drag", "Move the 3D view sideways"],
];

function Group({ title, note, children }: { title: string; note?: string; children: ReactNode }) {
  return (
    <section className="grid gap-x-10 gap-y-3 border-b py-6 md:grid-cols-[15rem_minmax(0,1fr)]">
      <div>
        <h2 className="text-md font-medium">{title}</h2>
        {note && <p className="mt-1 text-ink-3">{note}</p>}
      </div>
      <div className="grid gap-4">{children}</div>
    </section>
  );
}
const Line = ({ label, hint, children }: { label: string; hint?: string; children: ReactNode }) => (
  <div className="flex flex-wrap items-center justify-between gap-x-6 gap-y-1.5">
    <div className="max-w-md">
      <div>{label}</div>
      {hint && <p className="text-ink-3">{hint}</p>}
    </div>
    {children}
  </div>
);

export function SettingsPage() {
  const s = useSettings();
  const health = useApp((a) => a.health);
  const online = useApp((a) => a.online);
  const overview = useApi("overview", api.overview);
  const [reset, setReset] = useState(false);
  const kept = useKept();
  return (
    <div className="h-full overflow-auto">
      <div className="mx-auto max-w-4xl px-5 py-6">
        <h1 className="text-xl">Settings</h1>
        <p className="mt-1 text-ink-2">Stored in this browser. None of them changes the simulation: the same scenario and seed give the same result on every setting.</p>

        <Group title="Interface" note="Both modes show the same simulation and the same values.">
          <Line label="Mode" hint={s.mode === "guided" ? "Goals, plain words and the values that matter most. Everything else is one click away." : "All telemetry, settings, plots and events at once."}>
            <Segmented label="Mode" value={s.mode} onChange={(mode) => s.set({ mode })} options={[{ value: "guided", label: "Guided" }, { value: "engineering", label: "Engineering" }]} />
          </Line>
        </Group>

        <Group title="3D view" note="Only the picture, never the physics.">
          <div role="radiogroup" aria-label="Quality" className="grid gap-px border bg-line">
            {QUALITY.map((q) => (
              <label key={q.value} className="flex cursor-pointer items-start gap-3 bg-bg-2 px-4 py-3 has-checked:bg-surface hover:bg-surface">
                <input type="radio" name="quality" className="mt-1 accent-[var(--color-primary)]" checked={s.quality === q.value} onChange={() => s.set({ quality: q.value })} />
                <span>
                  <span className="font-medium">{q.label}</span>
                  <span className="block text-ink-2">{q.hint}</span>
                </span>
              </label>
            ))}
          </div>
          <Switch checked={s.adaptive} onChange={(adaptive) => s.set({ adaptive })} label="Reduce quality when the frame rate stays low" hint="Lowers the resolution step by step and leaves the setting above as it is. Without a graphics card, the view starts at low." />
        </Group>

        <Group title="Units and time" note="Charts and exports always use SI units.">
          <Line label="Distances" hint="Automatic changes to kilometres above 10 km.">
            <Segmented label="Distances" value={s.distanceUnit} onChange={(distanceUnit) => s.set({ distanceUnit })} options={[{ value: "auto", label: "Automatic" }, { value: "m", label: "m" }, { value: "km", label: "km" }]} />
          </Line>
          <Line label="Angles in telemetry">
            <Segmented label="Angles" value={s.angleUnit} onChange={(angleUnit) => s.set({ angleUnit })} options={[{ value: "deg", label: "Degrees" }, { value: "rad", label: "Radians" }]} />
          </Line>
          <Line label="Clock in the status bar">
            <Segmented label="Clock" value={s.timeFormat} onChange={(timeFormat) => s.set({ timeFormat })} options={[{ value: "met", label: "Mission time" }, { value: "utc", label: "UTC of the scenario" }]} />
          </Line>
          <Line label="Frame of the spacecraft state" hint="LVLH moves with the target, ECI is fixed to the stars.">
            <Segmented label="Frame" value={s.frame} onChange={(frame) => s.set({ frame })} options={[{ value: "lvlh", label: "LVLH" }, { value: "eci", label: "ECI" }]} />
          </Line>
        </Group>

        <Group title="Reports">
          <Line label="File format offered first">
            <Segmented label="File format" value={s.exportFormat} onChange={(exportFormat) => s.set({ exportFormat })} options={[{ value: "pdf", label: "PDF report" }, { value: "csv", label: "CSV data" }]} />
          </Line>
        </Group>

        <Group title="Keyboard">
          <dl className="grid gap-1.5">
            {KEYS.map(([k, what]) => (
              <div key={k} className="flex justify-between gap-6">
                <dt className="text-ink-2">{what}</dt>
                <dd className="num shrink-0 text-ink-3">{k}</dd>
              </div>
            ))}
          </dl>
        </Group>

        <Group title="Simulation engine" note="Physics runs in a Python service, not in the browser.">
          <Rows>
            <Row label="Connection" value={<Status tone={online === false ? "fail" : online ? "ok" : "neutral"}><span className="font-sans">{online === false ? "Not reachable" : online ? "Connected" : "Checking"}</span></Status>} />
            <Row label="Model version" value={health?.model_version ?? "–"} />
            <Row label="Physical constants" value={health?.constants_version ?? "–"} />
            <Row label="Storage" value={<span className="font-sans">{health ? (health.database === "sqlite" ? "SQLite file on this computer" : health.database === "postgresql" ? "PostgreSQL" : health.database) : "–"}</span>} />
            <Row label="Stored runs" value={overview.data?.stats.total_runs ?? "–"} />
            <Row label="Saved scenarios" value={overview.data?.stats.scenarios ?? "–"} />
          </Rows>
          <p className="text-ink-3">
            Runs are deleted one by one or in groups on the page <Link href="/lab/results" className="text-link hover:underline">Results</Link>.{kept.note && ` ${kept.note} Scenarios and comparisons stay.`}
          </p>
        </Group>

        <Group title="Sources of the imagery">
          <ul className="grid gap-1.5 text-ink-2">
            <li>Earth by day: Blue Marble Next Generation, April 2004, NASA Earth Observatory.</li>
            <li>Earth at night: Black Marble 2016, NASA Earth Observatory.</li>
            <li>Clouds: made from VIIRS images of 20 and 22 March 2023, NASA GIBS. They do not show the weather of the scenario date.</li>
            <li>Spacecraft: original models of this project. They show no real vehicle.</li>
            <li>Stars: placed at random, not a star chart.</li>
          </ul>
        </Group>

        <div className="py-6">
          <Button onClick={() => setReset(true)}>Restore the default settings</Button>
        </div>
        <Confirm
          open={reset}
          onClose={() => setReset(false)}
          onConfirm={() => {
            s.set({ mode: "guided", quality: "high", adaptive: true, distanceUnit: "auto", angleUnit: "deg", timeFormat: "met", exportFormat: "pdf", frame: "lvlh" });
            toast.success("Default settings restored");
          }}
          title="Restore the default settings?"
          body="Display settings go back to their first values. Runs and scenarios stay as they are."
          action="Restore"
        />
      </div>
    </div>
  );
}
