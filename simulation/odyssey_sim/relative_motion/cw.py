"""Clohessy-Wiltshire (Hill) relative motion.

    x'' = 3 n^2 x + 2 n y' + ax
    y'' = -2 n x' + ay
    z'' = -n^2 z + az

Axes are LVLH: x radial outward, y along-track, z orbit normal. Derived for a circular reference orbit, a
separation much smaller than the orbital radius, and point-mass gravity on both vehicles.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

# Limits this project uses to flag the model. Neglected terms scale with 3/2 rho/r and with eccentricity.
MAX_SEPARATION_RATIO = 0.01
MAX_ECCENTRICITY = 0.01


def system_matrices(n: float) -> tuple[np.ndarray, np.ndarray]:
    a = np.zeros((6, 6))
    a[0:3, 3:6] = np.eye(3)
    a[3, 0], a[3, 4] = 3 * n * n, 2 * n
    a[4, 3] = -2 * n
    a[5, 2] = -n * n
    b = np.vstack([np.zeros((3, 3)), np.eye(3)])
    return a, b


def stm(n: float, t: float) -> np.ndarray:
    """State transition matrix for x = (rho, rho_dot)."""
    nt = n * t
    s, c = math.sin(nt), math.cos(nt)
    return np.array(
        [
            [4 - 3 * c, 0, 0, s / n, 2 * (1 - c) / n, 0],
            [6 * (s - nt), 1, 0, -2 * (1 - c) / n, (4 * s - 3 * nt) / n, 0],
            [0, 0, c, 0, 0, s / n],
            [3 * n * s, 0, 0, c, 2 * s, 0],
            [-6 * n * (1 - c), 0, 0, -2 * s, 4 * c - 3, 0],
            [0, 0, -n * s, 0, 0, c],
        ]
    )


def input_matrix(n: float, t: float) -> np.ndarray:
    """Exact response to an acceleration held constant for t: the integral of STM times B."""
    nt = n * t
    s, c = math.sin(nt), math.cos(nt)
    n2 = n * n
    return np.array(
        [
            [(1 - c) / n2, 2 * (nt - s) / n2, 0],
            [-2 * (nt - s) / n2, 4 * (1 - c) / n2 - 1.5 * t * t, 0],
            [0, 0, (1 - c) / n2],
            [s / n, 2 * (1 - c) / n, 0],
            [-2 * (1 - c) / n, 4 * s / n - 3 * t, 0],
            [0, 0, s / n],
        ]
    )


def drift_acceleration(n: float, rho, rho_dot) -> np.ndarray:
    """Natural relative acceleration. Holding a point or a line means cancelling this."""
    return np.array([3 * n * n * rho[0] + 2 * n * rho_dot[1], -2 * n * rho_dot[0], -n * n * rho[2]], float)


def propagate(n: float, state, t: float) -> np.ndarray:
    return stm(n, t) @ np.asarray(state, float)


@dataclass(frozen=True)
class TwoImpulse:
    transfer_time: float
    dv1: np.ndarray
    dv2: np.ndarray
    v_depart: np.ndarray  # velocity just after the first impulse
    v_arrive: np.ndarray  # velocity just before the second impulse
    condition: float  # condition number of the position-to-velocity block

    @property
    def total(self) -> float:
        return float(np.linalg.norm(self.dv1) + np.linalg.norm(self.dv2))


def two_impulse(n: float, state, target_pos, target_vel, t: float, max_condition=1e6) -> TwoImpulse:
    """Impulses that move from state to (target_pos, target_vel) in time t.

    Raises ValueError near transfer times where the position-to-velocity block is singular (whole orbits, and
    half orbits for cross-track motion).
    """
    state = np.asarray(state, float)
    phi = stm(n, t)
    rv = phi[0:3, 3:6]
    cond = float(np.linalg.cond(rv * n))
    if t <= 0 or cond > max_condition:
        raise ValueError("transfer time is singular for Clohessy-Wiltshire targeting")
    v0 = np.linalg.solve(rv, np.asarray(target_pos, float) - phi[0:3, 0:3] @ state[0:3])
    vf = phi[3:6, 0:3] @ state[0:3] + phi[3:6, 3:6] @ v0
    return TwoImpulse(t, v0 - state[3:6], np.asarray(target_vel, float) - vf, v0, vf, cond)


def validity(separation: float, orbit_radius: float, eccentricity: float) -> dict:
    """Is the linear model inside the range this project accepts?"""
    ratio = separation / orbit_radius
    problems = []
    if ratio > MAX_SEPARATION_RATIO:
        problems.append(
            f"separation is {100 * ratio:.2f} % of the orbital radius (limit {100 * MAX_SEPARATION_RATIO:.0f} %)"
        )
    if eccentricity > MAX_ECCENTRICITY:
        problems.append(f"eccentricity {eccentricity:.4f} exceeds {MAX_ECCENTRICITY}")
    return {"valid": not problems, "separation_ratio": ratio, "problems": problems}
