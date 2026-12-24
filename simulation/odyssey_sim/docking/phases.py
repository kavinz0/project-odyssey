"""Mission state machine.

Transitions depend only on measured conditions. Where a condition must persist, the persistence counter is part
of the condition and resets as soon as it is broken. Time alone never moves the machine forward.
"""

from __future__ import annotations

from dataclasses import dataclass, field
from enum import IntEnum


class Phase(IntEnum):
    INACTIVE = 0
    INITIALIZING = 1
    RENDEZVOUS = 2
    APPROACH = 3
    ALIGNMENT = 4
    VALIDATION = 5
    COMPLETED = 6
    ABORTED = 7
    FAILED = 8
    STATION_KEEPING = 9


LABELS = {
    Phase.INACTIVE: "Inactive",
    Phase.INITIALIZING: "Initializing",
    Phase.RENDEZVOUS: "Rendezvous",
    Phase.APPROACH: "Approach simulation",
    Phase.ALIGNMENT: "Alignment assessment",
    Phase.VALIDATION: "Docking validation",
    Phase.COMPLETED: "Completed",
    Phase.ABORTED: "Aborted",
    Phase.FAILED: "Failed",
    Phase.STATION_KEEPING: "Station keeping",
}

TERMINAL = frozenset({Phase.COMPLETED, Phase.FAILED})

ALLOWED: dict[Phase, frozenset[Phase]] = {
    Phase.INACTIVE: frozenset({Phase.INITIALIZING, Phase.ABORTED}),
    Phase.INITIALIZING: frozenset({Phase.RENDEZVOUS, Phase.STATION_KEEPING, Phase.ABORTED}),
    Phase.RENDEZVOUS: frozenset({Phase.APPROACH, Phase.COMPLETED, Phase.ABORTED}),
    Phase.APPROACH: frozenset({Phase.ALIGNMENT, Phase.ABORTED, Phase.FAILED}),
    Phase.ALIGNMENT: frozenset({Phase.VALIDATION, Phase.ABORTED, Phase.FAILED}),
    Phase.VALIDATION: frozenset({Phase.COMPLETED, Phase.ABORTED, Phase.FAILED}),
    Phase.STATION_KEEPING: frozenset({Phase.ABORTED}),
    Phase.COMPLETED: frozenset(),
    Phase.ABORTED: frozenset(),
    Phase.FAILED: frozenset(),
}


@dataclass(frozen=True)
class Signals:
    """Everything the state machine may look at."""

    objective: str
    navigation_ready: bool = False
    at_hold_point: bool = False  # sustained position and speed at the first hold point
    at_alignment_point: bool = False
    alignment_checks: tuple[tuple[str, bool], ...] = ()
    alignment_sustained: bool = False
    contact: bool = False
    contact_checks: tuple[tuple[str, bool, str], ...] = ()  # (name, passed, explanation)
    active_violation: str | None = None
    abort_on_violation: bool = False
    abort_requested: str | None = None
    state_valid: bool = True


@dataclass
class Transition:
    to: Phase
    reason: str
    failed: list[str] = field(default_factory=list)


def evaluate(phase: Phase, s: Signals) -> Transition | None:
    """The transition to make now, or None. Aborts are checked first, contact second."""
    if phase in TERMINAL or phase == Phase.ABORTED:
        return None
    if s.abort_requested:
        return Transition(Phase.ABORTED, s.abort_requested)
    if phase == Phase.INACTIVE:
        if s.objective == "free_drift":
            return None
        return Transition(
            Phase.INITIALIZING, "Guidance requested by the scenario; navigation filter starting"
        )
    if not s.state_valid:
        return Transition(Phase.ABORTED, "State estimate is missing or not finite")
    if s.active_violation and s.abort_on_violation:
        return Transition(Phase.ABORTED, s.active_violation)

    if s.contact and phase in (Phase.APPROACH, Phase.ALIGNMENT):
        return Transition(
            Phase.FAILED, "Contact before docking validation", ["Contact outside the validation phase"]
        )

    if phase == Phase.INITIALIZING and s.navigation_ready:
        if s.objective == "station_keeping":
            return Transition(Phase.STATION_KEEPING, "Navigation converged; holding the initial position")
        return Transition(
            Phase.RENDEZVOUS, "Navigation converged; rendezvous plan computed from the estimate"
        )
    if phase == Phase.RENDEZVOUS and s.at_hold_point:
        if s.objective == "rendezvous":
            return Transition(Phase.COMPLETED, "Hold point reached with position and speed inside tolerance")
        return Transition(Phase.APPROACH, "Hold point reached; entering the approach corridor")
    if phase == Phase.APPROACH and s.at_alignment_point:
        return Transition(Phase.ALIGNMENT, "Alignment hold reached; assessing alignment")
    if phase == Phase.ALIGNMENT and s.alignment_sustained and all(ok for _, ok in s.alignment_checks):
        return Transition(Phase.VALIDATION, "Alignment conditions held; cleared for final translation")
    if phase == Phase.VALIDATION and s.contact:
        failed = [why for _, ok, why in s.contact_checks if not ok]
        if s.active_violation:
            failed.append(s.active_violation)
        if not s.contact_checks:
            failed.append("No contact data to validate")
        if failed:
            return Transition(Phase.FAILED, "Contact conditions not met", failed)
        return Transition(Phase.COMPLETED, "All contact conditions met")
    return None


def check_allowed(a: Phase, b: Phase) -> None:
    if b not in ALLOWED[a]:
        raise RuntimeError(f"illegal phase change {a.name} -> {b.name}")
