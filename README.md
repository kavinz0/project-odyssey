# Project Odyssey

**Orbital Rendezvous & Autonomous Docking Simulator.** *Navigate. Rendezvous. Connect.*

Try it: <https://project-odyssey-zeta.vercel.app>

![The Flight page in Guided mode, during the approach](docs/images/flight.webp)

A numerical simulation of one spacecraft finding, approaching and docking with another. Students fly six missions that build up to a
docking and see why each attempt worked or failed. The same runs open in full engineering depth for analysis and experiments.

> Educational software. It is not flight software, is not validated for operations and does not connect to any
> hardware. Limits and tolerances are scenario assumptions.

## What it does

* **Missions.** From a first orbit to a complete docking and a research question. You choose the plan, the engine flies it, and the recorded
  result decides the grade.
* **Two modes.** Guided shows the essentials and explains every value on a click. Engineering shows everything. Both show the same run: the mode
  never changes a number.
* **Orbital engine.** Two-body gravity with optional J2 and drag, three integrators, both vehicles propagated in an inertial frame.
* **Navigation.** Noisy sensors with dropouts and outliers, linear and extended Kalman filters. Guidance only ever sees the estimate.
* **Guidance.** Proportional, PID, LQR, Clohessy-Wiltshire targeting and model predictive control, all on the same reference path.
* **Docking.** Port-to-port geometry, an approach corridor, a phase machine driven by conditions, and eight contact rules that decide success or failure.
* **3D view.** Earth at true scale, both spacecraft, trajectories, corridor, frames and ten cameras. It draws recorded states and never
  invents motion.
* **Reproducible.** Scenario, seed and operator commands give the same run again, bit for bit on the same installation.
* **Results.** Metrics, run comparison, repeated trials over seeds, PDF reports and CSV export, all from the stored run.

| Place | What it is for |
| --- | --- |
| Mission | Six missions, their goals, your grades and records |
| Flight | The 3D view, the current objective, the controls and, in Engineering mode, commands, telemetry and charts |
| Analysis | Orbital mechanics, relative motion, navigation, guidance, docking, errors, limits and experimental results of a flight |
| Spacecraft | Every component of both vehicles, and whether the engine simulates it or only draws it |
| Research Lab | Scenario builder, repeated experiments, stored results, reports, model limits, lessons and literature |

| | |
| --- | --- |
| ![The mission list](docs/images/missions.webp) | ![The Flight page in Engineering mode](docs/images/engineering.webp) |

## Run it

Needs [uv](https://docs.astral.sh/uv/) (it installs Python 3.12) and Node 22.12, 24 or 26.

```bash
uv sync
cd frontend && npm install && cd ..
node scripts/dev.mjs
```

Open http://localhost:3000. For the faster production build:

```bash
cd frontend && npm run build && cd ..
node scripts/dev.mjs --prod
```

Start with mission 1, or open Flight and watch **Full rendezvous and docking**. A docking lasts 80 simulated minutes; at the speed "Auto" the
quiet parts pass quickly and the last metres run slowly.

The engine also works without the interface:

```python
from odyssey_sim.engine.simulator import Simulator
from odyssey_sim.scenarios.presets import PRESETS

sim = Simulator(PRESETS["full-mission"])
history = sim.advance(1_000_000)  # one row per second, columns in odyssey_sim.engine.columns
print(sim.outcome, sim.outcome_reasons)
```

## Settings

No setting is needed for local use. `.env.example` lists them all.

| Variable | Read by | Default | Meaning |
| --- | --- | --- | --- |
| `DATABASE_URL` | API | SQLite in `data/` | PostgreSQL address |
| `ODYSSEY_ALLOWED_ORIGINS` | API | localhost:3000 | Web addresses allowed to call the API directly, separated by commas |
| `ODYSSEY_KEEP_DAYS` | API | off, 30 at Vercel | Deletes flights this many days after launch, whenever a new one is launched. Without it flights are kept |
| `ODYSSEY_API_URL` | web **build** | http://127.0.0.1:8000 | Where the web server finds the API. Fixed when `next build` runs |
| `NEXT_PUBLIC_ODYSSEY_SHARED` | web **build** | off, on at Vercel | `1` gives each browser its own private workspace. Use it on any public installation |
| `ODYSSEY_DIST_DIR` | web | `.next` | Build folder |
| `PORT`, `API_PORT`, `HOST` | `scripts/dev.mjs` | 3000, 8000, 127.0.0.1 | `HOST=0.0.0.0` opens the application to the local network |
| `ODYSSEY_TEST_POSTGRES` | API tests | off | Server for a test on PostgreSQL, such as `postgresql://user@127.0.0.1:5432`. Each test process creates its own database |
| `PLAYWRIGHT_CHROMIUM` | browser tests | Playwright's own | Path of another Chromium |
| `PLAYWRIGHT_SOFTWARE_GL` | browser tests | off | `1` draws the 3D view without the graphics card, as on GitHub |

`.env` files are not loaded automatically. Set the variables in the shell or on the host.

## Test it

```bash
uv run pytest
uv run ruff check .
cd frontend && npm run typecheck && npm run lint && npm test
cd frontend && npx playwright install chromium && npm run e2e   # builds its own copy
```

What the tests prove is described in [docs/TESTING_STRATEGY.md](docs/TESTING_STRATEGY.md).

## Put it online

**On Vercel**, `vercel.json` builds the web application and the API as two services of one project. Connect the repository, connect a PostgreSQL
database (it sets `DATABASE_URL`) and add a rate limit for `/api/` in the project's firewall. The Python packages
are above the normal size limit, so the project needs `VERCEL_SUPPORT_LARGE_FUNCTIONS=1`. The API starts from
`backend/vercel_entry.py`, because Vercel does not install the project as a package. Every push to `main` is then published.

**Elsewhere**, run the two parts separately.

1. Run the API on any host for Python with a PostgreSQL database: `uvicorn odyssey_api.main:app --host 0.0.0.0 --timeout-keep-alive 75`.
   Keep the 75 s: with the default of 5 s, requests occasionally hit a connection that has just closed.
2. Build `frontend/` with `ODYSSEY_API_URL` set to the API and `NEXT_PUBLIC_ODYSSEY_SHARED=1`.
3. Put a rate limit in front of the API. The application has no accounts, quota or limit of its own, and each run costs processor time and storage.

## Documents

| | |
| --- | --- |
| [Technical model](docs/TECHNICAL_MODEL.md) | Equations, frames, assumptions, limits, measured accuracy |
| [Architecture](docs/ARCHITECTURE.md) | Parts, decisions and data flow |
| [Testing strategy](docs/TESTING_STRATEGY.md) | What is checked and against what |
| [Design system](docs/DESIGN_SYSTEM.md), [design references](docs/DESIGN_REFERENCES.md) | Look, colour and where the ideas came from |
| [Development status](docs/DEVELOPMENT_STATUS.md) | What is done, known limits, next steps |
| [Plan](docs/PROJECT_ODYSSEY_PLAN.md), [skill usage](docs/SKILL_USAGE.md) | How it was built |

## Credits

Earth imagery: NASA Blue Marble Next Generation (April 2004), NASA Black Marble (2016) and VIIRS / Suomi NPP true-colour imagery of 20 and 22 March
2023 from NASA GIBS, from which `scripts/build_clouds.py` derives the cloud layer. NASA does not endorse this project. Spacecraft models are original and
do not depict real vehicles.
