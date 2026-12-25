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

**AD-9. 3D code loads only where it is needed.** three.js and the scene are one lazily loaded part, mounted when a page
first shows a viewport (`components/scene/viewport.tsx`). Pages that only need a picture or the frame counter talk to it through
`components/scene/bridge.ts`, which has no three.js import. Earth pictures are decoded off the main thread; the 2K set is shown
first and replaced by the size the quality setting asks for.

**AD-10. The API trusts nothing.** Scenario numbers have bounds, so extreme input gives a message and not an overflow. Bodies are
counted while they arrive and stop at 12 MB. Report pictures are decoded and size-checked before use. Every row belongs to a
workspace, and every query filters by it. Locks per run come from a fixed pool, so unknown ids cannot grow memory.

**AD-11. Local by default.** `scripts/dev.mjs` listens on 127.0.0.1. The API keeps idle connections for 75 s because the Next.js
proxy and uvicorn otherwise both close them at 5 s, and a request sent at that moment fails (measured: 18 of 420 requests with the default,
none of 420 with 75 s).

**AD-12. The interface mode is only a view.** Guided and Engineering are one setting in the browser (`lib/settings.ts`). Components read it to
decide what to show. It is not sent to the API and not stored with a run, and a browser test compares a value before and after the switch.

**AD-13. Missions are graded from the record.** `frontend/lib/missions.ts` holds each mission as data: a scenario, the choices left to the student,
and goals. The grade is a function of the stored run (its history, metrics and outcome). Nothing the interface does can complete a mission, and an
operator command that changes the conditions makes the attempt "not counted". Progress is kept in the browser.

**AD-14. Explanations have one source.** `lib/glossary.ts` defines each term once: plain words, why it matters, exact definition, symbol and unit.
Labels, charts, limit bars and cards all refer to it by key. The value shown as "Now" is read from the history at the playhead.

**AD-15. A preview stores nothing.** `POST /api/scenarios/preview` flies the start of a scenario without control. With `guided=true` it flies the first
ten minutes with guidance. The briefing, the builder and the Spacecraft page use it, so their pictures come from the engine too.

## Data flow of a live run

1. `POST /api/runs` with a scenario stores the run and its initial checkpoint.
2. The browser asks `POST /api/runs/{id}/advance` for the next segment when the buffer ahead of the playhead is short.
3. The API restores the engine, advances it, stores the segment and the new checkpoint, and returns the segment.
4. When the engine reaches a terminal state the API computes metrics from the full history and closes the run.

## Persistence

SQLite by default (`data/odyssey.db`), PostgreSQL when `DATABASE_URL` is set. Several servers can share it: a request that moves a run forward locks its row. Tables: `scenarios`, `runs`, `segments`,
`events`, `experiments`, `experiment_cases`, `activity`.

## Deployment shape

The web server forwards `/api` to the address in `ODYSSEY_API_URL`, which is fixed at build time. Because the checkpoint of every run is stored,
any API process can continue any run, so the API can be restarted or scaled without losing a mission. The locks that order requests for one run
live inside a process; between processes the segment key in the database decides, and the slower request gets status 409 and can be repeated.

Every change is committed before its response is sent, so a client that reloads right after a change sees it.
