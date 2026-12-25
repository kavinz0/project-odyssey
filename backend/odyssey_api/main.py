"""HTTP API. Thin: validation, storage and transport. All physics is in odyssey_sim."""

from __future__ import annotations

import csv
import io
import math
import os
import re
from collections.abc import Iterator
from contextlib import asynccontextmanager
from typing import Annotated, Literal

import numpy as np
from fastapi import Body, Depends, FastAPI, Header, HTTPException, Query, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.middleware.cors import CORSMiddleware
from fastapi.middleware.gzip import GZipMiddleware
from fastapi.responses import JSONResponse, StreamingResponse
from odyssey_sim import MODEL_VERSION
from odyssey_sim.constants import CONSTANTS_VERSION
from odyssey_sim.constraints import monitor
from odyssey_sim.docking.phases import LABELS as PHASE_LABELS
from odyssey_sim.engine import binary
from odyssey_sim.engine.columns import COLUMNS, UNITS
from odyssey_sim.engine.metrics import summarize
from odyssey_sim.engine.simulator import Simulator
from odyssey_sim.guidance.laws import INFO
from odyssey_sim.scenarios.presets import PRESETS
from odyssey_sim.scenarios.schema import Algorithm, Scenario
from pydantic import BaseModel, Field, ValidationError
from sqlalchemy import delete, select
from sqlalchemy.exc import DataError, IntegrityError

from . import db, library, orbital, runs, validation
from .db import ActivityRow, CaseRow, ExperimentRow, RunRow, ScenarioRow
from .report import model as report_model
from .report import pdf as report_pdf


@asynccontextmanager
async def lifespan(_: FastAPI):
    db.init()
    yield


app = FastAPI(
    title="Project ODYSSEY API",
    version=MODEL_VERSION,
    lifespan=lifespan,
    docs_url="/api/docs",
    openapi_url="/api/openapi.json",
)
app.add_middleware(GZipMiddleware, minimum_size=2000, compresslevel=1)
origins = [
    o for o in os.environ.get("ODYSSEY_ALLOWED_ORIGINS", "http://localhost:3000,http://127.0.0.1:3000").split(",") if o
]
app.add_middleware(
    CORSMiddleware,
    allow_origins=origins,
    allow_methods=["*"],
    allow_headers=["*"],
    expose_headers=["Content-Disposition"],
)

MAX_BODY = 12_000_000


class LimitBody:
    """Refuses large requests. Counts the bytes that arrive, because the length header is optional."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)
        refuse = JSONResponse({"detail": "Request is too large."}, status_code=413)
        length = dict(scope["headers"]).get(b"content-length", b"0")
        if not length.isdigit() or int(length) > MAX_BODY:
            return await refuse(scope, receive, send)
        parts, size, more = [], 0, True
        while more:
            m = await receive()
            if m["type"] != "http.request":
                return None  # the client has gone
            parts.append(m.get("body", b""))
            size += len(parts[-1])
            if size > MAX_BODY:
                return await refuse(scope, receive, send)
            more = m.get("more_body", False)
        body, sent = b"".join(parts), False

        async def replay():
            nonlocal sent
            if sent:
                return await receive()
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        return await self.app(scope, replay, send)


app.add_middleware(LimitBody)

PIECE = 1_000_000


class InPieces:
    """Sends large responses in pieces. Hosts that run the API as a function refuse a single block above 4.5 MB."""

    def __init__(self, app):
        self.app = app

    async def __call__(self, scope, receive, send):
        start = None

        async def pieces(m):
            nonlocal start
            if m["type"] == "http.response.start":
                start = m  # held back until the size of the first block is known
                return
            body = m.get("body", b"") if m["type"] == "http.response.body" else b""
            if start:
                if len(body) > PIECE:
                    start = {**start, "headers": [h for h in start["headers"] if h[0].lower() != b"content-length"]}
                await send(start)
                start = None
            while len(body) > PIECE:
                await send({"type": "http.response.body", "body": body[:PIECE], "more_body": True})
                body = body[PIECE:]
            await send({**m, "body": body} if m["type"] == "http.response.body" else m)

        await self.app(scope, receive, pieces if scope["type"] == "http" else send)


app.add_middleware(InPieces)


def problems(errors) -> list[dict]:
    out = []
    for x in errors:
        loc = [str(p) for p in x["loc"] if p not in ("body",)]
        out.append({"path": ".".join(loc), "message": x["msg"].removeprefix("Value error, ")})
    return out


def invalid(found: list[dict]) -> JSONResponse:
    return JSONResponse({"detail": "The input is not valid.", "problems": found}, status_code=422)


@app.exception_handler(RequestValidationError)
async def request_error(_: Request, e: RequestValidationError):
    return invalid(problems(e.errors()))


@app.exception_handler(ValueError)
async def value_error(_: Request, e: ValueError):
    if isinstance(e, ValidationError):
        return invalid(problems(e.errors(include_url=False, include_context=False, include_input=False)))
    return JSONResponse({"detail": str(e)}, status_code=422)


@app.exception_handler(ArithmeticError)
async def overflow(_: Request, e: ArithmeticError):
    detail = "The calculation left the range of numbers. Check the scenario for extreme values."
    return JSONResponse({"detail": detail}, status_code=422)


@app.exception_handler(DataError)
async def refused_value(_: Request, e: DataError):
    return JSONResponse({"detail": "The input contains a character or value that cannot be stored."}, status_code=422)


@app.exception_handler(runs.Conflict)
async def conflict(_: Request, e: runs.Conflict):
    return JSONResponse({"detail": str(e)}, status_code=409)


@app.exception_handler(IntegrityError)
async def concurrent_change(_: Request, e: IntegrityError):
    # SQLite has no row locks: between processes the primary keys decide.
    return JSONResponse({"detail": "Another request changed this at the same moment. Try again."}, status_code=409)


def session() -> Iterator:
    with db.Session() as s, s.begin():
        yield s


def workspace(x_odyssey_workspace: Annotated[str, Header()] = "local") -> str:
    """Separates the data of different browsers on a shared deployment. The random id acts as the key to it."""
    if not re.fullmatch(r"local|[0-9a-f]{32}", x_odyssey_workspace):
        raise HTTPException(400, "Invalid workspace id.")
    return x_odyssey_workspace


# Function scope: the transaction is committed before the response is sent. The default scope commits afterwards, so a client
# could be told "saved" too early, or load a list that does not contain its change yet.
S = Annotated[object, Depends(session, scope="function")]
W = Annotated[str, Depends(workspace)]


def owned(s, model, id_: str, ws: str, what: str, lock: bool = False):
    """The row, if it belongs to this workspace. With lock, other servers wait for the end of this transaction."""
    row = s.get(model, id_, with_for_update=lock or None)
    if row is None or row.workspace != ws:
        raise HTTPException(404, f"{what} not found.")
    return row


# ---- description of the model ---------------------------------------------------------------------


@app.get("/api/health")
def health():
    return {
        "status": "ok",
        "model_version": MODEL_VERSION,
        "constants_version": CONSTANTS_VERSION,
        "database": db.engine.dialect.name,
        "keep_days": runs.KEEP_DAYS,
    }


@app.get("/api/validation")
def self_check():
    return validation.run()


@app.get("/api/model")
def model_info():
    return {
        "columns": COLUMNS,
        "units": UNITS,
        "guidance": INFO,
        "constraints": [{"key": n, "label": monitor.LABELS[n], "unit": monitor.UNITS[n]} for n in monitor.NAMES],
        "phases": {int(k): v for k, v in PHASE_LABELS.items()},
        "schema": Scenario.model_json_schema(),
        "defaults": Scenario().model_dump(mode="json"),
        "report_sections": report_model.SECTIONS,
    }


@app.get("/api/library")
def references():
    return list(library.entries().values())


@app.get("/api/presets")
def presets():
    return [{"id": k, "config": v.model_dump(mode="json"), "advisories": v.advisories()} for k, v in PRESETS.items()]


# ---- scenarios ------------------------------------------------------------------------------------


@app.post("/api/scenarios/validate")
def validate(config: Annotated[dict, Body()]):
    try:
        sc = Scenario.model_validate(config)
    except ValidationError as e:
        return {"valid": False, "problems": problems(e.errors(include_url=False)), "advisories": []}
    return {"valid": True, "problems": [], "advisories": sc.advisories(), "config": sc.model_dump(mode="json")}


@app.post("/api/scenarios/preview")
def preview(config: Scenario, guided: bool = False):
    """Unpowered motion from the initial state over one orbit, in the same format as a run.

    With `guided`, the first ten minutes of the scenario as it would be flown. Nothing is stored either way.
    """
    if guided:
        sim = Simulator(config)
        rows = sim.advance(min(1200, math.ceil(600 / config.timing.control_step_s)))
        head = {"meta": sim.meta(), "status": sim.status(), "events": []}
        return Response(binary.message(head, rows), media_type="application/octet-stream")
    period = config.orbit.period
    d = config.model_dump()
    d["objective"] = "free_drift"
    d["timing"] = {"duration_s": round(period), "control_step_s": 30.0, "record_every": 1}
    d["dynamics"]["max_step_s"] = min(30.0, config.dynamics.max_step_s * 10)
    sim = Simulator(Scenario.model_validate(d))
    rows = sim.advance(1000)
    head = {"meta": Simulator(config).meta(), "status": sim.status(), "events": []}
    return Response(binary.message(head, rows), media_type="application/octet-stream")


def scenario_out(r: ScenarioRow) -> dict:
    return {"id": r.id, "name": r.name, "config": r.config, "created": r.created, "updated": r.updated}


@app.get("/api/scenarios")
def list_scenarios(s: S, ws: W):
    q = select(ScenarioRow).where(ScenarioRow.workspace == ws).order_by(ScenarioRow.updated.desc()).limit(500)
    return [scenario_out(r) for r in s.scalars(q)]


@app.post("/api/scenarios", status_code=201)
def create_scenario(config: Scenario, s: S, ws: W):
    r = ScenarioRow(workspace=ws, name=config.name, config=config.model_dump(mode="json"))
    s.add(r)
    s.flush()
    runs.log(s, ws, "scenario_created", f"Created scenario {r.name}", f"/scenarios?open={r.id}")
    return scenario_out(r)


@app.get("/api/scenarios/{id_}")
def get_scenario(id_: str, s: S, ws: W):
    return scenario_out(owned(s, ScenarioRow, id_, ws, "Scenario"))


@app.put("/api/scenarios/{id_}")
def update_scenario(id_: str, config: Scenario, s: S, ws: W):
    r = owned(s, ScenarioRow, id_, ws, "Scenario")
    r.name, r.config, r.updated = config.name, config.model_dump(mode="json"), db.now()
    runs.log(s, ws, "scenario_updated", f"Changed scenario {r.name}", f"/scenarios?open={r.id}")
    return scenario_out(r)


@app.delete("/api/scenarios/{id_}", status_code=204)
def delete_scenario(id_: str, s: S, ws: W):
    r = owned(s, ScenarioRow, id_, ws, "Scenario")
    runs.log(s, ws, "scenario_deleted", f"Deleted scenario {r.name}")
    s.delete(r)


# ---- runs -----------------------------------------------------------------------------------------


class RunCreate(BaseModel):
    config: Scenario
    name: str = Field("", max_length=120)
    source: str = Field("", max_length=64)


class Advance(BaseModel):
    seconds: float = Field(120, gt=0, le=20_000)
    after: float | None = None  # the client already holds samples up to this time


class Command(BaseModel):
    kind: Literal["abort", "acknowledge", "set_guidance", "set_noise_scale", "sensor_outage", "stop"]
    params: dict = {}
    t: float | None = Field(None, ge=0)


def run_header(run: RunRow, sim: Simulator) -> dict:
    return {
        "run": runs.summary(run),
        "meta": sim.meta(),
        "status": sim.status(),
        "events": sim.events,
        "commands": run.commands,
    }


@app.post("/api/runs", status_code=201)
def create_run(q: RunCreate, s: S, ws: W):
    run = runs.create(s, ws, q.config, q.name.strip() or q.config.name, q.source)
    return {**runs.summary(run), "config": run.config, "meta": Simulator(q.config).meta()}


@app.get("/api/runs")
def list_runs(s: S, ws: W, limit: Annotated[int, Query(ge=1, le=500)] = 200):
    q = select(RunRow).where(RunRow.workspace == ws).order_by(RunRow.created.desc()).limit(limit)
    return [runs.summary(r) for r in s.scalars(q)]


@app.get("/api/runs/{id_}")
def get_run(id_: str, s: S, ws: W):
    run = owned(s, RunRow, id_, ws, "Run")
    sim, _ = runs.simulator_at_end(s, run)
    return {
        **runs.summary(run),
        "config": run.config,
        "meta": sim.meta(),
        "engine": sim.status(),
        "events": sim.events,
        "commands": run.commands,
    }


class RunPatch(BaseModel):
    name: str = Field(min_length=1, max_length=120)


@app.patch("/api/runs/{id_}")
def rename_run(id_: str, q: RunPatch, s: S, ws: W):
    run = owned(s, RunRow, id_, ws, "Run")
    run.name = q.name.strip() or run.name
    return runs.summary(run)


@app.delete("/api/runs/{id_}", status_code=204)
def delete_run(id_: str, s: S, ws: W):
    run = owned(s, RunRow, id_, ws, "Run")
    s.execute(delete(db.SegmentRow).where(db.SegmentRow.run_id == id_))
    runs.log(s, ws, "run_deleted", f"Deleted run {run.name}")
    s.delete(run)


@app.post("/api/runs/{id_}/advance")
def advance_run(id_: str, q: Advance, ws: W):
    # The lock is taken before the transaction starts, so the second caller reads what the first one stored.
    with runs.lock(id_), db.Session() as s, s.begin():
        run = owned(s, RunRow, id_, ws, "Run", lock=True)
        stored = runs.history(s, id_) if q.after is not None and q.after < run.t - 1e-6 else None
        if stored is not None and len(stored) and (newer := stored[stored[:, 0] > q.after + 1e-6]).size:
            sim, _ = runs.simulator_at_end(s, run)
            rows = newer
        else:
            sim, rows = runs.advance(s, run, q.seconds)
        return Response(binary.message(run_header(run, sim), rows), media_type="application/octet-stream")


@app.post("/api/runs/{id_}/command")
def command_run(id_: str, q: Command, ws: W):
    with runs.lock(id_), db.Session() as s, s.begin():
        run = owned(s, RunRow, id_, ws, "Run", lock=True)
        sim, cut = runs.command(s, run, q.t, q.kind, q.params)
        return {**run_header(run, sim), "truncate_from": cut}


@app.get("/api/runs/{id_}/history")
def run_history(id_: str, s: S, ws: W):
    run = owned(s, RunRow, id_, ws, "Run")
    sim, _ = runs.simulator_at_end(s, run)
    return Response(binary.message(run_header(run, sim), runs.history(s, id_)), media_type="application/octet-stream")


def filename(name: str, ext: str) -> dict:
    slug = re.sub(r"[^a-z0-9]+", "-", name.lower()).strip("-")[:60] or "run"
    return {"Content-Disposition": f'attachment; filename="odyssey-{slug}.{ext}"'}


@app.get("/api/runs/{id_}/csv")
def run_csv(id_: str, s: S, ws: W):
    run = owned(s, RunRow, id_, ws, "Run")
    h = runs.history(s, id_)

    def lines():
        buf = io.StringIO()
        w = csv.writer(buf, lineterminator="\n")
        w.writerow([f"{c} [{UNITS[c]}]" if c in UNITS else c for c in COLUMNS])
        for i, row in enumerate(h):
            w.writerow(["" if math.isnan(v) else repr(float(v)) for v in row])
            if i % 500 == 499:
                yield buf.getvalue()
                buf.seek(0)
                buf.truncate()
        yield buf.getvalue()

    runs.log(s, ws, "export", f"Exported {run.name} as CSV", f"/results/{id_}")
    return StreamingResponse(lines(), media_type="text/csv", headers=filename(run.name, "csv"))


# ---- reports --------------------------------------------------------------------------------------


class ReportImage(BaseModel):
    src: str = Field(max_length=4_000_000)
    caption: str = Field("", max_length=300)


class ReportRequest(BaseModel):
    sections: list[str] | None = None
    author: str = Field("", max_length=120)
    images: list[ReportImage] = Field([], max_length=6)


def build_report(s, run: RunRow, q: ReportRequest) -> dict:
    sim, _ = runs.simulator_at_end(s, run)
    info = {**runs.summary(run), "commands": run.commands, "plan": sim.status()["plan"]}
    return report_model.build(
        info, run.config, runs.history(s, run.id), sim.events, q.sections, [i.model_dump() for i in q.images]
    )


@app.post("/api/runs/{id_}/report")
def report_preview(id_: str, q: ReportRequest, s: S, ws: W):
    r = build_report(s, owned(s, RunRow, id_, ws, "Run"), q)
    for sec in r["sections"]:
        for b in sec["blocks"]:
            if b["type"] == "references":
                b["entries"] = [library.full(k) for k in b["keys"]]
    return r


@app.post("/api/runs/{id_}/report.pdf")
def report_file(id_: str, q: ReportRequest, s: S, ws: W):
    run = owned(s, RunRow, id_, ws, "Run")
    data = report_pdf.render(build_report(s, run, q), q.author)
    runs.log(s, ws, "export", f"Exported report for {run.name}", f"/results/{id_}")
    return Response(data, media_type="application/pdf", headers=filename(run.name, "pdf"))


# ---- experiments: guidance comparison over seeds and noise levels -----------------------------------


class ExperimentCreate(BaseModel):
    name: str = Field("Guidance comparison", min_length=1, max_length=120)
    config: Scenario
    algorithms: list[Algorithm] = Field(min_length=1, max_length=5)
    seeds: int = Field(5, ge=1, le=50)
    noise_scales: list[float] = Field([1.0], min_length=1, max_length=5)


@app.post("/api/experiments", status_code=201)
def create_experiment(q: ExperimentCreate, s: S, ws: W):
    if q.config.objective == "free_drift":
        raise HTTPException(422, "A comparison needs a scenario with guidance.")
    if any(not 0 < k <= 100 for k in q.noise_scales):
        raise HTTPException(422, "Noise scales must be above 0 and at most 100.")
    plan = [
        {"algorithm": a, "seed": q.config.seed + i, "noise_scale": k}
        for i in range(q.seeds)
        for k in q.noise_scales
        for a in dict.fromkeys(q.algorithms)
    ]
    if len(plan) * q.config.timing.duration_s / q.config.timing.control_step_s > 2_000_000:
        raise HTTPException(422, "This comparison is too large. Use fewer seeds or a shorter scenario.")
    e = ExperimentRow(
        workspace=ws, name=q.name, config=q.config.model_dump(mode="json"), model_version=MODEL_VERSION, plan=plan
    )
    s.add(e)
    s.flush()
    runs.log(s, ws, "experiment_created", f"Started comparison {q.name}", f"/guidance?experiment={e.id}")
    return experiment_out(s, e)


TRACE_POINTS = 240


def run_case(config: dict, case: dict) -> dict:
    d = {**config, "seed": case["seed"], "guidance": {**config["guidance"], "algorithm": case["algorithm"]}}
    sc = Scenario.model_validate(d)
    sim = Simulator(sc)
    sim.noise_scale = case["noise_scale"]
    h = sim.advance(10**6)
    m = summarize(
        h, sim.events, initial_mass=sc.chaser.mass_kg, guidance_ns=sim.guidance_ns, guidance_calls=sim.guidance_calls,
        j2=sc.dynamics.j2, drag=sc.dynamics.drag,
    )  # fmt: skip
    m.pop("phases", None)
    ix = COLUMNS.index
    idx = np.unique(np.linspace(0, len(h) - 1, TRACE_POINTS).astype(int))
    err = np.sqrt(sum((h[idx, ix(a)] - h[idx, ix(b)]) ** 2 for a, b in (("x", "rx"), ("y", "ry"), ("z", "rz"))))
    return {
        **case,
        "outcome": sim.outcome,
        "reasons": sim.outcome_reasons,
        "metrics": m,
        "trace": {"t": orbital.clean(h[idx, 0]), "error": orbital.clean(err)},
    }


@app.post("/api/experiments/{id_}/cases/{idx}")
def experiment_case(id_: str, idx: int, ws: W):
    with db.Session() as s, s.begin():
        e = owned(s, ExperimentRow, id_, ws, "Comparison")
        if not 0 <= idx < len(e.plan):
            raise HTTPException(404, "No such case.")
        old = s.get(CaseRow, (id_, idx))
        if old:
            return old.result
        config, case = e.config, e.plan[idx]
    result = run_case(config, case)
    with db.Session() as s, s.begin():
        if s.get(CaseRow, (id_, idx)) is None:
            s.add(CaseRow(experiment_id=id_, idx=idx, result=result))
    return result


AGGREGATES = (
    "rms_tracking_error_m", "rms_velocity_tracking_error_mps", "max_tracking_error_m", "settling_time_s", "delta_v_mps",
    "final_lateral_offset_m", "rms_estimation_error_m", "violation_count", "guidance_mean_us", "duration_s",
)  # fmt: skip


def experiment_out(s, e: ExperimentRow) -> dict:
    cases = {c.idx: c.result for c in s.scalars(select(CaseRow).where(CaseRow.experiment_id == e.id))}
    groups = []
    for a, k in dict.fromkeys((p["algorithm"], p["noise_scale"]) for p in e.plan):
        rs = [r for r in cases.values() if r["algorithm"] == a and r["noise_scale"] == k]
        stats = {}
        for key in AGGREGATES:
            v = [r["metrics"][key] for r in rs if r["metrics"].get(key) is not None]
            if v:
                sd = float(np.std(v, ddof=1)) if len(v) > 1 else None
                stats[key] = {"mean": float(np.mean(v)), "sd": sd, "min": min(v), "max": max(v), "n": len(v)}
        ok = ("docked", "rendezvous_achieved", "hold_complete")
        groups.append(
            {
                "algorithm": a,
                "noise_scale": k,
                "runs": len(rs),
                "succeeded": sum(r["outcome"] in ok for r in rs),
                "stats": stats,
            }
        )
    return {
        "id": e.id,
        "name": e.name,
        "config": e.config,
        "model_version": e.model_version,
        "created": e.created,
        "plan": e.plan,
        "completed": sorted(cases),
        "cases": [cases[i] for i in sorted(cases)],
        "groups": groups,
    }


@app.get("/api/experiments")
def list_experiments(s: S, ws: W):
    q = select(ExperimentRow).where(ExperimentRow.workspace == ws).order_by(ExperimentRow.created.desc()).limit(100)
    return [{"id": e.id, "name": e.name, "created": e.created, "cases": len(e.plan)} for e in s.scalars(q)]


@app.get("/api/experiments/{id_}")
def get_experiment(id_: str, s: S, ws: W):
    return experiment_out(s, owned(s, ExperimentRow, id_, ws, "Comparison"))


@app.delete("/api/experiments/{id_}", status_code=204)
def delete_experiment(id_: str, s: S, ws: W):
    e = owned(s, ExperimentRow, id_, ws, "Comparison")
    s.execute(delete(CaseRow).where(CaseRow.experiment_id == id_))
    s.delete(e)


# ---- orbital analysis, dashboard ------------------------------------------------------------------


@app.post("/api/orbital/propagate")
def orbital_propagate(q: orbital.PropagateRequest):
    return orbital.propagate(q)


@app.post("/api/orbital/convert")
def orbital_convert(q: orbital.ConvertRequest):
    return orbital.convert(q)


@app.get("/api/overview")
def overview(s: S, ws: W):
    act = s.scalars(select(ActivityRow).where(ActivityRow.workspace == ws).order_by(ActivityRow.id.desc()).limit(30))
    n_sc = len(s.scalars(select(ScenarioRow.id).where(ScenarioRow.workspace == ws)).all())
    return {
        "stats": {**runs.stats(s, ws), "scenarios": n_sc},
        "activity": [{"id": a.id, "at": a.at, "kind": a.kind, "text": a.text, "link": a.link} for a in act],
    }
