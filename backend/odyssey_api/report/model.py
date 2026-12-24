"""Builds a report as a list of typed blocks from a stored run. The web preview and the PDF both render it.

Every number comes from the run configuration, its metrics or its recorded history.
"""

from __future__ import annotations

import math

import numpy as np
from odyssey_sim.constants import CONSTANTS_VERSION, J2, MU_EARTH, OMEGA_EARTH, R_EARTH
from odyssey_sim.engine.columns import INDEX as I
from odyssey_sim.guidance.laws import INFO
from odyssey_sim.orbital import elements
from odyssey_sim.scenarios.schema import Scenario

from ..library import cite

SECTIONS = {
    "overview": "Mission overview",
    "assumptions": "Mathematical model and assumptions",
    "initial": "Initial conditions",
    "orbital": "Orbital mechanics results",
    "navigation": "Navigation analysis",
    "guidance": "Guidance analysis",
    "rendezvous": "Rendezvous results",
    "docking": "Constraint and docking validation",
    "events": "Event log",
    "images": "3D views",
    "limitations": "Limitations and conclusions",
    "configuration": "Configuration listing",
    "references": "References",
}

AXIS_NAMES = {
    "v_bar_behind": "V-bar, from behind (-y)",
    "v_bar_ahead": "V-bar, from ahead (+y)",
    "r_bar_below": "R-bar, from below (-x)",
    "r_bar_above": "R-bar, from above (+x)",
}
OUTCOMES = {
    "docked": "Docked: every contact condition was met",
    "rendezvous_achieved": "Rendezvous achieved: hold point reached",
    "propagation_complete": "Propagation complete",
    "hold_complete": "Station keeping complete",
    "docking_failed": "Docking failed",
    "aborted": "Aborted",
    "incomplete": "Incomplete: the duration ended first",
    "stopped": "Stopped by the operator",
}
INTEGRATORS = {
    "rk4": "classical fourth-order Runge-Kutta",
    "verlet": "velocity Verlet (second order, symplectic)",
    "dopri54": "Dormand-Prince 5(4) with adaptive steps",
}


def fmt(v, digits=4, unit="") -> str:
    if v is None or (isinstance(v, float) and not math.isfinite(v)):
        return "not defined"
    if isinstance(v, bool):
        return "yes" if v else "no"
    if isinstance(v, int):
        s = str(v)
    elif v != 0 and (abs(v) < 1e-3 or abs(v) >= 1e6):
        m, e = f"{v:.{digits - 1}e}".split("e")
        s = f"{m} x 10^{int(e)}"
    else:
        whole = len(str(int(abs(v))))
        s = f"{v:.{digits}g}" if abs(v) < 1000 else f"{v:,.{max(0, digits - whole)}f}"
    return f"{s} {unit}".strip()


def heading(text):
    return {"type": "heading", "text": text}


def para(text):
    return {"type": "paragraph", "text": text}


def table(header, rows, caption=""):
    return {"type": "table", "header": header, "rows": [[str(c) for c in r] for r in rows], "caption": caption}


def equation(tex, note=""):
    return {"type": "equation", "tex": tex, "note": note}


def thin(t: np.ndarray, y: np.ndarray, points: int = 500) -> tuple[list, list]:
    """Min-max thinning for display: peaks survive. Stored data is never changed."""
    n = len(t)
    if n <= points:
        idx = np.arange(n)
    else:
        edges = np.linspace(0, n, points // 2 + 1).astype(int)
        keep = {0, n - 1}
        for a, b in zip(edges, edges[1:], strict=False):
            seg = y[a:b]
            if np.isfinite(seg).any():
                keep |= {a + int(np.nanargmin(seg)), a + int(np.nanargmax(seg))}
        idx = np.array(sorted(keep))
    return [round(float(v), 3) for v in t[idx]], [float(v) if math.isfinite(v) else None for v in y[idx]]


def chart(title, ylabel, t, series, limit=None, log=False, xlabel="Time (s)"):
    out = []
    for s in series:
        if np.isfinite(s[1]).any():
            x, y = thin(t if len(s) < 5 else s[4], s[1])
            out.append({"label": s[0], "x": x, "y": y, "color": s[2], "dash": bool(s[3]) if len(s) > 3 else False})
    return {
        "type": "chart",
        "title": title,
        "xlabel": xlabel,
        "ylabel": ylabel,
        "series": out,
        "limit": limit,
        "log": log,
    }


def col(h, name):
    return h[:, I[name]]


def norm(h, *pairs):
    return np.sqrt(sum((col(h, a) - (col(h, b) if b else 0)) ** 2 for a, b in pairs))


def build(
    run: dict, config: dict, h: np.ndarray, events: list[dict], sections: list[str] | None, images: list[dict]
) -> dict:
    sc = Scenario.model_validate(config)
    m = run["metrics"] or {}
    guided = sc.objective != "free_drift"
    t = col(h, "t") if len(h) else np.empty(0)
    want = [s for s in SECTIONS if sections is None or s in sections]
    if not images:
        want = [s for s in want if s != "images"]
    blocks: dict[str, list] = {}

    if "overview" in want:
        b = [para(sc.description or "No description was given for this scenario.")]
        rows = [
            ["Outcome", OUTCOMES.get(run["outcome"], "Run not finished")],
            ["Reason", "; ".join(run["outcome_reasons"]) or "none recorded"],
            ["Simulated time", fmt(m.get("duration_s"), 5, "s")],
            ["Guidance law", INFO[run["algorithm"]]["label"] if guided else "None (free drift)"],
            ["Final separation", fmt(m.get("final_separation_m"), 4, "m")],
            ["Smallest separation", fmt(m.get("min_separation_m"), 4, "m")],
            ["Delta-v used", fmt(m.get("delta_v_mps"), 4, "m/s")],
            ["Constraint violations", str(m.get("violation_count", 0))],
            ["Engine time", fmt(run["compute_s"], 3, "s")],
        ]
        b.append(table(["Quantity", "Value"], rows, "Mission summary"))
        blocks["overview"] = b

    if "assumptions" in want:
        d = sc.dynamics
        pert = [n for n, on in (("J2 oblateness", d.j2), ("atmospheric drag", d.drag)) if on]
        b = [
            para(
                "Both spacecraft are propagated separately in an Earth-centred inertial (ECI) frame. Relative motion is obtained by "
                "differencing the two states and rotating into the target's local orbital frame (LVLH): x radial outward, y along-track, z along "
                "the orbit normal. Precession, nutation and polar motion are ignored."
            ),
            equation(
                r"\ddot{\mathbf{r}} = -\frac{\mu}{r^{3}}\,\mathbf{r} + \mathbf{a}_{p} + \mathbf{a}_{u}",
                "Perturbations and thrust act as added accelerations.",
            ),
            para(f"Perturbations enabled: {', '.join(pert) if pert else 'none (point-mass gravity only)'}."),
            para(
                "Planning and state estimation use the linear Clohessy-Wiltshire model, which assumes a circular reference orbit and a separation "
                f"that is small compared with the orbital radius {cite('cw1960')}."
            ),
            equation(
                r"\ddot{x} = 3n^{2}x + 2n\dot{y} + a_{x},\quad \ddot{y} = -2n\dot{x} + a_{y},\quad \ddot{z} = -n^{2}z + a_{z}",
                "n is the mean motion of the target orbit.",
            ),
            table(
                ["Item", "Value"],
                [
                    ["Integrator", INTEGRATORS[d.integrator]],
                    ["Control step", fmt(sc.timing.control_step_s, 4, "s")],
                    ["Largest integration step", fmt(d.max_step_s, 4, "s")],
                    ["Relative tolerance", fmt(d.relative_tolerance, 2) if d.integrator == "dopri54" else "fixed step"],
                    ["Arithmetic", "IEEE 754 double precision"],
                    [
                        "Relative energy drift of the target",
                        fmt(m.get("energy_drift"), 2) if not d.drag else "not conserved with drag",
                    ],
                    [
                        "Relative momentum drift of the target",
                        fmt(m.get("momentum_drift"), 2) if not (d.drag or d.j2) else "not conserved with these forces",
                    ],
                    ["Model version", run["model_version"]],
                ],
                "Numerical integration",
            ),
            table(
                ["Constant", "Value"],
                [
                    ["Gravitational parameter", fmt(MU_EARTH, 10, "m^3/s^2")],
                    ["Equatorial radius", f"{R_EARTH:,.0f} m"],
                    ["J2", fmt(J2, 9)],
                    ["Earth rotation rate", fmt(OMEGA_EARTH, 7, "rad/s")],
                ],
                f"Physical constants, set {CONSTANTS_VERSION}",
            ),
        ]
        blocks["assumptions"] = b

    if "initial" in want:
        o, r = sc.orbit, sc.relative
        blocks["initial"] = [
            table(
                ["Target orbit", "Value"],
                [
                    ["Epoch (UTC)", sc.epoch.strftime("%Y-%m-%d %H:%M:%S")],
                    ["Semi-major axis", fmt(o.semi_major_axis / 1000, 7, "km")],
                    ["Eccentricity", fmt(o.eccentricity, 4)],
                    ["Inclination", fmt(o.inclination_deg, 5, "deg")],
                    ["Right ascension of ascending node", fmt(o.raan_deg, 5, "deg")],
                    ["Argument of periapsis", fmt(o.arg_periapsis_deg, 5, "deg")],
                    ["True anomaly", fmt(o.true_anomaly_deg, 5, "deg")],
                    ["Period", fmt(o.period / 60, 5, "min")],
                ],
                "Orbital elements of the target at the epoch",
            ),
            table(
                ["Component", "Radial x", "Along-track y", "Cross-track z"],
                [
                    ["Position (m)", *(fmt(c, 5) for c in r.position_m)],
                    ["Velocity (m/s)", *(fmt(c, 4) for c in r.velocity_mps)],
                ],
                "Chaser relative to the target, LVLH",
            ),
            table(
                ["Chaser property", "Value"],
                [
                    ["Mass", fmt(sc.chaser.mass_kg, 5, "kg")],
                    ["Largest thrust", fmt(sc.chaser.max_thrust_n, 4, "N")],
                    ["Specific impulse", fmt(sc.chaser.isp_s, 4, "s")],
                    [
                        "Thrust error, 1-sigma",
                        f"{100 * sc.chaser.thrust_magnitude_error:g} % and {sc.chaser.thrust_direction_error_deg:g} deg",
                    ],
                    ["Random seed", str(sc.seed)],
                ],
                "Vehicle assumptions",
            ),
        ]

    if "orbital" in want and len(h):
        el = elements.from_state(h[-1, I["trx"] : I["trz"] + 1], h[-1, I["tvx"] : I["tvz"] + 1])
        deg = lambda a: "undefined for this orbit" if a is None else fmt(math.degrees(a), 5, "deg")  # noqa: E731
        blocks["orbital"] = [
            chart(
                "Altitude",
                "Altitude (km)",
                t,
                [("Target", col(h, "talt") / 1000, "target"), ("Chaser", col(h, "calt") / 1000, "chaser")],
            ),
            table(
                ["Element", "Final value"],
                [
                    ["Semi-major axis", fmt(el.a / 1000, 7, "km")],
                    ["Eccentricity", fmt(el.e, 4)],
                    ["Inclination", deg(el.i)],
                    ["Right ascension of ascending node", deg(el.raan)],
                    ["Argument of periapsis", deg(el.argp)],
                    ["Orbit type", el.kind],
                ],
                "Osculating elements of the target at the end of the run",
            ),
        ]

    if "navigation" in want and guided and len(h):
        n = sc.navigation
        noise = (
            f"position {n.sigma_position_m:g} m and velocity {n.sigma_velocity_mps:g} m/s"
            if n.sensor == "relative_state"
            else f"range {n.sigma_range_m:g} m and angles {n.sigma_angle_deg:g} deg"
        )
        kind = (
            "Raw measurements without a filter"
            if n.estimator == "raw"
            else "A Kalman filter"
            if n.sensor == "relative_state"
            else "An extended Kalman filter"
        )
        err = norm(h, ("x", "ex"), ("y", "ey"), ("z", "ez"))
        blocks["navigation"] = [
            para(
                f"All measurements are simulated: noise is added to the simulated truth. Noise floor (1-sigma): {noise}, plus {100 * n.range_fraction:g} % of "
                f"range, every {n.interval_s:g} s with {100 * n.dropout_probability:g} % dropouts. {kind} provided the state used by guidance {cite('kalman1960')}."
            ),
            equation(
                r"\mathbf{K} = \mathbf{P}^{-}\mathbf{H}^{T}\left(\mathbf{H}\mathbf{P}^{-}\mathbf{H}^{T}+\mathbf{R}\right)^{-1}",
                "Kalman gain. The covariance update uses the Joseph form.",
            ),
            chart(
                "Position estimation error",
                "Error (m)",
                t,
                [("Error", err, "estimate"), ("3-sigma bound", col(h, "nav3s"), "limit", True)],
                log=True,
            ),
            table(
                ["Statistic", "Value", "Expected"],
                [
                    ["RMS position error", fmt(m.get("rms_estimation_error_m"), 3, "m"), "below the 3-sigma bound"],
                    ["RMS velocity error", fmt(m.get("rms_velocity_estimation_error_mps"), 3, "m/s"), ""],
                    ["Mean NEES", fmt(m.get("mean_nees"), 3), "6 for a consistent filter"],
                    [
                        "Mean NIS",
                        fmt(m.get("mean_nis"), 3),
                        f"{6 if n.sensor == 'relative_state' else 3} (measurement dimension)",
                    ],
                ],
                "Filter performance, first 60 s excluded",
            ),
        ]

    if "guidance" in want and guided and len(h):
        info = INFO[run["algorithm"]]
        trk = norm(h, ("x", "rx"), ("y", "ry"), ("z", "rz"))
        thrust = norm(h, ("ax", None), ("ay", None), ("az", None)) * 1000
        b = [
            para(f"{info['label']}. {info['summary']} Assumption: {info['assumptions']} Limitation: {info['limits']}"),
            chart("Tracking error", "Error (m)", t, [("Position error", trk, "reference")], log=True),
            chart("Commanded acceleration", "Acceleration (mm/s^2)", t, [("Magnitude", thrust, "chaser")]),
            table(
                ["Metric", "Value"],
                [
                    ["RMS tracking error, after 300 s", fmt(m.get("rms_tracking_error_m"), 3, "m")],
                    ["Largest tracking error, after 300 s", fmt(m.get("max_tracking_error_m"), 3, "m")],
                    ["Time until the error stays below 1 m", fmt(m.get("settling_time_s"), 4, "s")],
                    ["Delta-v", fmt(m.get("delta_v_mps"), 4, "m/s")],
                    ["Propellant", fmt(m.get("propellant_kg"), 4, "kg")],
                    ["Mean guidance computation", fmt(m.get("guidance_mean_us"), 3, "microseconds per step")],
                ],
                "Guidance performance",
            ),
        ]
        blocks["guidance"] = b

    if "rendezvous" in want and len(h):
        b = [
            chart("Separation", "Range (m)", t, [("Range", col(h, "range"), "chaser")], log=bool(guided)),
            chart(
                "Relative position in LVLH", "Position (m)", t,
                [("Radial x", col(h, "x"), "x"), ("Along-track y", col(h, "y"), "y"), ("Cross-track z", col(h, "z"), "z")],
            ),
        ]  # fmt: skip
        if not guided:
            miss = norm(h, ("x", "cwpx"), ("y", "cwpy"), ("z", "cwpz"))
            b.append(
                chart(
                    "Linear prediction error",
                    "Clohessy-Wiltshire minus numerical (m)",
                    t,
                    [("Difference", miss, "reference")],
                )
            )
            b.append(
                para(
                    f"The linear prediction departs from the numerical result by {fmt(float(miss[-1]), 3, 'm')} at the end of the run."
                )
            )
        plan = run.get("plan")
        if plan:
            b.append(
                table(
                    ["Transfer plan", "Value"],
                    [
                        ["Transfer time", fmt(plan["transfer_time"] / 60, 4, "min")],
                        ["First impulse", fmt(math.dist(plan["dv1"], (0, 0, 0)), 4, "m/s")],
                        ["Second impulse", fmt(math.dist(plan["dv2"], (0, 0, 0)), 4, "m/s")],
                        ["Closest planned approach", fmt(plan["min_range"], 4, "m")],
                        ["Keep-out radius respected", fmt(plan["satisfied"])],
                    ],
                    "Two-impulse transfer chosen from the estimated state",
                )
            )
        b.append(
            table(
                ["Phase", "Start (s)", "End (s)"],
                [[p["label"], f"{p['start']:.0f}", f"{p['end']:.0f}"] for p in m.get("phases", [])],
                "Mission phases",
            )
        )
        blocks["rendezvous"] = b

    if "docking" in want and len(h):
        c, d = sc.constraints, sc.docking
        b = [
            para(
                "Limits are assumptions of this scenario. They are not operational limits of any spacecraft. Checks use the simulated truth."
            )
        ]
        near = np.isin(col(h, "phase"), [3, 4, 5, 6, 8])
        if near.any():
            tn, hn = t[near], h[near]
            b.append(
                chart(
                    "Lateral offset against the corridor", "Offset (m)", tn,
                    [
                        ("Lateral offset", col(hn, "lateral"), "chaser"),
                        ("Corridor radius", c.corridor_radius_m + np.maximum(0, col(hn, "gap")) * math.tan(math.radians(c.corridor_half_angle_deg)), "limit", True),
                    ],
                )
            )  # fmt: skip
            b.append(
                chart(
                    "Closing speed against the limit", "Speed (m/s)", tn,
                    [
                        ("Closing speed", col(hn, "closing"), "chaser"),
                        ("Limit", c.speed_limit_base_mps + c.speed_limit_slope * np.maximum(0, col(hn, "gap")), "limit", True),
                    ],
                )
            )  # fmt: skip
        if run["outcome"] in ("docked", "docking_failed"):
            v = {k: m.get(k) for k in m}
            rules = [
                ("Lateral offset", v["final_lateral_offset_m"], "<=", d.lateral_tolerance_m, "m"),
                ("Closing speed", v["final_closing_speed_mps"], "<=", d.max_closing_speed_mps, "m/s"),
                ("Capture speed", v["final_closing_speed_mps"], ">=", d.min_closing_speed_mps, "m/s"),
                ("Lateral speed", v["final_lateral_speed_mps"], "<=", d.max_lateral_speed_mps, "m/s"),
                ("Orientation error", v["final_orientation_error_deg"], "<=", d.orientation_tolerance_deg, "deg"),
                ("Roll error", v["final_roll_error_deg"], "<=", d.roll_tolerance_deg, "deg"),
                ("Angular rate", float(h[-1, I["angrate"]]), "<=", d.max_angular_rate_dps, "deg/s"),
                ("Navigation 3-sigma", float(h[-1, I["nav3s"]]), "<=", d.max_navigation_3sigma_m, "m"),
            ]
            b.append(
                table(
                    ["Contact condition", "Value", "Requirement", "Result"],
                    [
                        [
                            n,
                            fmt(x, 3, u),
                            f"{'at most' if op == '<=' else 'at least'} {lim:g} {u}",
                            "pass" if (x <= lim if op == "<=" else x >= lim) else "FAIL",
                        ]
                        for n, x, op, lim, u in rules
                    ],
                    "Conditions evaluated at contact. All must pass.",
                )
            )
        viol = m.get("constraint_violations") or {}
        b.append(
            table(["Constraint", "Times exceeded"], [[k, n] for k, n in viol.items()], "Constraint violations")
            if viol
            else para("No constraint was exceeded during the run.")
        )
        blocks["docking"] = b

    if "events" in want:
        blocks["events"] = [
            table(
                ["Time (s)", "Event", "Detail"],
                [[f"{e['t']:.1f}", e["title"], e["detail"]] for e in events],
                "All recorded events",
            )
        ]
    if "images" in want:
        blocks["images"] = [
            para(
                "Images captured from the 3D view. Spacecraft models are illustrative; positions and attitudes are the simulated state."
            ),
            *({"type": "image", "src": i["src"], "caption": i.get("caption", "")} for i in images),
        ]
    if "limitations" in want:
        points = [
            "This is an educational simulation. It is not validated flight software and must not be used for operations.",
            "Sensors, thrusters and structures are represented by simple statistical models. No hardware is modelled.",
            "Thrust is continuously variable and torque-free. Plume impingement, contact dynamics and flexible structures are not modelled.",
            "The target attitude is prescribed. Attitude knowledge error is a first-order Gauss-Markov process, not the output of an attitude filter.",
            "One run is one noise realisation. Statements about reliability need many seeds, as provided by the guidance comparison.",
        ]
        if h.size and np.nanmax(col(h, "c_model_validity")) > 1:
            points.insert(
                0,
                "In this run the separation exceeded 1 % of the orbital radius, outside the range this project accepts for the linear model.",
            )
        blocks["limitations"] = [{"type": "list", "items": points}]
    if "configuration" in want:
        rows = []
        for sec, val in config.items():
            if isinstance(val, dict):
                for k, x in val.items():
                    if isinstance(x, dict):
                        rows += [[f"{sec}.{k}.{kk}", fmt(y, 8) if not isinstance(y, str) else y] for kk, y in x.items()]
                    else:
                        rows.append(
                            [
                                f"{sec}.{k}",
                                ", ".join(f"{c:g}" for c in x)
                                if isinstance(x, list)
                                else x
                                if isinstance(x, str)
                                else fmt(x, 8),
                            ]
                        )
            elif sec != "description":
                rows.append([sec, val])
        blocks["configuration"] = [
            para(
                "The complete input of this run. Entering the same values with the same model version reproduces the results."
            ),
            table(["Parameter", "Value"], rows, "Scenario configuration"),
        ]
        if run["commands"]:
            blocks["configuration"].append(
                table(
                    ["Time (s)", "Command", "Parameters"],
                    [
                        [f"{c['t']:.0f}", c["kind"], ", ".join(f"{k}={v}" for k, v in c["params"].items())]
                        for c in run["commands"]
                    ],
                    "Operator commands",
                )
            )
    if "references" in want:
        keys = ["cw1960", "fehse2003", "kalman1960", "barshalom2002", "montenbruck2000", "markley2014"]
        keys += {"dopri54": ["dormand1980"], "verlet": ["verlet1967"], "rk4": ["hairer1993"]}[sc.dynamics.integrator]
        keys += ["osqp2020", "dicairano2012"] if run["algorithm"] == "mpc" else []
        blocks["references"] = [{"type": "references", "keys": keys}]

    return {
        "title": run["name"],
        "subtitle": sc.name,
        "generated_for": run["id"],
        "created": run["created"],
        "model_version": run["model_version"],
        "sections": [{"id": s, "title": SECTIONS[s], "blocks": blocks[s]} for s in want if blocks.get(s)],
    }
