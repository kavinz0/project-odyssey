# Testing strategy

A simulator can look right and be wrong. The tests therefore compare the engine with something independent: an analytic solution, a second
numerical method, a conserved quantity or a statistical expectation. Repeating the engine's own formula in a test proves nothing.

| Suite | Tests | Time* | Command |
| --- | --- | --- | --- |
| Engine and API (pytest, 4 processes) | 191, four only on PostgreSQL | 20 to 75 s | `uv run pytest` |
| Display code, mission grading, explanations (Vitest) | 83 | 1 s | `cd frontend && npm test` |
| Browser (Playwright, production build) | 34, one only without a graphics card | 1 to 2 min | `cd frontend && npm run e2e` |
| Style and types | | 15 s | `uv run ruff check .`, `npm run typecheck`, `npm run lint` |

\* Apple M2, 8 GB.

## Engine: what is compared with what

| Part | Checked against |
| --- | --- |
| Two-body propagation | Universal-variable Kepler solution, which itself is checked against SciPy's DOP853 |
| Integrators | Measured convergence order (4, 2 and tolerance for the adaptive method), energy and momentum conservation |
| J2 | Analytic secular drift of the ascending node, conservation of energy including the J2 potential |
| Drag | Analytic decay rate of a circular orbit |
| Frames | Round trips, a finite-difference check that relative velocity is the derivative of relative position, known Sun positions at equinox and solstice |
| Clohessy-Wiltshire | Matrix exponential, semigroup property, nonlinear motion with the expected second-order growth of the error |
| Kalman filters | NEES and NIS inside their chi-square intervals over many runs; a deliberately overconfident filter must be detected |
| Quadratic program | SciPy's bounded least squares and SLSQP |
| Guidance | Stability of the closed loop, convergence of every law, only laws with an orbital model hold an R-bar point without offset |
| Attitude | Energy and momentum of free rotation, limits of torque and rate |
| Docking | Hand-computed geometry, each contact rule broken one at a time, each forbidden phase change |
| Whole missions | Every example ends as its description says; 20 noise seeds of the comparison case must dock at least 19 times |

## Rules the tests protect

* **Failure is reported as failure.** A misaligned or rotating target must never give a success. Contact before validation fails.
* **Reproducibility.** The same input gives identical bytes. A run cut into pieces, with every checkpoint passed through JSON, equals an uninterrupted
  run. An operator command gives the same run again when replayed.
* **Missing is not zero.** Undefined metrics are empty, and pages without runs show no numbers.
* **One source.** The TypeScript helpers that draw orbits are compared with values exported from the engine
  (`scripts/export_fixtures.py`). A Python test fails if the exported file is out of date.

## API

Real HTTP requests against a temporary database: segments, rewinding commands, reports of every example, separation of workspaces, limits on
size and values, damaged pictures, unknown ids, deletion of old flights. Two tests protect the storage order: changes are committed before the response, and two processes
on one run give a clean conflict.

With `ODYSSEY_TEST_POSTGRES` the same tests run on a PostgreSQL server, together with four more: several servers on one run take turns, several
launches can delete old flights at once, several servers can start on an empty database, and text that PostgreSQL refuses gives a clear error. GitHub runs only the SQLite version.

## Browser

A production build, its own API and an empty database. Each test has its own workspace. Tests operate the interface as a person does: start a
mission, change speed, abort, scrub, save, compare, export PDF and CSV, reload, use a phone. One test reads the telemetry on screen
and compares it with the recorded row in the exported table.

Five missions are flown through the interface twice each: the plan a student finds first has to fail, a better one has to pass, and the grade has to
be there after a reload. Another test switches between Guided and Engineering and checks that time and distance stay the same. Pages fail their test on any console error.

GitHub runs all suites on every push to `main` (`.github/workflows/ci.yml`). Its machines have no graphics card, so the 3D view is drawn by the
processor. To run the browser tests the same way on a Mac: `PLAYWRIGHT_SOFTWARE_GL=1 npm run e2e`.

## Manual checks

Appearance and motion were reviewed in screenshots at desktop, tablet and phone size. Performance was measured in the production build while a mission
played, for 5 s each: Flight in both modes at 1440 × 900, Flight in Engineering mode at 1920 × 1080 and the navigation charts. All ran at 60 frames per
second with 95 % of frames within 16.8 ms and no task longer than 50 ms. Random and extreme input was sent to the API; the crashes it
found are now tests.

## Not covered

* Other browsers than Chromium, and real phones. The phone tests use an emulated device.
* Long sessions and many simultaneous users.
* Comparison with flight data or with an established tool such as GMAT.
