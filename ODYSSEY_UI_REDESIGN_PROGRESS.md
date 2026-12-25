# Odyssey UI redesign: progress

Working branch: `redesign`. The simulation engine and the database are not changed by this work. The API has one addition:
`POST /api/scenarios/preview?guided=true` returns the first ten minutes of a scenario flown with guidance and stores nothing.
Read this file first when resuming.

## Current phase

All eight phases are finished. What is left is outside the interface work: hosting.

## Rules for this work

* Every number on screen comes from the stored history of an engine run, or from a call to the engine.
* Guided and Engineering mode show the same run. The mode changes what is visible, never the scenario or a value.
* A mission counts as completed only when a finished run meets its conditions. The check reads the run, not a button.
* No feature disappears. Each one listed below has a new place.

## Feature inventory (audit of 2026-12-25)

### Existing and functional

| Feature | Before | After |
| --- | --- | --- |
| Launch, play, pause, step, scrub, speeds, compute to end, stop | `/mission` | Flight |
| 3D view: 9 cameras, 11 layers, part selection, full screen, picture | `/mission` and analysis pages | Flight, Analysis, Spacecraft, Mission |
| Scenario form with engine validation | `/mission` left pane, `/scenarios` | Flight (Engineering), Lab scenario builder |
| Live commands: change law, sensor noise, outage, abort, continue | `/mission` | Flight |
| Telemetry: relative state, docking checks, limits, guidance, estimation, elements | `/mission` right pane | Flight, "All telemetry" |
| Chart dock and event log | `/mission` bottom pane | Flight |
| Propagation, elements, frame conversion, accuracy study, engine checks | `/orbital` | Analysis, Orbital mechanics |
| Trajectory plots, closest approach, transfer plan, uncertainty | `/rendezvous` | Analysis, Relative motion |
| Truth, measurement and estimate, 3σ ellipse, NIS, NEES | `/navigation` | Analysis, Navigation |
| Tracking error, thrust, Δv, control laws explained | `/guidance` | Analysis, Guidance |
| Monte Carlo comparison of control laws | `/guidance`, second tab | Lab experiments, Analysis experimental results |
| Reticles, phases, approach profiles, contact checks | `/docking` | Analysis, Docking |
| Stored runs, replay, comparison, notes, delete | `/results` | Lab results |
| Reports as PDF and CSV | `/reports` | Lab reports |
| Research library, 10 lessons with interactive figures | `/library`, `/learn` | Lab library, Lab documentation |
| Search (Command-K), notifications, settings, data export and import | shell | shell |

### Existing but incomplete

* Charts name their unit but not their axes. The enlarged view exists only in a menu.
* The timeline draws events as marks without words.
* Limits are shown as a share now, not as a history on one page.
* Example scenarios have a description but no goal, no instructions and no verdict.

### Planned but not implemented before this work

* Missions with objectives, grading, progress and records
* Guided and Engineering mode
* Explanations attached to values
* Top-down camera, distance line between the spacecraft
* Spacecraft page
* One page with the model assumptions and limits

### Broken

Nothing found. State before the redesign: 16 browser tests passed and 1 skipped, 54 interface tests, all engine and API tests passed.

### Requires UI redesign only

Shell and navigation, overview, Mission Control layout, analysis page frame, type size, chart captions.

## Design decisions

* **Places**: Mission, Flight, Analysis, Spacecraft, Research Lab. Analysis and Lab have tabs. Old addresses redirect.
* **Mode**: stored in the browser with the other settings, Guided by default.
* **Look**: navy and graphite surfaces, blue for the chaser and for actions, teal for the target, amber only for limits.
  One family (Geist), figures in Geist Mono. Overlay panels on the 3D view are solid enough to read over a bright Earth.
* **Motif**: the mark of the project, two orbits that meet at one point. Apart means a mission is open, touching means it is done.

## Mission definitions checked on the engine

Sweeps of the student's choices through the real engine (110 runs) fixed the thresholds:

| Mission | Choices | Passes | Fails |
| --- | --- | --- | --- |
| 1 First orbit | altitude | 96 min period at about 567 km | 420 km gives 93.0 min |
| 2 Closing the gap | height below the target | 600 to 800 m pass at 670 to 790 m | 300 m ends 3.3 km away, 1000 m passes at 984 m |
| 3 Rendezvous | transfer time, navigation filter | 55 to 70 min, Δv 1.2 to 1.9 m/s | 40 min costs 4.7 m/s, 71 min enters the keep-out sphere |
| 4 Final approach | approach speed, contact speed | 0.2 m/s and more, contact up to 0.09 m/s | contact at 0.11 m/s breaks the speed limit, 0.1 m/s runs out of time |
| 5 Docking | transfer time, approach speed, control law | 50 to 80 min depending on the law | 25 min costs 6.5 to 7.9 m/s |
| 6 Research challenge | laws, seeds, noise levels, conclusion | conclusion agrees with the data | conclusion does not |

## Phases

- [x] 1 Audit
- [x] 2 Design system, navigation, modes
- [x] 3 Mission experience
- [x] 4 Flight
- [x] 5 Explanations
- [x] 6 Analysis, Spacecraft, Research Lab
- [x] 7 Polish
- [x] 8 Validation

## Files and components by phase

| Phase | Main files |
| --- | --- |
| 2 | `components/shell/` (navigation in `nav.ts`), `lib/settings.ts` (mode), `components/missions/rings.tsx`, redirects in `next.config.ts` |
| 3 | `lib/missions.ts` (definitions and grading), `components/missions/`, `tests/missions.test.ts`, `e2e/missions.spec.ts` |
| 4 | `components/flight/` (flight, objective, essentials, camera bar, review), `lib/words.ts` |
| 5 | `lib/glossary.ts`, `components/ui/explain.tsx`, `term` on rows, limit bars and charts |
| 6 Analysis | `components/analysis/` (workbench, overview, uncertainty, constraints, experiments), `lib/insight.ts` |
| 6 Spacecraft | `lib/craft.ts` (components, what is simulated and what is only drawn), `components/spacecraft/`, body axes and part aiming in `components/scene/` |
| 6 Lab | `components/lab/` (overview, experiments with plans in the address, model page), `lib/model.ts`, `components/scenarios/` (three stages, start drawn to scale) |

## Polish

* Phone: the player row, the bars of Analysis, the progress list and the label of the target fit 390 px.
* Without a flight, the start panel fills the page on small screens.
* Camera changes are jumps when the system asks for reduced motion.
* Reports show their sections and the export in Guided mode. Closed side panes cannot be reached with the keyboard.
* No page scrolls sideways on a desktop; hidden text in a closed pane used to widen it by 12 px.
* A wrong address shows a page with a way back.
* The card of a spacecraft part no longer covers the camera bar. Small charts show no empty axis marks and no cut legend.

## Known issues

* Mission progress is kept in the browser, not in the stored runs.
* Phones and tablets were checked by emulation, not on real devices. Only Chromium was tested.

## Testing results, 25 December 2026

| Check | Result |
| --- | --- |
| Browser tests on the production build, empty database | 32 passed, 1 skipped (it needs a browser without a graphics card) |
| The same tests drawn in software, as on GitHub | 33 passed |
| Interface tests | 83 passed |
| Engine tests | 144 passed |
| API tests | 38 passed, 3 skipped (they need a PostgreSQL server) |
| Types, lint, Python style | clean |
| Playback, 5 s each: Flight Guided and Engineering at 1440 × 900, Flight Engineering at 1920 × 1080, navigation charts | 60 frames per second, no long tasks |
| Screens looked at | every place in both modes on desktop, main pages on tablet and phone |

Engine code did not change. The API gained one option, `POST /api/scenarios/preview?guided=true`.

## Next recommended action

Host the application, see the README, "Put it online".
