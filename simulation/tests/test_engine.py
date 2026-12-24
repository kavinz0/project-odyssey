"""Whole missions through the engine: outcomes, reproducibility, checkpoints, commands and failure handling."""

import json
from pathlib import Path

import numpy as np
import pytest
from odyssey_sim import MODEL_VERSION
from odyssey_sim.engine.columns import COLUMNS
from odyssey_sim.engine.columns import INDEX as I
from odyssey_sim.engine.metrics import summarize
from odyssey_sim.engine.simulator import Simulator
from odyssey_sim.guidance.laws import LAWS
from odyssey_sim.scenarios.presets import PRESETS
from odyssey_sim.scenarios.schema import Scenario
from pydantic import ValidationError


def variant(preset, **sections):
    d = PRESETS[preset].model_dump()
    for k, v in sections.items():
        d[k] = {**d[k], **v} if isinstance(v, dict) else v
    return Scenario(**d)


def fly(sc, steps=10**6):
    s = Simulator(sc)
    return s, s.advance(steps)


SHORT = "guidance-comparison"

EXPECTED = {
    "full-mission": "docked",
    "relative-ellipse": "propagation_complete",
    "separation": "propagation_complete",
    "navigation-noise": "hold_complete",
    "guidance-comparison": "docked",
    "simple-rendezvous": "rendezvous_achieved",
    "constraint-demo": "docking_failed",
    "r-bar": "docked",
    "model-limits": "propagation_complete",
}


@pytest.mark.parametrize("key", list(PRESETS))
def test_presets_end_as_described(key):
    s, h = fly(PRESETS[key])
    assert s.outcome == EXPECTED[key], s.outcome_reasons
    assert np.all(np.isfinite(h[:, : I["ex"]]))
    assert np.all(np.diff(h[:, 0]) > 0)


@pytest.mark.parametrize("law", list(LAWS))
def test_every_law_docks_the_comparison_case(law):
    s, h = fly(variant(SHORT, guidance={"algorithm": law}))
    assert s.outcome == "docked", s.outcome_reasons
    m = summarize(h, s.events, initial_mass=6500)
    assert m["violation_count"] == 0 and m["rms_tracking_error_m"] < 1.0


def test_same_input_gives_identical_output():
    a, b = fly(PRESETS[SHORT])[1], fly(PRESETS[SHORT])[1]
    assert np.array_equal(a, b, equal_nan=True)
    c = fly(variant(SHORT, seed=2))[1]
    assert not np.array_equal(a[:100], c[:100], equal_nan=True)


@pytest.mark.parametrize("law", list(LAWS))
def test_checkpoints_through_json_change_nothing(law):
    sc = variant(SHORT, guidance={"algorithm": law})
    whole = fly(sc, 600)[1]
    parts, s = [], Simulator(sc)
    for _ in range(6):
        parts.append(s.advance(100))
        s = Simulator.restore(sc, json.loads(json.dumps(s.checkpoint())))
    assert np.array_equal(whole, np.vstack(parts), equal_nan=True)


def test_sensor_noise_is_the_same_for_every_guidance_law():
    def noise(law):
        h = fly(variant(SHORT, guidance={"algorithm": law}), 200)[1]
        scale = np.hypot(0.03, 0.001 * h[:, I["range"]])  # noise grows with range, which does differ
        return (h[:, I["mx"]] - h[:, I["x"]]) / scale

    assert np.allclose(noise("lqr"), noise("proportional"), equal_nan=True, atol=1e-9)


def test_free_drift_matches_kepler_and_cw():
    s, h = fly(PRESETS["relative-ellipse"])
    err = np.linalg.norm(h[:, [I["x"], I["y"], I["z"]]] - h[:, [I["cwpx"], I["cwpy"], I["cwpz"]]], axis=1)
    assert err.max() < 6  # second-order terms at about 1 km, two orbits
    m = summarize(h, s.events, initial_mass=6500)
    assert m["energy_drift"] < 1e-10 and m["momentum_drift"] < 1e-10
    assert m["delta_v_mps"] == 0 and m["mean_nees"] is None


def test_result_does_not_depend_on_the_integrator():
    base = PRESETS["relative-ellipse"]
    end = {}
    for method, h in (("rk4", 5.0), ("dopri54", 5.0), ("verlet", 0.5)):
        sc = base.model_copy(
            update={"dynamics": base.dynamics.model_copy(update={"integrator": method, "max_step_s": h})}
        )
        end[method] = fly(sc)[1][-1, I["x"] : I["z"] + 1]
    assert np.allclose(end["rk4"], end["dopri54"], atol=1e-3)
    assert np.allclose(end["rk4"], end["verlet"], atol=0.05)


def test_contact_is_located_between_control_steps():
    s, h = fly(PRESETS[SHORT])
    assert abs(h[-1, I["gap"]]) < 2e-3
    assert h[-2, I["gap"]] > 0


def test_excessive_speed_fails_with_reason():
    s, _ = fly(variant(SHORT, guidance={"contact_speed_mps": 0.2}, constraints={"speed_limit_base_mps": 0.5}))
    assert s.outcome == "docking_failed"
    assert any("Closing speed" in r for r in s.outcome_reasons)


def test_misaligned_target_never_reports_success():
    sc = variant(SHORT, docking={"orientation_tolerance_deg": 0.01}, timing={"duration_s": 1200})
    s, h = fly(sc)
    assert s.outcome == "incomplete" and "Alignment" in s.outcome_reasons[0]
    assert h[:, I["phase"]].max() <= 4


def test_abort_policy_and_pause_policy():
    tight = {"corridor_half_angle_deg": 0.05, "corridor_radius_m": 0.02}
    s, h = fly(variant(SHORT, constraints={**tight, "policy": "abort"}))
    assert s.outcome == "aborted" and "corridor" in s.outcome_reasons[0].lower()
    assert h[-1, I["range"]] > h[h[:, I["phase"]] == 7][0, I["range"]]  # it moves away

    s, h = fly(variant(SHORT, constraints={**tight, "policy": "pause"}))
    assert s.halted and not s.done
    frozen = s.t
    assert len(s.advance(100)) == 0 and s.t == frozen
    s.command("acknowledge")
    assert len(s.advance(5)) == 5


def test_operator_abort_guidance_change_and_outage():
    s = Simulator(PRESETS[SHORT])
    s.advance(300)
    s.command("set_guidance", {"algorithm": "mpc"})
    s.advance(50)
    assert s.law.name == "mpc"
    s.command("sensor_outage", {"duration_s": 30})
    out = s.advance(40)
    assert np.all(out[:29, I["mstat"]] == 3) and out[28, I["sx"]] > out[0, I["sx"]]
    s.command("abort")
    s.advance(10**6)
    assert s.outcome == "aborted" and "operator" in s.outcome_reasons[0]
    with pytest.raises(ValueError):
        s.command("abort")


def test_bad_commands_are_rejected():
    s = Simulator(PRESETS[SHORT])
    for kind, p in (
        ("set_guidance", {"algorithm": "magic"}),
        ("set_noise_scale", {"scale": -1}),
        ("launch", {}),
    ):
        with pytest.raises(ValueError):
            s.command(kind, p)


def test_long_outage_raises_navigation_violation():
    s = Simulator(variant(SHORT, constraints={"max_navigation_3sigma_m": 1.0, "policy": "abort"}))
    s.advance(300)
    s.command("sensor_outage", {"duration_s": 3000})
    s.advance(10**6)
    assert s.outcome == "aborted" and "Navigation" in s.outcome_reasons[0]


def test_non_finite_estimate_aborts():
    s = Simulator(PRESETS[SHORT])
    s.advance(200)
    s.filter.x[0] = np.nan
    s.filter.update = lambda m: __import__("odyssey_sim.estimation.kalman", fromlist=["x"]).UpdateResult(2)
    s.advance(1)
    assert s.phase == 7


def test_record_every_only_thins_the_output():
    full = fly(PRESETS[SHORT], 500)[1]
    thin = fly(variant(SHORT, timing={"record_every": 5}), 500)[1]
    assert np.array_equal(full[::5], thin, equal_nan=True)


@pytest.mark.parametrize(
    "section,value",
    [
        ("orbit", {"altitude_m": 200_000, "eccentricity": 0.05}),
        ("relative", {"position_m": (0, -5.0, 0)}),
        ("guidance", {"hold_distance_m": 10.0}),
        ("docking", {"min_closing_speed_mps": 0.5}),
        ("navigation", {"sensor": "range_bearing", "estimator": "raw"}),
        ("timing", {"control_step_s": 10.0}),
        ("navigation", {"sigma_position_m": -1}),
    ],
)
def test_inconsistent_scenarios_are_rejected(section, value):
    with pytest.raises(ValidationError):
        variant(SHORT, **{section: value})


@pytest.mark.slow
def test_docking_success_rate_over_seeds():
    """One run proves little. Twenty noise realisations of the comparison case must nearly all dock."""
    ok = sum(fly(variant(SHORT, seed=s))[0].outcome == "docked" for s in range(20))
    assert ok >= 19


def test_client_fixture_matches_engine():
    """The TypeScript tests compare against this file. After an engine change: scripts/export_fixtures.py."""
    path = Path(__file__).parents[2] / "frontend/tests/fixtures/engine.json"
    data = json.loads(path.read_text())
    assert data["columns"] == list(COLUMNS)
    assert data["model_version"] == MODEL_VERSION
