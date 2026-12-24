"""Scenario definition. Every number that affects a run is here, so a scenario plus its seed is reproducible.

Field names carry their unit. Values are scenario assumptions for an educational model. They are not limits or
settings of any real spacecraft.
"""

from __future__ import annotations

import math
from datetime import UTC, datetime
from typing import Annotated, Literal

from pydantic import BaseModel, ConfigDict, Field, model_validator

from .. import MODEL_VERSION
from ..constants import MU_EARTH, R_EARTH

Vec3 = tuple[float, float, float]
Metres = Annotated[float, Field(ge=-1e6, le=1e6)]
MetresPerSecond = Annotated[float, Field(ge=-1000, le=1000)]
Degrees = Annotated[float, Field(ge=-360, le=360)]
DegreesPerSecond = Annotated[float, Field(ge=-20, le=20)]
Inertia = Annotated[float, Field(gt=0, le=1e9)]
Objective = Literal["free_drift", "station_keeping", "rendezvous", "dock"]
Algorithm = Literal["proportional", "pid", "lqr", "cw_targeting", "mpc"]
ApproachAxis = Literal["v_bar_behind", "v_bar_ahead", "r_bar_below", "r_bar_above"]
Policy = Literal["record", "pause", "abort"]

APPROACH_DIRECTIONS: dict[str, Vec3] = {
    "v_bar_behind": (0.0, -1.0, 0.0),
    "v_bar_ahead": (0.0, 1.0, 0.0),
    "r_bar_below": (-1.0, 0.0, 0.0),
    "r_bar_above": (1.0, 0.0, 0.0),
}


class Model(BaseModel):
    model_config = ConfigDict(extra="forbid", allow_inf_nan=False)


class OrbitConfig(Model):
    """Initial target orbit."""

    altitude_m: float = Field(
        420_000, ge=160_000, le=40_000_000, description="Semi-major axis minus the equatorial radius"
    )
    eccentricity: float = Field(0.0005, ge=0, lt=0.9)
    inclination_deg: float = Field(51.6, ge=0, le=180)
    raan_deg: float = Field(40.0, ge=0, lt=360)
    arg_periapsis_deg: float = Field(0.0, ge=0, lt=360)
    true_anomaly_deg: float = Field(0.0, ge=0, lt=360)

    @property
    def semi_major_axis(self) -> float:
        return R_EARTH + self.altitude_m

    @property
    def mean_motion(self) -> float:
        return math.sqrt(MU_EARTH / self.semi_major_axis**3)

    @property
    def period(self) -> float:
        return 2 * math.pi / self.mean_motion

    @model_validator(mode="after")
    def _above_ground(self):
        perigee = self.semi_major_axis * (1 - self.eccentricity) - R_EARTH
        if perigee < 150_000:
            raise ValueError(f"perigee altitude is {perigee / 1000:.0f} km; the model needs at least 150 km")
        return self


class RelativeConfig(Model):
    """Initial chaser state relative to the target, in LVLH (radial, along-track, cross-track)."""

    position_m: tuple[Metres, Metres, Metres] = (-300.0, -2500.0, 40.0)
    velocity_mps: tuple[MetresPerSecond, MetresPerSecond, MetresPerSecond] = (0.0, 0.0, 0.0)


class TargetConfig(Model):
    mass_kg: float = Field(42_000, gt=0, le=1e7)
    port_offset_m: float = Field(6.7, gt=0, le=100, description="Centre of mass to docking port plane")
    approach_axis: ApproachAxis = "v_bar_behind"
    attitude_offset_deg: tuple[Degrees, Degrees, Degrees] = (0.0, 0.0, 0.0)
    residual_rate_dps: tuple[DegreesPerSecond, DegreesPerSecond, DegreesPerSecond] = (0.0, 0.0, 0.0)
    ballistic_m2_per_kg: float = Field(0.006, ge=0, le=1)


class ChaserConfig(Model):
    mass_kg: float = Field(6_500, gt=0, le=1e7)
    inertia_kgm2: tuple[Inertia, Inertia, Inertia] = (9_000.0, 13_500.0, 13_500.0)
    port_offset_m: float = Field(3.55, gt=0, le=50)
    max_thrust_n: float = Field(420, gt=0, description="Limit on the magnitude of commanded force")
    isp_s: float = Field(300, gt=0)
    max_torque_nm: float = Field(140, gt=0)
    max_slew_rate_dps: float = Field(1.0, gt=0, le=20)
    initial_attitude_error_deg: tuple[Degrees, Degrees, Degrees] = (4.0, 18.0, -26.0)
    thrust_magnitude_error: float = Field(0.01, ge=0, le=0.5, description="1-sigma fraction")
    thrust_direction_error_deg: float = Field(0.4, ge=0, le=20, description="1-sigma")
    ballistic_m2_per_kg: float = Field(0.008, ge=0, le=1)


class DynamicsConfig(Model):
    integrator: Literal["rk4", "verlet", "dopri54"] = "rk4"
    max_step_s: float = Field(1.0, gt=0, le=60)
    relative_tolerance: float = Field(1e-10, ge=1e-13, le=1e-4)
    j2: bool = False
    drag: bool = False


class TimingConfig(Model):
    duration_s: float = Field(9_000, gt=0, le=200_000)
    control_step_s: float = Field(1.0, ge=0.1, le=60)
    record_every: int = Field(1, ge=1, le=100)


class NavigationConfig(Model):
    sensor: Literal["relative_state", "range_bearing"] = "relative_state"
    estimator: Literal["kalman", "raw"] = "kalman"
    sigma_position_m: float = Field(0.03, gt=0, le=1000)
    sigma_velocity_mps: float = Field(0.004, gt=0, le=100)
    sigma_range_m: float = Field(0.03, gt=0, le=1000)
    sigma_angle_deg: float = Field(0.05, gt=0, le=20)
    range_fraction: float = Field(0.001, ge=0, le=0.2, description="Noise added in proportion to range")
    interval_s: float = Field(1.0, gt=0, le=600)
    dropout_probability: float = Field(0.02, ge=0, lt=1)
    outlier_probability: float = Field(0.0, ge=0, lt=1)
    outlier_scale: float = Field(20.0, ge=1, le=1000)
    process_noise: float = Field(3e-5, gt=0, le=1, description="Acceleration noise density, m/s^2 per root Hz")
    gate_probability: float = Field(0.9999, gt=0.5, lt=1)
    initial_sigma_position_m: float = Field(30.0, gt=0)
    initial_sigma_velocity_mps: float = Field(0.1, gt=0)
    attitude_sigma_deg: float = Field(0.15, ge=0, le=20)

    @model_validator(mode="after")
    def _raw_needs_full_state(self):
        if self.estimator == "raw" and self.sensor == "range_bearing":
            raise ValueError("a range and bearing sensor does not measure velocity, so it needs the Kalman filter")
        return self


class ProportionalGains(Model):
    position_gain: float = Field(0.03, gt=0, le=1, description="1/s")
    velocity_gain: float = Field(0.12, gt=0, le=2, description="1/s")


class PidGains(Model):
    natural_frequency: float = Field(0.05, gt=0, le=1, description="rad/s")
    damping: float = Field(1.0, gt=0, le=5)
    integral_time_s: float = Field(120.0, gt=1)


class LqrWeights(Model):
    position_scale_m: float = Field(0.5, gt=0)
    velocity_scale_mps: float = Field(0.05, gt=0)
    acceleration_scale: float = Field(0.004, gt=0, description="m/s^2")


class CwTargetingConfig(Model):
    midcourse_interval_s: float = Field(300.0, gt=0)
    pulse_interval_s: float = Field(20.0, gt=0)
    deadband_mps: float = Field(0.002, ge=0)


class MpcConfig(Model):
    horizon_steps: int = Field(15, ge=3, le=40)
    step_s: float = Field(6.0, gt=0, le=60)
    position_weight: float = Field(1.0, gt=0)
    velocity_weight: float = Field(60.0, ge=0)
    acceleration_weight: float = Field(4_000.0, gt=0)


class GuidanceConfig(Model):
    algorithm: Algorithm = "lqr"
    rendezvous_mode: Literal["cw_transfer", "straight_line"] = "cw_transfer"
    transfer_time_min_s: float = Field(1_500.0, gt=60)
    transfer_time_max_s: float = Field(4_200.0, gt=60)
    hold_distance_m: float = Field(200.0, gt=5, description="Port-to-port distance of the first hold point")
    alignment_distance_m: float = Field(20.0, gt=1, description="Port-to-port distance of the alignment hold")
    keep_out_radius_m: float = Field(100.0, ge=0)
    max_approach_speed_mps: float = Field(0.6, gt=0, le=10)
    reference_deceleration: float = Field(0.0025, gt=0, le=1)
    contact_speed_mps: float = Field(0.06, gt=0, le=1)
    proportional: ProportionalGains = ProportionalGains()
    pid: PidGains = PidGains()
    lqr: LqrWeights = LqrWeights()
    cw_targeting: CwTargetingConfig = CwTargetingConfig()
    mpc: MpcConfig = MpcConfig()

    @model_validator(mode="after")
    def _ordered(self):
        if self.transfer_time_max_s <= self.transfer_time_min_s:
            raise ValueError("the longest transfer time must exceed the shortest")
        if self.alignment_distance_m >= self.hold_distance_m:
            raise ValueError("the alignment hold must be closer than the first hold point")
        if self.contact_speed_mps > self.max_approach_speed_mps:
            raise ValueError("contact speed cannot exceed the approach speed limit")
        return self


class ConstraintConfig(Model):
    corridor_half_angle_deg: float = Field(8.0, gt=0, lt=80)
    corridor_radius_m: float = Field(0.5, gt=0, description="Corridor radius at the port plane")
    speed_limit_base_mps: float = Field(0.10, gt=0)
    speed_limit_slope: float = Field(0.01, ge=0, description="Extra closing speed allowed per metre of gap")
    max_orientation_error_deg: float = Field(10.0, gt=0, le=180)
    max_range_m: float = Field(60_000, gt=0)
    max_navigation_3sigma_m: float = Field(25.0, gt=0)
    policy: Policy = "record"


class DockingConfig(Model):
    lateral_tolerance_m: float = Field(0.12, gt=0)
    min_closing_speed_mps: float = Field(0.02, ge=0)
    max_closing_speed_mps: float = Field(0.12, gt=0)
    max_lateral_speed_mps: float = Field(0.04, gt=0)
    orientation_tolerance_deg: float = Field(3.0, gt=0)
    roll_tolerance_deg: float = Field(3.0, gt=0)
    max_angular_rate_dps: float = Field(0.2, gt=0)
    max_navigation_3sigma_m: float = Field(0.4, gt=0)
    alignment_dwell_s: float = Field(30.0, ge=0)

    @model_validator(mode="after")
    def _speeds(self):
        if self.min_closing_speed_mps >= self.max_closing_speed_mps:
            raise ValueError("the closing speed window is empty")
        return self


class Scenario(Model):
    name: str = Field("Untitled scenario", min_length=1, max_length=120)
    description: str = Field("", max_length=2000)
    objective: Objective = "dock"
    epoch: datetime = datetime(2026, 3, 20, 14, 0, tzinfo=UTC)
    seed: int = Field(1, ge=0, le=2**31 - 1)
    model_version: str = MODEL_VERSION
    orbit: OrbitConfig = OrbitConfig()
    relative: RelativeConfig = RelativeConfig()
    target: TargetConfig = TargetConfig()
    chaser: ChaserConfig = ChaserConfig()
    dynamics: DynamicsConfig = DynamicsConfig()
    timing: TimingConfig = TimingConfig()
    navigation: NavigationConfig = NavigationConfig()
    guidance: GuidanceConfig = GuidanceConfig()
    constraints: ConstraintConfig = ConstraintConfig()
    docking: DockingConfig = DockingConfig()

    @model_validator(mode="after")
    def _consistent(self):
        if self.timing.duration_s < self.timing.control_step_s:
            raise ValueError("the duration must cover at least one control step")
        rng = math.dist(self.relative.position_m, (0, 0, 0))
        contact = self.target.port_offset_m + self.chaser.port_offset_m
        if rng < contact:
            raise ValueError(f"the spacecraft overlap: separation {rng:.1f} m, combined length {contact:.1f} m")
        if self.objective in ("dock", "rendezvous") and self.timing.control_step_s > 5:
            raise ValueError("closed-loop approach needs a control step of 5 s or less")
        if self.objective != "free_drift" and self.navigation.interval_s < self.timing.control_step_s - 1e-9:
            raise ValueError("measurements cannot be more frequent than the control step")
        rows = self.timing.duration_s / self.timing.control_step_s
        if rows > 60_000:
            raise ValueError(f"{rows:.0f} control steps requested; the limit is 60000")
        return self

    def advisories(self) -> list[str]:
        """Consistent but questionable settings. Shown to the user, never blocking."""
        from ..relative_motion.cw import validity

        out = []
        rng = math.dist(self.relative.position_m, (0, 0, 0))
        v = validity(rng, self.orbit.semi_major_axis, self.orbit.eccentricity)
        out += [f"Clohessy-Wiltshire model outside its range: {p}." for p in v["problems"]]
        c, g = self.constraints, self.guidance
        if self.objective == "dock":
            if self.docking.lateral_tolerance_m < 2 * self.navigation.sigma_position_m:
                out.append("The lateral tolerance is less than twice the position noise, so docking may often fail.")
            if not self.docking.min_closing_speed_mps < g.contact_speed_mps < self.docking.max_closing_speed_mps:
                out.append("The commanded contact speed is outside the accepted closing-speed window.")
            if g.contact_speed_mps > c.speed_limit_base_mps:
                out.append("The commanded contact speed is above the speed limit at the port.")
        if self.objective in ("dock", "rendezvous") and g.rendezvous_mode == "cw_transfer":
            if self.timing.duration_s < g.transfer_time_min_s:
                out.append("The duration is shorter than the shortest allowed transfer.")
        if self.dynamics.integrator == "verlet" and self.dynamics.drag:
            out.append("Velocity Verlet is not symplectic when drag is on.")
        if rng > c.max_range_m:
            out.append("The initial range already exceeds the position bound.")
        return out
