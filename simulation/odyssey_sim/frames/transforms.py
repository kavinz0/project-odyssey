"""Reference frames.

ECI   Earth-centred inertial. x to the vernal equinox, z to the north pole. Precession, nutation and
      polar motion are ignored, so this is a simplified stand-in for GCRF.
ECEF  Earth-centred, Earth-fixed. ECI rotated about z by the Earth rotation angle.
LVLH  Local orbital frame carried by the target: x radial outward, y along-track, z along the orbit normal
      (also called RSW or the Hill frame). Relative position and velocity use these axes. Relative velocity is
      the rate seen by an observer rotating with the frame.
"""

from __future__ import annotations

import math

import numpy as np

from ..constants import FLATTENING, OMEGA_EARTH, R_EARTH


def lvlh_from_eci(r, v) -> np.ndarray:
    """3x3 matrix C with v_lvlh = C v_eci. Rows are the LVLH axes in ECI components."""
    rx, ry, rz = r
    vx, vy, vz = v
    hx, hy, hz = ry * vz - rz * vy, rz * vx - rx * vz, rx * vy - ry * vx
    rn = math.sqrt(rx * rx + ry * ry + rz * rz)
    hn = math.sqrt(hx * hx + hy * hy + hz * hz)
    if rn == 0.0 or hn < 1e-6 * rn:
        raise ValueError("LVLH frame is undefined for a zero or rectilinear orbit")
    ix, iy, iz = rx / rn, ry / rn, rz / rn
    kx, ky, kz = hx / hn, hy / hn, hz / hn
    return np.array([[ix, iy, iz], [ky * iz - kz * iy, kz * ix - kx * iz, kx * iy - ky * ix], [kx, ky, kz]])


def lvlh_rate(r, v, accel_perturbing=(0.0, 0.0, 0.0)) -> tuple[float, float, float]:
    """Angular velocity of the LVLH frame relative to inertial, in LVLH components (rad/s).

    The z part is h / r^2. A perturbing acceleration with an out-of-plane part also turns the orbit plane
    about the radial axis, which gives the x part r a_w / h.
    """
    rx, ry, rz = r
    vx, vy, vz = v
    hx, hy, hz = ry * vz - rz * vy, rz * vx - rx * vz, rx * vy - ry * vx
    r2 = rx * rx + ry * ry + rz * rz
    h = math.sqrt(hx * hx + hy * hy + hz * hz)
    ax, ay, az = accel_perturbing
    aw = (ax * hx + ay * hy + az * hz) / h
    return (math.sqrt(r2) * aw / h, 0.0, h / r2)


def relative_state(rt, vt, rc, vc, accel_perturbing=(0.0, 0.0, 0.0)):
    """Chaser state relative to the target in LVLH: (position, velocity) in m and m/s."""
    c = lvlh_from_eci(rt, vt)
    w = lvlh_rate(rt, vt, accel_perturbing)
    rho = c @ (np.asarray(rc, float) - np.asarray(rt, float))
    dv = c @ (np.asarray(vc, float) - np.asarray(vt, float))
    return rho, dv - np.cross(w, rho)


def inertial_from_relative(rt, vt, rho, rho_dot, accel_perturbing=(0.0, 0.0, 0.0)):
    """Inverse of relative_state: chaser ECI position and velocity."""
    c = lvlh_from_eci(rt, vt)
    w = lvlh_rate(rt, vt, accel_perturbing)
    rho = np.asarray(rho, float)
    rc = np.asarray(rt, float) + c.T @ rho
    vc = np.asarray(vt, float) + c.T @ (np.asarray(rho_dot, float) + np.cross(w, rho))
    return rc, vc


def earth_rotation_angle(jd_ut1: float) -> float:
    """IAU 2000 Earth rotation angle, rad."""
    t = jd_ut1 - 2451545.0
    turns = 0.7790572732640 + 0.00273781191135448 * t + (jd_ut1 % 1.0)
    return 2 * math.pi * (turns % 1.0)


def eci_to_ecef_matrix(theta: float) -> np.ndarray:
    c, s = math.cos(theta), math.sin(theta)
    return np.array([[c, s, 0.0], [-s, c, 0.0], [0.0, 0.0, 1.0]])


def eci_to_ecef(r, v, theta: float):
    m = eci_to_ecef_matrix(theta)
    re = m @ np.asarray(r, float)
    ve = m @ np.asarray(v, float) - np.cross([0.0, 0.0, OMEGA_EARTH], re)
    return re, ve


def ecef_to_eci(re, ve, theta: float):
    m = eci_to_ecef_matrix(theta).T
    re = np.asarray(re, float)
    return m @ re, m @ (np.asarray(ve, float) + np.cross([0.0, 0.0, OMEGA_EARTH], re))


def geodetic_from_ecef(re) -> tuple[float, float, float]:
    """WGS 84 geodetic latitude (rad), longitude (rad), height (m)."""
    x, y, z = (float(c) for c in re)
    e2 = FLATTENING * (2 - FLATTENING)
    p = math.hypot(x, y)
    lon = math.atan2(y, x)
    if p < 1e-9:
        return math.copysign(math.pi / 2, z), 0.0, abs(z) - R_EARTH * (1 - FLATTENING)
    lat = math.atan2(z, p * (1 - e2))
    for _ in range(8):
        n = R_EARTH / math.sqrt(1 - e2 * math.sin(lat) ** 2)
        new = math.atan2(z + e2 * n * math.sin(lat), p)
        if abs(new - lat) < 1e-14:
            lat = new
            break
        lat = new
    n = R_EARTH / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    if abs(lat) < math.pi / 4:
        h = p / math.cos(lat) - n
    else:
        h = z / math.sin(lat) - n * (1 - e2)
    return lat, lon, h


def ecef_from_geodetic(lat: float, lon: float, h: float) -> np.ndarray:
    e2 = FLATTENING * (2 - FLATTENING)
    n = R_EARTH / math.sqrt(1 - e2 * math.sin(lat) ** 2)
    return np.array(
        [
            (n + h) * math.cos(lat) * math.cos(lon),
            (n + h) * math.cos(lat) * math.sin(lon),
            (n * (1 - e2) + h) * math.sin(lat),
        ]
    )


def julian_date(year: int, month: int, day: int, hour=0, minute=0, second=0.0) -> float:
    """Gregorian calendar to Julian date, valid 1901 to 2099."""
    jd = 367 * year - (7 * (year + (month + 9) // 12)) // 4 + (275 * month) // 9 + day + 1721013.5
    return jd + (hour + (minute + second / 60) / 60) / 24


def sun_direction_eci(jd: float) -> np.ndarray:
    """Unit vector from Earth to the Sun. Low-precision almanac formula, about 0.01 deg from 1950 to 2050."""
    n = jd - 2451545.0
    mean_lon = math.radians((280.460 + 0.9856474 * n) % 360)
    g = math.radians((357.528 + 0.9856003 * n) % 360)
    lam = mean_lon + math.radians(1.915 * math.sin(g) + 0.020 * math.sin(2 * g))
    eps = math.radians(23.439 - 4e-7 * n)
    return np.array([math.cos(lam), math.cos(eps) * math.sin(lam), math.sin(eps) * math.sin(lam)])


def in_sunlight(r, sun_unit) -> bool:
    """Cylindrical Earth shadow."""
    along = r[0] * sun_unit[0] + r[1] * sun_unit[1] + r[2] * sun_unit[2]
    if along >= 0:
        return True
    r2 = r[0] ** 2 + r[1] ** 2 + r[2] ** 2
    return r2 - along * along > R_EARTH**2
