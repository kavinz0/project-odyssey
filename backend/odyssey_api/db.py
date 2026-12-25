"""Tables and engine. SQLite by default, PostgreSQL when DATABASE_URL is set."""

from __future__ import annotations

import os
import uuid
from datetime import UTC, datetime
from pathlib import Path

from sqlalchemy import JSON, Float, ForeignKey, Integer, LargeBinary, String, Text, create_engine, event, text
from sqlalchemy.orm import DeclarativeBase, Mapped, mapped_column, sessionmaker

ROOT = Path(__file__).resolve().parents[2]


def database_url() -> str:
    url = os.environ.get("DATABASE_URL", "").strip()
    if not url:
        if os.environ.get("VERCEL"):
            raise RuntimeError("DATABASE_URL is not set. Connect a PostgreSQL database to the project on Vercel.")
        folder = ROOT / "data"
        folder.mkdir(exist_ok=True)
        return f"sqlite:///{folder / 'odyssey.db'}"
    if url.startswith("postgres://"):
        url = "postgresql://" + url.removeprefix("postgres://")
    return url.replace("postgresql://", "postgresql+psycopg://", 1) if url.startswith("postgresql://") else url


def new_id() -> str:
    return uuid.uuid4().hex


def now() -> str:
    return datetime.now(UTC).isoformat(timespec="milliseconds")


class Base(DeclarativeBase):
    type_annotation_map = {dict: JSON, list: JSON}


class ScenarioRow(Base):
    __tablename__ = "scenarios"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    workspace: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(120))
    config: Mapped[dict]
    created: Mapped[str] = mapped_column(String(32), default=now)
    updated: Mapped[str] = mapped_column(String(32), default=now)


class RunRow(Base):
    __tablename__ = "runs"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    workspace: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(120))
    scenario_name: Mapped[str] = mapped_column(String(120))
    source: Mapped[str] = mapped_column(String(64), default="")  # preset or scenario id it came from
    config: Mapped[dict]  # exact scenario, kept even if the saved scenario changes later
    model_version: Mapped[str] = mapped_column(String(16))
    status: Mapped[str] = mapped_column(String(16), default="running")  # running, halted, finished
    outcome: Mapped[str | None] = mapped_column(String(32), default=None)
    outcome_reasons: Mapped[list] = mapped_column(default=list)
    algorithm: Mapped[str] = mapped_column(String(24))
    phase: Mapped[int] = mapped_column(Integer, default=0)
    t: Mapped[float] = mapped_column(Float, default=0.0)
    compute_s: Mapped[float] = mapped_column(Float, default=0.0)
    metrics: Mapped[dict | None] = mapped_column(default=None)
    commands: Mapped[list] = mapped_column(default=list)
    created: Mapped[str] = mapped_column(String(32), default=now)
    finished: Mapped[str | None] = mapped_column(String(32), default=None)


class SegmentRow(Base):
    __tablename__ = "segments"
    run_id: Mapped[str] = mapped_column(ForeignKey("runs.id", ondelete="CASCADE"), primary_key=True)
    idx: Mapped[int] = mapped_column(Integer, primary_key=True)
    t0: Mapped[float] = mapped_column(Float)  # engine time before the segment
    t1: Mapped[float] = mapped_column(Float)  # engine time after it
    rows: Mapped[int] = mapped_column(Integer)
    data: Mapped[bytes] = mapped_column(LargeBinary)
    checkpoint: Mapped[dict]


class ExperimentRow(Base):
    __tablename__ = "experiments"
    id: Mapped[str] = mapped_column(String(32), primary_key=True, default=new_id)
    workspace: Mapped[str] = mapped_column(String(64), index=True)
    name: Mapped[str] = mapped_column(String(120))
    config: Mapped[dict]
    model_version: Mapped[str] = mapped_column(String(16))
    plan: Mapped[list]  # [{algorithm, seed, noise_scale}]
    created: Mapped[str] = mapped_column(String(32), default=now)


class CaseRow(Base):
    __tablename__ = "experiment_cases"
    experiment_id: Mapped[str] = mapped_column(ForeignKey("experiments.id", ondelete="CASCADE"), primary_key=True)
    idx: Mapped[int] = mapped_column(Integer, primary_key=True)
    result: Mapped[dict]


class ActivityRow(Base):
    __tablename__ = "activity"
    id: Mapped[int] = mapped_column(Integer, primary_key=True, autoincrement=True)
    workspace: Mapped[str] = mapped_column(String(64), index=True)
    at: Mapped[str] = mapped_column(String(32), default=now)
    kind: Mapped[str] = mapped_column(String(32))
    text: Mapped[str] = mapped_column(Text)
    link: Mapped[str] = mapped_column(String(200), default="")


_url = database_url()
# Prepared statements belong to one connection. A connection pooler in front of PostgreSQL hands out another one each time.
_args = {"prepare_threshold": None} if _url.startswith("postgresql+psycopg:") else {}
engine = create_engine(_url, pool_pre_ping=True, connect_args=_args)
Session = sessionmaker(engine, expire_on_commit=False)

if engine.dialect.name == "sqlite":

    @event.listens_for(engine, "connect")
    def _pragmas(conn, _):
        cur = conn.cursor()
        cur.execute("PRAGMA foreign_keys=ON")
        cur.execute("PRAGMA journal_mode=WAL")
        cur.execute("PRAGMA synchronous=NORMAL")
        cur.execute("PRAGMA busy_timeout=5000")
        cur.close()


def init(on=engine) -> None:
    with on.begin() as con:
        if on.dialect.name == "postgresql":
            # Several servers can start at once. Only one may create the tables, the others wait and find them.
            con.execute(text("SELECT pg_advisory_xact_lock(7239001)"))
        Base.metadata.create_all(con)
