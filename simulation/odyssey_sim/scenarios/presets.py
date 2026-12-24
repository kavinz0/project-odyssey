"""Preset scenarios. Each is a complete Scenario; ids are stable so saved runs can refer to them."""

from __future__ import annotations

import math

from ..constants import MU_EARTH, R_EARTH
from .schema import Scenario

_N = math.sqrt(MU_EARTH / (R_EARTH + 420_000) ** 3)
_PERIOD = 2 * math.pi / _N


def _build() -> dict[str, Scenario]:
    ellipse_x = 300.0
    return {
        "full-mission": Scenario(
            name="Full rendezvous and docking",
            description="The complete workflow. The chaser starts 2.5 km behind and 300 m below the target, transfers to a "
            "hold point on the V-bar, flies the approach corridor and docks at the aft port.",
        ),
        "relative-ellipse": Scenario(
            name="Circular-orbit relative motion",
            description="No guidance. With the drift-cancelling velocity the chaser flies the closed 2:1 ellipse predicted by the "
            "Clohessy-Wiltshire equations, plus an out-of-plane oscillation. The prediction is recorded next to the numerical result.",
            objective="free_drift",
            orbit={"eccentricity": 0.0},
            relative={
                "position_m": (ellipse_x, -800.0, 150.0),
                "velocity_mps": (0.0, round(-2 * _N * ellipse_x, 6), 0.0),
            },
            timing={"duration_s": round(2 * _PERIOD, 0), "control_step_s": 5.0},
            dynamics={"max_step_s": 5.0},
        ),
        "separation": Scenario(
            name="Two-spacecraft separation",
            description="No guidance. The chaser flies a slightly lower orbit with J2 and drag switched on, so it gains on the target. "
            "Shows how far the linear prediction departs from the numerical result over three orbits.",
            objective="free_drift",
            relative={
                "position_m": (-1_200.0, -9_000.0, 200.0),
                "velocity_mps": (0.0, round(1.5 * _N * 1200, 6), 0.0),
            },
            dynamics={"j2": True, "drag": True, "max_step_s": 5.0},
            timing={"duration_s": round(3 * _PERIOD, 0), "control_step_s": 10.0},
        ),
        "navigation-noise": Scenario(
            name="Navigation noise experiment",
            description="Station keeping 400 m behind the target with a range and bearing sensor, dropouts and occasional outliers. "
            "Velocity is never measured: the extended Kalman filter infers it from the motion.",
            objective="station_keeping",
            relative={"position_m": (0.0, -400.0, 0.0)},
            navigation={
                "sensor": "range_bearing",
                "sigma_range_m": 0.5,
                "sigma_angle_deg": 0.15,
                "range_fraction": 0.001,
                "interval_s": 2.0,
                "dropout_probability": 0.08,
                "outlier_probability": 0.02,
                "process_noise": 2e-5,
            },
            guidance={
                "algorithm": "lqr",
                "lqr": {"position_scale_m": 2.0, "velocity_scale_mps": 0.05, "acceleration_scale": 0.002},
            },
            timing={"duration_s": 2_400},
        ),
        "guidance-comparison": Scenario(
            name="Guidance comparison case",
            description="A short straight approach used to compare guidance laws. The chaser starts 40 m outside the hold point with a "
            "lateral offset and a residual drift, so every law must first remove the same error.",
            relative={"position_m": (12.0, -250.0, -8.0), "velocity_mps": (0.03, -0.02, 0.02)},
            guidance={"rendezvous_mode": "straight_line"},
            navigation={"initial_sigma_position_m": 3.0, "initial_sigma_velocity_mps": 0.03},
            timing={"duration_s": 2_400},
        ),
        "simple-rendezvous": Scenario(
            name="Simplified rendezvous",
            description="Transfer only. From 6 km behind and 800 m below to a hold point 500 m behind the target, using timed pulses "
            "from Clohessy-Wiltshire targeting. Ends at the hold point.",
            objective="rendezvous",
            relative={
                "position_m": (-800.0, -6_000.0, 120.0),
                "velocity_mps": (0.0, round(1.5 * _N * 800, 6), 0.0),
            },
            guidance={"algorithm": "cw_targeting", "hold_distance_m": 500.0, "keep_out_radius_m": 250.0},
            navigation={"process_noise": 1.5e-4},
        ),
        "constraint-demo": Scenario(
            name="Docking constraint demonstration",
            description="A run that is meant to fail. The target rotates slowly, attitude knowledge is poor and the guidance law has no model "
            "of orbital motion. The chaser reaches the port, but contact validation rejects it and the event log names the condition.",
            target={"residual_rate_dps": (0.0, 0.0, 0.02)},
            relative={"position_m": (0.0, -215.0, 0.0)},
            navigation={
                "attitude_sigma_deg": 0.8,
                "initial_sigma_position_m": 3.0,
                "initial_sigma_velocity_mps": 0.03,
            },
            guidance={"algorithm": "proportional", "rendezvous_mode": "straight_line"},
            constraints={"corridor_half_angle_deg": 1.5, "corridor_radius_m": 0.25, "policy": "record"},
            timing={"duration_s": 2_400},
        ),
        "r-bar": Scenario(
            name="R-bar approach from below",
            description="Approach along the local vertical to a nadir port. Points on this axis are not in equilibrium, so guidance must "
            "thrust the whole way. Compare the delta-v with an approach along the V-bar.",
            target={"approach_axis": "r_bar_below"},
            relative={"position_m": (-230.0, 0.0, 0.0)},
            navigation={"initial_sigma_position_m": 3.0, "initial_sigma_velocity_mps": 0.03},
            guidance={"rendezvous_mode": "straight_line"},
            timing={"duration_s": 3_000},
        ),
        "model-limits": Scenario(
            name="Linear model outside its range",
            description="No guidance. An eccentric orbit and a 90 km separation break the assumptions of the linear model. "
            "The validity monitor flags it, and the recorded prediction shows the size of the error.",
            objective="free_drift",
            orbit={"altitude_m": 900_000, "eccentricity": 0.05},
            relative={"position_m": (0.0, -90_000.0, 2_000.0)},
            constraints={"max_range_m": 1_000_000},
            timing={"duration_s": 6_200, "control_step_s": 5.0},
            dynamics={"max_step_s": 5.0},
        ),
    }


PRESETS: dict[str, Scenario] = _build()
