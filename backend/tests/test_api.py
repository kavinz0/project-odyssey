import csv
import io
import threading
from concurrent.futures import ThreadPoolExecutor
from datetime import UTC, datetime, timedelta

import numpy as np
import pytest
from fastapi.testclient import TestClient
from odyssey_api import db, library, runs
from odyssey_api.main import app
from odyssey_sim.engine import binary
from odyssey_sim.engine.columns import COLUMNS, INDEX
from odyssey_sim.engine.simulator import Simulator
from odyssey_sim.scenarios.presets import PRESETS
from pypdf import PdfReader
from sqlalchemy import create_engine, event

SHORT = "guidance-comparison"


@pytest.fixture(scope="module")
def c():
    with TestClient(app) as client:
        yield client


def config(key=SHORT, **sections):
    d = PRESETS[key].model_dump(mode="json")
    for k, v in sections.items():
        d[k] = {**d[k], **v} if isinstance(v, dict) else v
    return d


def start(c, **kw):
    r = c.post("/api/runs", json={"config": config(**kw)})
    assert r.status_code == 201, r.text
    return r.json()["id"]


def advance(c, rid, seconds, after=None):
    r = c.post(f"/api/runs/{rid}/advance", json={"seconds": seconds, "after": after})
    assert r.status_code == 200, r.text
    return binary.parse(r.content)


def finish(c, rid):
    for _ in range(20):
        head, _ = advance(c, rid, 6000)
        if head["status"]["done"]:
            return head
    raise AssertionError("run did not end")


def history(c, rid):
    return binary.parse(c.get(f"/api/runs/{rid}/history").content)


def test_segments_equal_one_direct_run(c):
    rid = start(c)
    parts = [advance(c, rid, s)[1] for s in (50, 130, 7, 400)]
    direct = Simulator(PRESETS[SHORT]).advance(587)
    assert np.array_equal(np.vstack(parts), direct, equal_nan=True)
    assert np.array_equal(history(c, rid)[1], direct, equal_nan=True)


def test_client_behind_gets_stored_rows_first(c):
    rid = start(c)
    advance(c, rid, 100)
    head, rows = advance(c, rid, 100, after=39.0)
    assert rows[0, 0] == 40.0 and rows[-1, 0] == 99.0 and head["status"]["t"] == 100.0


def test_command_rewinds_to_the_playhead_and_is_reproducible(c):
    rid = start(c)
    for _ in range(4):
        advance(c, rid, 100)
    r = c.post(
        f"/api/runs/{rid}/command", json={"kind": "set_guidance", "params": {"algorithm": "mpc"}, "t": 230.0}
    ).json()
    assert r["truncate_from"] == 230.0 and r["status"]["algorithm"] == "mpc"
    advance(c, rid, 170)
    got = history(c, rid)[1]
    sim = Simulator(PRESETS[SHORT])
    a = sim.advance(230)
    sim.command("set_guidance", {"algorithm": "mpc"})
    assert np.array_equal(got, np.vstack([a, sim.advance(170)]), equal_nan=True)


def test_commands_at_one_paused_playhead_all_apply(c):
    """The playhead is between steps, the engine is ahead of it, and the user gives two commands without moving."""
    rid = start(c)
    advance(c, rid, 300)
    for kind, params in (("sensor_outage", {"duration_s": 60}), ("set_guidance", {"algorithm": "mpc"})):
        r = c.post(f"/api/runs/{rid}/command", json={"kind": kind, "params": params, "t": 230.4}).json()
        assert r["truncate_from"] == 231.0
        advance(c, rid, 60)
    assert [k["kind"] for k in r["commands"]] == ["sensor_outage", "set_guidance"]
    titles = [e["title"] for e in r["events"]]
    assert any("Sensor outage" in t for t in titles) and any("Guidance changed" in t for t in titles)
    got = history(c, rid)[1]
    sim = Simulator(PRESETS[SHORT])
    a = sim.advance(231)
    sim.command("sensor_outage", {"duration_s": 60})
    sim.command("set_guidance", {"algorithm": "mpc"})
    assert np.array_equal(got, np.vstack([a, sim.advance(60)]), equal_nan=True)


def test_abort_after_the_engine_already_finished(c):
    rid = start(c)
    assert finish(c, rid)["status"]["outcome"] == "docked"
    r = c.post(f"/api/runs/{rid}/command", json={"kind": "abort", "t": 400.0}).json()
    assert r["status"]["done"] is False and r["run"]["metrics"] is None
    assert finish(c, rid)["status"]["outcome"] == "aborted"
    assert c.post(f"/api/runs/{rid}/command", json={"kind": "abort"}).status_code == 409


def test_results_csv_and_report(c):
    rid = start(c)
    finish(c, rid)
    run = c.get(f"/api/runs/{rid}").json()
    h = history(c, rid)[1]
    assert run["metrics"]["final_separation_m"] == h[-1, INDEX["range"]]
    rows = list(csv.reader(io.StringIO(c.get(f"/api/runs/{rid}/csv").text)))
    assert len(rows) == len(h) + 1 and len(rows[0]) == len(COLUMNS)
    assert float(rows[-1][INDEX["x"]]) == h[-1, INDEX["x"]]

    px = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=="
    body = {"images": [{"src": px, "caption": "View at contact"}], "author": "Test <b>author</b>"}
    rep = c.post(f"/api/runs/{rid}/report", json=body).json()
    assert [s["id"] for s in rep["sections"]][0] == "overview" and len(rep["sections"]) == 13
    pdf = c.post(f"/api/runs/{rid}/report.pdf", json=body)
    assert pdf.headers["content-type"] == "application/pdf"
    text = "\n".join(p.extract_text() for p in PdfReader(io.BytesIO(pdf.content)).pages)
    for want in ("PROJECT ODYSSEY", "Clohessy", "All must pass", "Test <b>author</b>", "Terminal Guidance System", rid):
        assert want in text, want
    few = c.post(f"/api/runs/{rid}/report", json={"sections": ["overview", "docking"]}).json()
    assert [s["id"] for s in few["sections"]] == ["overview", "docking"]


@pytest.mark.parametrize("key", list(PRESETS))
def test_every_preset_produces_a_report(c, key):
    r = c.post("/api/runs", json={"config": config(key), "source": key})
    finish(c, r.json()["id"])
    pdf = c.post(f"/api/runs/{r.json()['id']}/report.pdf", json={})
    assert pdf.status_code == 200 and len(PdfReader(io.BytesIO(pdf.content)).pages) >= 4


def test_report_of_an_unfinished_run(c):
    rid = start(c)
    assert c.post(f"/api/runs/{rid}/report.pdf", json={}).status_code == 200
    advance(c, rid, 60)
    assert c.post(f"/api/runs/{rid}/report.pdf", json={}).status_code == 200


def test_scenarios_and_validation(c):
    r = c.post("/api/scenarios", json=config(name="Mine")).json()
    assert c.get(f"/api/scenarios/{r['id']}").json()["config"]["name"] == "Mine"
    c.put(f"/api/scenarios/{r['id']}", json=config(name="Changed"))
    assert "Changed" in [s["name"] for s in c.get("/api/scenarios").json()]
    assert c.delete(f"/api/scenarios/{r['id']}").status_code == 204
    assert c.get(f"/api/scenarios/{r['id']}").status_code == 404
    bad = c.post("/api/scenarios/validate", json=config(guidance={"hold_distance_m": 10})).json()
    assert not bad["valid"] and bad["problems"][0]["path"] == "guidance"
    assert "alignment hold" in bad["problems"][0]["message"]
    assert c.post("/api/scenarios", json={"name": ""}).status_code == 422


def test_guided_preview_flies_the_first_minutes(c):
    cfg = config("guidance-comparison")
    before = len(c.get("/api/runs").json())
    head, rows = binary.parse(c.post("/api/scenarios/preview?guided=true", json=cfg).content)
    t, orient = rows[:, INDEX["t"]], rows[:, INDEX["orient"]]
    assert 590 <= t[-1] <= 610
    # The chaser starts with its initial attitude error and turns to the target on its own.
    assert orient[0] > 20 and orient[-1] < 1
    # Nothing is stored.
    assert len(c.get("/api/runs").json()) == before


def test_preview_matches_format(c):
    head, rows = binary.parse(c.post("/api/scenarios/preview", json=config("full-mission")).content)
    assert rows[0, INDEX["x"]] == pytest.approx(-300) and head["meta"]["period"] == pytest.approx(rows[-1, 0], rel=0.01)


def test_workspaces_are_separate(c):
    rid = start(c)
    other = {"X-Odyssey-Workspace": "a" * 32}
    assert c.get(f"/api/runs/{rid}", headers=other).status_code == 404
    assert c.delete(f"/api/runs/{rid}", headers=other).status_code == 404
    assert c.get("/api/runs", headers=other).json() == []
    assert c.get("/api/runs", headers={"X-Odyssey-Workspace": "../etc"}).status_code == 400


def test_experiment_is_aggregated_from_real_cases(c):
    e = c.post("/api/experiments", json={"config": config(), "algorithms": ["lqr", "proportional"], "seeds": 3}).json()
    assert len(e["plan"]) == 6 and e["groups"][0]["runs"] == 0
    for i in range(6):
        assert c.post(f"/api/experiments/{e['id']}/cases/{i}").status_code == 200
    e = c.get(f"/api/experiments/{e['id']}").json()
    g = {x["algorithm"]: x for x in e["groups"]}
    assert g["lqr"]["runs"] == 3 and g["lqr"]["stats"]["rms_tracking_error_m"]["n"] == 3
    assert (
        g["lqr"]["stats"]["rms_tracking_error_m"]["mean"] < g["proportional"]["stats"]["rms_tracking_error_m"]["mean"]
    )
    assert c.post(f"/api/experiments/{e['id']}/cases/99").status_code == 404


def test_orbital_tools(c):
    r = c.post("/api/orbital/propagate", json={"integrator": "rk4", "step_s": 10, "orbits": 2}).json()
    assert max(r["series"]["kepler_error"]) < 1 and max(map(abs, r["series"]["energy_error"])) < 1e-8
    s = c.post(
        "/api/orbital/convert", json={"orbit": {"altitude_m": 420000, "inclination_deg": 0, "eccentricity": 0}}
    ).json()
    assert s["elements"]["raan"] is None and s["elements"]["kind"] == "circular equatorial"
    back = c.post("/api/orbital/convert", json=s["eci"]).json()
    assert back["elements"]["a"] == pytest.approx(s["elements"]["a"])
    assert (
        c.post("/api/orbital/convert", json={"position_m": [7e6, 0, 0], "velocity_mps": [1, 0, 0]}).status_code == 422
    )
    assert c.post("/api/orbital/convert", json={}).status_code == 422


def test_overview_counts_only_real_runs(c):
    ws = {"X-Odyssey-Workspace": "b" * 32}
    assert c.get("/api/overview", headers=ws).json()["stats"] == {
        "total_runs": 0, "finished": 0, "docked": 0, "failed": 0, "mean_duration_s": None, "scenarios": 0,
    }  # fmt: skip
    c.post("/api/runs", json={"config": config()}, headers=ws)
    o = c.get("/api/overview", headers=ws).json()
    assert o["stats"]["total_runs"] == 1 and o["activity"][0]["kind"] == "run_started"


def test_self_checks_pass_and_library_is_complete(c):
    v = c.get("/api/validation").json()
    assert v["ok"], v["checks"]
    for e in library.entries().values():
        assert e["doi"] and e["title"] and e["authors"] and e["year"]
        assert library.full(e["key"])


def test_delete_run_removes_history(c):
    rid = start(c)
    advance(c, rid, 50)
    assert c.delete(f"/api/runs/{rid}").status_code == 204
    assert c.get(f"/api/runs/{rid}/history").status_code == 404


def launched(rid, days_ago):
    with db.Session.begin() as s:
        when = datetime.now(UTC) - timedelta(days=days_ago)
        s.get(db.RunRow, rid).created = when.isoformat(timespec="milliseconds")


def test_a_launch_deletes_flights_that_are_too_old(c, monkeypatch):
    monkeypatch.setattr(runs, "KEEP_DAYS", 30)
    old, recent = start(c), start(c)
    advance(c, old, 50)
    launched(old, 30.01)
    launched(recent, 29.99)
    # The launch of any visitor cleans up, so flights of browsers that never come back go too.
    other = c.post("/api/runs", json={"config": config()}, headers={"X-Odyssey-Workspace": "b" * 32})
    assert other.status_code == 201
    assert c.get(f"/api/runs/{old}").status_code == 404
    assert c.get(f"/api/runs/{recent}").status_code == 200
    with db.Session() as s:
        assert s.get(db.SegmentRow, (old, 0)) is None
    links = [a["link"] for a in c.get("/api/overview").json()["activity"]]
    assert any(recent in x for x in links)
    assert not any(old in x for x in links)


def test_flights_are_kept_without_a_limit(c):
    assert runs.KEEP_DAYS is None
    rid = start(c)
    launched(rid, 4000)
    start(c)
    assert c.get(f"/api/runs/{rid}").status_code == 200


def test_the_server_tells_how_long_flights_are_kept(c, monkeypatch):
    assert c.get("/api/health").json()["keep_days"] is None
    monkeypatch.setattr(runs, "KEEP_DAYS", 30)
    assert c.get("/api/health").json()["keep_days"] == 30


def test_the_limit_is_read_from_the_setting():
    assert runs.days("") is None
    assert runs.days("30") == 30
    for wrong in ("0", "-1", "a month"):  # 0 would delete everything
        with pytest.raises(ValueError, match="ODYSSEY_KEEP_DAYS"):
            runs.days(wrong)


def test_bad_images_and_large_bodies(c):
    rid = start(c)
    r = c.post(f"/api/runs/{rid}/report.pdf", json={"images": [{"src": "file:///etc/passwd"}]})
    assert r.status_code == 422
    broken = {"images": [{"src": "data:image/png;base64,AAAA"}]}
    assert c.post(f"/api/runs/{rid}/report.pdf", json=broken).status_code == 422
    # Without a length header the size is only known while reading.
    big = (b" " * 1_000_000 for _ in range(14))
    r = c.post("/api/scenarios/validate", content=big, headers={"Content-Type": "application/json"})
    assert r.status_code == 413


@pytest.mark.parametrize(
    ("section", "values"),
    [
        ("relative", {"position_m": [1e300, 0, 0]}),
        ("relative", {"velocity_mps": [0, -1e300, 0]}),
        ("target", {"attitude_offset_deg": [1e300, 0, 0]}),
        ("target", {"residual_rate_dps": [0, 0, 1e300]}),
        ("chaser", {"initial_attitude_error_deg": [0, 1e300, 0]}),
        ("chaser", {"inertia_kgm2": [0, 1, 1]}),
        ("chaser", {"mass_kg": 1e300}),
    ],
)
def test_extreme_values_are_refused_with_a_reason(c, section, values):
    r = c.post("/api/runs", json={"config": config(**{section: values})})
    assert r.status_code == 422
    assert r.json()["problems"][0]["path"].startswith(f"config.{section}")


def test_overflow_is_reported_not_raised(c):
    d = config()
    d["guidance"]["algorithm"] = "lqr"
    d["guidance"]["lqr"]["position_scale_m"] = 1e200
    r = c.post("/api/runs", json={"config": d})
    assert r.status_code == 422 and r.json()["detail"]


def test_unknown_runs_leave_no_trace(c):
    before = len(runs._locks)
    for i in range(300):
        assert c.post(f"/api/runs/{i:032x}/advance", json={}).status_code == 404
    assert len(runs._locks) == before


def test_changes_are_committed_before_the_response(c):
    """Otherwise a client that reloads a list right after a change can still see the old state."""
    log = []

    async def spy(scope, receive, send):
        async def watched(message):
            if message["type"] == "http.response.start":
                log.append("response")
            await send(message)

        await app(scope, receive, watched)

    def committed(_):
        log.append("commit")

    event.listen(db.engine, "commit", committed)
    try:
        client = TestClient(spy)  # without the lifespan: the module fixture has started the application
        sid = client.post("/api/scenarios", json=config()).json()["id"]
        assert log == ["commit", "response"]
        log.clear()
        assert client.delete(f"/api/scenarios/{sid}").status_code == 204
        assert log == ["commit", "response"]
    finally:
        event.remove(db.engine, "commit", committed)


postgres = pytest.mark.skipif(db.engine.dialect.name != "postgresql", reason="needs ODYSSEY_TEST_POSTGRES")


@pytest.mark.skipif(db.engine.dialect.name != "sqlite", reason="PostgreSQL locks the row, see the next tests")
def test_two_processes_on_one_run_give_a_conflict(c, monkeypatch):
    """SQLite has no row locks. Between processes the segment key decides, and the loser is told to retry."""
    rid = start(c)
    real = runs.simulator_at_end

    def slow(s, run):
        sim, idx = real(s, run)
        monkeypatch.setattr(runs, "simulator_at_end", real)
        with db.Session() as other, other.begin():  # the other process stores the same segment first
            runs.advance(other, other.get(db.RunRow, rid), 50)
        return sim, idx

    monkeypatch.setattr(runs, "simulator_at_end", slow)
    r = c.post(f"/api/runs/{rid}/advance", json={"seconds": 50, "after": None})
    assert r.status_code == 409, r.text
    advance(c, rid, 50)
    _, h = history(c, rid)
    assert np.array_equal(h[:, 0], np.arange(100))


@postgres
def test_several_servers_on_one_run_take_turns(c, monkeypatch):
    """Servers do not share the locks in memory. The row lock makes the second request continue where the first ended."""
    rid = start(c)
    monkeypatch.setattr(runs, "lock", lambda _: threading.Lock())
    with ThreadPoolExecutor(4) as pool:
        codes = list(pool.map(lambda _: c.post(f"/api/runs/{rid}/advance", json={"seconds": 50}).status_code, range(4)))
    assert codes == [200] * 4
    t = history(c, rid)[1][:, 0]
    assert np.array_equal(t, np.arange(200.0))  # every step once, none missing


@postgres
def test_several_launches_can_clean_up_at_once(c, monkeypatch):
    monkeypatch.setattr(runs, "KEEP_DAYS", 30)
    old = [start(c) for _ in range(8)]
    for rid in old:
        launched(rid, 31)
    with ThreadPoolExecutor(6) as pool:
        codes = list(pool.map(lambda _: c.post("/api/runs", json={"config": config()}).status_code, range(6)))
    assert codes == [201] * 6
    assert {c.get(f"/api/runs/{rid}").status_code for rid in old} == {404}


@postgres
def test_several_servers_can_start_on_an_empty_database(fresh_database):
    engines = [create_engine(fresh_database.replace("postgresql://", "postgresql+psycopg://")) for _ in range(6)]
    with ThreadPoolExecutor(6) as pool:
        list(pool.map(db.init, engines))


@postgres
def test_text_that_the_database_refuses_is_an_input_error(c):
    r = c.post("/api/runs", json={"config": config(), "name": "a\x00b"})
    assert r.status_code == 422 and r.json()["detail"]
    assert c.get("/api/runs/a%00b").status_code == 422


def test_large_responses_arrive_in_pieces(c):
    """Hosts that run the API as a function refuse a single block above 4.5 MB, but not a response in pieces."""
    rid = start(c, key="simple-rendezvous")
    finish(c, rid)
    sizes, headers = [], {}

    async def spy(scope, receive, send):
        async def watched(m):
            if m["type"] == "http.response.start":
                headers.update(m["headers"])
            else:
                sizes.append(len(m.get("body", b"")))
            await send(m)

        await app(scope, receive, watched)

    client = TestClient(spy)
    whole = client.get(f"/api/runs/{rid}/history", headers={"accept-encoding": "identity"})
    assert sum(sizes) == len(whole.content) > 2_000_000 and max(sizes) <= 1_000_000
    assert b"content-length" not in headers
    assert len(binary.parse(whole.content)[1]) > 1000
    sizes.clear(), headers.clear()
    assert client.get("/api/health").status_code == 200
    assert b"content-length" in headers and len(sizes) == 1
