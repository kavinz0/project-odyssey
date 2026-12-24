"""Reference trajectory shared by every guidance law, so comparisons use the same target path.

Modes
    none   no reference (free drift)
    hold   fixed point in LVLH
    arc    coasting CW arc from the planner, then hold at its end
    line   straight line between two points with a speed profile
    axis   along the target docking axis, following the port if the target rotates

The speed profile accelerates at a constant rate, is capped, and decelerates so that the goal is reached at the
requested end speed: v(s) = min(v_max, sqrt(v_end^2 + 2 a s)).
"""

from __future__ import annotations

import math

import numpy as np

from ..relative_motion import cw


class Reference:
    def __init__(self, n: float, decel: float):
        self.n = n
        self.decel = decel
        self.mode = "none"
        self.x = [0.0] * 6
        self.accel = [0.0] * 3
        self.data: dict = {}

    # -- mode changes ------------------------------------------------------------------------------

    def hold(self, p) -> None:
        self.mode = "hold"
        self.data = {"p": [float(c) for c in p]}
        self.x = [*self.data["p"], 0.0, 0.0, 0.0]
        self.accel = [0.0] * 3

    def arc(self, t0: float, departure, duration: float, goal) -> None:
        self.mode = "arc"
        self.data = {
            "t0": t0,
            "x0": [float(c) for c in departure],
            "T": float(duration),
            "goal": [float(c) for c in goal],
        }

    def line(self, p0, p1, v_max: float) -> None:
        p0, p1 = np.asarray(p0, float), np.asarray(p1, float)
        d = p1 - p0
        length = float(np.linalg.norm(d))
        self.mode = "line"
        self.data = {
            "p0": p0.tolist(),
            "dir": (d / length).tolist() if length > 1e-9 else [0.0, 0.0, 0.0],
            "to_go": length,
            "len": length,
            "v": 0.0,
            "vmax": float(v_max),
        }

    def axis(self, gap: float, goal_gap: float, v_max: float, v_end: float, speed: float = 0.0) -> None:
        """Move the port gap from gap to goal_gap. With v_end above zero the reference continues past the goal."""
        self.mode = "axis"
        self.data = {
            "gap": float(gap),
            "goal": float(goal_gap),
            "v": float(speed),
            "vmax": v_max,
            "vend": v_end,
        }

    # -- time stepping -----------------------------------------------------------------------------

    def _profile(self, to_go: float, v: float, v_max: float, v_end: float, dt: float) -> float:
        want = min(v_max, math.sqrt(v_end * v_end + 2 * self.decel * max(0.0, to_go)))
        # The final metre is taken with a proportional law, otherwise the square root never settles.
        if v_end == 0:
            want = min(want, max(0.0, to_go) * math.sqrt(self.decel))
        return min(want, v + self.decel * dt)

    def update(self, t: float, dt: float, port=None, limit=None) -> None:
        """Move the reference to time t. port = (position, axis, position rate, axis rate, standoff) in LVLH.

        limit(gap) is the closing-speed bound; the reference stays at 75 % of it.
        """
        old_v = np.array(self.x[3:])
        d = self.data
        if self.mode == "hold":
            self.x = [*d["p"], 0.0, 0.0, 0.0]
            self.accel = [0.0] * 3
            return
        if self.mode == "arc":
            tau = t - d["t0"]
            if tau < d["T"]:
                self.x = cw.propagate(self.n, d["x0"], max(0.0, tau)).tolist()
                self.accel = cw.drift_acceleration(self.n, self.x[:3], self.x[3:]).tolist()
            else:
                self.x = [*d["goal"], 0.0, 0.0, 0.0]
                self.accel = [0.0] * 3
            return
        if self.mode == "line":
            v = self._profile(d["to_go"], d["v"], d["vmax"], 0.0, dt)
            d["to_go"] = max(0.0, d["to_go"] - v * dt)
            d["v"] = v
            s = d["len"] - d["to_go"]
            self.x = [
                *(p + u * s for p, u in zip(d["p0"], d["dir"], strict=True)),
                *(u * v for u in d["dir"]),
            ]
        elif self.mode == "axis":
            p, u, pd, ud, standoff = port
            cap = d["vmax"] if limit is None else min(d["vmax"], max(d["vend"], 0.75 * limit(d["gap"])))
            v = self._profile(d["gap"] - d["goal"], d["v"], cap, d["vend"], dt)
            d["gap"] -= v * dt
            d["v"] = v
            s = d["gap"] + standoff
            self.x = [
                *(p[i] + u[i] * s for i in range(3)),
                *(pd[i] + ud[i] * s - u[i] * v for i in range(3)),
            ]
        if dt > 0:
            self.accel = ((np.array(self.x[3:]) - old_v) / dt).tolist()

    def peek(self, t: float, tau: float, port=None, limit=None, steps: int = 6) -> np.ndarray:
        """Reference state tau seconds ahead, without changing this object."""
        c = Reference(self.n, self.decel)
        c.mode, c.x, c.accel, c.data = self.mode, list(self.x), list(self.accel), dict(self.data)
        h = tau / steps
        for i in range(1, steps + 1):
            c.update(t + i * h, h, port, limit)
        return np.array(c.x)

    def feedforward(self) -> np.ndarray:
        """Thrust acceleration that keeps a spacecraft on the reference under CW dynamics."""
        return np.array(self.accel) - cw.drift_acceleration(self.n, self.x[:3], self.x[3:])

    def state(self) -> dict:
        return {"mode": self.mode, "x": list(self.x), "accel": list(self.accel), "data": dict(self.data)}

    def load(self, s: dict) -> None:
        self.mode, self.x, self.accel, self.data = s["mode"], list(s["x"]), list(s["accel"]), dict(s["data"])
