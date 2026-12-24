"""Rendezvous planning: choose a two-impulse Clohessy-Wiltshire transfer to the first hold point."""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np

from ..relative_motion import cw


@dataclass
class TransferPlan:
    start_time: float
    transfer_time: float
    departure: list[float]  # state just after the first impulse
    arrival_position: list[float]
    dv1: list[float]
    dv2: list[float]
    total_dv: float
    min_range: float
    satisfied: bool  # keep-out respected
    scan_time: list[float]
    scan_dv: list[float | None]
    scan_ok: list[bool]

    def as_dict(self) -> dict:
        return dict(self.__dict__)


def closest_approach(n: float, state, duration: float, samples: int = 80) -> tuple[float, float]:
    """(minimum range, time) along a coasting CW arc. Sampled, then refined by golden-section search."""
    ts = np.linspace(0, duration, samples)

    def rng(t):
        return float(np.linalg.norm(cw.propagate(n, state, t)[:3]))

    r = [rng(t) for t in ts]
    k = int(np.argmin(r))
    lo, hi = ts[max(0, k - 1)], ts[min(samples - 1, k + 1)]
    g = (math.sqrt(5) - 1) / 2
    for _ in range(30):
        a, b = hi - g * (hi - lo), lo + g * (hi - lo)
        if rng(a) < rng(b):
            hi = b
        else:
            lo = a
    t = 0.5 * (lo + hi)
    return min(rng(t), r[k]), t


def plan_transfer(
    n: float, state, goal, start_time: float, t_min: float, t_max: float, keep_out: float, samples: int = 61
) -> TransferPlan:
    """Scan transfer times, reject arcs that enter the keep-out sphere, take the lowest total delta-v.

    The impulses assume instantaneous velocity changes. The controllers then have finite thrust.
    """
    state = np.asarray(state, float)
    goal = np.asarray(goal, float)
    times = np.linspace(t_min, t_max, samples)
    dvs: list[float | None] = []
    oks: list[bool] = []
    best = None
    for t in times:
        try:
            b = cw.two_impulse(n, state, goal, np.zeros(3), float(t))
        except ValueError:
            dvs.append(None)
            oks.append(False)
            continue
        dep = np.concatenate([state[:3], b.v_depart])
        rmin, _ = closest_approach(n, dep, float(t), 40)
        ok = rmin >= keep_out
        dvs.append(b.total)
        oks.append(ok)
        rank = (not ok, b.total)
        if best is None or rank < best[0]:
            best = (rank, b, dep, rmin, ok)
    if best is None:
        raise ValueError("every transfer time in the allowed window is singular")
    _, b, dep, rmin, ok = best
    return TransferPlan(
        start_time,
        b.transfer_time,
        dep.tolist(),
        goal.tolist(),
        b.dv1.tolist(),
        b.dv2.tolist(),
        b.total,
        rmin,
        ok,
        times.tolist(),
        dvs,
        oks,
    )
