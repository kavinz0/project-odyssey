import math

import numpy as np
import pytest
from odyssey_sim.attitude import rigid_body
from odyssey_sim.constraints import monitor
from odyssey_sim.docking import geometry as geo
from odyssey_sim.docking import phases as ph
from odyssey_sim.docking.phases import Phase, Signals
from odyssey_sim.engine.simulator import contact_conditions
from odyssey_sim.frames import quaternion as qt
from odyssey_sim.scenarios.schema import APPROACH_DIRECTIONS, Scenario

Z = (0.0, 0.0, 0.0)


def mated(axis="v_bar_behind", gap=5.0, lateral=(0, 0, 0), tilt=(0, 0, 0), rate=(0, 0, 0), wc=Z, wt=Z):
    u = np.array(APPROACH_DIRECTIONS[axis])
    q_t = geo.nominal_target_attitude(tuple(u))
    q_c = qt.multiply(geo.docked_attitude(q_t), qt.from_rotation_vector([math.radians(a) for a in tilt]))
    # lateral is applied at the port, so remove the shift the tilt causes at the chaser's own port
    arm = np.array(qt.rotate(q_c, (3.55, 0, 0)))
    rho = u * (6.7 + gap) + np.array(lateral, float) - arm
    return geo.port_geometry(tuple(rho), tuple(rate), q_c, wc, q_t, wt, 3.55, 6.7)


@pytest.mark.parametrize("axis", list(APPROACH_DIRECTIONS))
def test_perfect_alignment_on_every_axis(axis):
    g = mated(axis)
    assert g.gap == pytest.approx(5) and g.lateral == pytest.approx(0, abs=1e-12)
    assert g.orientation_error == pytest.approx(0, abs=1e-7) and g.roll_error == pytest.approx(0, abs=1e-12)


def test_offsets_and_speeds_are_measured_at_the_ports():
    g = mated(lateral=(0.3, 0, 0.4), rate=(0.01, 0.05, 0))
    assert g.lateral == pytest.approx(0.5) and g.closing_speed == pytest.approx(0.05)
    assert g.lateral_speed == pytest.approx(0.01)
    # Rotation alone moves the port: 0.01 rad/s about z with a 3.55 m arm.
    g = mated(wc=(0, 0, 0.01))
    assert g.lateral_speed == pytest.approx(0.0355) and g.angular_rate == pytest.approx(0.01)


def test_orientation_and_roll_are_separated():
    g = mated(tilt=(7, 0, 0))
    assert math.degrees(abs(g.roll_error)) == pytest.approx(7) and g.orientation_error == pytest.approx(
        0, abs=1e-6
    )
    g = mated(tilt=(0, 0, 4))
    assert math.degrees(g.orientation_error) == pytest.approx(4) and g.roll_error == pytest.approx(
        0, abs=1e-9
    )


def test_gap_rate_matches_finite_difference_with_a_rotating_target():
    w = np.array([0, 0, 0.004])
    rate = np.array([0.02, 0.05, -0.01])
    u0 = APPROACH_DIRECTIONS["v_bar_behind"]
    q0 = geo.nominal_target_attitude(u0)
    qc = geo.docked_attitude(q0)

    def at(t):
        q_t = qt.multiply(qt.from_rotation_vector(w * t), q0)
        rho = np.array([1.0, -25.0, 0.5]) + rate * t
        return geo.port_geometry(tuple(rho), tuple(rate), qc, Z, q_t, tuple(w), 3.55, 6.7)

    h = 0.01
    assert at(0).closing_speed == pytest.approx(-(at(h).gap - at(-h).gap) / (2 * h), abs=1e-7)
    lat = (np.array(at(h).lateral_vector) - np.array(at(-h).lateral_vector)) / (2 * h)
    axis_part = lat @ np.array(at(0).axis)
    perp = np.linalg.norm(lat - axis_part * np.array(at(0).axis))
    assert at(0).lateral_speed == pytest.approx(perp, abs=1e-3)


# ---- contact validation ---------------------------------------------------------------------------

SC = Scenario()
GOOD = dict(gap=0.0, rate=(0, 0.06, 0))


def failed(nav=0.05, **kw):
    return [n for n, ok, _ in contact_conditions(SC, mated(**{**GOOD, **kw}), nav) if not ok]


def test_valid_contact_passes_every_rule():
    assert failed() == []


@pytest.mark.parametrize(
    "kw,rule",
    [
        (dict(lateral=(0.2, 0, 0)), "Lateral offset"),
        (dict(rate=(0, 0.3, 0)), "Closing speed"),
        (dict(rate=(0, 0.005, 0)), "Capture speed"),
        (dict(rate=(0.08, 0.06, 0)), "Lateral speed"),
        (dict(tilt=(0, 0, 5)), "Orientation error"),
        (dict(tilt=(5, 0, 0)), "Roll error"),
        (dict(wc=(0, math.radians(0.5), 0)), "Angular rate"),
        (dict(nav=2.0), "Navigation 3-sigma"),
    ],
)
def test_each_broken_condition_is_named(kw, rule):
    assert rule in failed(**kw)


# ---- state machine --------------------------------------------------------------------------------


def sig(**kw):
    return Signals(objective=kw.pop("objective", "dock"), **kw)


def test_nominal_sequence():
    steps = [
        (Phase.INACTIVE, sig(), Phase.INITIALIZING),
        (Phase.INITIALIZING, sig(navigation_ready=True), Phase.RENDEZVOUS),
        (Phase.RENDEZVOUS, sig(at_hold_point=True), Phase.APPROACH),
        (Phase.APPROACH, sig(at_alignment_point=True), Phase.ALIGNMENT),
        (Phase.ALIGNMENT, sig(alignment_checks=(("a", True),), alignment_sustained=True), Phase.VALIDATION),
        (Phase.VALIDATION, sig(contact=True, contact_checks=(("a", True, ""),)), Phase.COMPLETED),
    ]
    for start, s, want in steps:
        tr = ph.evaluate(start, s)
        assert tr.to == want
        ph.check_allowed(start, tr.to)


def test_nothing_happens_without_the_condition():
    for p in Phase:
        if p != Phase.INACTIVE:
            assert ph.evaluate(p, sig()) is None
    assert ph.evaluate(Phase.INACTIVE, sig(objective="free_drift")) is None


def test_success_needs_contact_data_and_no_violation():
    assert ph.evaluate(Phase.VALIDATION, sig(contact=True)).to == Phase.FAILED
    bad = sig(contact=True, contact_checks=(("a", True, ""),), active_violation="Corridor exceeded")
    tr = ph.evaluate(Phase.VALIDATION, bad)
    assert tr.to == Phase.FAILED and tr.failed == ["Corridor exceeded"]


def test_failure_lists_every_broken_rule():
    c = (("a", False, "too fast"), ("b", True, "fine"), ("c", False, "off axis"))
    assert ph.evaluate(Phase.VALIDATION, sig(contact=True, contact_checks=c)).failed == [
        "too fast",
        "off axis",
    ]


def test_aborts():
    active = (Phase.INITIALIZING, Phase.RENDEZVOUS, Phase.APPROACH, Phase.ALIGNMENT, Phase.VALIDATION)
    for p in active:
        assert ph.evaluate(p, sig(abort_requested="op")).to == Phase.ABORTED
        assert ph.evaluate(p, sig(state_valid=False)).to == Phase.ABORTED
        assert ph.evaluate(p, sig(active_violation="x", abort_on_violation=True)).to == Phase.ABORTED
        assert ph.evaluate(p, sig(active_violation="x")) is None
    for p in (Phase.COMPLETED, Phase.FAILED, Phase.ABORTED):
        assert ph.evaluate(p, sig(abort_requested="op")) is None


def test_early_contact_fails_and_illegal_moves_raise():
    assert ph.evaluate(Phase.APPROACH, sig(contact=True)).to == Phase.FAILED
    with pytest.raises(RuntimeError):
        ph.check_allowed(Phase.RENDEZVOUS, Phase.VALIDATION)


# ---- constraints ----------------------------------------------------------------------------------


def test_constraint_checks_apply_only_in_their_phase():
    g = mated(gap=50, lateral=(30, 0, 0))
    far = {c.name: c for c in monitor.evaluate(SC, Phase.RENDEZVOUS, 60, g, 0.1, 1e-5)}
    assert far["corridor"].ok and math.isnan(far["corridor"].usage)
    assert not far["keep_out"].ok and "below the minimum" in far["keep_out"].explain()
    near = {c.name: c for c in monitor.evaluate(SC, Phase.APPROACH, 60, g, 0.1, 1e-5)}
    assert not near["corridor"].ok and near["corridor"].usage > 1 and near["keep_out"].ok


# ---- attitude -------------------------------------------------------------------------------------


def test_free_rotation_conserves_energy_and_momentum():
    I = (9000.0, 13500.0, 11000.0)
    q, w = qt.IDENTITY, (0.02, -0.05, 0.03)
    e0 = rigid_body.rotational_energy(w, I)
    L0 = np.array(qt.rotate(q, [i * c for i, c in zip(I, w, strict=True)]))
    for _ in range(600):
        q, w = rigid_body.step(q, w, (0, 0, 0), I, 1.0)
    assert rigid_body.rotational_energy(w, I) == pytest.approx(e0, rel=1e-6)
    L1 = np.array(qt.rotate(q, [i * c for i, c in zip(I, w, strict=True)]))
    assert np.allclose(L1, L0, rtol=2e-3)


def test_attitude_control_settles_within_torque_and_rate_limits():
    I, qd = (9000.0, 13500.0, 13500.0), qt.IDENTITY
    q, w = qt.from_rotation_vector((0.3, 1.2, -0.8)), (0, 0, 0)
    peak = 0.0
    for _ in range(400):
        tq, _ = rigid_body.control_torque(q, w, qd, (0, 0, 0), I, 140.0, math.radians(1))
        assert max(map(abs, tq)) <= 140.0
        q, w = rigid_body.step(q, w, tq, I, 1.0)
        peak = max(peak, math.sqrt(sum(c * c for c in w)))
    assert peak < math.radians(1.15)
    assert np.linalg.norm(qt.rotation_vector(q)) < math.radians(0.05)
