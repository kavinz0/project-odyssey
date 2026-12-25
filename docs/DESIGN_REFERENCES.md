# Design references

Real tools and pages that shaped the interface, and what was taken from each: ideas, never assets, code, text or layouts.
How the result is specified is in [DESIGN_SYSTEM.md](DESIGN_SYSTEM.md).

## Pictures supplied with the brief

| Picture | Taken from it | Left out |
| --- | --- | --- |
| Analysis plot of a target and a chaser orbit with body axes | Trajectories, frames and vehicles belong in one picture; axes need labels | Plot-window look |
| Dark simulator with panels around a satellite | The viewport is the subject; configuration left, telemetry right | Floating rounded panels |
| Satellite over Earth, cinematic | Hard sunlight, dark shadow side, thin blue atmosphere, true-scale horizon | Camera drift and lens effects without information |
| Docking simulator with a crosshair view | A view along the docking axis, with offset and rate next to the tolerance | Game controls, large glowing ring |

## Published tools

| Source | What it does | Lesson used here |
| --- | --- | --- |
| [NASA Open MCT](https://nasa.github.io/openmct/about-open-mct), mission-control framework | Combines telemetry points into plots, tables and timelines that share one time | One playhead drives viewport, charts, readouts and events. Every time chart can be read as a table |
| [NASA's Eyes](https://science.nasa.gov/eyes/), solar-system visualisation | 3D scene with spacecraft at scale; time runs forward, back and faster | Playback speed is separate from simulated time, and scrubbing is a first-class action |
| [GMAT user guide](https://documentation.help/GMAT/index.html), mission analysis tool | Separates resources, mission sequence and output | Scenario Builder, Mission Control and Results are separate places |
| [ISS docking simulator](https://iss-sim.spacex.com/) by SpaceX | Shows range, rate and attitude corrections around the port | Each docking value sits beside the limit it must meet at contact |
| [Astro UXDS](https://www.astrouxds.com/patterns/status-system/), design system for space operations | Fixed status colours; red only for what needs attention at once; symbol with every colour | Red appears only for violated limits, failures and aborts. Status always has a word beside the colour |

These pages were read as search results and summaries on 24 December 2026, not studied in full. Behaviour of the live tools may have changed.

## Deliberately different

* **Range strip instead of a scrub bar.** The timeline shows separation on a logarithmic scale, so the shape of the approach is the control.
* **Truth, estimate and reference** always differ in colour and in line style. Most tools show one state only; the difference between them is what this simulator teaches.
* **No capitals, glow or scan lines.** Common in space interfaces, but they carry no information.
