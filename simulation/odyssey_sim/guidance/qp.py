"""Small convex quadratic programs by operator splitting (ADMM), after the OSQP algorithm.

    minimise 1/2 x'Px + q'x   subject to   l <= Ax <= u

P and A stay fixed between solves, so the linear system is factorised once.
"""

from __future__ import annotations

from dataclasses import dataclass

import numpy as np


@dataclass
class QpResult:
    x: np.ndarray
    iterations: int
    primal_residual: float
    dual_residual: float
    converged: bool


class QpSolver:
    def __init__(
        self, P: np.ndarray, A: np.ndarray, sigma: float = 1e-6, rho: float = 0.1, alpha: float = 1.6
    ):
        # Scale rows of A to unit length and the cost to unit size; both keep the splitting well conditioned.
        self.row = 1.0 / np.maximum(np.linalg.norm(A, axis=1), 1e-12)
        self.cost = 1.0 / max(1e-12, float(np.max(np.abs(np.diag(P)))))
        self.P = P * self.cost
        self.A = A * self.row[:, None]
        self.sigma, self.alpha = sigma, alpha
        self._factor(rho)
        self.x = np.zeros(P.shape[0])
        self.y = np.zeros(A.shape[0])
        self.z = np.zeros(A.shape[0])

    def _factor(self, rho: float) -> None:
        self.rho = rho
        self.Kinv = np.linalg.inv(self.P + self.sigma * np.eye(len(self.P)) + rho * self.A.T @ self.A)

    def solve(self, q, lo, hi, eps: float = 1e-5, max_iter: int = 600) -> QpResult:
        q = q * self.cost
        lo, hi = lo * self.row, hi * self.row
        if np.any(lo > hi):
            raise ValueError("lower bound above upper bound")
        A, P, a = self.A, self.P, self.alpha
        x, y, z = self.x, self.y, self.z
        rp = rd = np.inf
        for k in range(1, max_iter + 1):
            xt = self.Kinv @ (self.sigma * x - q + A.T @ (self.rho * z - y))
            zt = A @ xt
            x = a * xt + (1 - a) * x
            zr = a * zt + (1 - a) * z
            z = np.clip(zr + y / self.rho, lo, hi)
            y = y + self.rho * (zr - z)
            if k % 20 == 0:
                Ax, Px, Aty = A @ x, P @ x, A.T @ y
                rp = float(np.max(np.abs(Ax - z)))
                rd = float(np.max(np.abs(Px + q + Aty)))
                sp = max(np.max(np.abs(Ax)), np.max(np.abs(z)), 1e-9)
                sd = max(np.max(np.abs(Px)), np.max(np.abs(Aty)), np.max(np.abs(q)), 1e-9)
                if rp < eps * (1 + sp) and rd < eps * (1 + sd):
                    break
                ratio = np.sqrt((rp / sp) / max(rd / sd, 1e-12))
                if ratio > 5 or ratio < 0.2:
                    self._factor(float(np.clip(self.rho * ratio, 1e-5, 1e5)))
        self.x, self.y, self.z = x, y, z
        return QpResult(x.copy(), k, rp, rd, bool(rp < 10 * eps * (1 + sp) and rd < 10 * eps * (1 + sd)))
