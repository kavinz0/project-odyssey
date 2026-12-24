# Architecture

```
frontend/  Next.js, React Three Fiber, uPlot        draws and controls
   |  HTTP: JSON for control, float64 columns for state history
backend/odyssey_api/  FastAPI, SQLAlchemy           stores missions, serves segments, builds reports
   |  function calls
simulation/odyssey_sim/  NumPy, SciPy, Pydantic     all physics; no web or database imports
```

Dependencies point downward only. `odyssey_sim` can be used from a notebook without the API.

## Decisions

**AD-1. Segmented deterministic engine.** `Simulator.advance(n)` runs n fixed control steps and returns
recorded rows. `Simulator.checkpoint()` returns plain JSON containing every state, filter, controller integral
and the random generator state. `Simulator.restore()` continues bit-for-bit. A test asserts that one
600-step run equals six 100-step runs through a JSON round trip.

**AD-2. Commands rewind to the playhead.** The browser buffers a little ahead of the playhead. When the
operator issues a command at time t, the API restores the last checkpoint at or before t, replays to t,
applies the command, deletes later segments and logs the event. Scenario + seed + command log therefore
always reproduces the same run.

**AD-3. Binary history.** Segments travel and are stored as little-endian float64 columns with a JSON header.
No rounding, about 0.7 kB per recorded step, and the browser reads them as typed arrays without parsing.

**AD-4. Simulation time is not render time.** The engine uses a fixed control step. The browser keeps a
playhead in simulation seconds and advances it by wall time x speed. Positions between samples use cubic Hermite
interpolation (position and velocity are both recorded); attitudes use slerp.

**AD-5. Two-scale rendering.** Earth and orbits are drawn in megametres, spacecraft in metres. Both scenes use
inertial axes. The near scene is offset to the camera focus before conversion to float32.

**AD-6. One canvas.** The WebGL canvas lives in the shell and is moved into whichever page shows a viewport,
so changing page does not rebuild shaders or textures. With no viewport on screen, nothing is drawn.

**AD-7. TypeScript mechanics are display helpers.** `frontend/lib/astro` samples osculating orbits and
free-drift predictions for drawing. Fixtures exported from the Python engine check it. It never feeds a result.

**AD-8. One report model.** The API builds a list of typed blocks from the stored run. The browser preview
and the PDF both render that list, so they cannot disagree.

## Data flow of a live run

1. `POST /api/runs` with a scenario stores the run and its initial checkpoint.
2. The browser asks `POST /api/runs/{id}/advance` for the next segment when the buffer ahead of the playhead is short.
3. The API restores the engine, advances it, stores the segment and the new checkpoint, and returns the segment.
4. When the engine reaches a terminal state the API computes metrics from the full history and closes the run.

## Persistence

SQLite by default (`data/odyssey.db`), PostgreSQL when `DATABASE_URL` is set. Tables: `scenarios`, `runs`, `segments`,
`events`, `experiments`, `experiment_cases`, `activity`.
