"""Summary metrics computed from the recorded history. A metric that is not defined for a run is None."""

from __future__ import annotations

import math

import numpy as np
from scipy.stats import chi2

from ..constraints.monitor import LABELS, NAMES
from ..docking.phases import LABELS as PHASE_LABELS
from ..docking.phases import Phase
from ..estimation.kalman import ACCEPTED
from .columns import INDEX as I

GUIDED = (Phase.RENDEZVOUS, Phase.APPROACH, Phase.ALIGNMENT, Phase.VALIDATION, Phase.STATION_KEEPING)
SETTLED_M = 1.0


def _num(v) -> float | None:
    v = float(v)
    return v if math.isfinite(v) else None


def _rms(a: np.ndarray) -> float | None:
    a = a[np.isfinite(a)]
    return _num(math.sqrt(float(np.mean(a * a)))) if len(a) else None


def _norm(h: np.ndarray, a: tuple[str, ...], b: tuple[str, ...]) -> np.ndarray:
    return np.sqrt(sum((h[:, I[p]] - h[:, I[q]]) ** 2 for p, q in zip(a, b, strict=True)))


POS, VEL = ("x", "y", "z"), ("vx", "vy", "vz")
EPOS, EVEL = ("ex", "ey", "ez"), ("evx", "evy", "evz")
RPOS, RVEL = ("rx", "ry", "rz"), ("rvx", "rvy", "rvz")


def summarize(
    h: np.ndarray,
    events: list[dict],
    *,
    initial_mass: float,
    guidance_ns=0,
    guidance_calls=0,
    j2=False,
    drag=False,
) -> dict:
    if len(h) == 0:
        return {}
    t, last = h[:, 0], h[-1]
    speed = np.sqrt(sum(h[:, I[c]] ** 2 for c in VEL))
    track_p, track_v = _norm(h, POS, RPOS), _norm(h, VEL, RVEL)
    est_p, est_v = _norm(h, POS, EPOS), _norm(h, VEL, EVEL)
    phase = h[:, I["phase"]]
    guided = np.isin(phase, [int(p) for p in GUIDED])

    # Acquisition: the first 300 s after guidance starts are reported apart from steady tracking.
    steady = guided & (t > (t[guided][0] + 300 if guided.any() else 0))
    settle = None
    if guided.any():
        bad = np.flatnonzero(guided & (track_p > SETTLED_M))
        start = t[guided][0]
        if len(bad) == 0:
            settle = 0.0
        elif bad[-1] < np.flatnonzero(guided)[-1]:
            settle = float(t[bad[-1] + 1] - start)

    # Skip the filter start-up when judging consistency.
    late = t > t[0] + 60
    nees = h[late, I["nees"]]
    nis = h[late & (h[:, I["mstat"]] == ACCEPTED), I["nis"]]  # rejected outliers are not filter statistics
    nees, nis = nees[np.isfinite(nees)], nis[np.isfinite(nis)]
    e, m = h[:, I["tenergy"]], h[:, I["tmomentum"]]

    phases = []
    edges = np.flatnonzero(np.diff(phase)) + 1
    for seg in np.split(np.arange(len(t)), edges):
        end = t[seg[-1] + 1] if seg[-1] + 1 < len(t) else t[-1]
        p = Phase(int(phase[seg[0]]))
        phases.append(
            {"phase": int(p), "label": PHASE_LABELS[p], "start": float(t[seg[0]]), "end": float(end)}
        )

    violations = {LABELS[n]: 0 for n in NAMES}
    for ev in events:
        if ev["kind"] == "constraint" and ev["title"].endswith("exceeded"):
            violations[ev["title"].removesuffix(" exceeded")] += 1
    violations = {k: v for k, v in violations.items() if v}

    docking_phase = np.isin(phase, [3, 4, 5, 6, 8])
    return {
        "duration_s": _num(t[-1]),
        "rows": len(t),
        "final_separation_m": _num(last[I["range"]]),
        "min_separation_m": _num(np.min(h[:, I["range"]])),
        "max_separation_m": _num(np.max(h[:, I["range"]])),
        "final_relative_speed_mps": _num(speed[-1]),
        "final_gap_m": _num(last[I["gap"]]) if docking_phase.any() else None,
        "final_lateral_offset_m": _num(last[I["lateral"]]) if docking_phase.any() else None,
        "final_closing_speed_mps": _num(last[I["closing"]]) if docking_phase.any() else None,
        "final_lateral_speed_mps": _num(last[I["latspeed"]]) if docking_phase.any() else None,
        "final_orientation_error_deg": _num(last[I["orient"]]) if docking_phase.any() else None,
        "final_roll_error_deg": _num(abs(last[I["roll"]])) if docking_phase.any() else None,
        "max_tracking_error_m": _num(np.nanmax(track_p[steady])) if steady.any() else None,
        "rms_tracking_error_m": _rms(track_p[steady]),
        "rms_velocity_tracking_error_mps": _rms(track_v[steady]),
        "settling_time_s": settle,
        "rms_estimation_error_m": _rms(est_p[late]),
        "rms_velocity_estimation_error_mps": _rms(est_v[late]),
        "mean_nees": _num(np.mean(nees)) if len(nees) else None,
        "mean_nis": _num(np.mean(nis)) if len(nis) else None,
        "nees_inside_95": _num(np.mean((nees > chi2.ppf(0.025, 6)) & (nees < chi2.ppf(0.975, 6))))
        if len(nees)
        else None,
        "delta_v_mps": _num(last[I["dv"]]),
        "propellant_kg": _num(initial_mass - last[I["mass"]]),
        "constraint_violations": violations,
        "violation_count": sum(violations.values()),
        "guidance_mean_us": _num(guidance_ns / guidance_calls / 1e3) if guidance_calls else None,
        # Only reported where the quantity is conserved by the enabled force model.
        "energy_drift": None if drag else _num(np.max(np.abs(e / e[0] - 1))),
        "momentum_drift": None if drag or j2 else _num(np.max(np.abs(m / m[0] - 1))),
        "phases": phases,
    }
