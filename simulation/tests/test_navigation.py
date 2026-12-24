import math

import numpy as np
import pytest
from odyssey_sim.estimation import kalman
from odyssey_sim.navigation import sensors
from odyssey_sim.relative_motion import cw
from odyssey_sim.scenarios.schema import NavigationConfig

N = 1.13e-3
X0 = np.array([-20.0, -500.0, 10.0, 0.02, 0.1, -0.01])


def nav(**kw):
    return NavigationConfig(**{"dropout_probability": 0.0, "range_fraction": 0.0, **kw})


def linear_case(cfg, seed, steps=400, q=3e-4, mismatch=1.0):
    """Truth follows CW with white acceleration noise of density q. The filter assumes q * mismatch."""
    gen = np.random.default_rng(seed)
    P0 = np.diag([9.0] * 3 + [0.01] * 3)
    x = X0.copy()
    f = kalman.RelativeKalmanFilter(
        N, x + np.sqrt(np.diag(P0)) * gen.standard_normal(6), P0, q * mismatch, 0.999999
    )
    phi, Lq = cw.stm(N, 1.0), np.linalg.cholesky(kalman.process_noise(q, 1.0))
    out = []
    for _ in range(steps):
        r = f.update(sensors.measure(cfg, x[:3], x[3:], gen))
        out.append((kalman.nees(f.x, f.P, x), r.nis, np.linalg.norm(x[:3] - f.x[:3])))
        x = phi @ x + Lq @ gen.standard_normal(6)
        f.predict((0, 0, 0), 1.0)
    return np.array(out)


def test_process_noise_matches_numerical_integral():
    q, dt = 2e-3, 7.0
    s = np.linspace(0, dt, 4001)
    g = np.array([[(dt - a), 1.0] for a in s])
    want = q * q * np.trapezoid(g[:, :, None] * g[:, None, :], s, axis=0)
    got = kalman.process_noise(q, dt)
    assert np.allclose([got[0, 0], got[0, 3], got[3, 3]], [want[0, 0], want[0, 1], want[1, 1]], rtol=1e-5)


def test_jacobian_matches_finite_difference():
    p = np.array([-30.0, -410.0, 55.0])
    J = np.column_stack(
        [(sensors.spherical(p + d) - sensors.spherical(p - d)) / 2e-4 for d in 1e-4 * np.eye(3)]
    )
    assert np.allclose(sensors.spherical_jacobian(p), J, atol=1e-7)
    assert np.allclose(sensors.cartesian(sensors.spherical(p)), p)
    with pytest.raises(ValueError):
        sensors.spherical_jacobian([0, 0, 10.0])


def test_noise_free_measurements_converge_to_truth():
    cfg = nav(sigma_position_m=1e-6, sigma_velocity_mps=1e-8)
    out = linear_case(cfg, 1, steps=50, q=1e-9)
    assert out[-1, 2] < 1e-5


@pytest.mark.parametrize("sensor,dof", [("relative_state", 6), ("range_bearing", 3)])
def test_filter_is_statistically_consistent(sensor, dof):
    """With matched noise the mean NEES is 6 and the mean NIS equals the measurement dimension."""
    cfg = nav(
        sensor=sensor, sigma_position_m=0.5, sigma_velocity_mps=0.02, sigma_range_m=0.5, sigma_angle_deg=0.1
    )
    # Errors stay correlated for about a minute, so only the last sample of each run counts as independent.
    last = np.array([linear_case(cfg, s, steps=151)[-1] for s in range(400)])
    assert last[:, 0].mean() == pytest.approx(6, abs=3 * math.sqrt(12 / 400))
    assert last[:, 1].mean() == pytest.approx(dof, abs=3 * math.sqrt(2 * dof / 400))


def test_overconfident_filter_is_detected():
    cfg = nav(sigma_position_m=0.5, sigma_velocity_mps=0.02)
    runs = np.array([linear_case(cfg, s, steps=250, mismatch=0.05)[100:, 0] for s in range(10)])
    assert runs.mean() > 15


def test_filter_beats_raw_measurements():
    cfg = nav(sigma_position_m=1.0, sigma_velocity_mps=0.05)
    out = linear_case(cfg, 5, q=1e-5)
    assert np.sqrt(np.mean(out[150:, 2] ** 2)) < 0.4 * math.sqrt(3) * 1.0


def test_covariance_grows_without_measurements_and_stays_positive_definite():
    f = kalman.RelativeKalmanFilter(N, X0, np.diag([1.0] * 3 + [1e-4] * 3), 1e-4, 0.999)
    prev = np.trace(f.P[:3, :3])
    for _ in range(300):
        assert f.update(None).status == kalman.DROPOUT
        f.predict((0, 0, 0), 1.0)
        cur = np.trace(f.P[:3, :3])
        assert cur > prev
        prev = cur
        assert np.linalg.eigvalsh(f.P)[0] > 0
        assert np.allclose(f.P, f.P.T)


def test_invalid_and_outlying_measurements_are_rejected():
    f = kalman.RelativeKalmanFilter(N, X0, np.eye(6) * 1e-2, 1e-5, 0.9999)
    before = f.x.copy()
    bad = sensors.Measurement(np.array([np.nan] * 6), np.eye(6), "relative_state")
    assert f.update(bad).status == kalman.REJECTED
    far = sensors.Measurement(X0 + 50.0, np.eye(6) * 1e-2, "relative_state")
    assert f.update(far).status == kalman.REJECTED
    assert np.array_equal(f.x, before)


def test_azimuth_innovation_wraps():
    """Behind the target the azimuth sits at +-180 deg, where a naive difference jumps by a full turn."""
    x = np.array([1e-3, -400.0, 0, 0, 0, 0])
    f = kalman.RelativeKalmanFilter(N, x, np.eye(6), 1e-5, 0.9999)
    z = sensors.spherical([-1e-3, -400.0, 0.0])
    r = f.update(sensors.Measurement(z, np.diag([0.01, 1e-6, 1e-6]), "range_bearing"))
    assert r.status == kalman.ACCEPTED and abs(r.innovation[1]) < 1e-4


def test_sensor_noise_has_the_requested_size_and_draws_are_constant():
    cfg = nav(sigma_position_m=0.5, sigma_velocity_mps=0.02, range_fraction=0.002)
    gen = np.random.default_rng(0)
    z = np.array([sensors.measure(cfg, X0[:3], X0[3:], gen).z - X0 for _ in range(6000)])
    want = sensors.noise_sigmas(cfg, np.linalg.norm(X0[:3]), 1.0)
    assert np.allclose(z.std(axis=0), want, rtol=0.04)
    a, b = np.random.default_rng(9), np.random.default_rng(9)
    drop = nav(dropout_probability=0.9)
    for _ in range(50):
        sensors.measure(cfg, X0[:3], X0[3:], a)
        sensors.measure(drop, X0[:3], X0[3:], b)
    assert a.random() == b.random()
