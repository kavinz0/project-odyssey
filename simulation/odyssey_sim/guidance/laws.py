"""Guidance laws. Each turns the estimated state and the shared reference into an acceleration command (LVLH).

proportional   velocity command proportional to position error, no model of orbital motion
pid            position error feedback with integral action, no model of orbital motion
lqr            optimal linear feedback plus Clohessy-Wiltshire feedforward
cw_targeting   short pulses computed from the CW transition matrix, coasting in between
mpc            finite-horizon optimisation with thrust, corridor and speed constraints

They track one reference so that differences in the results come from the law and not from the path.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from scipy.linalg import solve_continuous_are

from ..relative_motion import cw
from ..scenarios.schema import Scenario
from .qp import QpSolver
from .reference import Reference

INFO = {
    "proportional": {
        "label": "Proportional",
        "summary": "Commands a closing velocity proportional to position error, then a thrust proportional to velocity error.",
        "assumptions": "Treats space as force-free. Orbital effects appear as an uncorrected disturbance.",
        "limits": "Steady offset wherever the relative acceleration is not zero. Limit-cycle size follows sensor noise.",
    },
    "pid": {
        "label": "PID",
        "summary": "Second-order tracking with an integral term that learns constant disturbances.",
        "assumptions": "Disturbances change slowly compared with the integral time.",
        "limits": "Integral wind-up during saturation is limited by clamping. Overshoot after large steps.",
    },
    "lqr": {
        "label": "LQR",
        "summary": "Gain from the continuous algebraic Riccati equation on CW dynamics, with feedforward along the reference.",
        "assumptions": "Linear CW dynamics, no actuator limits inside the design.",
        "limits": "Constraints are not part of the design and can be violated after large disturbances.",
    },
    "cw_targeting": {
        "label": "CW targeting",
        "summary": "Recomputes the velocity needed to meet the reference a short time ahead and applies the difference as a pulse.",
        "assumptions": "Impulsive burns, near-circular orbit, small separation.",
        "limits": "Sensitive to velocity noise. Error grows between pulses.",
    },
    "mpc": {
        "label": "MPC",
        "summary": "Optimises thrust over a horizon with limits on thrust, corridor and closing speed, then applies the first move.",
        "assumptions": "Linear CW prediction and convex constraints. State limits are softened so a solution always exists.",
        "limits": "Most computation per step. Result depends on horizon and weights.",
    },
}


@dataclass
class Context:
    t: float
    dt: float
    x: np.ndarray  # estimated relative state
    ref: Reference
    a_max: float
    n: float
    near: bool  # corridor phase
    port: tuple | None  # (position, axis, position rate, axis rate, standoff)
    limit: object | None  # closing-speed bound as a function of gap


def saturate(a: np.ndarray, a_max: float) -> np.ndarray:
    m = math.sqrt(float(a @ a))
    return a * (a_max / m) if m > a_max else a


class Law:
    name = ""

    def __init__(self, sc: Scenario, n: float):
        self.sc, self.n = sc, n

    def command(self, c: Context) -> np.ndarray:
        raise NotImplementedError

    def state(self) -> dict:
        return {}

    def load(self, s: dict) -> None:
        pass


class Proportional(Law):
    name = "proportional"

    def command(self, c):
        g = self.sc.guidance.proportional
        r = np.array(c.ref.x)
        v_cmd = r[3:] + g.position_gain * (r[:3] - c.x[:3])
        return g.velocity_gain * (v_cmd - c.x[3:])


class Pid(Law):
    name = "pid"

    def __init__(self, sc, n):
        super().__init__(sc, n)
        self.integral = np.zeros(3)

    def command(self, c):
        g = self.sc.guidance.pid
        r = np.array(c.ref.x)
        e, ed = r[:3] - c.x[:3], r[3:] - c.x[3:]
        kp = g.natural_frequency**2
        kd = 2 * g.damping * g.natural_frequency
        ki = kp / g.integral_time_s
        a = kp * e + kd * ed + self.integral
        # Conditional integration: stop while saturated or while the error is a transient, not a disturbance.
        if float(a @ a) < c.a_max**2 and float(np.max(np.abs(e))) < 25.0:
            self.integral = np.clip(self.integral + ki * e * c.dt, -0.3 * c.a_max, 0.3 * c.a_max)
        return a

    def state(self):
        return {"integral": self.integral.tolist()}

    def load(self, s):
        self.integral = np.array(s["integral"], float)


def lqr_gain(n: float, position_scale: float, velocity_scale: float, acceleration_scale: float) -> np.ndarray:
    """Bryson weights: each term equals 1 at its scale."""
    a, b = cw.system_matrices(n)
    q = np.diag([1 / position_scale**2] * 3 + [1 / velocity_scale**2] * 3)
    r = np.eye(3) / acceleration_scale**2
    p = solve_continuous_are(a, b, q, r)
    return np.linalg.solve(r, b.T @ p)


class Lqr(Law):
    name = "lqr"

    def __init__(self, sc, n):
        super().__init__(sc, n)
        w = sc.guidance.lqr
        self.K = lqr_gain(n, w.position_scale_m, w.velocity_scale_mps, w.acceleration_scale)

    def command(self, c):
        return c.ref.feedforward() + self.K @ (np.array(c.ref.x) - c.x)


class CwTargeting(Law):
    name = "cw_targeting"

    def __init__(self, sc, n):
        super().__init__(sc, n)
        self.pending = np.zeros(3)
        self.next_time = -math.inf
        self.mode = ""

    def command(self, c):
        g = self.sc.guidance.cw_targeting
        ref = c.ref
        if ref.mode != self.mode:  # a new leg starts with a fresh solution
            self.mode, self.next_time = ref.mode, -math.inf
        if c.t >= self.next_time - 1e-9:
            if ref.mode == "arc":
                to_go = ref.data["t0"] + ref.data["T"] - c.t
                tau = to_go if to_go > g.pulse_interval_s else g.pulse_interval_s
                wait = min(g.midcourse_interval_s, max(g.pulse_interval_s, to_go))
            else:
                tau = wait = g.pulse_interval_s
            aim = ref.peek(c.t, tau, c.port, c.limit)
            phi = cw.stm(c.n, tau)
            v_req = np.linalg.solve(phi[:3, 3:], aim[:3] - phi[:3, :3] @ c.x[:3])
            dv = v_req - c.x[3:]
            self.pending = dv if float(dv @ dv) > g.deadband_mps**2 else np.zeros(3)
            self.next_time = c.t + wait
        a = saturate(self.pending / c.dt, c.a_max)
        self.pending = self.pending - a * c.dt
        return a

    def state(self):
        return {
            "pending": self.pending.tolist(),
            "next": None if self.next_time == -math.inf else self.next_time,
            "mode": self.mode,
        }

    def load(self, s):
        self.pending = np.array(s["pending"], float)
        self.next_time = -math.inf if s["next"] is None else s["next"]
        self.mode = s["mode"]


class Mpc(Law):
    """Condensed linear MPC. Decision vector: accelerations over the horizon, then one slack per stage.

    Slack measures the violation of corridor and speed limits in units of the limit and is charged quadratically,
    so the problem always has a solution, even when the spacecraft starts outside the corridor.
    """

    name = "mpc"
    SLACK_WEIGHT = 5e4

    def __init__(self, sc, n):
        super().__init__(sc, n)
        m = sc.guidance.mpc
        self.N, self.Ts = m.horizon_steps, m.step_s
        N = self.N
        phi, gam = cw.stm(n, self.Ts), cw.input_matrix(n, self.Ts)
        self.Sx = np.zeros((6 * N, 6))
        self.Su = np.zeros((6 * N, 3 * N))
        p = np.eye(6)
        blocks = [gam]
        for k in range(N):
            p = phi @ p
            self.Sx[6 * k : 6 * k + 6] = p
            for j in range(k + 1):
                self.Su[6 * k : 6 * k + 6, 3 * j : 3 * j + 3] = blocks[k - j]
            blocks.append(phi @ blocks[-1])
        self.Q = np.tile([m.position_weight] * 3 + [m.velocity_weight] * 3, N)
        H = np.zeros((4 * N, 4 * N))
        H[: 3 * N, : 3 * N] = self.Su.T @ (self.Q[:, None] * self.Su) + m.acceleration_weight * np.eye(3 * N)
        H[3 * N :, 3 * N :] = self.SLACK_WEIGHT * np.eye(N)
        self.H = 2 * H
        self.solver: QpSolver | None = None
        self.axis: np.ndarray | None = None
        self.held = np.zeros(3)
        self.next_time = -math.inf
        self.warm: list | None = None
        self.iterations = 0
        self.converged = True

    def _build(self, u: np.ndarray) -> None:
        """Constraint matrix for corridor axis u: thrust box, slack sign, four corridor faces, closing speed."""
        N = self.N
        e1 = np.cross(u, [0.0, 0.0, 1.0])
        if np.linalg.norm(e1) < 0.1:
            e1 = np.cross(u, [1.0, 0.0, 0.0])
        e1 /= np.linalg.norm(e1)
        e2 = np.cross(u, e1)
        self.axis, self.faces = u.copy(), np.array([e1, -e1, e2, -e2])
        tan = math.tan(math.radians(self.sc.constraints.corridor_half_angle_deg))
        slope = self.sc.constraints.speed_limit_slope
        rows = [
            np.hstack([np.eye(3 * N), np.zeros((3 * N, N))]),
            np.hstack([np.zeros((N, 3 * N)), np.eye(N)]),
        ]
        self.F = np.zeros((5 * N, 6 * N))
        for k in range(N):
            for f in range(4):  # face . p - tan * (u . p) <= bound
                self.F[5 * k + f, 6 * k : 6 * k + 3] = self.faces[f] - tan * u
            self.F[5 * k + 4, 6 * k : 6 * k + 3] = -slope * u  # -u . v - slope * (u . p) <= bound
            self.F[5 * k + 4, 6 * k + 3 : 6 * k + 6] = -u
        slack = -np.repeat(np.eye(N), 5, axis=0)
        rows.append(np.hstack([self.F @ self.Su, slack]))
        self.solver = QpSolver(self.H, np.vstack(rows))

    def command(self, c):
        if c.t < self.next_time - 1e-9:
            return self.held
        N, sc = self.N, self.sc
        u = np.array(c.port[1]) if c.port else np.array([0.0, -1.0, 0.0])
        if self.solver is None or float(u @ self.axis) < math.cos(math.radians(0.3)):
            self._build(u)
            if self.warm:
                self.solver.x, self.solver.y, self.solver.z = (np.array(v, float) for v in self.warm[:3])
                self.solver._factor(self.warm[3])
        self.warm = None

        # A copy of the reference is advanced along the horizon.
        look = Reference(c.n, c.ref.decel)
        look.load(c.ref.state())
        refs, uff = np.zeros(6 * N), np.zeros(3 * N)
        for k in range(N):
            uff[3 * k : 3 * k + 3] = look.feedforward()
            look.update(c.t + (k + 1) * self.Ts, self.Ts, c.port, c.limit)
            refs[6 * k : 6 * k + 6] = look.x
        free = self.Sx @ c.x
        q = np.zeros(4 * N)
        w = sc.guidance.mpc.acceleration_weight
        q[: 3 * N] = 2 * (self.Su.T @ (self.Q * (free - refs))) - 2 * w * uff

        box = c.a_max / math.sqrt(3)  # inscribed cube of the thrust sphere
        lo = np.concatenate([np.full(3 * N, -box), np.zeros(N), np.full(5 * N, -1e6)])
        hi = np.concatenate([np.full(3 * N, box), np.full(N, 1e6), np.full(5 * N, 1e6)])
        if c.near and c.port:
            p, _, _, _, standoff = c.port
            tan = math.tan(math.radians(sc.constraints.corridor_half_angle_deg))
            base = float(u @ np.array(p)) + standoff
            r0 = 0.6 * sc.constraints.corridor_radius_m / math.sqrt(2)  # keep a margin inside the cone
            b = np.empty(5)
            b[:4] = r0 + self.faces @ np.array(p) - tan * base
            b[4] = 0.95 * sc.constraints.speed_limit_base_mps - sc.constraints.speed_limit_slope * base
            hi[4 * N :] = np.tile(b, N) - self.F @ free
        res = self.solver.solve(q, lo, hi)
        self.iterations, self.converged = res.iterations, res.converged
        self.held = np.clip(res.x[:3], -box, box)
        self.next_time = c.t + self.Ts
        return self.held

    def state(self):
        s = self.solver
        return {
            "held": self.held.tolist(),
            "next": None if self.next_time == -math.inf else self.next_time,
            "axis": None if self.axis is None else self.axis.tolist(),
            "warm": self.warm if s is None else [s.x.tolist(), s.y.tolist(), s.z.tolist(), s.rho],
            "iterations": self.iterations,
            "converged": self.converged,
        }

    def load(self, s):
        self.held = np.array(s["held"], float)
        self.next_time = -math.inf if s["next"] is None else s["next"]
        self.iterations, self.converged = s["iterations"], s["converged"]
        if s["axis"] is not None:
            self._build(np.array(s["axis"], float))
            x, y, z, rho = s["warm"]
            self.solver.x, self.solver.y, self.solver.z = (np.array(v, float) for v in (x, y, z))
            self.solver._factor(rho)


LAWS: dict[str, type[Law]] = {c.name: c for c in (Proportional, Pid, Lqr, CwTargeting, Mpc)}


def create(name: str, sc: Scenario, n: float) -> Law:
    return LAWS[name](sc, n)
