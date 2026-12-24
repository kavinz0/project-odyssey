"""Relative-state estimation with a Kalman filter on Clohessy-Wiltshire dynamics.

State: x = (rho, rho_dot) in LVLH.
Predict:  x = Phi x + Gamma u,   P = Phi P Phi' + Q
Update:   Joseph form, which keeps P symmetric and positive definite.

With the relative_state sensor the measurement is linear and this is the ordinary Kalman filter. With the
range_bearing sensor the measurement is linearised about the prediction and this is the extended Kalman filter.
The filter knows the commanded acceleration, not the execution error, and never sees the truth.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

import numpy as np
from scipy.stats import chi2

from ..navigation.sensors import Measurement, spherical, spherical_jacobian
from ..relative_motion import cw

NONE, ACCEPTED, REJECTED, DROPOUT = 0, 1, 2, 3
_I6 = np.eye(6)
_H_FULL = np.eye(6)


@dataclass
class UpdateResult:
    status: int
    innovation: np.ndarray | None = None  # measurement minus prediction
    nis: float = math.nan  # normalised innovation squared
    innovation_sigma: np.ndarray | None = None


def process_noise(q: float, dt: float) -> np.ndarray:
    """White acceleration noise of density q (m/s^2 per root Hz) integrated over dt."""
    s = q * q
    out = np.zeros((6, 6))
    i = np.arange(3)
    out[i, i] = s * dt**3 / 3
    out[i, i + 3] = out[i + 3, i] = s * dt * dt / 2
    out[i + 3, i + 3] = s * dt
    return out


class RelativeKalmanFilter:
    def __init__(self, n: float, x0, P0, q: float, gate_probability: float):
        self.n = n
        self.x = np.array(x0, float)
        self.P = np.array(P0, float)
        self.q = q
        self.gate = {m: float(chi2.ppf(gate_probability, m)) for m in (3, 6)}
        self.accepted = 0
        self.rejected = 0
        self.consecutive_rejections = 0
        self._cache: tuple | None = None

    def predict(self, u, dt: float) -> None:
        if self._cache is None or self._cache[0] != dt:
            self._cache = (dt, cw.stm(self.n, dt), cw.input_matrix(self.n, dt), process_noise(self.q, dt))
        _, phi, gam, qd = self._cache
        self.x = phi @ self.x + gam @ np.asarray(u, float)
        p = phi @ self.P @ phi.T + qd
        self.P = 0.5 * (p + p.T)

    def update(self, m: Measurement | None) -> UpdateResult:
        if m is None:
            return UpdateResult(DROPOUT)
        if not np.all(np.isfinite(m.z)):
            self.rejected += 1
            return UpdateResult(REJECTED)
        if m.kind == "relative_state":
            H = _H_FULL
            nu = m.z - self.x
        else:
            H = np.zeros((3, 6))
            H[:, :3] = spherical_jacobian(self.x[:3])
            nu = m.z - spherical(self.x[:3])
            nu[1] = (nu[1] + math.pi) % (2 * math.pi) - math.pi
        PHt = self.P @ H.T
        S = H @ PHt + m.R
        Sinv = np.linalg.inv(S)
        nis = float(nu @ Sinv @ nu)
        sig = np.sqrt(np.diag(S))
        # A long run of rejections means the filter is lost, not the sensor. Then the measurement is accepted.
        if nis > self.gate[len(nu)] and self.consecutive_rejections < 10:
            self.rejected += 1
            self.consecutive_rejections += 1
            return UpdateResult(REJECTED, nu, nis, sig)
        self.consecutive_rejections = 0
        K = PHt @ Sinv
        self.x = self.x + K @ nu
        a = _I6 - K @ H
        p = a @ self.P @ a.T + K @ m.R @ K.T
        self.P = 0.5 * (p + p.T)
        self.accepted += 1
        return UpdateResult(ACCEPTED, nu, nis, sig)

    def state(self) -> dict:
        return {
            "x": self.x.tolist(),
            "P": self.P.tolist(),
            "accepted": self.accepted,
            "rejected": self.rejected,
            "consecutive": self.consecutive_rejections,
        }

    def load(self, s: dict) -> None:
        self.x = np.array(s["x"], float)
        self.P = np.array(s["P"], float)
        self.accepted, self.rejected, self.consecutive_rejections = (
            s["accepted"],
            s["rejected"],
            s["consecutive"],
        )


class RawEstimator(RelativeKalmanFilter):
    """No filter: the latest full-state measurement, carried forward between samples. Shows what filtering adds."""

    def update(self, m: Measurement | None) -> UpdateResult:
        if m is None:
            return UpdateResult(DROPOUT)
        if m.kind != "relative_state":
            raise ValueError("the raw estimator needs a full-state sensor")
        if not np.all(np.isfinite(m.z)):
            self.rejected += 1
            return UpdateResult(REJECTED)
        nu = m.z - self.x
        S = self.P + m.R
        self.x, self.P = m.z.copy(), m.R.copy()
        self.accepted += 1
        return UpdateResult(ACCEPTED, nu, float(nu @ np.linalg.solve(S, nu)), np.sqrt(np.diag(S)))


def nees(x_est, P, x_true) -> float:
    """Normalised estimation error squared. Averages 6 for a consistent 6-state filter."""
    e = np.asarray(x_true) - x_est
    return float(e @ np.linalg.solve(P, e))
