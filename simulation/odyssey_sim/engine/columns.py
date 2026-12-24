"""Recorded state history: one row per recorded control step, float64. Order is part of the API contract."""

COLUMNS: tuple[str, ...] = (
    "t",
    # target and chaser, ECI, m and m/s
    "trx", "try", "trz", "tvx", "tvy", "tvz",
    "crx", "cry", "crz", "cvx", "cvy", "cvz",
    # true relative state, LVLH
    "x", "y", "z", "vx", "vy", "vz",
    # estimated relative state, 1-sigma, position covariance off-diagonals
    "ex", "ey", "ez", "evx", "evy", "evz",
    "sx", "sy", "sz", "svx", "svy", "svz",
    "pxy", "pxz", "pyz",
    # latest measurement converted to LVLH position (NaN when none), status code, consistency statistics
    "mx", "my", "mz", "mstat", "nis", "nees",
    # innovation (measurement minus prediction) and its predicted 1-sigma, first three channels
    "n1", "n2", "n3", "ns1", "ns2", "ns3",
    # reference trajectory
    "rx", "ry", "rz", "rvx", "rvy", "rvz",
    # applied acceleration in LVLH, accumulated delta-v, chaser mass
    "ax", "ay", "az", "dv", "mass",
    # attitudes body to ECI (scalar last), chaser body rate in body axes (rad/s)
    "cqx", "cqy", "cqz", "cqw", "cwx", "cwy", "cwz",
    "tqx", "tqy", "tqz", "tqw",
    # port geometry: m, m, m/s, m/s, deg, deg, deg/s
    "gap", "lateral", "closing", "latspeed", "orient", "roll", "angrate",
    # range, range rate, altitudes, two-body specific energy and angular momentum, sunlight flag
    "range", "rrate", "talt", "calt", "tenergy", "tmomentum", "cenergy", "sunlit",
    # open-loop Clohessy-Wiltshire prediction from the initial state (free drift only)
    "cwpx", "cwpy", "cwpz",
    # share of each constraint limit in use (NaN when not applicable), order of constraints.monitor.NAMES
    "c_corridor", "c_closing_speed", "c_orientation", "c_keep_out", "c_range_bound", "c_navigation",
    "c_model_validity",
    "nav3s", "phase",
)  # fmt: skip

INDEX = {name: i for i, name in enumerate(COLUMNS)}
WIDTH = len(COLUMNS)

UNITS: dict[str, str] = {
    **dict.fromkeys(("trx", "try", "trz", "crx", "cry", "crz", "x", "y", "z", "ex", "ey", "ez"), "m"),
    **dict.fromkeys(("sx", "sy", "sz", "mx", "my", "mz", "rx", "ry", "rz", "gap", "lateral", "range"), "m"),
    **dict.fromkeys(("talt", "calt", "cwpx", "cwpy", "cwpz", "nav3s"), "m"),
    **dict.fromkeys(("tvx", "tvy", "tvz", "cvx", "cvy", "cvz", "vx", "vy", "vz", "evx", "evy", "evz"), "m/s"),
    **dict.fromkeys(("svx", "svy", "svz", "rvx", "rvy", "rvz", "dv", "closing", "latspeed", "rrate"), "m/s"),
    **dict.fromkeys(("ax", "ay", "az"), "m/s^2"),
    **dict.fromkeys(("pxy", "pxz", "pyz"), "m^2"),
    **dict.fromkeys(("cwx", "cwy", "cwz"), "rad/s"),
    **dict.fromkeys(("orient", "roll"), "deg"),
    **dict.fromkeys(("tenergy", "cenergy"), "J/kg"),
    "t": "s",
    "mass": "kg",
    "angrate": "deg/s",
    "tmomentum": "m^2/s",
}
