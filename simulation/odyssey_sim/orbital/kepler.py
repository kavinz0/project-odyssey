"""Analytic two-body propagation with universal variables.

Used as the independent reference for the numerical integrators. Works for every conic.
"""

from __future__ import annotations

import math

import numpy as np

from ..constants import MU_EARTH


def stumpff(z: float) -> tuple[float, float]:
    """C(z) and S(z), with series near zero to avoid cancellation."""
    if abs(z) < 1e-3:
        c = 1 / 2 - z / 24 + z * z / 720 - z**3 / 40320
        s = 1 / 6 - z / 120 + z * z / 5040 - z**3 / 362880
        return c, s
    if z > 0:
        q = math.sqrt(z)
        return (1 - math.cos(q)) / z, (q - math.sin(q)) / q**3
    q = math.sqrt(-z)
    return (math.cosh(q) - 1) / -z, (math.sinh(q) - q) / q**3


def propagate(r0, v0, dt: float, mu: float = MU_EARTH):
    """State after dt seconds of unperturbed two-body motion."""
    r0 = np.asarray(r0, float)
    v0 = np.asarray(v0, float)
    if dt == 0:
        return r0.copy(), v0.copy()
    rn = float(np.linalg.norm(r0))
    vr = float(r0 @ v0) / rn
    alpha = 2 / rn - float(v0 @ v0) / mu
    sqmu = math.sqrt(mu)

    if alpha > 0:  # whole revolutions leave the state unchanged
        period = 2 * math.pi / (sqmu * alpha**1.5)
        dt = math.fmod(dt, period)
    chi = sqmu * abs(alpha) * dt if abs(alpha) > 1e-12 else sqmu * dt / rn

    # Laguerre iteration converges from poor starting values where Newton can diverge.
    n = 5
    for _ in range(60):
        z = alpha * chi * chi
        c, s = stumpff(z)
        f = rn * vr / sqmu * chi * chi * c + (1 - alpha * rn) * chi**3 * s + rn * chi - sqmu * dt
        df = rn * vr / sqmu * chi * (1 - z * s) + (1 - alpha * rn) * chi * chi * c + rn
        ddf = rn * vr / sqmu * (1 - z * c) + (1 - alpha * rn) * chi * (1 - z * s)
        disc = math.sqrt(abs((n - 1) ** 2 * df * df - n * (n - 1) * f * ddf))
        denom = df + disc if df >= 0 else df - disc
        step = n * f / denom
        chi -= step
        if abs(step) < 1e-9 * max(1.0, abs(chi)):
            break
    else:
        raise RuntimeError("universal Kepler iteration did not converge")

    z = alpha * chi * chi
    c, s = stumpff(z)
    f = 1 - chi * chi / rn * c
    g = dt - chi**3 / sqmu * s
    r = f * r0 + g * v0
    rm = float(np.linalg.norm(r))
    fdot = sqmu / (rm * rn) * chi * (z * s - 1)
    gdot = 1 - chi * chi / rm * c
    return r, fdot * r0 + gdot * v0
