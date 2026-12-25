"use client";
import { Gauge } from "lucide-react";
import { CONSTRAINTS } from "@/lib/columns";
import { fixed } from "@/lib/format";
import { liveValue, TERMS, type TermKey } from "@/lib/glossary";
import { mission, useMission } from "@/lib/mission";
import { missionOfSource, type MissionId } from "@/lib/missions";
import { useTick } from "@/lib/playback";
import { useSettings } from "@/lib/settings";
import { brief, DOING, place, trend } from "@/lib/words";
import { Button, cx, Status } from "../ui/basic";
import { Explain } from "../ui/explain";
import { Row, Rows } from "../ui/readout";

/** The first mission is about the orbit, so its two values come first there. */
const LEAD: Partial<Record<MissionId, [TermKey, TermKey]>> = { "first-orbit": ["altitude", "orbitalSpeed"] };
/** Values that a mission is about, in addition to the four that every flight shows. */
const EXTRA: Partial<Record<MissionId, TermKey[]>> = {
  "first-orbit": ["distance", "closing"],
  "closing-the-gap": ["radial", "alongTrack"],
  rendezvous: ["deltaV", "nav3s"],
  "final-approach": ["gap", "lateralOffset"],
  docking: ["deltaV", "lateralOffset"],
};

/** Distance, closing speed, relative position and phase. All of them are recorded values at the playhead. */
export function Essentials({ className, onAll }: { className?: string; onAll?: () => void }) {
  useTick(mission);
  const unit = useSettings((s) => s.distanceUnit);
  const run = useMission((s) => s.run);
  const status = useMission((s) => s.status);
  const c = mission.config;
  const h = mission.history;
  const i = h.index(mission.t);
  if (!run || !c || i < 0) return null;
  const x = { h, i, t: mission.t, config: c, status };
  const m = missionOfSource(run.source);
  const extra = (m && EXTRA[m.id]) ?? (c.objective === "free_drift" ? [] : (["deltaV"] as TermKey[]));
  const [d, du] = brief(h.at("range", i), unit);
  const rate = h.at("rrate", i);
  const own = m && LEAD[m.id];
  const lead = own
    ? own.map((term) => ({ term, value: liveValue(term, x)?.[0] ?? "–", unit: liveValue(term, x)?.[1] ?? "" }))
    : [
        { term: "distance" as const, value: d, unit: du },
        { term: "closing" as const, value: liveValue("closing", x)?.[0] ?? "–", unit: "m/s" },
      ];
  const shares = CONSTRAINTS.map((k) => ({ label: k.label, v: h.at(k.key, i) })).filter((k) => Number.isFinite(k.v)).sort((a, b) => b.v - a.v);
  const worst = shares[0];
  const phase = mission.phase;
  return (
    <section data-ui aria-label="Essential readings" className={cx("over px-4 pt-3 pb-3", className)}>
      <div className="grid grid-cols-2 gap-x-4">
        {lead.map((l) => (
          <div key={l.term} className="min-w-0">
            <Explain term={l.term} className="text-sm text-ink-3">
              {TERMS[l.term].name}
            </Explain>
            <p className="num text-lg">
              {l.value} <span className="text-sm text-ink-3">{l.unit}</span>
            </p>
          </div>
        ))}
      </div>
      <p className="text-sm text-ink-3">
        Tern is <span className="text-ink-2">{place(h.at("x", i), h.at("y", i), h.at("z", i)).toLowerCase()}</span>, {trend(rate)}
      </p>
      <div className="mt-2.5 border-t border-line-strong pt-2">
        <Explain term="phase" className="text-sm text-ink-3">
          Mission phase
        </Explain>
        <p>{DOING[phase] ?? "Not started"}</p>
      </div>
      {extra.length > 0 && (
        <div className="mt-2.5 border-t border-line-strong pt-1.5">
          <Rows>
            {extra.map((k) => {
              const v = liveValue(k, x);
              return <Row key={k} term={k} label={TERMS[k].name} value={v?.[0] ?? "–"} unit={v?.[1] ?? ""} />;
            })}
          </Rows>
        </div>
      )}
      {(worst || onAll) && (
        <div className="mt-2 flex items-center justify-between gap-2 border-t border-line-strong pt-2">
          {worst ? (
            <Status tone={worst.v > 1 ? "fail" : worst.v > 0.8 ? "limit" : "ok"} className="min-w-0 text-ink-2">
              <span className="truncate" title={`${worst.label}: ${fixed(worst.v * 100, 0)} % of the limit in use`}>
                {worst.v > 1 ? `Over the limit: ${worst.label.toLowerCase()}` : worst.v > 0.8 ? `Close to a limit: ${worst.label.toLowerCase()}` : "Inside every limit"}
              </span>
            </Status>
          ) : (
            <span />
          )}
          {onAll && (
            <Button size="sm" variant="ghost" icon={Gauge} onClick={onAll} className="-mr-1.5">
              All readings
            </Button>
          )}
        </div>
      )}
    </section>
  );
}
