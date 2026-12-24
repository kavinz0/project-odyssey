"use client";
import type { Check } from "@/lib/hooks";
import { ALGORITHM, OBJECTIVE } from "@/lib/format";
import type { Algorithm, ApproachAxis, Objective, Scenario } from "@/lib/types";
import { CHASERS, TARGETS, vehicleId } from "@/lib/vehicles";
import { Select, Switch } from "../ui/basic";
import { Field, NumberField, VectorField, type NumberProps } from "../ui/fields";

export interface FormProps {
  c: Scenario;
  patch: (fn: (c: Scenario) => void) => void;
  check: Check;
  advanced?: boolean;
}

const opts = <T extends string>(o: Record<T, string>) => Object.entries(o).map(([value, label]) => ({ value: value as T, label: label as string }));

export const AXIS: Record<ApproachAxis, string> = {
  v_bar_behind: "V-bar, from behind",
  v_bar_ahead: "V-bar, from ahead",
  r_bar_below: "R-bar, from below",
  r_bar_above: "R-bar, from above",
};

/** A number bound to a path in the scenario, with the engine's message for that path. */
interface Editable {
  c: object;
  patch: (fn: (c: object) => void) => void;
  check: Pick<Check, "at">;
}
function Num({ f, path, ...p }: { f: Editable; path: string } & Omit<NumberProps, "value" | "onChange" | "error">) {
  const keys = path.split(".");
  const get = (o: unknown) => keys.reduce((v, k) => (v as Record<string, unknown>)[k], o) as number;
  return (
    <NumberField
      {...p}
      value={get(f.c)}
      error={f.check.at(path)}
      onChange={(v) =>
        f.patch((c) => {
          const parent = keys.slice(0, -1).reduce((o, k) => (o as Record<string, unknown>)[k], c as unknown) as Record<string, number>;
          parent[keys.at(-1)!] = v;
        })
      }
    />
  );
}

const Stack = ({ children }: { children: React.ReactNode }) => <div className="grid gap-2">{children}</div>;
const Sub = ({ children }: { children: React.ReactNode }) => <h4 className="mt-2 text-sm text-ink-3">{children}</h4>;

export function ObjectiveForm(f: FormProps) {
  return (
    <Stack>
      <Field label="Objective">
        <Select<Objective> label="Objective" value={f.c.objective} options={opts(OBJECTIVE)} onChange={(v) => f.patch((c) => void (c.objective = v))} />
      </Field>
      {f.c.objective === "dock" && (
        <Field label="Approach axis">
          <Select<ApproachAxis> label="Approach axis" value={f.c.target.approach_axis} options={opts(AXIS)} onChange={(v) => f.patch((c) => void (c.target.approach_axis = v))} />
        </Field>
      )}
    </Stack>
  );
}

export function SpacecraftForm(f: FormProps) {
  const cid = vehicleId(CHASERS, f.c.chaser);
  const tid = vehicleId(TARGETS, f.c.target);
  const list = (l: { id: string; label: string; hint: string }[], id: string) => [
    ...l.map((v) => ({ value: v.id, label: v.label, hint: v.hint })),
    ...(id === "custom" ? [{ value: "custom", label: "Custom values" }] : []),
  ];
  return (
    <Stack>
      <Field label="Chaser" inline={false}>
        <Select
          label="Chaser spacecraft"
          value={cid}
          options={list(CHASERS, cid)}
          onChange={(v) => f.patch((c) => void Object.assign(c.chaser, structuredClone(CHASERS.find((x) => x.id === v)?.values)))}
        />
      </Field>
      <Field label="Target" inline={false}>
        <Select
          label="Target spacecraft"
          value={tid}
          options={list(TARGETS, tid)}
          onChange={(v) => f.patch((c) => void Object.assign(c.target, structuredClone(TARGETS.find((x) => x.id === v)?.values)))}
        />
      </Field>
      {f.advanced && (
        <>
          <Sub>Chaser</Sub>
          <Num f={f} path="chaser.mass_kg" label="Mass" unit="kg" min={1} />
          <Num f={f} path="chaser.max_thrust_n" label="Largest thrust" unit="N" min={0.001} />
          <Num f={f} path="chaser.isp_s" label="Specific impulse" unit="s" min={1} />
          <Num f={f} path="chaser.max_torque_nm" label="Largest torque" unit="N·m" min={0.001} />
          <Num f={f} path="chaser.max_slew_rate_dps" label="Largest turn rate" unit="deg/s" min={0.001} max={20} />
          <Num f={f} path="chaser.thrust_magnitude_error" label="Thrust size error, 1σ" unit="%" scale={100} min={0} max={50} />
          <Num f={f} path="chaser.thrust_direction_error_deg" label="Thrust angle error, 1σ" unit="deg" min={0} max={20} />
          <VectorField label="Attitude error at start" unit="deg" names={["Roll", "Pitch", "Yaw"]} value={f.c.chaser.initial_attitude_error_deg} onChange={(v) => f.patch((c) => void (c.chaser.initial_attitude_error_deg = v))} />
          <Sub>Target</Sub>
          <VectorField label="Pointing offset" unit="deg" names={["Roll", "Pitch", "Yaw"]} value={f.c.target.attitude_offset_deg} onChange={(v) => f.patch((c) => void (c.target.attitude_offset_deg = v))} />
          <VectorField label="Residual rate" unit="deg/s" names={["Roll", "Pitch", "Yaw"]} value={f.c.target.residual_rate_dps} onChange={(v) => f.patch((c) => void (c.target.residual_rate_dps = v))} />
        </>
      )}
    </Stack>
  );
}

type OrbitProps = { c: Pick<Scenario, "orbit">; patch: (fn: (c: Pick<Scenario, "orbit">) => void) => void; check: Pick<Check, "at">; advanced?: boolean };
export function OrbitForm(f: OrbitProps) {
  return (
    <Stack>
      <Num f={f} path="orbit.altitude_m" label="Altitude" unit="km" scale={1e-3} min={160} max={40000} step={10} hint="Semi-major axis minus the equatorial radius" />
      <Num f={f} path="orbit.eccentricity" label="Eccentricity" min={0} max={0.89} step={0.0005} />
      <Num f={f} path="orbit.inclination_deg" label="Inclination" unit="deg" min={0} max={180} step={1} />
      {f.advanced !== false && (
        <>
          <Num f={f} path="orbit.raan_deg" label="Ascending node" unit="deg" min={0} max={359.999} step={5} hint="Right ascension of the ascending node" />
          <Num f={f} path="orbit.arg_periapsis_deg" label="Arg. of perigee" unit="deg" min={0} max={359.999} step={5} />
          <Num f={f} path="orbit.true_anomaly_deg" label="True anomaly" unit="deg" min={0} max={359.999} step={5} />
        </>
      )}
      {f.check.at("orbit") && !["altitude_m", "eccentricity", "inclination_deg"].some((k) => f.check.at(`orbit.${k}`)) && (
        <p className="text-sm text-[#ff9a9f]">{f.check.at("orbit")}</p>
      )}
    </Stack>
  );
}

export function RelativeForm(f: FormProps) {
  const [x, y, z] = f.c.relative.position_m;
  return (
    <Stack>
      <VectorField label="Position of the chaser" unit="m" step={10} value={f.c.relative.position_m} onChange={(v) => f.patch((c) => void (c.relative.position_m = v))} hint="LVLH, relative to the target" />
      <VectorField label="Velocity of the chaser" unit="m/s" step={0.01} value={f.c.relative.velocity_mps} onChange={(v) => f.patch((c) => void (c.relative.velocity_mps = v))} hint="LVLH, relative to the target" />
      <p className="text-sm text-ink-3">
        Separation <span className="num text-ink-2">{Math.hypot(x, y, z).toFixed(1)} m</span>. Negative radial is below, negative along-track is behind.
      </p>
    </Stack>
  );
}

export function PropagationForm(f: FormProps) {
  const d = f.c.dynamics;
  return (
    <Stack>
      <Field label="Integrator">
        <Select
          label="Integrator"
          value={d.integrator}
          options={[
            { value: "rk4", label: "RK4", hint: "Fixed step, fourth order" },
            { value: "verlet", label: "Velocity Verlet", hint: "Fixed step, second order, energy stays bounded" },
            { value: "dopri54", label: "Dormand-Prince 5(4)", hint: "Step chosen from an error estimate" },
          ]}
          onChange={(v) => f.patch((c) => void (c.dynamics.integrator = v))}
        />
      </Field>
      {d.integrator === "dopri54" ? (
        <Num f={f} path="dynamics.relative_tolerance" label="Relative tolerance" min={1e-13} max={1e-4} />
      ) : (
        <Num f={f} path="dynamics.max_step_s" label="Largest step" unit="s" min={0.001} max={60} step={0.5} />
      )}
      <Switch label="J2 oblateness" checked={d.j2} onChange={(v) => f.patch((c) => void (c.dynamics.j2 = v))} />
      <Switch label="Atmospheric drag" checked={d.drag} onChange={(v) => f.patch((c) => void (c.dynamics.drag = v))} />
    </Stack>
  );
}

export function GuidanceForm(f: FormProps) {
  const g = f.c.guidance;
  if (f.c.objective === "free_drift") return <p className="text-ink-3">Free drift has no guidance. Choose another objective to close the loop.</p>;
  const transfer = f.c.objective === "dock" || f.c.objective === "rendezvous";
  return (
    <Stack>
      <Field label="Control law">
        <Select<Algorithm> label="Control law" value={g.algorithm} options={opts(ALGORITHM)} onChange={(v) => f.patch((c) => void (c.guidance.algorithm = v))} />
      </Field>
      {transfer && (
        <Field label="Path">
          <Select
            label="Path"
            value={g.rendezvous_mode}
            options={[
              { value: "cw_transfer", label: "Two-impulse arc", hint: "Natural motion between two burns" },
              { value: "straight_line", label: "Straight line", hint: "Shorter, needs constant thrust" },
            ]}
            onChange={(v) => f.patch((c) => void (c.guidance.rendezvous_mode = v))}
          />
        </Field>
      )}
      {f.advanced && (
        <>
          {transfer && (
            <>
              <Num f={f} path="guidance.max_approach_speed_mps" label="Approach speed limit" unit="m/s" min={0.001} max={10} step={0.05} />
              {g.rendezvous_mode === "cw_transfer" && (
                <>
                  <Num f={f} path="guidance.transfer_time_min_s" label="Shortest transfer" unit="s" min={61} step={100} />
                  <Num f={f} path="guidance.transfer_time_max_s" label="Longest transfer" unit="s" min={61} step={100} />
                </>
              )}
              <Num f={f} path="guidance.hold_distance_m" label="Hold distance" unit="m" min={5.01} step={10} />
              <Num f={f} path="guidance.alignment_distance_m" label="Alignment distance" unit="m" min={1.01} step={1} />
              <Num f={f} path="guidance.keep_out_radius_m" label="Keep-out radius" unit="m" min={0} step={10} />
              {f.c.objective === "dock" && <Num f={f} path="guidance.contact_speed_mps" label="Contact speed" unit="m/s" min={0.001} max={1} step={0.01} />}
            </>
          )}
          <Gains {...f} />
        </>
      )}
      {f.check.at("guidance") && <p className="text-sm text-[#ff9a9f]">{f.check.at("guidance")}</p>}
    </Stack>
  );
}

export function Gains(f: FormProps) {
  const a = f.c.guidance.algorithm;
  return (
    <>
      <Sub>{ALGORITHM[a]} settings</Sub>
      {a === "proportional" && (
        <>
          <Num f={f} path="guidance.proportional.position_gain" label="Position gain" unit="1/s" min={0.0001} max={1} />
          <Num f={f} path="guidance.proportional.velocity_gain" label="Velocity gain" unit="1/s" min={0.0001} max={2} />
        </>
      )}
      {a === "pid" && (
        <>
          <Num f={f} path="guidance.pid.natural_frequency" label="Natural frequency" unit="rad/s" min={0.0001} max={1} />
          <Num f={f} path="guidance.pid.damping" label="Damping ratio" min={0.01} max={5} step={0.1} />
          <Num f={f} path="guidance.pid.integral_time_s" label="Integral time" unit="s" min={1.01} step={10} />
        </>
      )}
      {a === "lqr" && (
        <>
          <Num f={f} path="guidance.lqr.position_scale_m" label="Position scale" unit="m" min={0.0001} step={0.1} hint="Error that costs as much as one acceleration scale" />
          <Num f={f} path="guidance.lqr.velocity_scale_mps" label="Velocity scale" unit="m/s" min={0.0001} step={0.01} />
          <Num f={f} path="guidance.lqr.acceleration_scale" label="Acceleration scale" unit="m/s²" min={0.00001} step={0.001} />
        </>
      )}
      {a === "cw_targeting" && (
        <>
          <Num f={f} path="guidance.cw_targeting.midcourse_interval_s" label="Correction interval" unit="s" min={1} step={50} />
          <Num f={f} path="guidance.cw_targeting.pulse_interval_s" label="Pulse interval" unit="s" min={1} step={5} />
          <Num f={f} path="guidance.cw_targeting.deadband_mps" label="Deadband" unit="m/s" min={0} step={0.001} />
        </>
      )}
      {a === "mpc" && (
        <>
          <Num f={f} path="guidance.mpc.horizon_steps" label="Horizon" unit="steps" integer min={3} max={40} step={1} />
          <Num f={f} path="guidance.mpc.step_s" label="Prediction step" unit="s" min={0.1} max={60} step={1} />
          <Num f={f} path="guidance.mpc.position_weight" label="Position weight" min={0.0001} />
          <Num f={f} path="guidance.mpc.velocity_weight" label="Velocity weight" min={0} />
          <Num f={f} path="guidance.mpc.acceleration_weight" label="Effort weight" min={0.0001} />
        </>
      )}
    </>
  );
}

export function NavigationForm(f: FormProps) {
  const n = f.c.navigation;
  if (f.c.objective === "free_drift") return <p className="text-ink-3">Free drift records the true state only. No sensor or filter runs.</p>;
  return (
    <Stack>
      <Field label="Estimator">
        <Select
          label="Estimator"
          value={n.estimator}
          options={[
            { value: "kalman", label: "Kalman filter", hint: "Extended for range and bearing" },
            { value: "raw", label: "Raw measurements", hint: "No filtering, for comparison" },
          ]}
          onChange={(v) => f.patch((c) => void (c.navigation.estimator = v))}
        />
      </Field>
      <Field label="Sensor">
        <Select
          label="Sensor"
          value={n.sensor}
          options={[
            { value: "relative_state", label: "Position and velocity" },
            { value: "range_bearing", label: "Range and bearing" },
          ]}
          onChange={(v) => f.patch((c) => void (c.navigation.sensor = v))}
        />
      </Field>
      {n.sensor === "relative_state" ? (
        <>
          <Num f={f} path="navigation.sigma_position_m" label="Position noise, 1σ" unit="m" min={0.0001} max={1000} />
          <Num f={f} path="navigation.sigma_velocity_mps" label="Velocity noise, 1σ" unit="m/s" min={0.00001} max={100} />
        </>
      ) : (
        <>
          <Num f={f} path="navigation.sigma_range_m" label="Range noise, 1σ" unit="m" min={0.0001} max={1000} />
          <Num f={f} path="navigation.sigma_angle_deg" label="Angle noise, 1σ" unit="deg" min={0.0001} max={20} />
        </>
      )}
      {f.advanced && (
        <>
          <Num f={f} path="navigation.range_fraction" label="Noise with range" unit="%" scale={100} min={0} max={20} step={0.05} hint="Added noise as a share of the range" />
          <Num f={f} path="navigation.interval_s" label="Interval" unit="s" min={0.1} max={600} step={1} />
          <Num f={f} path="navigation.dropout_probability" label="Missed readings" unit="%" scale={100} min={0} max={99} step={1} />
          <Num f={f} path="navigation.outlier_probability" label="Outliers" unit="%" scale={100} min={0} max={99} step={1} />
          <Num f={f} path="navigation.process_noise" label="Process noise" unit="m/s²" min={1e-9} max={1} hint="Acceleration noise density, per root hertz" />
          <Num f={f} path="navigation.initial_sigma_position_m" label="Start error, position" unit="m" min={0.001} step={5} />
          <Num f={f} path="navigation.initial_sigma_velocity_mps" label="Start error, velocity" unit="m/s" min={0.0001} step={0.01} />
          <Num f={f} path="navigation.attitude_sigma_deg" label="Attitude noise, 1σ" unit="deg" min={0} max={20} step={0.05} />
        </>
      )}
      {f.check.at("navigation") && <p className="text-sm text-[#ff9a9f]">{f.check.at("navigation")}</p>}
    </Stack>
  );
}

export function LimitsForm(f: FormProps) {
  if (f.c.objective === "free_drift") return <p className="text-ink-3">Free drift checks only the position bound and the range of the linear model.</p>;
  return (
    <Stack>
      <p className="text-sm text-ink-3">Assumptions of this scenario, not limits of a real vehicle.</p>
      <Field label="On a violation">
        <Select
          label="On a violation"
          value={f.c.constraints.policy}
          options={[
            { value: "record", label: "Record it" },
            { value: "pause", label: "Pause the run" },
            { value: "abort", label: "Abort" },
          ]}
          onChange={(v) => f.patch((c) => void (c.constraints.policy = v))}
        />
      </Field>
      <Num f={f} path="constraints.corridor_half_angle_deg" label="Corridor half-angle" unit="deg" min={0.1} max={79} step={1} />
      <Num f={f} path="constraints.max_orientation_error_deg" label="Orientation limit" unit="deg" min={0.1} max={180} step={1} />
      {f.advanced && (
        <>
          <Num f={f} path="constraints.corridor_radius_m" label="Corridor radius at port" unit="m" min={0.001} step={0.1} />
          <Num f={f} path="constraints.speed_limit_base_mps" label="Speed limit at port" unit="m/s" min={0.001} step={0.01} />
          <Num f={f} path="constraints.speed_limit_slope" label="Extra speed per metre" unit="1/s" min={0} step={0.001} />
          <Num f={f} path="constraints.max_range_m" label="Position bound" unit="km" scale={1e-3} min={0.01} step={5} />
          <Num f={f} path="constraints.max_navigation_3sigma_m" label="Navigation 3σ limit" unit="m" min={0.001} step={1} />
        </>
      )}
      {f.c.objective === "dock" && (
        <>
          <Sub>At contact</Sub>
          <Num f={f} path="docking.lateral_tolerance_m" label="Lateral tolerance" unit="m" min={0.001} step={0.01} />
          <Num f={f} path="docking.max_closing_speed_mps" label="Fastest closing" unit="m/s" min={0.001} step={0.01} />
          <Num f={f} path="docking.orientation_tolerance_deg" label="Orientation tolerance" unit="deg" min={0.01} step={0.5} />
          {f.advanced && (
            <>
              <Num f={f} path="docking.min_closing_speed_mps" label="Slowest closing" unit="m/s" min={0} step={0.01} />
              <Num f={f} path="docking.max_lateral_speed_mps" label="Lateral speed" unit="m/s" min={0.001} step={0.01} />
              <Num f={f} path="docking.roll_tolerance_deg" label="Roll tolerance" unit="deg" min={0.01} step={0.5} />
              <Num f={f} path="docking.max_angular_rate_dps" label="Angular rate" unit="deg/s" min={0.001} step={0.05} />
              <Num f={f} path="docking.max_navigation_3sigma_m" label="Navigation 3σ" unit="m" min={0.001} step={0.05} />
              <Num f={f} path="docking.alignment_dwell_s" label="Alignment dwell" unit="s" min={0} step={5} />
            </>
          )}
        </>
      )}
      {f.check.at("docking") && <p className="text-sm text-[#ff9a9f]">{f.check.at("docking")}</p>}
    </Stack>
  );
}

export function SimulationForm(f: FormProps) {
  return (
    <Stack>
      <Num f={f} path="timing.duration_s" label="Longest duration" unit="min" scale={1 / 60} min={0.1} max={3333} step={10} />
      <Num f={f} path="seed" label="Random seed" integer min={0} max={2 ** 31 - 1} step={1} hint="The same scenario and seed always give the same run" />
      {f.advanced && (
        <>
          <Num f={f} path="timing.control_step_s" label="Control step" unit="s" min={0.1} max={60} step={0.5} />
          <Num f={f} path="timing.record_every" label="Record every" unit="steps" integer min={1} max={100} step={1} />
          <Field label="Start, UTC" inline={false}>
            <input
              type="datetime-local"
              aria-label="Start date and time, UTC"
              step={1}
              className="field num"
              value={new Date(f.c.epoch).toISOString().slice(0, 19)}
              onChange={(e) => e.target.value && f.patch((c) => void (c.epoch = `${e.target.value.length === 16 ? `${e.target.value}:00` : e.target.value}Z`))}
            />
          </Field>
        </>
      )}
      {f.check.at("timing") && <p className="text-sm text-[#ff9a9f]">{f.check.at("timing")}</p>}
    </Stack>
  );
}
