"""Port-to-port geometry. All vectors in LVLH components; attitudes map body axes to LVLH.

Both docking ports sit on the body +x axis. In the docked configuration the chaser +x axis points opposite to
the target +x axis and the two +z axes are parallel.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from ..frames import quaternion as qt


def _cross(a, b):
    return (a[1] * b[2] - a[2] * b[1], a[2] * b[0] - a[0] * b[2], a[0] * b[1] - a[1] * b[0])


def _dot(a, b):
    return a[0] * b[0] + a[1] * b[1] + a[2] * b[2]


def _norm(a):
    return math.sqrt(_dot(a, a))


@dataclass(frozen=True)
class PortGeometry:
    gap: float  # m, port-to-port distance along the target port axis, positive before contact
    lateral: float  # m, offset perpendicular to that axis
    closing_speed: float  # m/s, positive when the gap shrinks
    lateral_speed: float  # m/s
    orientation_error: float  # rad, angle between the docking axes
    roll_error: float  # rad, about the docking axis
    angular_rate: float  # rad/s, relative body rate
    lateral_vector: tuple[float, float, float]
    axis: tuple[float, float, float]


def port_geometry(rho, rate, q_chaser, w_chaser, q_target, w_target, d_chaser, d_target) -> PortGeometry:
    """w_* are body rates relative to LVLH, in LVLH components."""
    u = qt.rotate(q_target, (1.0, 0.0, 0.0))
    xc = qt.rotate(q_chaser, (1.0, 0.0, 0.0))
    arm_c = (d_chaser * xc[0], d_chaser * xc[1], d_chaser * xc[2])
    arm_t = (d_target * u[0], d_target * u[1], d_target * u[2])
    d = tuple(rho[i] + arm_c[i] - arm_t[i] for i in range(3))
    vc, vt = _cross(w_chaser, arm_c), _cross(w_target, arm_t)
    dd = tuple(rate[i] + vc[i] - vt[i] for i in range(3))
    gap = _dot(d, u)
    lat = tuple(d[i] - gap * u[i] for i in range(3))
    udot = _cross(w_target, u)
    gap_rate = _dot(dd, u) + _dot(d, udot)
    lat_rate = tuple(dd[i] - gap_rate * u[i] - gap * udot[i] for i in range(3))

    cosang = max(-1.0, min(1.0, -_dot(xc, u)))
    sinang = _norm(_cross(xc, u))
    zt = qt.rotate(q_target, (0.0, 0.0, 1.0))
    zc = qt.rotate(q_chaser, (0.0, 0.0, 1.0))
    # Roll is measured after projecting the chaser z axis into the port plane.
    k = _dot(zc, u)
    zp = tuple(zc[i] - k * u[i] for i in range(3))
    roll = math.atan2(_dot(_cross(zt, zp), u), _dot(zt, zp)) if _norm(zp) > 1e-9 else math.pi
    dw = tuple(w_chaser[i] - w_target[i] for i in range(3))
    return PortGeometry(
        gap, _norm(lat), -gap_rate, _norm(lat_rate), math.atan2(sinang, cosang), roll, _norm(dw), lat, u
    )


def nominal_target_attitude(direction) -> qt.Quat:
    """Target attitude in LVLH with the port (+x) along the approach direction and +z along the orbit normal."""
    x = direction
    z = (0.0, 0.0, 1.0)
    y = _cross(z, x)
    return qt.from_matrix([[x[i], y[i], z[i]] for i in range(3)])


def docked_attitude(q_target) -> qt.Quat:
    """Chaser attitude that mates with the target: half a turn about the target z axis."""
    return qt.multiply(q_target, (0.0, 0.0, 1.0, 0.0))
