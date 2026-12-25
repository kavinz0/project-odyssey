# Design system

ODYSSEY has one task: bringing a chaser spacecraft to a target. A high-school student who opens it should know at once
which mission is flying, what the spacecraft tries to do and whether it is going well. An engineer or reviewer has to
reach every value behind it. The interface is an instrument. The viewport is the subject.

## Principles

1. **The view first, depth on request.** Guided mode puts a few solid panels on the 3D view: the objective, the essential
   readings, the camera bar. Engineering mode docks full panes around it, separated by one-pixel rules, as in CAD and
   flight-dynamics tools. No shadows, no gradients, no glass. Radius is 3 px on controls and 0 on docked panes.
2. **One memorable element: the range strip.** The timeline is not an empty scrub bar. Its track *is* the mission's
   separation profile on a log scale, split by phase, with events on it. You scrub through the approach itself.
3. **Colour is a legend.** Each hue has one job everywhere: viewport, charts, readouts and reports.
4. **Truth, estimate, reference are never confused.** They differ in colour *and* line style.
5. **Numbers hold still.** Telemetry is set in tabular monospace with fixed decimals, so digits change in place.
6. **Nothing decorative moves.** Motion answers an action (opening a pane, moving a camera) or shows simulated motion.
   With reduced motion set in the system, camera changes are jumps.
7. **Every label can explain itself.** A dotted underline opens a card: plain words, why it matters, the present value and
   the exact definition. The words are the same everywhere (`lib/glossary.ts`).
8. **Progress is earned.** The two rings of the project's mark stand for a mission: apart while it is open, joined when a
   recorded flight met its goals. Three dots show the grade. No points, no confetti, no countdowns.
9. **Say what is real.** Parts that are only drawn, values that are simplified and charts without data say so.

## Colour

| Token | Value | Job |
|---|---|---|
| `bg` / `bg-2` / `bg-3` | `#050914` `#080F1C` `#0B1525` | app, panes, chart surface |
| `surface` / `-2` / `-3` | `#101D30` `#142238` `#192A40` | controls, hover, pressed |
| `line` / `line-strong` | `#18263A` `#26384F` | pane rules, control outlines |
| `ink` / `ink-2` / `ink-3` | `#F3F6FC` `#AAB8CB` `#8093AC` | values, labels, hints |
| `chaser` | `#248BFF` | chaser, true state, primary action |
| `target` | `#40C6B0` | target spacecraft and its orbit |
| `estimate` | `#36D8F2` | what the onboard filter believes |
| `uncertainty` | `#9A87FF` | covariance: 3-sigma bands and ellipsoid |
| `limit` | `#FFB84A` | limits and cautions |
| `fail` | `#E5545B` | violated limit, failed check, abort |
| `ok` | `#4DBB84` | passed check, completed docking |
| `axis-r/v/h` | `#C9803A` `#3E8FE0` `#B7689C` | radial, along-track, cross-track components |

The brief's `#73849B` for the third text level falls to 4.2:1 on raised surfaces, below the 4.5:1 minimum for small
text. It was lifted to `#8093AC`, which stays above 5:1 on every surface, because it carries units and hints.

Reference and planned trajectories are neutral (`#C3CEDD`) and always dashed.

Checked with the dataviz palette validator on `#0B1525`: the axis trio passes every check for all pairs. Chaser and
estimate pass colour-vision and contrast checks (worst pair 14 or better). The estimate cyan is lighter than the
validator's band; that is kept because the brief fixes the colour and the extra lightness helps to separate it from blue.
Violet and blue are too close for some readers, so violet is only used for filled bands and volumes, never as a line
beside a blue line.

## Type

Geist for the interface, Geist Mono for telemetry, coordinates, times and identifiers. Sentence case everywhere.

| Size | Use |
|---|---|
| 36 / 40 | title of a mission briefing |
| 26 / 32 | page title |
| 20 / 26 | primary readouts (monospace), section title |
| 16 / 24 | pane title, reading text |
| 14 / 20 | default interface text |
| 13 / 18 | labels, units, table headers |
| 12 / 16 | chart axes, dense legends |

## Layout

Five places on a rail: Mission, Flight, Analysis, Spacecraft, Research Lab. Analysis and Research Lab have a row of tabs.

```
Flight, Guided                                    Flight, Engineering
+----+---------------------------------------+    +----+---------------------------------------+
|    | mission, state, search, mode          |    |    | mission, state, search, mode          |
|    +---------------------------------------+    |    +---------+-------------------+---------+
|rail| [objective]                [readings] |    |rail| setup   | [objective]       | tele-   |
|    |                                       |    |    | and     |     viewport      | metry   |
|    |               viewport                |    |    | live    |   [camera bar]    |         |
|    |                                       |    |    | com-    +-------------------+         |
|    |              [camera bar]             |    |    | mands   | charts, event log |         |
|    +---------------------------------------+    |    +---------+-------------------+---------+
|    | player, range strip                   |    |    | player, range strip                   |
+----+---------------------------------------+    +----+---------------------------------------+
                                                  | status bar: time, frame, frame rate, engine|
                                                  +--------------------------------------------+
```

Content is left aligned. Numbers are right aligned with their unit in a fixed column.
Below 1100 px the panels stack under the viewport and side panes become drawers. Below 720 px the rail becomes a
bottom bar and charts stack.

## Critique of the first design

- The first draft had a row of stat tiles and a gradient hero on the overview. That is the default dashboard. The
  overview now opens on the live viewport with the last mission in it, and statistics are one plain table row.
- The first draft used violet for the planned path. Violet beside blue fails for colour-blind readers, so planned
  paths became neutral and dashed, and violet took the uncertainty role.
- Capital-letter section labels and glowing panel borders, common in space interfaces, were removed. They add no
  information.
- The first design was made for engineers. It opened with every pane, small text and no goal, so a beginner could not tell
  what to do. The redesign kept its colours, the range strip and every tool, and changed what is shown first.
