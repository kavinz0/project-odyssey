"""Write reference values from the Python engine for the TypeScript tests.

    uv run python scripts/export_fixtures.py

The interface repeats a few formulas for drawing. The tests in frontend/tests compare them with this file, so the
picture cannot drift away from the engine unnoticed. Run this again after a change to the engine.
"""

from __future__ import annotations

import base64
import json
import math
from dataclasses import asdict
from pathlib import Path

import numpy as np
from odyssey_sim import MODEL_VERSION
from odyssey_sim.docking.geometry import port_geometry
from odyssey_sim.engine import binary
from odyssey_sim.engine.columns import COLUMNS
from odyssey_sim.engine.simulator import Simulator
from odyssey_sim.frames import quaternion as qt
from odyssey_sim.frames import transforms as fr
from odyssey_sim.guidance.planner import closest_approach
from odyssey_sim.orbital import elements, kepler
from odyssey_sim.relative_motion import cw
from odyssey_sim.scenarios.presets import PRESETS

OUT = Path(__file__).parents[1] / "frontend/tests/fixtures/engine.json"


def main() -> None:
    rng = np.random.default_rng(7)
    fl = lambda a: np.asarray(a, float).tolist()  # noqa: E731

    orbits = []
    for el in [(6.8e6, 0.0005, 0.9, 0.7, 1.2, 0.4), (1.2e7, 0.3, 1.7, 4.0, 5.5, 3.6), (2.6e7, 0.7, 0.2, 0.1, 2.0, 6.0)]:
        r, v = elements.to_state(*el)
        r1, v1 = kepler.propagate(r, v, 4321.0)
        orbits.append(
            {
                "elements": el,
                "r": fl(r),
                "v": fl(v),
                "back": elements.from_state(r, v).as_dict(),
                "dt": 4321.0,
                "r1": fl(r1),
                "v1": fl(v1),
            }
        )

    relative = []
    rt, vt = elements.to_state(6.8e6, 0.0005, 0.9, 0.7, 1.2, 0.4)
    for _ in range(3):
        rho, rate = rng.normal(0, 800, 3), rng.normal(0, 1.0, 3)
        rc, vc = fr.inertial_from_relative(rt, vt, rho, rate)
        relative.append({"rho": fl(rho), "rate": fl(rate), "rc": fl(rc), "vc": fl(vc)})

    n = elements.mean_motion(6.798137e6)
    coast = []
    for _ in range(4):
        state = np.concatenate([rng.normal(0, 600, 3), rng.normal(0, 0.8, 3)])
        distance, dt = closest_approach(n, state, 4000.0, samples=2000)
        coast.append(
            {
                "state": fl(state),
                "t": 900.0,
                "at": fl(cw.propagate(n, state, 900.0)),
                "horizon": 4000.0,
                "distance": distance,
                "dt": dt,
            }
        )

    ports = []
    for _ in range(4):
        q_t = qt.from_rotation_vector(rng.normal(0, 1.0, 3))
        flip = qt.from_axis_angle((0.0, 0.0, 1.0), math.pi)
        q_c = qt.multiply(qt.multiply(q_t, flip), qt.from_rotation_vector(rng.normal(0, 0.04, 3)))
        axis = np.asarray(qt.rotate(q_t, (1.0, 0.0, 0.0)))
        rho = axis * (6.7 + 3.55 + rng.uniform(0, 5)) + rng.normal(0, 0.2, 3)
        zero = (0.0, 0.0, 0.0)
        g = asdict(port_geometry(tuple(rho), zero, q_c, zero, q_t, zero, 3.55, 6.7))
        ports.append(
            {"rho": fl(rho), "qc": fl(q_c), "qt": fl(q_t), "chaser": 3.55, "target": 6.7}
            | {k: g[k] for k in ("gap", "lateral", "orientation_error", "roll_error")}
        )

    sim = Simulator(PRESETS["simple-rendezvous"])
    rows = sim.advance(40)
    block = binary.message({"note": "fixture"}, rows)

    data = {
        "model_version": MODEL_VERSION,
        "columns": COLUMNS,
        "orbits": orbits,
        "target": {"r": fl(rt), "v": fl(vt)},
        "relative": relative,
        "mean_motion": n,
        "coast": coast,
        "ports": ports,
        "history": {
            "message": base64.b64encode(block).decode(),
            "rows": len(rows),
            "t": fl(rows[:, 0]),
            "x": fl(rows[:, COLUMNS.index("x")]),
            "phase": fl(rows[:, COLUMNS.index("phase")]),
        },
    }
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps(data, indent=1, allow_nan=False) + "\n")
    print(f"{OUT.relative_to(OUT.parents[3])}: {len(rows)} rows, {OUT.stat().st_size // 1024} kB")


if __name__ == "__main__":
    main()
