"""Accelerations on a spacecraft in ECI. Scalar arithmetic: this is the innermost loop of the engine."""

from __future__ import annotations

import math
from dataclasses import dataclass

from ..constants import J2, MU_EARTH, OMEGA_EARTH, R_EARTH

# Base altitude (km), density (kg/m^3), scale height (km). After Vallado, "Exponential Atmospheric Model".
_ATMOSPHERE = (
    (150, 2.070e-9, 22.523),
    (180, 5.464e-10, 29.740),
    (200, 2.789e-10, 37.105),
    (250, 7.248e-11, 45.546),
    (300, 2.418e-11, 53.628),
    (350, 9.518e-12, 53.298),
    (400, 3.725e-12, 58.515),
    (450, 1.585e-12, 60.828),
    (500, 6.967e-13, 63.822),
    (600, 1.454e-13, 71.835),
    (700, 3.614e-14, 88.667),
    (800, 1.170e-14, 124.64),
    (900, 5.245e-15, 181.05),
    (1000, 3.019e-15, 268.00),
)


def density(altitude_m: float) -> float:
    """Static exponential atmosphere. Real density varies by an order of magnitude with solar activity."""
    h = altitude_m / 1000.0
    row = _ATMOSPHERE[0]
    for candidate in _ATMOSPHERE:
        if h < candidate[0]:
            break
        row = candidate
    return row[1] * math.exp((row[0] - h) / row[2])


@dataclass(frozen=True)
class ForceModel:
    """Point-mass gravity plus the perturbations that are switched on.

    ballistic is Cd A / m in m^2/kg and is only used with drag.
    """

    j2: bool = False
    drag: bool = False
    ballistic: float = 0.0
    mu: float = MU_EARTH

    def perturbation(self, x, y, z, vx, vy, vz) -> tuple[float, float, float]:
        ax = ay = az = 0.0
        r2 = x * x + y * y + z * z
        r = math.sqrt(r2)
        if self.j2:
            k = 1.5 * J2 * self.mu * R_EARTH * R_EARTH / (r2 * r2 * r)
            q = 5.0 * z * z / r2
            ax += k * x * (q - 1.0)
            ay += k * y * (q - 1.0)
            az += k * z * (q - 3.0)
        if self.drag:
            ux, uy, uz = vx + OMEGA_EARTH * y, vy - OMEGA_EARTH * x, vz
            speed = math.sqrt(ux * ux + uy * uy + uz * uz)
            k = -0.5 * density(r - R_EARTH) * self.ballistic * speed
            ax += k * ux
            ay += k * uy
            az += k * uz
        return ax, ay, az

    def acceleration(self, x, y, z, vx, vy, vz) -> tuple[float, float, float]:
        r2 = x * x + y * y + z * z
        k = -self.mu / (r2 * math.sqrt(r2))
        if self.j2 or self.drag:
            px, py, pz = self.perturbation(x, y, z, vx, vy, vz)
            return k * x + px, k * y + py, k * z + pz
        return k * x, k * y, k * z

    def specific_energy(self, x, y, z, vx, vy, vz) -> float:
        """Kinetic plus potential energy per unit mass, with the J2 potential when it is on."""
        r2 = x * x + y * y + z * z
        r = math.sqrt(r2)
        e = 0.5 * (vx * vx + vy * vy + vz * vz) - self.mu / r
        if self.j2:
            e += 0.5 * J2 * self.mu * R_EARTH * R_EARTH / (r2 * r) * (3 * z * z / r2 - 1)
        return e
