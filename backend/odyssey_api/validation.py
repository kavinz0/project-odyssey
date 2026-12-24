"""Quick self-checks of the installed engine, shown on the Overview page. The full checks are the test suite."""

from __future__ import annotations

import math
import time
from functools import lru_cache

import numpy as np
from odyssey_sim.constants import MU_EARTH, R_EARTH
from odyssey_sim.engine.simulator import Simulator
from odyssey_sim.frames import transforms as fr
from odyssey_sim.orbital import elements, kepler
from odyssey_sim.orbital.forces import ForceModel
from odyssey_sim.propagation import integrators
from odyssey_sim.relative_motion import cw
from odyssey_sim.scenarios.presets import PRESETS
from scipy.linalg import expm


@lru_cache(maxsize=1)
def run() -> dict:
    t0 = time.perf_counter()
    a = R_EARTH + 420e3
    n = math.sqrt(MU_EARTH / a**3)
    r, v = elements.to_state(a, 0.01, 0.9, 1.0, 0.4, 0.2)
    y0 = tuple(float(c) for c in (*r, *v))
    force = ForceModel()
    period = 2 * math.pi / n
    y = integrators.advance("rk4", force.acceleration, y0, (0.0, 0.0, 0.0), period, 2.0)
    ref = kepler.propagate(r, v, period)[0]
    checks = []

    def add(name, value, limit, unit, what):
        checks.append(
            {
                "name": name,
                "value": float(value),
                "limit": limit,
                "unit": unit,
                "ok": bool(value <= limit),
                "what": what,
            }
        )

    add(
        "Two-body propagation",
        np.linalg.norm(np.array(y[:3]) - ref),
        0.05,
        "m",
        "RK4 at 2 s against analytic Kepler motion, one orbit",
    )
    add(
        "Energy conservation",
        abs(force.specific_energy(*y) / force.specific_energy(*y0) - 1),
        1e-10,
        "",
        "Relative change over one orbit",
    )
    A, _ = cw.system_matrices(n)
    s = np.diag([1, 1, 1, n, n, n])  # compare position and velocity on one scale
    d = np.linalg.inv(s) @ (cw.stm(n, 2000.0) - expm(A * 2000.0)) @ s
    add(
        "Relative-motion matrix",
        np.max(np.abs(d)),
        1e-9,
        "",
        "Closed-form Clohessy-Wiltshire matrix against the matrix exponential",
    )
    rho = np.array([-120.0, -900.0, 60.0])
    rc, vc = fr.inertial_from_relative(r, v, rho, [0.1, -0.2, 0.05])
    add(
        "Frame round trip",
        np.linalg.norm(fr.relative_state(r, v, rc, vc)[0] - rho),
        1e-6,
        "m",
        "LVLH to inertial and back",
    )
    el = elements.from_state(r, v)
    add("Orbital elements", abs(el.a - a), 1e-5, "m", "Semi-major axis after converting to a state and back")
    sc = PRESETS["guidance-comparison"]
    h1 = Simulator(sc).advance(120)
    sim = Simulator(sc)
    p1 = sim.advance(60)
    h2 = np.vstack([p1, Simulator.restore(sc, sim.checkpoint()).advance(60)])
    add("Reproducibility", np.nanmax(np.abs(h1 - h2)), 0.0, "", "Same run in one piece and through a checkpoint")
    return {"checks": checks, "ok": all(c["ok"] for c in checks), "compute_s": time.perf_counter() - t0}
