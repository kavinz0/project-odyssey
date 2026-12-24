"""Numerical integrators for y = (x, y, z, vx, vy, vz) with y' = (v, a(y) + u), u constant over the step."""

from __future__ import annotations

import math
from collections.abc import Callable

State = tuple[float, float, float, float, float, float]
Accel = Callable[[float, float, float, float, float, float], tuple[float, float, float]]
Vec3 = tuple[float, float, float]

METHODS = {
    "rk4": "Runge-Kutta 4, fixed step",
    "verlet": "Velocity Verlet, fixed step, symplectic for conservative forces",
    "dopri54": "Dormand-Prince 5(4), adaptive step",
}


def rk4_step(acc: Accel, y: State, u: Vec3, h: float) -> State:
    x, yy, z, vx, vy, vz = y
    ux, uy, uz = u
    h2 = 0.5 * h
    a1x, a1y, a1z = acc(x, yy, z, vx, vy, vz)
    a1x += ux
    a1y += uy
    a1z += uz
    v2x, v2y, v2z = vx + h2 * a1x, vy + h2 * a1y, vz + h2 * a1z
    a2x, a2y, a2z = acc(x + h2 * vx, yy + h2 * vy, z + h2 * vz, v2x, v2y, v2z)
    a2x += ux
    a2y += uy
    a2z += uz
    v3x, v3y, v3z = vx + h2 * a2x, vy + h2 * a2y, vz + h2 * a2z
    a3x, a3y, a3z = acc(x + h2 * v2x, yy + h2 * v2y, z + h2 * v2z, v3x, v3y, v3z)
    a3x += ux
    a3y += uy
    a3z += uz
    v4x, v4y, v4z = vx + h * a3x, vy + h * a3y, vz + h * a3z
    a4x, a4y, a4z = acc(x + h * v3x, yy + h * v3y, z + h * v3z, v4x, v4y, v4z)
    a4x += ux
    a4y += uy
    a4z += uz
    h6 = h / 6.0
    return (
        x + h6 * (vx + 2 * (v2x + v3x) + v4x),
        yy + h6 * (vy + 2 * (v2y + v3y) + v4y),
        z + h6 * (vz + 2 * (v2z + v3z) + v4z),
        vx + h6 * (a1x + 2 * (a2x + a3x) + a4x),
        vy + h6 * (a1y + 2 * (a2y + a3y) + a4y),
        vz + h6 * (a1z + 2 * (a2z + a3z) + a4z),
    )


def verlet_step(acc: Accel, y: State, u: Vec3, h: float) -> State:
    """Second order. With drag the end-of-step force uses a predicted velocity, so it is no longer symplectic."""
    x, yy, z, vx, vy, vz = y
    ax, ay, az = acc(x, yy, z, vx, vy, vz)
    ax += u[0]
    ay += u[1]
    az += u[2]
    k = 0.5 * h * h
    x1, y1, z1 = x + h * vx + k * ax, yy + h * vy + k * ay, z + h * vz + k * az
    bx, by, bz = acc(x1, y1, z1, vx + h * ax, vy + h * ay, vz + h * az)
    k = 0.5 * h
    return (
        x1,
        y1,
        z1,
        vx + k * (ax + bx + u[0]),
        vy + k * (ay + by + u[1]),
        vz + k * (az + bz + u[2]),
    )


# Dormand & Prince (1980) coefficients.
_A = (
    (),
    (1 / 5,),
    (3 / 40, 9 / 40),
    (44 / 45, -56 / 15, 32 / 9),
    (19372 / 6561, -25360 / 2187, 64448 / 6561, -212 / 729),
    (9017 / 3168, -355 / 33, 46732 / 5247, 49 / 176, -5103 / 18656),
    (35 / 384, 0.0, 500 / 1113, 125 / 192, -2187 / 6784, 11 / 84),
)
_E = (71 / 57600, 0.0, -71 / 16695, 71 / 1920, -17253 / 339200, 22 / 525, -1 / 40)


def dopri54(
    acc: Accel, y: State, u: Vec3, dt: float, rtol: float = 1e-10, atol: float = 1e-6, h0: float | None = None
) -> tuple[State, float, int]:
    """Integrate over dt with error control. Returns (state, last accepted step, accepted steps).

    atol applies to metres; the velocity components use atol / 1000 so both parts matter in low Earth orbit.
    """

    def f(s):
        ax, ay, az = acc(*s)
        return (s[3], s[4], s[5], ax + u[0], ay + u[1], az + u[2])

    t, h = 0.0, min(h0 or dt, dt)
    accepted = 0
    k1 = f(y)
    last = h
    for _ in range(100_000):
        if t >= dt * (1 - 1e-14):
            return y, last, accepted
        h = min(h, dt - t)
        ks = [k1]
        s = y
        for row in _A[1:]:
            s = tuple(y[i] + h * math.fsum(c * k[i] for c, k in zip(row, ks, strict=True)) for i in range(6))
            ks.append(f(s))
        err = 0.0
        for i in range(6):
            e = h * math.fsum(c * k[i] for c, k in zip(_E, ks, strict=True))
            tol = (atol if i < 3 else atol * 1e-3) + rtol * max(abs(y[i]), abs(s[i]))
            err += (e / tol) ** 2
        err = math.sqrt(err / 6)
        if not math.isfinite(err):
            raise FloatingPointError("integration produced a non-finite state")
        if err <= 1.0:
            t += h
            y, k1 = s, ks[-1]  # first-same-as-last
            last = h
            accepted += 1
        h *= min(5.0, max(0.2, 0.9 * (err + 1e-16) ** -0.2))
        if h < 1e-9:
            raise FloatingPointError("adaptive step collapsed below 1e-9 s")
    raise RuntimeError("adaptive integrator exceeded its step limit")


def advance(
    method: str, acc: Accel, y: State, u: Vec3, dt: float, max_step: float, rtol: float = 1e-10
) -> State:
    """Advance by dt. Fixed-step methods use the fewest equal substeps not longer than max_step."""
    if method == "dopri54":
        return dopri54(acc, y, u, dt, rtol=rtol, h0=max_step)[0]
    step = {"rk4": rk4_step, "verlet": verlet_step}[method]
    n = max(1, math.ceil(dt / max_step - 1e-9))
    h = dt / n
    for _ in range(n):
        y = step(acc, y, u, h)
    return y
