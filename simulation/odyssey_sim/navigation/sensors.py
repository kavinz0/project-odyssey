"""Simulated relative-navigation sensors. No hardware is modelled: noise is added to the simulated truth.

relative_state  position and velocity in LVLH (like differential GNSS)
range_bearing   range, in-plane azimuth and elevation (like a lidar or camera)

Azimuth is atan2(x, y), measured in the orbital plane from the along-track axis. Elevation is asin(z / range).
Both are regular everywhere except on the cross-track axis.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from ..scenarios.schema import NavigationConfig


@dataclass(frozen=True)
class Measurement:
    z: np.ndarray
    R: np.ndarray
    kind: str


def spherical(rho) -> np.ndarray:
    x, y, z = rho
    r = math.sqrt(x * x + y * y + z * z)
    return np.array([r, math.atan2(x, y), math.asin(max(-1.0, min(1.0, z / r)))])


def cartesian(m) -> np.ndarray:
    r, az, el = m
    return np.array([r * math.cos(el) * math.sin(az), r * math.cos(el) * math.cos(az), r * math.sin(el)])


def spherical_jacobian(rho) -> np.ndarray:
    x, y, z = rho
    r2 = x * x + y * y + z * z
    r = math.sqrt(r2)
    p2 = x * x + y * y
    p = math.sqrt(p2)
    if p < 1e-6 * r:
        raise ValueError("bearing is singular on the cross-track axis")
    return np.array(
        [
            [x / r, y / r, z / r],
            [y / p2, -x / p2, 0.0],
            [-x * z / (r2 * p), -y * z / (r2 * p), p / r2],
        ]
    )


def noise_sigmas(cfg: NavigationConfig, rng_m: float, scale: float) -> np.ndarray:
    """1-sigma noise at this range: a floor combined with a part proportional to range."""
    prop = cfg.range_fraction * rng_m
    if cfg.sensor == "relative_state":
        sp = math.hypot(cfg.sigma_position_m, prop) * scale
        sv = math.hypot(cfg.sigma_velocity_mps, prop * 0.01) * scale
        return np.array([sp, sp, sp, sv, sv, sv])
    sa = math.radians(cfg.sigma_angle_deg) * scale
    return np.array([math.hypot(cfg.sigma_range_m, prop) * scale, sa, sa])


def measure(
    cfg: NavigationConfig, rho, rate, gen: np.random.Generator, scale: float = 1.0
) -> Measurement | None:
    """One sensor sample, or None for a dropout.

    The same number of random values is drawn whatever happens, so two runs with one seed see the same noise
    even when their guidance differs.
    """
    u = gen.random(2)
    w = gen.standard_normal(6)
    if u[0] < cfg.dropout_probability:
        return None
    sig = noise_sigmas(cfg, math.sqrt(sum(float(c) ** 2 for c in rho)), scale)
    k = cfg.outlier_scale if u[1] < cfg.outlier_probability else 1.0
    if cfg.sensor == "relative_state":
        z = np.concatenate([rho, rate]) + k * sig * w
    else:
        z = spherical(rho) + k * sig * w[:3]
    return Measurement(z, np.diag(sig**2), cfg.sensor)
