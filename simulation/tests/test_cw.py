"""Clohessy-Wiltshire model: matrix identities, agreement with nonlinear truth, and stated limits."""

import math

import numpy as np
import pytest
from odyssey_sim.constants import MU_EARTH, R_EARTH
from odyssey_sim.frames import transforms as fr
from odyssey_sim.orbital import elements, kepler
from odyssey_sim.relative_motion import cw
from scipy.linalg import expm

A = R_EARTH + 420e3
N = math.sqrt(MU_EARTH / A**3)


def nonlinear(rho, rate, t, e=0.0):
    rt, vt = elements.to_state(A, e, 0.9, 0.3, 0.0, 0.4)
    rc, vc = fr.inertial_from_relative(rt, vt, rho, rate)
    return np.concatenate(fr.relative_state(*kepler.propagate(rt, vt, t), *kepler.propagate(rc, vc, t)))


@pytest.mark.parametrize("t", [1.0, 300.0, 2784.0, 9000.0])
def test_closed_form_matches_matrix_exponential(t):
    a, b = cw.system_matrices(N)
    assert np.allclose(cw.stm(N, t), expm(a * t), rtol=1e-9, atol=1e-6)
    block = expm(np.block([[a, b], [np.zeros((3, 9))]]) * t)
    assert np.allclose(cw.input_matrix(N, t), block[:6, 6:], rtol=1e-8, atol=1e-5)


def test_semigroup_and_unit_determinant():
    assert np.allclose(cw.stm(N, 700) @ cw.stm(N, 500), cw.stm(N, 1200), rtol=1e-10, atol=1e-7)
    assert np.linalg.det(cw.stm(N, 1234)) == pytest.approx(1, rel=1e-9)


def test_matches_nonlinear_motion_and_error_scales_quadratically():
    """Neglected terms are second order in separation: 4x the size gives about 16x the error."""
    base = np.array([10.0, -200.0, 15.0, 0.05, 0.02, 0.03])
    errs = []
    for k in (1, 4, 16):
        s = base * k
        errs.append(np.linalg.norm((cw.propagate(N, s, 2000) - nonlinear(s[:3], s[3:], 2000))[:3]))
    assert errs[0] < 0.1
    assert errs[1] / errs[0] == pytest.approx(16, rel=0.15)
    assert errs[2] / errs[1] == pytest.approx(16, rel=0.15)


def test_eccentric_reference_orbit_breaks_the_model():
    s = np.array([0, -1000.0, 0, 0, 0, 0])
    good = np.linalg.norm((cw.propagate(N, s, 2500) - nonlinear(s[:3], s[3:], 2500))[:3])
    bad = np.linalg.norm((cw.propagate(N, s, 2500) - nonlinear(s[:3], s[3:], 2500, e=0.05))[:3])
    assert bad > 50 * good


def test_drift_free_ellipse_is_two_by_one_and_closed():
    x0 = 100.0
    s = np.array([x0, 0, 0, 0, -2 * N * x0, 0])
    period = 2 * math.pi / N
    path = np.array([cw.propagate(N, s, t) for t in np.linspace(0, period, 400)])
    assert np.allclose(path[-1], s, atol=1e-6)
    assert np.ptp(path[:, 1]) / np.ptp(path[:, 0]) == pytest.approx(2, rel=1e-3)


def test_v_bar_points_are_equilibria_and_r_bar_points_are_not():
    assert np.allclose(cw.drift_acceleration(N, [0, -500, 0], [0, 0, 0]), 0)
    assert cw.drift_acceleration(N, [-500, 0, 0], [0, 0, 0])[0] < 0


def test_two_impulse_reaches_the_target_in_both_models():
    s = np.array([-400.0, -3000.0, 40.0, 0.0, 0.7, 0.0])
    goal, vel, t = np.array([0, -200.0, 0]), np.zeros(3), 2400.0
    plan = cw.two_impulse(N, s, goal, vel, t)
    arrive = cw.propagate(N, np.concatenate([s[:3], s[3:] + plan.dv1]), t)
    assert np.allclose(arrive[:3], goal, atol=1e-7)
    assert np.allclose(arrive[3:] + plan.dv2, vel, atol=1e-10)
    assert np.linalg.norm(nonlinear(s[:3], s[3:] + plan.dv1, t)[:3] - goal) < 10


def test_singular_transfer_time_is_refused():
    s = np.array([0, -1000.0, 5, 0, 0, 0])
    with pytest.raises(ValueError):
        cw.two_impulse(N, s, [0, 0, 0], [0, 0, 0], 2 * math.pi / N)
    with pytest.raises(ValueError):
        cw.two_impulse(N, s, [0, 0, 0], [0, 0, 0], 0)


def test_validity_flags():
    assert cw.validity(5e3, A, 0.0005)["valid"]
    far = cw.validity(200e3, A, 0.03)
    assert not far["valid"] and len(far["problems"]) == 2
