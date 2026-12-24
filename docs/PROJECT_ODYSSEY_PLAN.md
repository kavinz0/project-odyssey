# PROJECT ODYSSEY: development plan

Orbital Rendezvous & Autonomous Docking Simulator. *Navigate. Rendezvous. Connect.*

An educational simulator. Not flight software, not validated for operations, not connected to hardware.

## Audit (2026-12-24)

| Item | Finding |
| --- | --- |
| Repository | None existed. Created from empty in `project-odyssey/`. |
| Machine | Apple M2, 8 GB RAM, about 10 GB free disk. Sets the performance target: "ordinary laptop" is the development machine. |
| Runtimes | Node 26, Python 3.12 through `uv`, git. |
| Missing | `gh`, `vercel`, Docker, PostgreSQL. SQLite is the local database; the PostgreSQL path is configuration only. |
| Browser testing | Built-in browser for visual checks, Playwright for automated tests. |
| Skills | See `SKILL_USAGE.md`. |

## What drives the design

1. **One source of truth for physics.** The Python engine owns every dynamic state. The browser draws
   recorded states and interpolates between them.
2. **The run is a deterministic stepper, not a batch job.** The engine advances in segments and saves a
   checkpoint after each. Pausing stops requesting segments, so the engine really stops. An operator command
   (abort, switch guidance) is applied at the playhead by restoring the nearest checkpoint, so live
   intervention and exact reproducibility coexist.
3. **Nothing decorative that looks like data.** If it moves or shows a number, it comes from a recorded column.

## Mathematical models

| Area | Model |
| --- | --- |
| Gravity | Point mass; optional J2; optional exponential-atmosphere drag |
| Integration | RK4, velocity Verlet (symplectic), Dormand-Prince 5(4) adaptive |
| Reference solution | Universal-variable Kepler propagation, SciPy DOP853 in tests |
| Relative motion | Nonlinear differencing of two inertial states (truth); Clohessy-Wiltshire (planning, filtering, comparison) |
| Attitude | Rigid-body chaser with torque-limited PD control; target holds an LVLH attitude with optional residual rate |
| Navigation | Relative position/velocity sensor, or range/azimuth/elevation sensor; noise, dropout, outliers |
| Estimation | Linear Kalman filter, extended Kalman filter, or raw measurement for contrast |
| Guidance | Proportional, PID, LQR, CW impulsive targeting, model predictive control |
| Docking | Port-to-port geometry, constraint monitor, explicit state machine, contact validation |

Equations, frames and limits are in `TECHNICAL_MODEL.md`.

## Phases

| Phase | Scope | Exit test |
| --- | --- | --- |
| 0 | Audit, architecture, docs | This document |
| 1 | Design tokens, shell, shared components | Shell works at desktop, tablet and phone widths |
| 2 | Orbital engine | Analytic comparisons, convergence order and conservation tests pass |
| 3 | 3D environment | Two-scale scene renders without depth artefacts from 5 m to 60,000 km |
| 4 | Mission Control | Every control changes the engine or the playhead |
| 5 | Navigation | Filter is statistically consistent (NEES, NIS) |
| 6 | Guidance | Every strategy tested on the same scenarios |
| 7 | Rendezvous and docking | Success, each failure mode and abort covered by tests |
| 8 | Results and reports | PDF and CSV come from the stored run |
| 9 | Visual polish | Reviewed in the browser at each size |
| 10 | Release | Full test suite, profiling, security review, build |

Phase 2 is finished before anything depends on it. Order of work: engine, API, shell, 3D, Mission Control,
other pages, reports, polish.

## Risks

| Risk | Response |
| --- | --- |
| Depth precision across nine orders of magnitude | Two scenes (Mm and m) drawn in sequence with a floating origin |
| Python speed for closed-loop runs | Scalar arithmetic in the hot path, measured budget below 1 ms per step |
| Serverless hosting has no long-lived process | Engine checkpoints are stored, so any instance can continue any run |
| 8 GB of memory | Three quality tiers, 2k/4k/8k textures, one shared canvas for all pages |
| Linearised model used outside its range | Validity monitor compares separation and eccentricity with stated limits and warns |
