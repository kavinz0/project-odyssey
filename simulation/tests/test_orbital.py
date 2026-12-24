"""Orbital foundation: checked against analytic results, SciPy DOP853 and published identities."""

import math

import numpy as np
import pytest
from odyssey_sim.constants import J2, MU_EARTH, OMEGA_EARTH, R_EARTH
from odyssey_sim.frames import quaternion as qt
from odyssey_sim.frames import transforms as fr
from odyssey_sim.orbital import elements, kepler
from odyssey_sim.orbital.forces import ForceModel, density
from odyssey_sim.propagation import integrators as integ
from scipy.integrate import solve_ivp

LEO = dict(a=6_798_137.0, e=0.02, i=math.radians(51.6), raan=1.1, argp=0.7, nu=2.2)


def leo_state(**kw):
    return elements.to_state(**{**LEO, **kw})


def pack(r, v):
    return tuple(float(c) for c in (*r, *v))


def run(method, y, dt, h, force=None):
    return np.array(integ.advance(method, (force or ForceModel()).acceleration, y, (0, 0, 0), dt, h))


# ---- frames ---------------------------------------------------------------------------------------


def test_lvlh_is_right_handed_and_aligned():
    r, v = leo_state()
    c = fr.lvlh_from_eci(r, v)
    assert np.allclose(c @ c.T, np.eye(3), atol=1e-14)
    assert np.linalg.det(c) == pytest.approx(1.0)
    assert np.allclose(c @ r, [np.linalg.norm(r), 0, 0], atol=1e-6)
    assert (c @ v)[1] > 0 and abs((c @ v)[2]) < 1e-9


def test_relative_state_round_trip():
    rt, vt = leo_state()
    rho, rate = np.array([-120.0, -2400.0, 35.0]), np.array([0.3, 0.1, -0.05])
    rc, vc = fr.inertial_from_relative(rt, vt, rho, rate)
    rho2, rate2 = fr.relative_state(rt, vt, rc, vc)
    assert np.allclose(rho2, rho, atol=1e-7) and np.allclose(rate2, rate, atol=1e-10)


@pytest.mark.parametrize("force", [ForceModel(), ForceModel(j2=True)])
def test_relative_velocity_is_the_derivative_of_relative_position(force):
    """The rotating-frame velocity must match a finite difference of the relative position."""
    rt, vt = leo_state(e=0.01)
    rc, vc = fr.inertial_from_relative(rt, vt, [500, -4000, 900], [0.5, 1.0, -0.4])
    h = 0.05
    pert = force.perturbation(*rt, *vt)
    _, rate = fr.relative_state(rt, vt, rc, vc, pert)
    rho = []
    for dt in (-h, h):
        a = run("rk4", pack(rt, vt), abs(dt), 1, force) if dt > 0 else None
        if dt < 0:  # integrate backwards by reversing velocity
            a = run("rk4", pack(rt, -vt), h, 1, force) * np.array([1, 1, 1, -1, -1, -1])
            b = run("rk4", pack(rc, -vc), h, 1, force) * np.array([1, 1, 1, -1, -1, -1])
        else:
            b = run("rk4", pack(rc, vc), h, 1, force)
        rho.append(fr.relative_state(a[:3], a[3:], b[:3], b[3:])[0])
    assert np.allclose((rho[1] - rho[0]) / (2 * h), rate, atol=2e-6)


def test_ecef_round_trip_and_geostationary_point_is_fixed():
    r, v = leo_state()
    re, ve = fr.eci_to_ecef(r, v, 1.234)
    r2, v2 = fr.ecef_to_eci(re, ve, 1.234)
    assert np.allclose(r, r2) and np.allclose(v, v2)
    a = (MU_EARTH / OMEGA_EARTH**2) ** (1 / 3)
    _, ve = fr.eci_to_ecef([a, 0, 0], [0, OMEGA_EARTH * a, 0], 0.0)
    assert np.allclose(ve, 0, atol=1e-9)


@pytest.mark.parametrize("lat,lon,h", [(0, 0, 0), (0.7, -2.1, 420e3), (-1.4, 3.0, 12.0), (1.5707, 0.3, 5e5)])
def test_geodetic_round_trip(lat, lon, h):
    la, lo, hh = fr.geodetic_from_ecef(fr.ecef_from_geodetic(lat, lon, h))
    assert la == pytest.approx(lat, abs=1e-11) and lo == pytest.approx(lon, abs=1e-9)
    assert hh == pytest.approx(h, abs=1e-5)


def test_julian_date_and_earth_rotation_angle():
    assert fr.julian_date(2000, 1, 1, 12) == 2451545.0
    assert math.degrees(fr.earth_rotation_angle(2451545.0)) == pytest.approx(280.4606, abs=1e-3)


def test_sun_direction_at_equinox_and_solstice():
    s = fr.sun_direction_eci(fr.julian_date(2026, 3, 20, 14, 46))  # March equinox 2026
    assert s[0] == pytest.approx(1.0, abs=1e-4) and abs(s[2]) < 1e-3
    s = fr.sun_direction_eci(fr.julian_date(2026, 6, 21, 8, 24))
    assert math.degrees(math.asin(s[2])) == pytest.approx(23.44, abs=0.02)


def test_shadow():
    assert fr.in_sunlight([7e6, 0, 0], [1, 0, 0])
    assert not fr.in_sunlight([-7e6, 0, 0], [1, 0, 0])
    assert fr.in_sunlight([-7e6, 6.5e6, 0], [1, 0, 0])


def test_quaternions_match_matrices():
    rng = np.random.default_rng(3)
    for _ in range(50):
        a, b = qt.normalize(rng.normal(size=4)), qt.normalize(rng.normal(size=4))
        v = rng.normal(size=3)
        assert np.allclose(qt.rotate(a, v), qt.to_matrix(a) @ v)
        assert np.allclose(qt.to_matrix(qt.multiply(a, b)), qt.to_matrix(a) @ qt.to_matrix(b))
        assert abs(abs(np.dot(qt.from_matrix(qt.to_matrix(a)), a)) - 1) < 1e-12
    rv = (0.3, -0.2, 0.9)
    assert np.allclose(qt.rotation_vector(qt.from_rotation_vector(rv)), rv)


# ---- elements -------------------------------------------------------------------------------------


def test_elements_round_trip():
    el = elements.from_state(*leo_state())
    for k, want in LEO.items():
        assert getattr(el, k) == pytest.approx(want, rel=1e-9), k
    assert el.kind == "general"


@pytest.mark.parametrize(
    "kw,kind,undefined,defined",
    [
        (dict(e=0.0), "circular", ("argp", "nu", "lon_periapsis"), ("raan", "arg_latitude")),
        (dict(i=0.0), "equatorial", ("raan", "argp", "arg_latitude"), ("nu", "lon_periapsis")),
        (dict(e=0.0, i=0.0), "circular equatorial", ("raan", "argp", "nu"), ("true_longitude",)),
    ],
)
def test_singular_elements_are_reported_not_invented(kw, kind, undefined, defined):
    el = elements.from_state(*leo_state(**kw))
    assert el.kind == kind
    assert all(getattr(el, k) is None for k in undefined)
    assert all(getattr(el, k) is not None for k in defined)
    total = (LEO["raan"] + LEO["argp"] + LEO["nu"]) % (2 * math.pi)
    assert el.true_longitude == pytest.approx(total, abs=1e-6)


def test_vallado_style_reference_state():
    """Circular orbit identities: speed and period from first principles."""
    a = R_EARTH + 420e3
    r, v = elements.to_state(a, 0, 0.9, 0, 0, 0)
    assert np.linalg.norm(v) == pytest.approx(math.sqrt(MU_EARTH / a), rel=1e-12)
    assert elements.from_state(r, v).period == pytest.approx(5570, abs=15)


def test_rectilinear_state_is_rejected():
    with pytest.raises(ValueError):
        elements.from_state([7e6, 0, 0], [100, 0, 0])


# ---- Kepler propagation ---------------------------------------------------------------------------


@pytest.mark.parametrize("e,a", [(0.0, 7e6), (0.02, 7e6), (0.74, 2.6e7), (1.4, -1.2e7)])
def test_kepler_matches_dop853(e, a):
    r, v = elements.to_state(a, e, 0.8, 0.4, 1.0, 0.3)
    dt = 4321.0
    sol = solve_ivp(
        lambda t, y: [*y[3:], *(-MU_EARTH * y[:3] / np.linalg.norm(y[:3]) ** 3)],
        (0, dt),
        [*r, *v],
        method="DOP853",
        rtol=1e-13,
        atol=1e-6,
    )
    r1, v1 = kepler.propagate(r, v, dt)
    assert np.linalg.norm(r1 - sol.y[:3, -1]) < 1e-2
    assert np.linalg.norm(v1 - sol.y[3:, -1]) < 1e-5


def test_kepler_is_reversible_and_periodic():
    r, v = leo_state()
    r1, v1 = kepler.propagate(*kepler.propagate(r, v, 3000), -3000)
    assert np.allclose(r, r1, atol=1e-5) and np.allclose(v, v1, atol=1e-8)
    period = elements.from_state(r, v).period
    assert np.allclose(kepler.propagate(r, v, 7 * period)[0], r, atol=1e-4)


# ---- integrators ----------------------------------------------------------------------------------


@pytest.mark.parametrize("method,order,steps", [("rk4", 4, (120, 60, 30)), ("verlet", 2, (40, 20, 10))])
def test_convergence_order(method, order, steps):
    """Halving the step must reduce the error by 2^order."""
    r, v = leo_state()
    y, dt = pack(r, v), 3600.0
    ref = kepler.propagate(r, v, dt)[0]
    err = [np.linalg.norm(run(method, y, dt, h)[:3] - ref) for h in steps]
    for big, small in zip(err, err[1:], strict=False):
        assert math.log2(big / small) == pytest.approx(order, abs=0.3)


def test_rk4_default_step_error_over_one_orbit():
    r, v = leo_state()
    ref = kepler.propagate(r, v, 5600)[0]
    assert np.linalg.norm(run("rk4", pack(r, v), 5600, 1.0)[:3] - ref) < 1e-3


def test_dopri_error_follows_tolerance():
    r, v = leo_state(e=0.3, a=1.1e7)
    ref = kepler.propagate(r, v, 11000)[0]
    errs = []
    for tol in (1e-6, 1e-9, 1e-12):
        y, _, _ = integ.dopri54(
            ForceModel().acceleration, pack(r, v), (0, 0, 0), 11000, rtol=tol, atol=tol * 1e4
        )
        errs.append(np.linalg.norm(np.array(y[:3]) - ref))
    assert errs[0] > errs[1] > errs[2] and errs[2] < 0.1


@pytest.mark.parametrize("method,h,bound", [("rk4", 5, 1e-10), ("dopri54", 60, 1e-9), ("verlet", 1, 1e-6)])
def test_energy_and_momentum_are_conserved(method, h, bound):
    f = ForceModel()
    y = pack(*leo_state())
    e0, h0 = f.specific_energy(*y), np.linalg.norm(np.cross(y[:3], y[3:]))
    z = run(method, y, 5600 * 3, h)
    assert abs(f.specific_energy(*z) / e0 - 1) < bound
    assert abs(np.linalg.norm(np.cross(z[:3], z[3:])) / h0 - 1) < bound


def test_verlet_energy_error_is_bounded_and_rk4_drifts():
    """The reason to offer a symplectic method."""
    f, y0 = ForceModel(), pack(*leo_state())
    e0 = f.specific_energy(*y0)

    def errors(method, h, orbits=30):
        y, out = y0, []
        for _ in range(orbits):
            y = tuple(run(method, y, 5578.0, h))
            out.append(abs(f.specific_energy(*y) / e0 - 1))
        return out

    rk = errors("rk4", 60)
    ve = errors("verlet", 60)
    assert rk[-1] > 20 * rk[0]
    assert max(ve[-10:]) < 5 * max(ve[:10])


# ---- perturbations --------------------------------------------------------------------------------


def test_j2_energy_is_conserved_and_node_regresses_at_the_secular_rate():
    f = ForceModel(j2=True)
    r, v = leo_state(e=0.001)
    y = pack(r, v)
    period = elements.from_state(r, v).period
    z = run("rk4", y, 15 * period, 10, f)
    assert abs(f.specific_energy(*z) / f.specific_energy(*y) - 1) < 1e-9
    d = elements.from_state(z[:3], z[3:]).raan - LEO["raan"]
    n = 2 * math.pi / period
    rate = -1.5 * J2 * n * (R_EARTH / (LEO["a"] * (1 - 1e-6))) ** 2 * math.cos(LEO["i"])
    assert d == pytest.approx(rate * 15 * period, rel=0.02)


def test_drag_decay_matches_circular_orbit_rate():
    b = 0.01
    f = ForceModel(drag=True, ballistic=b)
    a = R_EARTH + 300e3
    r, v = elements.to_state(a, 0, math.pi / 2, 0, 0, 0)
    period = elements.from_state(r, v).period
    z = run("rk4", pack(r, v), period, 5, f)
    da = elements.from_state(z[:3], z[3:]).a - a
    expected = -2 * math.pi * b * density(300e3) * a * a
    assert da == pytest.approx(expected, rel=0.05)


def test_density_is_continuous_enough_and_decreasing():
    h = np.arange(160e3, 1100e3, 1e3)
    rho = np.array([density(x) for x in h])
    assert np.all(np.diff(rho) < 0)
    assert np.max(np.abs(np.diff(np.log(rho)))) < 0.06
