"""Closed-loop mission simulator.

Deterministic fixed-step loop with JSON checkpoints. One control step at time t:

    1. relative state from the two inertial states (truth)
    2. measurement and filter update
    3. phase transitions
    4. reference and guidance command
    5. constraint monitor
    6. record
    7. propagate truth, attitude and filter to t + dt

The onboard side (steps 2 to 4) sees only estimates. Constraint checks and contact use the truth.
"""

from __future__ import annotations

import math
import time

import numpy as np

from .. import MODEL_VERSION
from ..attitude import rigid_body
from ..constants import CONSTANTS_VERSION, G0, R_EARTH
from ..constraints import monitor
from ..docking import geometry
from ..docking import phases as ph
from ..docking.phases import Phase
from ..estimation import kalman
from ..frames import quaternion as qt
from ..frames import transforms as fr
from ..guidance import laws, planner
from ..guidance.reference import Reference
from ..navigation import sensors
from ..orbital import elements
from ..orbital.forces import ForceModel
from ..propagation import integrators
from ..relative_motion import cw
from ..scenarios.schema import APPROACH_DIRECTIONS, Scenario
from .columns import INDEX, WIDTH

NAN = math.nan
ABORT_SPEED = 0.3  # m/s, separation speed commanded in an abort
ABORT_RECORD_S = 240.0  # how long the retreat is recorded
ATTITUDE_KNOWLEDGE_TAU = 60.0  # s, correlation time of the attitude knowledge error


class Simulator:
    def __init__(self, scenario: Scenario):
        self.sc = sc = scenario
        self.n = sc.orbit.mean_motion
        self.dt = sc.timing.control_step_s
        o = sc.orbit
        r, v = elements.to_state(
            o.semi_major_axis,
            o.eccentricity,
            math.radians(o.inclination_deg),
            math.radians(o.raan_deg),
            math.radians(o.arg_periapsis_deg),
            math.radians(o.true_anomaly_deg),
        )
        d = sc.dynamics
        self.force_t = ForceModel(d.j2, d.drag, sc.target.ballistic_m2_per_kg)
        self.force_c = ForceModel(d.j2, d.drag, sc.chaser.ballistic_m2_per_kg)
        pert = self.force_t.perturbation(*r, *v)
        rc, vc = fr.inertial_from_relative(r, v, sc.relative.position_m, sc.relative.velocity_mps, pert)
        self.target = tuple(float(c) for c in (*r, *v))
        self.chaser = tuple(float(c) for c in (*rc, *vc))

        ep = sc.epoch
        self.jd0 = fr.julian_date(
            ep.year, ep.month, ep.day, ep.hour, ep.minute, ep.second + ep.microsecond / 1e6
        )
        self.sun = fr.sun_direction_eci(self.jd0)
        self.theta0 = fr.earth_rotation_angle(self.jd0)

        self.k = 0  # control step counter; t = k dt, so time never accumulates rounding
        self.t_extra = 0.0  # non-zero only after the shortened step at contact
        self.done = False
        self.halted: str | None = None  # set when the constraint policy pauses the run
        self.outcome: str | None = None
        self.outcome_reasons: list[str] = []
        self.phase = Phase.INACTIVE
        self.phase_since = 0.0
        self.mass = sc.chaser.mass_kg
        self.dv = 0.0
        self.events: list[dict] = []
        self.plan: planner.TransferPlan | None = None
        self.noise_scale = 1.0
        self.outage_until = -1.0
        self.abort_request: str | None = None
        self.abort_time: float | None = None
        self.violated: set[str] = set()
        self.first_violation: str | None = None
        self.hold_count = 0.0
        self.align_count = 0.0
        self.guidance_ns = 0
        self.guidance_calls = 0
        self.last_nav = kalman.UpdateResult(kalman.NONE)

        # Independent streams: changing the guidance law cannot change the sensor noise.
        s1, s2, s3, s4 = np.random.SeedSequence(sc.seed).spawn(4)
        self.rng_sensor, self.rng_thrust, self.rng_attitude, rng_init = (
            np.random.default_rng(s) for s in (s1, s2, s3, s4)
        )

        # attitude
        self.u0 = APPROACH_DIRECTIONS[sc.target.approach_axis]
        self.q_target_nominal = geometry.nominal_target_attitude(self.u0)
        self.att_know = [
            math.radians(sc.navigation.attitude_sigma_deg) * float(c) for c in rng_init.standard_normal(3)
        ]
        c_li = fr.lvlh_from_eci(self.target[:3], self.target[3:])
        q_li = qt.from_matrix(c_li.T)  # LVLH to ECI
        rho0, rate0 = np.array(sc.relative.position_m, float), np.array(sc.relative.velocity_mps, float)
        q_des = self._pointing(rho0, None)
        err = qt.from_rotation_vector([math.radians(a) for a in sc.chaser.initial_attitude_error_deg])
        self.q_chaser = qt.normalize(qt.multiply(qt.multiply(q_li, q_des), err))
        self.w_chaser = qt.rotate(qt.conjugate(self.q_chaser), qt.rotate(q_li, (0.0, 0.0, self.n)))

        # navigation filter: starts from a wrong guess drawn from its own initial covariance
        nav = sc.navigation
        sig0 = np.array([nav.initial_sigma_position_m] * 3 + [nav.initial_sigma_velocity_mps] * 3)
        x0 = np.concatenate([rho0, rate0]) + sig0 * rng_init.standard_normal(6)
        cls = kalman.RawEstimator if nav.estimator == "raw" else kalman.RelativeKalmanFilter
        self.filter = cls(self.n, x0, np.diag(sig0**2), nav.process_noise, nav.gate_probability)
        self.next_meas = 0.0

        self.ref = Reference(self.n, sc.guidance.reference_deceleration)
        self.algorithm = sc.guidance.algorithm
        self.law = laws.create(self.algorithm, sc, self.n)
        self.hold_point = self._axis_point(sc.guidance.hold_distance_m)
        self._x0 = np.concatenate([rho0, rate0])
        self._event("run", "Simulation initialised", f"Model {MODEL_VERSION}, seed {sc.seed}")
        for a in sc.advisories():
            self._event("advisory", a)

    # -- helpers -----------------------------------------------------------------------------------

    @property
    def t(self) -> float:
        return self.k * self.dt + self.t_extra

    def _event(self, kind: str, title: str, detail: str = "", severity: str = "info") -> None:
        t = min(self.t, self.sc.timing.duration_s)
        self.events.append({"t": t, "kind": kind, "severity": severity, "title": title, "detail": detail})

    def _standoff(self) -> float:
        return self.sc.chaser.port_offset_m

    def _axis_point(self, gap: float) -> np.ndarray:
        d = self.sc.target.port_offset_m + self._standoff() + gap
        return np.array(self.u0) * d

    def _target_attitude(self, t: float):
        """Target attitude (body to LVLH) and its rate relative to LVLH, in LVLH components."""
        tg = self.sc.target
        rate = [math.radians(c) for c in tg.residual_rate_dps]
        rv = [math.radians(a) + b * t for a, b in zip(tg.attitude_offset_deg, rate, strict=True)]
        q = qt.multiply(self.q_target_nominal, qt.from_rotation_vector(rv))
        return qt.normalize(q), qt.rotate(q, rate)

    def _pointing(self, rho, q_target_known):
        """Desired chaser attitude (body to LVLH): line of sight when far, mated attitude when near."""
        if q_target_known is not None:
            return geometry.docked_attitude(q_target_known)
        d = np.asarray(rho, float)
        x = -d / np.linalg.norm(d)
        z = np.array([0.0, 0.0, 1.0]) - x[2] * x
        nz = np.linalg.norm(z)
        z = z / nz if nz > 1e-6 else np.array([1.0, 0.0, 0.0])
        return qt.from_matrix(np.column_stack([x, np.cross(z, x), z]))

    def _known_port(self, q_target, w_target):
        """Target port position, axis and their rates as known onboard, plus the chaser standoff."""
        q = qt.multiply(q_target, qt.from_rotation_vector(self.att_know))
        u = qt.rotate(q, (1.0, 0.0, 0.0))
        d = self.sc.target.port_offset_m
        ud = (
            w_target[1] * u[2] - w_target[2] * u[1],
            w_target[2] * u[0] - w_target[0] * u[2],
            w_target[0] * u[1] - w_target[1] * u[0],
        )
        return q, ([d * c for c in u], list(u), [d * c for c in ud], list(ud), self._standoff())

    def _speed_limit(self, gap: float) -> float:
        return monitor.speed_limit(self.sc, gap)

    # -- operator commands -------------------------------------------------------------------------

    def command(self, kind: str, params: dict | None = None) -> None:
        p = params or {}
        if self.done:
            raise ValueError("the run has finished")
        if kind == "abort":
            self.abort_request = "Abort commanded by the operator"
            self.halted = None
        elif kind == "acknowledge":
            self.halted = None
            self._event("operator", "Constraint pause acknowledged")
        elif kind == "set_guidance":
            name = p.get("algorithm")
            if name not in laws.LAWS:
                raise ValueError(f"unknown guidance algorithm {name!r}")
            self.algorithm = name
            self.law = laws.create(name, self.sc, self.n)
            self._event("operator", f"Guidance changed to {laws.INFO[name]['label']}")
        elif kind == "set_noise_scale":
            s = float(p.get("scale", 1))
            if not 0 < s <= 100:
                raise ValueError("noise scale must be above 0 and at most 100")
            self.noise_scale = s
            self._event("operator", f"Sensor noise scaled to {s:g}x")
        elif kind == "sensor_outage":
            d = float(p.get("duration_s", 60))
            if not 0 < d <= 3600:
                raise ValueError("outage must last between 0 and 3600 s")
            self.outage_until = self.t + d
            self._event("operator", f"Sensor outage injected for {d:g} s", severity="caution")
        elif kind == "stop":
            self._finish("stopped", ["Stopped by the operator"])
        else:
            raise ValueError(f"unknown command {kind!r}")

    # -- phase logic -------------------------------------------------------------------------------

    def _finish(self, outcome: str, reasons: list[str], severity: str = "info") -> None:
        self.done = True
        self.outcome = outcome
        self.outcome_reasons = reasons
        self._event("result", f"Run finished: {outcome.replace('_', ' ')}", "; ".join(reasons), severity)

    def _enter(self, tr: ph.Transition) -> None:
        ph.check_allowed(self.phase, tr.to)
        g = self.sc.guidance
        x = self.filter.x
        self.phase = tr.to
        self.phase_since = self.t
        self.hold_count = self.align_count = 0.0
        sev = {Phase.ABORTED: "warning", Phase.FAILED: "critical", Phase.COMPLETED: "success"}.get(
            tr.to, "info"
        )
        self._event(
            "phase", ph.LABELS[tr.to], tr.reason + ("" if not tr.failed else ": " + "; ".join(tr.failed)), sev
        )
        if tr.to == Phase.RENDEZVOUS:
            if g.rendezvous_mode == "straight_line":
                self.ref.line(x[:3], self.hold_point, g.max_approach_speed_mps)
            else:
                self.plan = planner.plan_transfer(
                    self.n,
                    x,
                    self.hold_point,
                    self.t,
                    g.transfer_time_min_s,
                    g.transfer_time_max_s,
                    g.keep_out_radius_m,
                )
                p = self.plan
                self.ref.arc(self.t, p.departure, p.transfer_time, p.arrival_position)
                self._event(
                    "plan",
                    "Transfer selected",
                    f"{p.transfer_time / 60:.1f} min, planned delta-v {p.total_dv:.3f} m/s, closest approach {p.min_range:.0f} m",
                )
                if not p.satisfied:
                    self._event(
                        "plan", "No transfer in the window respects the keep-out sphere", "", "warning"
                    )
        elif tr.to == Phase.STATION_KEEPING:
            self.ref.hold(self.sc.relative.position_m)
        elif tr.to == Phase.APPROACH:
            self.ref.axis(g.hold_distance_m, g.alignment_distance_m, g.max_approach_speed_mps, 0.0)
        elif tr.to == Phase.ALIGNMENT:
            self.ref.axis(g.alignment_distance_m, g.alignment_distance_m, g.max_approach_speed_mps, 0.0)
        elif tr.to == Phase.VALIDATION:
            self.ref.axis(self.ref.data["gap"], 0.0, g.max_approach_speed_mps, g.contact_speed_mps)
        elif tr.to == Phase.ABORTED:
            self.abort_time = self.t
            self.ref.mode = "none"
        elif tr.to == Phase.COMPLETED:
            self._finish(
                "docked" if self.sc.objective == "dock" else "rendezvous_achieved", [tr.reason], "success"
            )
        elif tr.to == Phase.FAILED:
            self._finish("docking_failed", tr.failed or [tr.reason], "critical")

    def _signals(self, g: geometry.PortGeometry, nav3: float, violation: str | None) -> ph.Signals:
        sc, x = self.sc, self.filter.x
        dc, gd = sc.docking, sc.guidance
        valid = bool(np.all(np.isfinite(x)))
        contact = g.gap <= 1e-6 and g.lateral < 3.0 and self.phase not in (Phase.INACTIVE, Phase.INITIALIZING)
        at_hold = at_align = sustained = False
        checks: tuple = ()
        contact_checks: tuple = ()
        ready = self.filter.accepted >= 10 and nav3 < 0.5 * sc.constraints.max_navigation_3sigma_m

        if self.phase == Phase.RENDEZVOUS and valid:
            e = math.dist(x[:3], self.hold_point)
            s = float(np.linalg.norm(x[3:]))
            inside = e < max(3.0, 0.03 * gd.hold_distance_m) and s < 0.10
            self.hold_count = self.hold_count + self.dt if inside else 0.0
            at_hold = self.hold_count >= 20.0
        elif self.phase == Phase.APPROACH and valid:
            e = math.dist(x[:3], self.ref.x[:3])
            inside = self.ref.data["gap"] - gd.alignment_distance_m < 0.5 and e < 1.0
            self.hold_count = self.hold_count + self.dt if inside else 0.0
            at_align = self.hold_count >= 5.0
        elif self.phase == Phase.ALIGNMENT and valid:
            # Lateral tolerance is met where it matters: the offset must fit the port once at the port.
            checks = (
                ("Orientation", math.degrees(g.orientation_error) <= dc.orientation_tolerance_deg),
                ("Roll", abs(math.degrees(g.roll_error)) <= dc.roll_tolerance_deg),
                ("Angular rate", math.degrees(g.angular_rate) <= dc.max_angular_rate_dps),
                (
                    "Lateral offset",
                    g.lateral <= max(2 * dc.lateral_tolerance_m, 0.01 * gd.alignment_distance_m),
                ),
                ("Residual speed", math.hypot(g.closing_speed, g.lateral_speed) <= dc.max_lateral_speed_mps),
                ("Navigation", nav3 <= dc.max_navigation_3sigma_m),
            )
            self.align_count = self.align_count + self.dt if all(ok for _, ok in checks) else 0.0
            sustained = self.align_count >= dc.alignment_dwell_s
        elif self.phase == Phase.VALIDATION and contact:
            contact_checks = contact_conditions(sc, g, nav3)

        return ph.Signals(
            objective=sc.objective,
            navigation_ready=ready,
            at_hold_point=at_hold,
            at_alignment_point=at_align,
            alignment_checks=checks,
            alignment_sustained=sustained,
            contact=contact,
            contact_checks=contact_checks,
            active_violation=violation,
            abort_on_violation=sc.constraints.policy == "abort",
            abort_requested=self.abort_request,
            state_valid=valid,
        )

    # -- main loop ---------------------------------------------------------------------------------

    def advance(self, max_steps: int) -> np.ndarray:
        """Run up to max_steps control steps. Returns recorded rows, shape (rows, WIDTH)."""
        rows: list[list[float]] = []
        for _ in range(max_steps):
            if self.done or self.halted:
                break
            row = self._step()
            if row is not None:
                rows.append(row)
        return np.array(rows, float).reshape(-1, WIDTH)

    def _step(self) -> list[float] | None:
        sc, dt, t = self.sc, self.dt, self.t
        T, C = self.target, self.chaser
        rt, vt, rc, vc = T[:3], T[3:], C[:3], C[3:]

        # 1. truth in the target LVLH frame
        c_li = fr.lvlh_from_eci(rt, vt)
        w_li = fr.lvlh_rate(rt, vt, self.force_t.perturbation(*T))
        dr = np.array((rc[0] - rt[0], rc[1] - rt[1], rc[2] - rt[2]))
        dv = np.array((vc[0] - vt[0], vc[1] - vt[1], vc[2] - vt[2]))
        rho = c_li @ dr
        dvl = c_li @ dv
        rate = np.array(
            (
                dvl[0] - (w_li[1] * rho[2] - w_li[2] * rho[1]),
                dvl[1] - (w_li[2] * rho[0] - w_li[0] * rho[2]),
                dvl[2] - (w_li[0] * rho[1] - w_li[1] * rho[0]),
            )
        )
        q_li = qt.from_matrix(c_li.T)
        qt_l, wt_l = self._target_attitude(t)
        qc_l = qt.multiply(qt.conjugate(q_li), self.q_chaser)
        wci = qt.rotate(qc_l, self.w_chaser)
        wc_l = (wci[0] - w_li[0], wci[1] - w_li[1], wci[2] - w_li[2])
        g = geometry.port_geometry(
            tuple(rho), tuple(rate), qc_l, wc_l, qt_l, wt_l, sc.chaser.port_offset_m, sc.target.port_offset_m
        )

        # 2. navigation
        meas = None
        guided = sc.objective != "free_drift"
        if guided and t >= self.next_meas - 1e-9:
            self.next_meas += sc.navigation.interval_s
            m = sensors.measure(sc.navigation, rho, rate, self.rng_sensor, self.noise_scale)
            if t < self.outage_until:
                m = None
            self.last_nav = self.filter.update(m)
            meas = m
        else:
            self.last_nav = kalman.UpdateResult(kalman.NONE)
        a_know = math.radians(sc.navigation.attitude_sigma_deg)
        phi = math.exp(-dt / ATTITUDE_KNOWLEDGE_TAU)
        wn = self.rng_attitude.standard_normal(3)
        self.att_know = [
            phi * e + math.sqrt(1 - phi * phi) * a_know * float(w)
            for e, w in zip(self.att_know, wn, strict=True)
        ]
        P = self.filter.P
        nav3 = 3 * math.sqrt(max(0.0, float(np.linalg.eigvalsh(P[:3, :3])[-1])))

        # 5. constraint monitor (before transitions, so that a violation can cause one)
        rng = math.sqrt(float(rho @ rho))
        rmag = math.sqrt(rt[0] ** 2 + rt[1] ** 2 + rt[2] ** 2)
        checks = monitor.evaluate(sc, self.phase, rng, g, nav3, rng / rmag)
        self._track_violations(checks)
        violation = next((c.explain() for c in checks if not c.ok and c.name != "model_validity"), None)

        # 3. transitions
        tr = ph.evaluate(self.phase, self._signals(g, nav3, violation))
        if tr:
            self._enter(tr)
        self.abort_request = None

        # 4. guidance
        a_max = sc.chaser.max_thrust_n / self.mass
        a_cmd = np.zeros(3)
        q_known, port = self._known_port(qt_l, wt_l)
        near = self.phase in (Phase.APPROACH, Phase.ALIGNMENT, Phase.VALIDATION)
        if self.phase == Phase.ABORTED:
            if t - self.abort_time < 60:
                goal = np.array(port[1]) * ABORT_SPEED
                a_cmd = laws.saturate(0.1 * (goal - self.filter.x[3:]), a_max)
        elif self.ref.mode != "none" and not self.done:
            self.ref.update(t, dt, port, self._speed_limit)
            ctx = laws.Context(
                t, dt, self.filter.x, self.ref, a_max, self.n, near, port if near else None, self._speed_limit
            )
            t0 = time.perf_counter_ns()
            a_cmd = laws.saturate(self.law.command(ctx), a_max)
            self.guidance_ns += time.perf_counter_ns() - t0
            self.guidance_calls += 1

        # thrust execution error
        e = self.rng_thrust.standard_normal(4)
        a_mag = math.sqrt(float(a_cmd @ a_cmd))
        if a_mag > 0:
            s = 1 + sc.chaser.thrust_magnitude_error * e[0]
            tilt = math.radians(sc.chaser.thrust_direction_error_deg) * e[1:]
            a_true = s * (
                a_cmd
                + np.array(
                    (
                        tilt[1] * a_cmd[2] - tilt[2] * a_cmd[1],
                        tilt[2] * a_cmd[0] - tilt[0] * a_cmd[2],
                        tilt[0] * a_cmd[1] - tilt[1] * a_cmd[0],
                    )
                )
            )
            a_mag = math.sqrt(float(a_true @ a_true))
        else:
            a_true = a_cmd

        # 6. record
        row = None
        if self.k % sc.timing.record_every == 0 or self.done:
            row = self._record(
                t, rho, rate, g, meas, a_true, qt.multiply(q_li, qt_l), rng, rmag, nav3, checks, guided
            )

        # 7. propagate
        if self.done:
            return row
        if sc.constraints.policy == "pause" and violation and self.first_violation:
            self.halted = violation
            self._event("constraint", "Paused by constraint policy", violation, "warning")
        self.first_violation = None

        h = dt
        if self.phase == Phase.VALIDATION and g.closing_speed > 1e-4 and 0 < g.gap < g.closing_speed * dt:
            h = max(1e-3, g.gap / g.closing_speed)  # stop at contact instead of stepping through the port
        a_eci = tuple(float(c) for c in c_li.T @ a_true)
        d = sc.dynamics
        self.target = integrators.advance(
            d.integrator, self.force_t.acceleration, T, (0.0, 0.0, 0.0), h, d.max_step_s, d.relative_tolerance
        )
        self.chaser = integrators.advance(
            d.integrator, self.force_c.acceleration, C, a_eci, h, d.max_step_s, d.relative_tolerance
        )
        if a_mag > 0:
            self.dv += a_mag * h
            self.mass *= math.exp(-a_mag * h / (sc.chaser.isp_s * G0))
        if guided:
            self.filter.predict(a_cmd, h)

        q_des_l = self._pointing(self.filter.x[:3], q_known if near or self.phase == Phase.ABORTED else None)
        q_des = qt.multiply(q_li, q_des_l)
        w_des = qt.rotate(q_li, (w_li[0], w_li[1], w_li[2]))
        torque, _ = rigid_body.control_torque(
            self.q_chaser,
            self.w_chaser,
            q_des,
            w_des,
            sc.chaser.inertia_kgm2,
            sc.chaser.max_torque_nm,
            math.radians(sc.chaser.max_slew_rate_dps),
        )
        self.q_chaser, self.w_chaser = rigid_body.step(
            self.q_chaser, self.w_chaser, torque, sc.chaser.inertia_kgm2, h
        )

        if h == dt:
            self.k += 1
        else:
            self.t_extra += h
        if not all(map(math.isfinite, self.chaser)):
            raise FloatingPointError("the chaser state is no longer finite")
        self._check_end()
        return row

    def _check_end(self) -> None:
        sc, t = self.sc, self.t
        if self.phase == Phase.ABORTED:
            if t - self.abort_time >= ABORT_RECORD_S:
                self._finish(
                    "aborted",
                    [next(e["detail"] or e["title"] for e in reversed(self.events) if e["kind"] == "phase")],
                    "warning",
                )
        elif t > sc.timing.duration_s + 1e-9:
            if sc.objective == "free_drift":
                self._finish("propagation_complete", ["Simulated the requested duration"], "success")
            elif sc.objective == "station_keeping":
                self._finish("hold_complete", ["Held position for the requested duration"], "success")
            else:
                self._finish("incomplete", [f"Duration reached in phase {ph.LABELS[self.phase]}"], "warning")

    def _track_violations(self, checks) -> None:
        for c in checks:
            if not c.ok and c.name not in self.violated:
                self.violated.add(c.name)
                if c.name != "model_validity":
                    self.first_violation = c.name
                self._event("constraint", f"{monitor.LABELS[c.name]} exceeded", c.explain(), "warning")
            elif c.name in self.violated and (not c.applies or c.usage < 0.97):
                self.violated.discard(c.name)
                self._event("constraint", f"{monitor.LABELS[c.name]} back inside limits")

    def _record(self, t, rho, rate, g, meas, a, q_t, rng, rmag, nav3, checks, guided) -> list[float]:
        T, C, f = self.target, self.chaser, self.filter
        P = f.P
        truth = np.concatenate([rho, rate])
        rmag_c = math.sqrt(C[0] ** 2 + C[1] ** 2 + C[2] ** 2)
        hx, hy, hz = T[1] * T[5] - T[2] * T[4], T[2] * T[3] - T[0] * T[5], T[0] * T[4] - T[1] * T[3]
        if meas is None:
            m = (NAN, NAN, NAN)
        elif meas.kind == "relative_state":
            m = meas.z[:3]
        else:
            m = sensors.cartesian(meas.z)
        nav = self.last_nav
        inn = (NAN,) * 3 if nav.innovation is None else nav.innovation[:3]
        ins = (NAN,) * 3 if nav.innovation_sigma is None else nav.innovation_sigma[:3]
        cwp = cw.propagate(self.n, self._x0, t)[:3] if not guided else (NAN,) * 3
        ref = self.ref.x if self.ref.mode != "none" else (NAN,) * 6
        # With no guidance the filter is not running, so estimates are blank rather than stale.
        est = f.x if guided else (NAN,) * 6
        sig = np.sqrt(np.diag(P)) if guided else (NAN,) * 6
        off = (P[0, 1], P[0, 2], P[1, 2]) if guided else (NAN,) * 3
        row = [
            t, *T, *C, *rho, *rate, *est, *sig, *off, *m,
            float(nav.status), nav.nis, kalman.nees(f.x, P, truth) if guided else NAN, *inn, *ins, *ref,
            *a, self.dv, self.mass, *self.q_chaser, *self.w_chaser, *q_t,
            g.gap, g.lateral, g.closing_speed, g.lateral_speed,
            math.degrees(g.orientation_error), math.degrees(g.roll_error), math.degrees(g.angular_rate),
            rng, float(rho @ rate) / rng, rmag - R_EARTH, rmag_c - R_EARTH,
            self.force_t.specific_energy(*T), math.sqrt(hx * hx + hy * hy + hz * hz), self.force_c.specific_energy(*C),
            1.0 if fr.in_sunlight(C, self.sun) else 0.0, *cwp,
            *(c.usage for c in checks), nav3 if guided else NAN, float(self.phase),
        ]  # fmt: skip
        return [float(v) for v in row]

    # -- persistence -------------------------------------------------------------------------------

    def meta(self) -> dict:
        """Constants the display needs. They do not change during a run."""
        sc = self.sc
        return {
            "model_version": MODEL_VERSION,
            "constants_version": CONSTANTS_VERSION,
            "mean_motion": self.n,
            "period": 2 * math.pi / self.n,
            "jd0": self.jd0,
            "sun_eci": self.sun.tolist(),
            "earth_angle0": self.theta0,
            "approach_axis": list(self.u0),
            "hold_point": self.hold_point.tolist(),
            "alignment_point": self._axis_point(sc.guidance.alignment_distance_m).tolist(),
            "phase_labels": {int(k): v for k, v in ph.LABELS.items()},
        }

    def status(self) -> dict:
        return {
            "t": self.t,
            "done": self.done,
            "halted": self.halted,
            "outcome": self.outcome,
            "outcome_reasons": self.outcome_reasons,
            "phase": int(self.phase),
            "algorithm": self.algorithm,
            "noise_scale": self.noise_scale,
            "plan": self.plan.as_dict() if self.plan else None,
        }

    def checkpoint(self) -> dict:
        """Complete state as JSON types. Python floats survive JSON exactly."""
        return {
            "k": self.k, "t_extra": self.t_extra, "done": self.done, "halted": self.halted,
            "outcome": self.outcome, "outcome_reasons": self.outcome_reasons,
            "phase": int(self.phase), "phase_since": self.phase_since,
            "target": list(self.target), "chaser": list(self.chaser),
            "q": list(self.q_chaser), "w": list(self.w_chaser), "mass": self.mass, "dv": self.dv,
            "att_know": self.att_know, "filter": self.filter.state(), "next_meas": self.next_meas,
            "ref": self.ref.state(), "algorithm": self.algorithm, "law": self.law.state(),
            "plan": self.plan.as_dict() if self.plan else None,
            "noise_scale": self.noise_scale, "outage_until": self.outage_until,
            "abort_request": self.abort_request, "abort_time": self.abort_time,
            "violated": sorted(self.violated), "first_violation": self.first_violation,
            "hold_count": self.hold_count, "align_count": self.align_count,
            "guidance_ns": self.guidance_ns, "guidance_calls": self.guidance_calls,
            "events": self.events,
            "rng": [r.bit_generator.state for r in (self.rng_sensor, self.rng_thrust, self.rng_attitude)],
        }  # fmt: skip

    @classmethod
    def restore(cls, scenario: Scenario, c: dict) -> Simulator:
        s = cls(scenario)
        for key in (
            "k", "t_extra", "done", "halted", "outcome", "outcome_reasons", "phase_since", "mass", "dv", "att_know",
            "next_meas", "noise_scale", "outage_until", "abort_request", "abort_time", "first_violation", "hold_count",
            "align_count", "guidance_ns", "guidance_calls",
        ):  # fmt: skip
            setattr(s, key, c[key])
        s.phase = Phase(c["phase"])
        s.target, s.chaser = tuple(c["target"]), tuple(c["chaser"])
        s.q_chaser, s.w_chaser = tuple(c["q"]), tuple(c["w"])
        s.filter.load(c["filter"])
        s.ref.load(c["ref"])
        s.algorithm = c["algorithm"]
        s.law = laws.create(s.algorithm, scenario, s.n)
        if c["law"]:
            s.law.load(c["law"])
        s.plan = planner.TransferPlan(**c["plan"]) if c["plan"] else None
        s.violated = set(c["violated"])
        s.events = list(c["events"])
        for gen, state in zip((s.rng_sensor, s.rng_thrust, s.rng_attitude), c["rng"], strict=True):
            gen.bit_generator.state = state
        return s


def contact_conditions(
    sc: Scenario, g: geometry.PortGeometry, nav3: float
) -> tuple[tuple[str, bool, str], ...]:
    """Docking validation rules, evaluated once at contact. All must pass."""
    d = sc.docking
    orient, roll, w = (
        math.degrees(g.orientation_error),
        abs(math.degrees(g.roll_error)),
        math.degrees(g.angular_rate),
    )

    def rule(name, value, limit, unit, ok=None):
        good = value <= limit if ok is None else ok
        return (name, good, f"{name} {value:.3g} {unit}, limit {limit:.3g} {unit}")

    return (
        rule("Lateral offset", g.lateral, d.lateral_tolerance_m, "m"),
        rule("Closing speed", g.closing_speed, d.max_closing_speed_mps, "m/s"),
        (
            "Capture speed",
            g.closing_speed >= d.min_closing_speed_mps,
            f"Closing speed {g.closing_speed:.3g} m/s, minimum {d.min_closing_speed_mps:.3g} m/s",
        ),
        rule("Lateral speed", g.lateral_speed, d.max_lateral_speed_mps, "m/s"),
        rule("Orientation error", orient, d.orientation_tolerance_deg, "deg"),
        rule("Roll error", roll, d.roll_tolerance_deg, "deg"),
        rule("Angular rate", w, d.max_angular_rate_dps, "deg/s"),
        rule("Navigation 3-sigma", nav3, d.max_navigation_3sigma_m, "m"),
    )


assert INDEX["phase"] == WIDTH - 1
