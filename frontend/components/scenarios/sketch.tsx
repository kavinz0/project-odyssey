import { distance } from "@/lib/format";
import type { ApproachAxis, Scenario } from "@/lib/types";

/** Direction from the target towards the hold point, in picture axes: flight direction to the right, away from the Earth up. */
const WAY: Record<ApproachAxis, [number, number]> = { v_bar_behind: [-1, 0], v_bar_ahead: [1, 0], r_bar_below: [0, 1], r_bar_above: [0, -1] };

const W = 128;
const H = 72;

/** Where the flight starts, seen from the side of the orbit and drawn to scale from the numbers of the scenario. */
export function StartSketch({ c, className }: { c: Scenario; className?: string }) {
  const [radial, along] = c.relative.position_m;
  const docks = c.objective === "dock";
  const powered = docks || c.objective === "rendezvous";
  const hold = powered ? c.guidance.hold_distance_m : 0;
  const [hx, hy] = WAY[c.target.approach_axis];
  // Everything that is drawn has to fit, with room for the marks.
  const xs = [0, along, hx * hold];
  const ys = [0, -radial, hy * hold];
  const x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys);
  const k = Math.min((W - 36) / Math.max(x1 - x0, 1), (H - 34) / Math.max(y1 - y0, 1));
  const X = (m: number) => W / 2 + (m - (x0 + x1) / 2) * k;
  const Y = (m: number) => H / 2 + (m - (y0 + y1) / 2) * k;
  const half = (c.constraints.corridor_half_angle_deg * Math.PI) / 180;
  const cone = Math.min(hold, 1e9) * Math.tan(half);
  const [v, u] = distance(Math.hypot(...c.relative.position_m));
  const keep = c.guidance.keep_out_radius_m * k;
  return (
    <svg viewBox={`0 0 ${W} ${H}`} className={className} role="img" aria-label={`Tern starts ${v} ${u} from Meridian`}>
      <line x1={0} x2={W} y1={Y(0)} y2={Y(0)} stroke="var(--color-line-strong)" strokeWidth={1} strokeDasharray="3 3" />
      {powered && keep > 3 && <circle cx={X(0)} cy={Y(0)} r={keep} fill="none" stroke="var(--color-limit)" strokeOpacity={0.5} strokeWidth={1} />}
      {docks && hold * k > 6 && (
        <polygon
          points={`${X(0)},${Y(0)} ${X(hx * hold - hy * cone)},${Y(hy * hold + hx * cone)} ${X(hx * hold + hy * cone)},${Y(hy * hold - hx * cone)}`}
          fill="var(--color-ink-3)"
          fillOpacity={0.22}
        />
      )}
      <line x1={X(along)} y1={Y(-radial)} x2={X(0)} y2={Y(0)} stroke="var(--color-chaser)" strokeOpacity={0.55} strokeWidth={1} />
      <rect x={X(0) - 3.5} y={Y(0) - 3.5} width={7} height={7} fill="var(--color-bg)" stroke="var(--color-target)" strokeWidth={1.75} />
      <rect x={-3} y={-3} width={6} height={6} transform={`translate(${X(along)} ${Y(-radial)}) rotate(45)`} fill="var(--color-bg)" stroke="var(--color-chaser)" strokeWidth={1.75} />
    </svg>
  );
}
