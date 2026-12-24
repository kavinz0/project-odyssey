"""Chaser rotation: rigid body, principal axes, torque-limited PD control. SI units, angles in rad."""

from __future__ import annotations

import math

from ..frames import quaternion as qt

BANDWIDTH = 0.09  # rad/s, closed-loop natural frequency
DAMPING = 1.0
KP = BANDWIDTH * BANDWIDTH
KD = 2 * DAMPING * BANDWIDTH


def control_torque(q_bi, omega_b, q_des_bi, omega_des_i, inertia, max_torque, max_rate):
    """Torque in body axes driving the body to q_des, saturated per axis. Also returns the pointing error vector."""
    err = qt.rotation_vector(qt.multiply(qt.conjugate(q_bi), q_des_bi))
    mag = math.sqrt(err[0] ** 2 + err[1] ** 2 + err[2] ** 2)
    limit = max_rate * KD / KP  # error that commands exactly max_rate
    k = KP * (limit / mag if mag > limit else 1.0)
    wd = qt.rotate(qt.conjugate(q_bi), omega_des_i)
    wx, wy, wz = omega_b
    ix, iy, iz = inertia
    gyro = (wy * iz * wz - wz * iy * wy, wz * ix * wx - wx * iz * wz, wx * iy * wy - wy * ix * wx)
    out = []
    for i in range(3):
        t = inertia[i] * (k * err[i] - KD * (omega_b[i] - wd[i])) + gyro[i]
        out.append(max(-max_torque, min(max_torque, t)))
    return tuple(out), err


def step(q_bi, omega_b, torque, inertia, dt: float):
    """Advance attitude and body rate with constant torque. RK4 on Euler's equations, midpoint-rate attitude."""
    ix, iy, iz = inertia
    tx, ty, tz = torque

    def wdot(w):
        x, y, z = w
        return (
            (tx - (iz - iy) * y * z) / ix,
            (ty - (ix - iz) * z * x) / iy,
            (tz - (iy - ix) * x * y) / iz,
        )

    n = max(1, math.ceil(dt / 1.0 - 1e-9))
    h = dt / n
    w = omega_b
    for _ in range(n):
        k1 = wdot(w)
        w2 = tuple(a + 0.5 * h * b for a, b in zip(w, k1, strict=True))
        k2 = wdot(w2)
        w3 = tuple(a + 0.5 * h * b for a, b in zip(w, k2, strict=True))
        k3 = wdot(w3)
        w4 = tuple(a + h * b for a, b in zip(w, k3, strict=True))
        k4 = wdot(w4)
        w1 = tuple(
            a + h / 6 * (p + 2 * q + 2 * r + s) for a, p, q, r, s in zip(w, k1, k2, k3, k4, strict=True)
        )
        mid = tuple((a + 4 * m + b) / 6 for a, m, b in zip(w, w3, w1, strict=True))
        q_bi = qt.integrate(q_bi, mid, h)
        w = w1
    return q_bi, w


def rotational_energy(omega_b, inertia) -> float:
    return 0.5 * sum(i * w * w for i, w in zip(inertia, omega_b, strict=True))
