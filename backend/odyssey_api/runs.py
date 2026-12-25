"""Run lifecycle: segments, checkpoints, operator commands and results."""

from __future__ import annotations

import os
import threading
import time
from datetime import UTC, datetime, timedelta

import numpy as np
from odyssey_sim import MODEL_VERSION
from odyssey_sim.engine import binary
from odyssey_sim.engine.columns import WIDTH
from odyssey_sim.engine.metrics import summarize
from odyssey_sim.engine.simulator import Simulator
from odyssey_sim.scenarios.schema import Scenario
from sqlalchemy import delete, func, select, update

from .db import ActivityRow, RunRow, SegmentRow, now

MAX_STEPS_PER_CALL = 6000


def days(setting: str) -> int | None:
    """Days a flight is kept. Without the setting, flights are never deleted automatically."""
    if not setting.strip():
        return None
    if not setting.strip().isdecimal() or int(setting) < 1:
        raise ValueError(f"ODYSSEY_KEEP_DAYS must be a whole number of days from 1, not {setting!r}.")
    return int(setting)


KEEP_DAYS = days(os.environ.get("ODYSSEY_KEEP_DAYS", ""))

# One request at a time may move a run forward. Between servers, PostgreSQL locks the row of the run (see main.owned).
# A fixed number of locks is shared by all runs, so requests for unknown ids cannot fill the memory.
_locks = [threading.Lock() for _ in range(256)]


class Conflict(Exception):
    pass


def lock(run_id: str) -> threading.Lock:
    return _locks[hash(run_id) % len(_locks)]


def log(s, workspace: str, kind: str, text: str, link: str = "") -> None:
    s.add(ActivityRow(workspace=workspace, kind=kind, text=text, link=link))


def scenario_of(run: RunRow) -> Scenario:
    return Scenario.model_validate(run.config)


def delete_old(s) -> None:
    """Deletes the flights of all browsers that were launched more than KEEP_DAYS ago, with their history."""
    if KEEP_DAYS is None:
        return
    limit = (datetime.now(UTC) - timedelta(days=KEEP_DAYS)).isoformat(timespec="milliseconds")
    # A flight that another request holds is left for the next launch.
    q = select(RunRow.id).where(RunRow.created < limit).with_for_update(skip_locked=True)
    old = s.scalars(q).all()
    if not old:
        return
    links = [f"{page}{id_}" for id_ in old for page in ("/mission?run=", "/results/")]
    s.execute(update(ActivityRow).where(ActivityRow.link.in_(links)).values(link=""))
    s.execute(delete(SegmentRow).where(SegmentRow.run_id.in_(old)))
    s.execute(delete(RunRow).where(RunRow.id.in_(old)))


def create(s, workspace: str, scenario: Scenario, name: str, source: str) -> RunRow:
    # Building the simulator first proves that the scenario can start.
    Simulator(scenario)
    delete_old(s)
    run = RunRow(
        workspace=workspace,
        name=name,
        scenario_name=scenario.name,
        source=source,
        config=scenario.model_dump(mode="json"),
        model_version=MODEL_VERSION,
        algorithm=scenario.guidance.algorithm,
    )
    s.add(run)
    s.flush()
    log(s, workspace, "run_started", f"Started {name}", f"/mission?run={run.id}")
    return run


def last_segment(s, run_id: str) -> SegmentRow | None:
    q = select(SegmentRow).where(SegmentRow.run_id == run_id).order_by(SegmentRow.idx.desc()).limit(1)
    return s.scalars(q).first()


def simulator_at_end(s, run: RunRow) -> tuple[Simulator, int]:
    seg = last_segment(s, run.id)
    sc = scenario_of(run)
    return (Simulator(sc), 0) if seg is None else (Simulator.restore(sc, seg.checkpoint), seg.idx + 1)


def _store(s, run: RunRow, sim: Simulator, idx: int, t0: float, rows: np.ndarray) -> None:
    s.add(
        SegmentRow(
            run_id=run.id, idx=idx, t0=t0, t1=sim.t, rows=len(rows), data=binary.pack(rows), checkpoint=sim.checkpoint()
        )
    )
    run.t = min(sim.t, sim.sc.timing.duration_s)
    run.phase = int(sim.phase)
    run.algorithm = sim.algorithm
    run.outcome, run.outcome_reasons = sim.outcome, list(sim.outcome_reasons)
    run.status = "finished" if sim.done else "halted" if sim.halted else "running"


def _finalize(s, run: RunRow, sim: Simulator) -> None:
    s.flush()
    sc = sim.sc
    run.metrics = summarize(
        history(s, run.id),
        sim.events,
        initial_mass=sc.chaser.mass_kg,
        guidance_ns=sim.guidance_ns,
        guidance_calls=sim.guidance_calls,
        j2=sc.dynamics.j2,
        drag=sc.dynamics.drag,
    )
    run.finished = now()
    log(s, run.workspace, "run_finished", f"{run.name}: {outcome_label(run.outcome)}", f"/results/{run.id}")


def outcome_label(outcome: str | None) -> str:
    return {
        "docked": "docked",
        "rendezvous_achieved": "rendezvous achieved",
        "propagation_complete": "propagation complete",
        "hold_complete": "hold complete",
        "docking_failed": "docking failed",
        "aborted": "aborted",
        "incomplete": "incomplete",
        "stopped": "stopped",
    }.get(outcome or "", "running")


def advance(s, run: RunRow, seconds: float) -> tuple[Simulator, np.ndarray]:
    sim, idx = simulator_at_end(s, run)
    if sim.done or sim.halted:
        return sim, np.empty((0, WIDTH))
    steps = int(min(MAX_STEPS_PER_CALL, max(1, round(seconds / sim.dt))))
    t0, w0 = sim.t, time.perf_counter()
    rows = sim.advance(steps)
    run.compute_s += time.perf_counter() - w0
    _store(s, run, sim, idx, t0, rows)
    if sim.done:
        _finalize(s, run, sim)
    return sim, rows


def command(s, run: RunRow, t: float | None, kind: str, params: dict) -> tuple[Simulator, float]:
    """Apply an operator command at simulation time t, discarding anything computed after it.

    Returns the simulator and the time from which the client must drop its buffered samples.
    """
    sc = scenario_of(run)
    sim, idx = simulator_at_end(s, run)
    if t is not None:
        # Commands take effect on the step grid. Without this a second command at the same playhead would rewind past
        # the first one and lose it.
        t = float(np.ceil(t / sim.dt - 1e-9)) * sim.dt
    if t is not None and t < sim.t - 1e-9:
        q = select(SegmentRow).where(SegmentRow.run_id == run.id, SegmentRow.t1 > t).order_by(SegmentRow.idx).limit(1)
        seg = s.scalars(q).first()
        prev = s.get(SegmentRow, (run.id, seg.idx - 1)) if seg.idx else None
        sim = Simulator(sc) if prev is None else Simulator.restore(sc, prev.checkpoint)
        idx, t0, rows = seg.idx, sim.t, []
        steps = max(0, int(np.ceil((t - sim.t) / sim.dt - 1e-9)))
        kept = sim.advance(steps)
        if sim.done:
            raise Conflict("the run had already ended at that time")
        rows = kept
        sim.command(kind, params)
        s.execute(delete(SegmentRow).where(SegmentRow.run_id == run.id, SegmentRow.idx >= idx))
        s.flush()
        run.metrics = run.finished = None
        run.commands = [c for c in run.commands if c["t"] <= t0 or c["t"] < sim.t]
    else:
        if sim.done:
            raise Conflict("the run has finished")
        t0, rows = sim.t, np.empty((0, WIDTH))
        sim.command(kind, params)
    run.commands = [*run.commands, {"t": sim.t, "kind": kind, "params": params}]
    _store(s, run, sim, idx, t0, rows)
    if sim.done:
        _finalize(s, run, sim)
    label = {"set_guidance": "guidance_changed", "abort": "run_aborted"}.get(kind, "run_command")
    log(
        s,
        run.workspace,
        label,
        f"{run.name}: {kind.replace('_', ' ')} at {sim.t:.0f} s",
        f"/mission?run={run.id}",
    )
    return sim, sim.t


def history(s, run_id: str) -> np.ndarray:
    q = select(SegmentRow.data).where(SegmentRow.run_id == run_id, SegmentRow.rows > 0).order_by(SegmentRow.idx)
    parts = [binary.unpack(b) for b in s.scalars(q)]
    return np.vstack(parts) if parts else np.empty((0, WIDTH))


def summary(run: RunRow) -> dict:
    return {
        "id": run.id,
        "name": run.name,
        "scenario_name": run.scenario_name,
        "source": run.source,
        "objective": run.config["objective"],
        "status": run.status,
        "outcome": run.outcome,
        "outcome_reasons": run.outcome_reasons,
        "algorithm": run.algorithm,
        "phase": run.phase,
        "t": run.t,
        "duration_s": run.config["timing"]["duration_s"],
        "compute_s": run.compute_s,
        "model_version": run.model_version,
        "seed": run.config["seed"],
        "created": run.created,
        "finished": run.finished,
        "metrics": run.metrics,
    }


def stats(s, workspace: str) -> dict:
    """Dashboard numbers, counted from stored rows."""
    rows = s.execute(
        select(RunRow.status, RunRow.outcome, func.count(), func.sum(RunRow.t))
        .where(RunRow.workspace == workspace)
        .group_by(RunRow.status, RunRow.outcome)
    ).all()
    total = sum(r[2] for r in rows)
    done = [r for r in rows if r[0] == "finished"]
    n_done = sum(r[2] for r in done)
    return {
        "total_runs": total,
        "finished": n_done,
        "docked": sum(r[2] for r in done if r[1] == "docked"),
        "failed": sum(r[2] for r in done if r[1] in ("docking_failed", "aborted", "incomplete")),
        "mean_duration_s": sum(r[3] or 0 for r in done) / n_done if n_done else None,
    }
