"""Classical orbital elements and their singular cases.

For a circular orbit the periapsis direction does not exist; for an equatorial orbit the ascending node does
not exist. Undefined angles are returned as None, together with the substitute angle that is still defined.
"""

from __future__ import annotations

import math
from dataclasses import asdict, dataclass

import numpy as np

from ..constants import MU_EARTH

ECC_TOL = 1e-6
INC_TOL = 1e-7  # rad
TWO_PI = 2 * math.pi


@dataclass(frozen=True)
class OrbitalElements:
    a: float  # semi-major axis, m (infinite for a parabola)
    e: float
    i: float  # rad
    raan: float | None
    argp: float | None
    nu: float | None
    arg_latitude: float | None  # argp + nu, defined for circular inclined orbits
    lon_periapsis: float | None  # raan + argp, defined for equatorial eccentric orbits
    true_longitude: float  # raan + argp + nu
    period: float | None  # s, None when not bound
    energy: float  # J/kg
    h: float  # m^2/s
    kind: str  # "general", "circular", "equatorial", "circular equatorial"

    def as_dict(self) -> dict:
        return asdict(self)


def _angle(u, v, normal) -> float:
    """Angle from u to v, positive about normal, in [0, 2 pi)."""
    c = float(np.dot(u, v))
    s = float(np.dot(np.cross(u, v), normal))
    a = math.atan2(s, c)
    return a if a >= 0 else a + TWO_PI


def from_state(r, v, mu: float = MU_EARTH) -> OrbitalElements:
    r = np.asarray(r, float)
    v = np.asarray(v, float)
    rn = float(np.linalg.norm(r))
    h = np.cross(r, v)
    hn = float(np.linalg.norm(h))
    if rn == 0 or hn < 1e-6 * rn:
        raise ValueError("elements are undefined for a rectilinear state")
    w = h / hn
    v2 = float(v @ v)
    energy = v2 / 2 - mu / rn
    a = math.inf if abs(energy) < 1e-9 else -mu / (2 * energy)
    evec = ((v2 - mu / rn) * r - float(r @ v) * v) / mu
    e = float(np.linalg.norm(evec))
    inc = math.atan2(math.hypot(w[0], w[1]), w[2])

    circular = e < ECC_TOL
    # A retrograde equatorial orbit (i = 180 deg) has no node either.
    equatorial = inc < INC_TOL or abs(inc - math.pi) < INC_TOL
    xhat = np.array([1.0, 0.0, 0.0])
    node = np.array([-h[1], h[0], 0.0])

    raan = argp = nu = arglat = lonper = None
    if not equatorial:
        raan = math.atan2(node[1], node[0]) % TWO_PI
        arglat = _angle(node, r, w)
    if not circular:
        nu = _angle(evec, r, w)
        if not equatorial:
            argp = _angle(node, evec, w)
        lonper = _angle(xhat, evec, w) if equatorial else (raan + argp) % TWO_PI
    if equatorial:
        true_lon = _angle(xhat, r, w)
    else:
        true_lon = (raan + arglat) % TWO_PI

    kind = " ".join(k for k, on in (("circular", circular), ("equatorial", equatorial)) if on) or "general"
    period = TWO_PI * math.sqrt(a**3 / mu) if math.isfinite(a) and a > 0 else None
    return OrbitalElements(a, e, inc, raan, argp, nu, arglat, lonper, true_lon, period, energy, hn, kind)


def to_state(a: float, e: float, i: float, raan: float, argp: float, nu: float, mu: float = MU_EARTH):
    """Elements to ECI position and velocity. Elliptic and hyperbolic orbits (a < 0 for e > 1)."""
    p = a * (1 - e * e)
    if p <= 0:
        raise ValueError("a and e are inconsistent: the semi-latus rectum must be positive")
    denom = 1 + e * math.cos(nu)
    if denom <= 0:
        raise ValueError("true anomaly is beyond the asymptote of the hyperbola")
    rn = p / denom
    cn, sn = math.cos(nu), math.sin(nu)
    k = math.sqrt(mu / p)
    co, so = math.cos(raan), math.sin(raan)
    cw, sw = math.cos(argp), math.sin(argp)
    ci, si = math.cos(i), math.sin(i)
    pv = np.array([co * cw - so * sw * ci, so * cw + co * sw * ci, sw * si])
    qv = np.array([-co * sw - so * cw * ci, -so * sw + co * cw * ci, cw * si])
    return rn * (cn * pv + sn * qv), k * (-sn * pv + (e + cn) * qv)


def mean_motion(a: float, mu: float = MU_EARTH) -> float:
    return math.sqrt(mu / a**3)
