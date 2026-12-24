"""Constraint checks. Evaluated on the simulated truth: this is the referee, not the onboard software.

Every limit is a scenario assumption.
"""

from __future__ import annotations

import math
from dataclasses import dataclass

from ..docking.geometry import PortGeometry
from ..docking.phases import Phase
from ..scenarios.schema import Scenario

NAMES = (
    "corridor",
    "closing_speed",
    "orientation",
    "keep_out",
    "range_bound",
    "navigation",
    "model_validity",
)
LABELS = {
    "corridor": "Approach corridor",
    "closing_speed": "Closing speed",
    "orientation": "Orientation error",
    "keep_out": "Keep-out sphere",
    "range_bound": "Position bound",
    "navigation": "Navigation 3-sigma",
    "model_validity": "Linear model range",
}
UNITS = {
    "corridor": "m",
    "closing_speed": "m/s",
    "orientation": "deg",
    "keep_out": "m",
    "range_bound": "m",
    "navigation": "m",
    "model_validity": "%",
}


@dataclass(frozen=True)
class Check:
    name: str
    value: float
    limit: float
    applies: bool
    minimum: bool = False  # True when the value must stay above the limit

    @property
    def ok(self) -> bool:
        if not self.applies:
            return True
        return self.value >= self.limit if self.minimum else self.value <= self.limit

    @property
    def usage(self) -> float:
        """Share of the limit in use. Above 1 is a violation, NaN when the check does not apply."""
        if not self.applies:
            return math.nan
        if self.minimum:
            return self.limit / self.value if self.value > 0 else math.inf
        return self.value / self.limit if self.limit > 0 else math.inf

    def explain(self) -> str:
        unit, rel = UNITS[self.name], "below the minimum" if self.minimum else "above the limit"
        return f"{LABELS[self.name]}: {self.value:.3g} {unit} is {rel} of {self.limit:.3g} {unit}"


def corridor_radius(sc: Scenario, gap: float) -> float:
    c = sc.constraints
    return c.corridor_radius_m + max(0.0, gap) * math.tan(math.radians(c.corridor_half_angle_deg))


def speed_limit(sc: Scenario, gap: float) -> float:
    c = sc.constraints
    return c.speed_limit_base_mps + c.speed_limit_slope * max(0.0, gap)


def evaluate(
    sc: Scenario, phase: Phase, rng: float, g: PortGeometry, nav_3sigma: float, separation_ratio: float
):
    """All checks in the order of NAMES."""
    c = sc.constraints
    near = phase in (Phase.APPROACH, Phase.ALIGNMENT, Phase.VALIDATION)
    guided = near or phase in (Phase.RENDEZVOUS, Phase.STATION_KEEPING)
    return (
        Check("corridor", g.lateral, corridor_radius(sc, g.gap), near),
        Check("closing_speed", g.closing_speed, speed_limit(sc, g.gap), near),
        Check("orientation", math.degrees(g.orientation_error), c.max_orientation_error_deg, near),
        Check("keep_out", rng, sc.guidance.keep_out_radius_m, phase == Phase.RENDEZVOUS, minimum=True),
        Check("range_bound", rng, c.max_range_m, True),
        Check("navigation", nav_3sigma, c.max_navigation_3sigma_m, guided),
        Check("model_validity", 100 * separation_ratio, 1.0, True),
    )
