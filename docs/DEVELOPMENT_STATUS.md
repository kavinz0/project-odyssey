# Development status

**25 December 2026. Version 1.0.0. All phases of the plan are built, and the interface was redesigned for students (see
[the redesign record](../ODYSSEY_UI_REDESIGN_PROGRESS.md)). The code is in a private GitHub repository. The app is online at <https://project-odyssey-zeta.vercel.app>.**

## Phases

| Phase | State | Where |
| --- | --- | --- |
| 0 Audit, plan, architecture | done | `docs/` |
| 1 Design tokens, shell, components | done | `frontend/app/globals.css`, `frontend/components/{ui,shell}` |
| 2 Orbital engine | done | `simulation/odyssey_sim/{orbital,propagation,frames,relative_motion}` |
| 3 3D environment | done | `frontend/components/scene` |
| 4 Flight (first called Mission Control) | done | `frontend/components/{flight,mission}`, `frontend/lib/{mission,playback}.ts` |
| 5 Navigation | done | `simulation/odyssey_sim/{navigation,estimation}` |
| 6 Guidance | done | `simulation/odyssey_sim/guidance` |
| 7 Rendezvous and docking | done | `simulation/odyssey_sim/{docking,constraints,engine}` |
| 8 Results, comparison, reports | done | `backend/odyssey_api/{runs.py,report}` |
| 9 Visual review | done on desktop, tablet and phone sizes | |
| 10 Tests, profiling, security review, build | done; the tests run on GitHub on every push | `.github/workflows/ci.yml` |
| Redesign: missions, two modes, explanations, Spacecraft, Research Lab | done | `frontend/components/{missions,flight,spacecraft,lab}`, `frontend/lib/{missions,glossary,craft,insight}.ts` |
| Publishing | done: private repository, public site on Vercel with a Neon PostgreSQL database; every push to `main` is published | `vercel.json`, `backend/vercel_entry.py` |

## Known limits

Physics limits are in [TECHNICAL_MODEL.md](TECHNICAL_MODEL.md). Limits of the software:

* **No accounts or quota.** With `NEXT_PUBLIC_ODYSSEY_SHARED=1` each browser holds a random key to its own data. Whoever has the key has the
  data, and losing the browser storage loses access. The public site allows 1200 API requests a minute from one internet address (Vercel firewall);
  other public installations need their own limit.
* **The public site keeps flights for 30 days** (`ODYSSEY_KEEP_DAYS`); every launch deletes older ones of all visitors. Scenarios, comparisons and
  the progress stored in the browser stay. A flight takes 0.6 to 3 MB and the free database holds 1 GB, so more than about 350 full docking missions
  in 30 days would still fill it. A local installation deletes nothing by itself.
* **PostgreSQL is tested by hand only** (version 18, all API tests; all browser tests against the public site on 25 December 2026). GitHub runs the
  tests on SQLite.
* **A run needs 0.7 to 3.7 MB of storage.** Nothing is deleted automatically, so a small database fills after some hundred runs.
* **No migrations.** Tables are created when missing. A later change to a table needs a migration tool.
* **Only Chromium was tested**, on a Mac with Apple M2. Phone tests use emulation.
* **The library list is fixed** in `backend/odyssey_api/library.json`; there is no search of outside databases.

* **Mission progress lives in one browser.** It is not part of the stored runs, so another computer starts from zero.

No open defects are known.

## Defects found late and fixed

| Defect | Cause | Protection |
| --- | --- | --- |
| Occasional failed request | Web server and API closed idle connections at the same moment | API waits 75 s |
| Deleted scenario visible once more; success reported before saving | The transaction was committed after the response | Test on the order of commit and response |
| Server error when two processes advance one run | Key conflict was not translated | Status 409 and a test |
| Page almost unusable without a graphics card | Frames slower than 250 ms were taken for pauses, so the quality was never reduced | Low quality from the start when the processor draws, rests between long frames, tests |
| Export hidden in Guided mode; closed side panes could still be reached with the keyboard | The panes of Reports started closed, and a closed pane only had a width of zero | Open on pages where the panes are the point, inert when closed, a test |
| Error on wrong addresses | The prebuilt 404 page did not know the address, so its menu differed from the one in the browser | Built per request, a test |
| The API did not start on Vercel | The host does not install the project, so its source folders were not found | `backend/vercel_entry.py`, a test that starts the API the same way |
| Server errors for extreme numbers and damaged pictures | Missing bounds | Bounds and tests |

## Possible next steps

1. Watch the size of the public database when a whole class uses the site.
2. Compare a free-drift case with GMAT and add the result to the technical model.
3. Elliptical-orbit relative motion (Yamanaka and Ankersen), which removes the eccentricity limit of planning and filtering.
4. Individual thrusters with minimum pulse and torque coupling.

## If you continue development

Run `uv run pytest` before and after any engine change. If recorded columns or results change on purpose, raise `MODEL_VERSION` and run
`uv run python scripts/export_fixtures.py`, so that the display code is compared with the new values.
