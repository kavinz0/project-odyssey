/** Mirrors of the API payloads. The Python schema is the source of truth. */

export type Vec3 = [number, number, number];
export type Quat = [number, number, number, number];
export type Objective = "free_drift" | "station_keeping" | "rendezvous" | "dock";
export type Algorithm = "proportional" | "pid" | "lqr" | "cw_targeting" | "mpc";
export type ApproachAxis = "v_bar_behind" | "v_bar_ahead" | "r_bar_below" | "r_bar_above";

export interface OrbitConfig {
  altitude_m: number;
  eccentricity: number;
  inclination_deg: number;
  raan_deg: number;
  arg_periapsis_deg: number;
  true_anomaly_deg: number;
}

export interface Scenario {
  name: string;
  description: string;
  objective: Objective;
  epoch: string;
  seed: number;
  model_version: string;
  orbit: OrbitConfig;
  relative: { position_m: Vec3; velocity_mps: Vec3 };
  target: {
    mass_kg: number;
    port_offset_m: number;
    approach_axis: ApproachAxis;
    attitude_offset_deg: Vec3;
    residual_rate_dps: Vec3;
    ballistic_m2_per_kg: number;
  };
  chaser: {
    mass_kg: number;
    inertia_kgm2: Vec3;
    port_offset_m: number;
    max_thrust_n: number;
    isp_s: number;
    max_torque_nm: number;
    max_slew_rate_dps: number;
    initial_attitude_error_deg: Vec3;
    thrust_magnitude_error: number;
    thrust_direction_error_deg: number;
    ballistic_m2_per_kg: number;
  };
  dynamics: {
    integrator: "rk4" | "verlet" | "dopri54";
    max_step_s: number;
    relative_tolerance: number;
    j2: boolean;
    drag: boolean;
  };
  timing: { duration_s: number; control_step_s: number; record_every: number };
  navigation: {
    sensor: "relative_state" | "range_bearing";
    estimator: "kalman" | "raw";
    sigma_position_m: number;
    sigma_velocity_mps: number;
    sigma_range_m: number;
    sigma_angle_deg: number;
    range_fraction: number;
    interval_s: number;
    dropout_probability: number;
    outlier_probability: number;
    outlier_scale: number;
    process_noise: number;
    gate_probability: number;
    initial_sigma_position_m: number;
    initial_sigma_velocity_mps: number;
    attitude_sigma_deg: number;
  };
  guidance: {
    algorithm: Algorithm;
    rendezvous_mode: "cw_transfer" | "straight_line";
    transfer_time_min_s: number;
    transfer_time_max_s: number;
    hold_distance_m: number;
    alignment_distance_m: number;
    keep_out_radius_m: number;
    max_approach_speed_mps: number;
    reference_deceleration: number;
    contact_speed_mps: number;
    proportional: { position_gain: number; velocity_gain: number };
    pid: { natural_frequency: number; damping: number; integral_time_s: number };
    lqr: { position_scale_m: number; velocity_scale_mps: number; acceleration_scale: number };
    cw_targeting: { midcourse_interval_s: number; pulse_interval_s: number; deadband_mps: number };
    mpc: {
      horizon_steps: number;
      step_s: number;
      position_weight: number;
      velocity_weight: number;
      acceleration_weight: number;
    };
  };
  constraints: {
    corridor_half_angle_deg: number;
    corridor_radius_m: number;
    speed_limit_base_mps: number;
    speed_limit_slope: number;
    max_orientation_error_deg: number;
    max_range_m: number;
    max_navigation_3sigma_m: number;
    policy: "record" | "pause" | "abort";
  };
  docking: {
    lateral_tolerance_m: number;
    min_closing_speed_mps: number;
    max_closing_speed_mps: number;
    max_lateral_speed_mps: number;
    orientation_tolerance_deg: number;
    roll_tolerance_deg: number;
    max_angular_rate_dps: number;
    max_navigation_3sigma_m: number;
    alignment_dwell_s: number;
  };
}

export type Outcome =
  | "docked"
  | "rendezvous_achieved"
  | "propagation_complete"
  | "hold_complete"
  | "docking_failed"
  | "aborted"
  | "incomplete"
  | "stopped";

export interface PhaseSpan {
  phase: number;
  label: string;
  start: number;
  end: number;
}

export interface Metrics {
  duration_s: number;
  rows: number;
  final_separation_m: number | null;
  min_separation_m: number | null;
  max_separation_m: number | null;
  final_relative_speed_mps: number | null;
  final_gap_m: number | null;
  final_lateral_offset_m: number | null;
  final_closing_speed_mps: number | null;
  final_lateral_speed_mps: number | null;
  final_orientation_error_deg: number | null;
  final_roll_error_deg: number | null;
  max_tracking_error_m: number | null;
  rms_tracking_error_m: number | null;
  rms_velocity_tracking_error_mps: number | null;
  settling_time_s: number | null;
  rms_estimation_error_m: number | null;
  rms_velocity_estimation_error_mps: number | null;
  mean_nees: number | null;
  mean_nis: number | null;
  nees_inside_95: number | null;
  delta_v_mps: number | null;
  propellant_kg: number | null;
  constraint_violations: Record<string, number>;
  violation_count: number;
  guidance_mean_us: number | null;
  energy_drift: number | null;
  momentum_drift: number | null;
  phases: PhaseSpan[];
}

export interface RunSummary {
  id: string;
  name: string;
  scenario_name: string;
  source: string;
  objective: Objective;
  status: "running" | "halted" | "finished" | "created";
  outcome: Outcome | null;
  outcome_reasons: string[];
  algorithm: Algorithm;
  phase: number;
  t: number;
  duration_s: number;
  compute_s: number;
  model_version: string;
  seed: number;
  created: string;
  finished: string | null;
  metrics: Partial<Metrics> | null;
}

export interface Meta {
  model_version: string;
  constants_version: string;
  mean_motion: number;
  period: number;
  jd0: number;
  sun_eci: Vec3;
  earth_angle0: number;
  approach_axis: Vec3;
  hold_point: Vec3;
  alignment_point: Vec3;
  phase_labels: Record<string, string>;
}

export interface TransferPlan {
  departure: number[];
  start_time: number;
  transfer_time: number;
  arrival_position: Vec3;
  dv1: Vec3;
  dv2: Vec3;
  total_dv: number;
  min_range: number;
  satisfied: boolean;
  scan_time: number[];
  scan_dv: number[];
  scan_ok: boolean[];
}

export interface EngineStatus {
  t: number;
  done: boolean;
  halted: string | null;
  outcome: Outcome | null;
  outcome_reasons: string[];
  phase: number;
  algorithm: Algorithm;
  noise_scale: number;
  plan: TransferPlan | null;
}

export type Severity = "info" | "caution" | "warning" | "critical" | "success";

export interface MissionEvent {
  t: number;
  kind: string;
  severity: Severity;
  title: string;
  detail: string;
}

export interface OperatorCommand {
  t: number;
  kind: string;
  params: Record<string, unknown>;
}

export interface HistoryHeader {
  run?: RunSummary;
  meta: Meta;
  status: EngineStatus;
  events: MissionEvent[];
  commands?: OperatorCommand[];
  rows: number;
  width: number;
}

export interface GuidanceInfo {
  label: string;
  summary: string;
  assumptions: string;
  limits: string;
}

export interface ModelInfo {
  columns: string[];
  units: Record<string, string>;
  guidance: Record<Algorithm, GuidanceInfo>;
  constraints: { key: string; label: string; unit: string }[];
  phases: Record<string, string>;
  schema: Record<string, unknown>;
  defaults: Scenario;
  report_sections: Record<string, string>;
}

export interface Preset {
  id: string;
  config: Scenario;
  advisories: string[];
}

export interface Problem {
  path: string;
  message: string;
}

export interface SavedScenario {
  id: string;
  name: string;
  config: Scenario;
  created: string;
  updated: string;
}
