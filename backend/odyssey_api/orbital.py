"""Stand-alone orbit analysis for the Orbital Mechanics workspace."""

from __future__ import annotations

import math
import time
from typing import Literal

import numpy as np
from odyssey_sim.constants import R_EARTH
from odyssey_sim.frames import transforms as fr
from odyssey_sim.orbital import elements, kepler
from odyssey_sim.orbital.forces import ForceModel
from odyssey_sim.propagation import integrators
from odyssey_sim.scenarios.schema import Model, OrbitConfig
from pydantic import Field, model_validator

MAX_POINTS = 1500
EPOCH_JD = 2461120.0833333335  # 2026-03-20 14:00 UTC, the epoch of the example scenarios


class PropagateRequest(Model):
    orbit: OrbitConfig = OrbitConfig()
    integrator: Literal["rk4", "verlet", "dopri54"] = "rk4"
    step_s: float = Field(10.0, ge=0.1, le=600)
    relative_tolerance: float = Field(1e-10, ge=1e-13, le=1e-4)
    orbits: float = Field(3.0, gt=0, le=60)
    j2: bool = False
    drag: bool = False
    ballistic_m2_per_kg: float = Field(0.01, ge=0, le=1)
    epoch_jd: float = Field(EPOCH_JD, ge=2415020, le=2488070)

    @model_validator(mode="after")
    def _bounded(self):
        if self.orbits * self.orbit.period / self.step_s > 60_000:
            raise ValueError("more than 60000 steps requested; use a longer step or fewer orbits")
        return self


def clean(a) -> list:
    return [None if not math.isfinite(v) else float(v) for v in a]


def elements_dict(r, v) -> dict:
    return elements.from_state(r, v).as_dict()


def propagate(q: PropagateRequest) -> dict:
    o = q.orbit
    rad = math.radians
    r, v = elements.to_state(
        o.semi_major_axis,
        o.eccentricity,
        rad(o.inclination_deg),
        rad(o.raan_deg),
        rad(o.arg_periapsis_deg),
        rad(o.true_anomaly_deg),
    )
    force = ForceModel(q.j2, q.drag, q.ballistic_m2_per_kg)
    total = q.orbits * o.period
    n = max(1, round(total / q.step_s))
    h = total / n
    keep = max(1, math.ceil(n / MAX_POINTS))
    y = tuple(float(c) for c in (*r, *v))
    e0, h0 = force.specific_energy(*y), float(np.linalg.norm(np.cross(r, v)))
    out: list[list[float]] = []
    t0 = time.perf_counter()
    sun = fr.sun_direction_eci(q.epoch_jd)
    note = None
    for k in range(n + 1):
        if k % keep == 0 or k == n:
            p, w = np.array(y[:3]), np.array(y[3:])
            el = elements.from_state(p, w)
            ref = kepler.propagate(r, v, k * h)[0] if not (q.j2 or q.drag) else None
            out.append(
                [
                    k * h,
                    *y,
                    float(np.linalg.norm(p)) - R_EARTH,
                    float(np.linalg.norm(w)),
                    force.specific_energy(*y) / e0 - 1,
                    float(np.linalg.norm(np.cross(p, w))) / h0 - 1,
                    math.nan if ref is None else float(np.linalg.norm(p - ref)),
                    el.a,
                    el.e,
                    math.degrees(el.i),
                    math.nan if el.raan is None else math.degrees(el.raan),
                    math.nan if el.argp is None else math.degrees(el.argp),
                    float(fr.in_sunlight(p, sun)),
                ]
            )
        if k < n:
            y = integrators.advance(q.integrator, force.acceleration, y, (0.0, 0.0, 0.0), h, h, q.relative_tolerance)
            if y[0] ** 2 + y[1] ** 2 + y[2] ** 2 < (R_EARTH + 100_000) ** 2:
                note = f"Stopped after {(k + 1) * h / 3600:.2f} h: altitude fell below 100 km."
                break
    names = (
        "t",
        "x",
        "y",
        "z",
        "vx",
        "vy",
        "vz",
        "altitude",
        "speed",
        "energy_error",
        "momentum_error",
        "kepler_error",
    )
    names += ("a", "e", "i", "raan", "argp", "sunlit")
    cols = {k: clean(c) for k, c in zip(names, np.array(out).T, strict=True)}
    return {
        "series": cols,
        "initial": elements_dict(r, v),
        "final": elements_dict(y[:3], y[3:]),
        "step_s": h,
        "steps": n,
        "compute_s": time.perf_counter() - t0,
        "note": note,
        "meta": {
            "jd0": q.epoch_jd,
            "sun_eci": sun.tolist(),
            "earth_angle0": fr.earth_rotation_angle(q.epoch_jd),
            "mean_motion": o.mean_motion,
            "period": o.period,
        },
        "order": {"rk4": 4, "verlet": 2, "dopri54": 5}[q.integrator],
    }


class ConvertRequest(Model):
    """Exactly one of state or elements."""

    position_m: tuple[float, float, float] | None = None
    velocity_mps: tuple[float, float, float] | None = None
    orbit: OrbitConfig | None = None
    epoch_jd: float = Field(EPOCH_JD, ge=2415020, le=2488070)


def convert(q: ConvertRequest) -> dict:
    if q.orbit is not None:
        o, rad = q.orbit, math.radians
        r, v = elements.to_state(
            o.semi_major_axis,
            o.eccentricity,
            rad(o.inclination_deg),
            rad(o.raan_deg),
            rad(o.arg_periapsis_deg),
            rad(o.true_anomaly_deg),
        )
    elif q.position_m and q.velocity_mps:
        r, v = np.array(q.position_m, float), np.array(q.velocity_mps, float)
    else:
        raise ValueError("give either an orbit or a position and velocity")
    theta = fr.earth_rotation_angle(q.epoch_jd)
    re, ve = fr.eci_to_ecef(r, v, theta)
    lat, lon, alt = fr.geodetic_from_ecef(re)
    return {
        "eci": {"position_m": r.tolist(), "velocity_mps": v.tolist()},
        "ecef": {"position_m": re.tolist(), "velocity_mps": ve.tolist()},
        "geodetic": {"latitude_deg": math.degrees(lat), "longitude_deg": math.degrees(lon), "height_m": alt},
        "lvlh_axes": fr.lvlh_from_eci(r, v).tolist(),
        "earth_rotation_deg": math.degrees(theta),
        "elements": elements_dict(r, v),
    }
