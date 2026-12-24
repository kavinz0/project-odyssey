import math

import numpy as np
import pytest
from odyssey_sim.guidance import laws, planner
from odyssey_sim.guidance.qp import QpSolver
from odyssey_sim.guidance.reference import Reference
from odyssey_sim.relative_motion import cw
from odyssey_sim.scenarios.schema import Scenario
from scipy.optimize import lsq_linear, minimize

N = 1.13e-3


def test_qp_matches_bounded_least_squares():
    gen = np.random.default_rng(2)
    M, b = gen.normal(size=(30, 12)), gen.normal(size=30) * 3
    want = lsq_linear(M, b, (-0.2, 0.3), tol=1e-12).x
    got = QpSolver(M.T @ M, np.eye(12)).solve(
        -M.T @ b, np.full(12, -0.2), np.full(12, 0.3), eps=1e-8, max_iter=5000
    )
    assert got.converged and np.allclose(got.x, want, atol=1e-5)


def test_qp_with_general_constraints_matches_slsqp():
    gen = np.random.default_rng(4)
    L = gen.normal(size=(5, 5))
    P, q = L @ L.T + np.eye(5), gen.normal(size=5) * 5
    A, u = gen.normal(size=(7, 5)), np.ones(7) * 0.4
    ref = minimize(
        lambda x: 0.5 * x @ P @ x + q @ x,
        np.zeros(5),
        jac=lambda x: P @ x + q,
        constraints={"type": "ineq", "fun": lambda x: u - A @ x, "jac": lambda x: -A},
        method="SLSQP",
        options={"ftol": 1e-14, "maxiter": 500},
    )
    got = QpSolver(P, A).solve(q, np.full(7, -1e6), u, eps=1e-8, max_iter=5000)
    assert np.allclose(got.x, ref.x, atol=1e-4)
    assert np.all(A @ got.x <= u + 1e-5)


def test_lqr_gain_stabilises_clohessy_wiltshire():
    K = laws.lqr_gain(N, 0.5, 0.05, 0.004)
    a, b = cw.system_matrices(N)
    assert np.linalg.eigvals(a).real.max() >= -1e-12  # open loop does not decay
    assert np.linalg.eigvals(a - b @ K).real.max() < -0.01


def test_planner_reaches_goal_and_respects_keep_out():
    x = np.array([-300.0, -2500.0, 40.0, 0.0, 0.0, 0.0])
    goal = np.array([0.0, -210.0, 0.0])
    p = planner.plan_transfer(N, x, goal, 0.0, 1500, 4200, 100.0)
    end = cw.propagate(N, p.departure, p.transfer_time)
    assert np.allclose(end[:3], goal, atol=1e-6)
    assert p.satisfied and p.min_range >= 100
    finite = [d for d, ok in zip(p.scan_dv, p.scan_ok, strict=True) if ok]
    assert p.total_dv == pytest.approx(min(finite))


def test_planner_reports_when_keep_out_cannot_be_met():
    x = np.array([0.0, -300.0, 0.0, 0.0, 0.0, 0.0])
    p = planner.plan_transfer(N, x, [0.0, 300.0, 0.0], 0.0, 200, 600, 290.0)
    assert not p.satisfied


def test_closest_approach():
    s = np.array([0.0, -100.0, 5.0, 0.0, 0.5, 0.0])
    r, t = planner.closest_approach(N, s, 400)
    dense = [np.linalg.norm(cw.propagate(N, s, k)[:3]) for k in np.linspace(0, 400, 20001)]
    assert r == pytest.approx(min(dense), abs=1e-4)


def test_speed_profile_respects_cap_deceleration_and_goal():
    ref = Reference(N, 0.0025)
    ref.axis(200, 20, 0.6, 0.0)
    port = ([0, -6.7, 0], [0, -1.0, 0], [0, 0, 0], [0, 0, 0], 3.5)
    v, gap = [], []
    for k in range(3000):
        ref.update(k, 1.0, port)
        v.append(ref.data["v"])
        gap.append(ref.data["gap"])
    v = np.array(v)
    assert v.max() <= 0.6 + 1e-12 and np.all(np.diff(v) <= 0.0025 + 1e-12)
    assert np.all(np.diff(v) >= -0.006)
    assert gap[-1] == pytest.approx(20, abs=0.02) and min(gap) >= 20 - 1e-9


def closed_loop(name, x0, seconds=1200, noise=0.0, n=N, seed=0):
    """Law against linear dynamics with perfect timing: isolates guidance from the rest of the engine."""
    sc = Scenario()
    law = laws.create(name, sc, n)
    ref = Reference(n, 0.0025)
    ref.hold([0.0, -200.0, 0.0])
    x = np.array(x0, float)
    phi, gam = cw.stm(n, 1.0), cw.input_matrix(n, 1.0)
    gen = np.random.default_rng(seed)
    hist, a_max = [], 0.0646
    for k in range(seconds):
        ref.update(k, 1.0)
        meas = x + noise * np.array([1, 1, 1, 0.05, 0.05, 0.05]) * gen.standard_normal(6)
        a = laws.saturate(law.command(laws.Context(k, 1.0, meas, ref, a_max, n, False, None, None)), a_max)
        assert np.linalg.norm(a) <= a_max * (1 + 1e-9)
        x = phi @ x + gam @ a
        hist.append(x.copy())
    return np.array(hist)


@pytest.mark.parametrize("name", list(laws.LAWS))
def test_every_law_converges_from_an_offset(name):
    h = closed_loop(name, [15, -240, -10, 0.05, 0, 0.02])
    err = np.linalg.norm(h[:, :3] - [0, -200, 0], axis=1)
    assert err[-100:].max() < 0.15, name
    assert np.linalg.norm(h[-1, 3:]) < 0.01


@pytest.mark.parametrize("name", list(laws.LAWS))
def test_every_law_stays_bounded_with_noise(name):
    h = closed_loop(name, [0, -200, 0, 0, 0, 0], noise=0.05)
    assert np.linalg.norm(h[200:, :3] - [0, -200, 0], axis=1).max() < 1.5, name


def test_only_laws_with_an_orbital_model_hold_an_r_bar_point_exactly():
    """Holding 200 m below the target needs constant thrust. Proportional control must leave an offset."""

    def offset(name):
        law, ref = laws.create(name, Scenario(), N), Reference(N, 0.0025)
        ref.hold([-200.0, 0, 0])
        x = np.array([-200.0, 0, 0, 0, 0, 0])
        phi, gam = cw.stm(N, 1.0), cw.input_matrix(N, 1.0)
        for k in range(3000):
            ref.update(k, 1.0)
            x = phi @ x + gam @ law.command(laws.Context(k, 1.0, x, ref, 0.06, N, False, None, None))
        return np.linalg.norm(x[:3] - [-200, 0, 0])

    g = Scenario().guidance.proportional
    expected = 3 * N * N * 200 / (g.position_gain * g.velocity_gain)
    assert offset("proportional") == pytest.approx(expected, rel=0.05)
    assert offset("lqr") < 1e-3 and offset("mpc") < 1e-2
    assert offset("pid") < 0.01  # the integral learns the offset


def test_mpc_keeps_the_corridor_that_lqr_ignores():
    """Same start outside the axis: the optimiser must respect the cone while the linear law does not see it."""
    sc = Scenario(constraints={"corridor_half_angle_deg": 5.0, "corridor_radius_m": 0.3})
    port = ([0, -6.7, 0], [0, -1.0, 0], [0, 0, 0], [0, 0, 0], 3.55)
    tan = math.tan(math.radians(5))

    def excess(name):
        law, ref = laws.create(name, sc, N), Reference(N, 0.0025)
        ref.axis(30, 0, 0.3, 0.3, 0.3)
        x = np.array([2.6, -(30 + 10.25), 0, 0, 0.3, 0])
        phi, gam = cw.stm(N, 1.0), cw.input_matrix(N, 1.0)
        worst = -9.0
        for k in range(85):
            ref.update(k, 1.0, port)
            a = law.command(laws.Context(k, 1.0, x, ref, 0.0646, N, True, port, None))
            x = phi @ x + gam @ laws.saturate(a, 0.0646)
            gap = -x[1] - 10.25
            if gap < 0:
                break
            worst = max(worst, math.hypot(x[0], x[2]) - 0.3 - gap * tan)
        return worst

    assert excess("mpc") <= 0.02


def test_law_state_survives_json():
    import json

    for name in laws.LAWS:
        sc = Scenario()
        a, ref = laws.create(name, sc, N), Reference(N, 0.0025)
        ref.hold([0, -200, 0])
        x = np.array([3, -210.0, 1, 0, 0, 0])
        port = ([0, -6.7, 0], [0, -1.0, 0], [0, 0, 0], [0, 0, 0], 3.55)

        def ctx(t, x=x, ref=ref, port=port):
            return laws.Context(t, 1.0, x, ref, 0.06, N, True, port, lambda g: 1.0)

        for k in range(8):
            a.command(ctx(k))
        b = laws.create(name, sc, N)
        if a.state():
            b.load(json.loads(json.dumps(a.state())))
        for k in range(8, 20):
            assert np.array_equal(a.command(ctx(k)), b.command(ctx(k))), name
