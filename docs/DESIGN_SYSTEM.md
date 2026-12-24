# Design system

ODYSSEY is engineering software for one task: bringing a chaser spacecraft to a target. The people using it are
students, engineers and reviewers who want to see *why* an approach worked. The interface is an instrument. The
viewport is the subject.

## Principles

1. **Docked panes, not cards.** Panes share edges and are separated by one-pixel rules, as in CAD and flight-dynamics
   tools. No shadows, no gaps, no floating tiles. Radius is 3 px on controls and 0 on panes.
2. **One memorable element: the range strip.** The timeline is not an empty scrub bar. Its track *is* the mission's
   separation profile on a log scale, split by phase, with events on it. You scrub through the approach itself.
3. **Colour is a legend.** Each hue has one job everywhere: viewport, charts, readouts and reports.
4. **Truth, estimate, reference are never confused.** They differ in colour *and* line style.
5. **Numbers hold still.** Telemetry is set in tabular monospace with fixed decimals, so digits change in place.
6. **Nothing decorative moves.** Motion answers an action (opening a pane, moving a camera) or shows simulated motion.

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
| 22 / 28 | page title |
| 15 / 22 | pane title, reading text in documentation |
| 13 / 18 | default interface text |
| 12 / 16 | labels, units, table headers |
| 20 mono | primary readouts (range, closing speed) |

## Layout

```
+----+----------------------------------------------------------------+
|    | command bar: mission, state, transport, search, save, settings |
|rail+-----------+--------------------------------------+-------------+
|    | configure |                                      | telemetry   |
|    |           |              viewport                |             |
|    |           |                                      |             |
|    +-----------+--------------------------------------+-------------+
|    | range strip: separation profile, phases, events, playhead      |
|    +-----------------------------------------+----------------------+
|    | charts                                  | event log            |
|    +-----------------------------------------+----------------------+
|    | status bar: sim time, UTC, frame, frame rate, engine           |
+----+----------------------------------------------------------------+
```

Content is left aligned. Numbers are right aligned with their unit in a fixed column.
Below 1100 px the side panes become drawers and the viewport takes the full width. Below 720 px the rail becomes a
bottom bar and charts stack.

## Critique of the first draft

- The first draft had a row of stat tiles and a gradient hero on the overview. That is the default dashboard. The
  overview now opens on the live viewport with the last mission in it, and statistics are one plain table row.
- The first draft used violet for the planned path. Violet beside blue fails for colour-blind readers, so planned
  paths became neutral and dashed, and violet took the uncertainty role.
- Capital-letter section labels and glowing panel borders, common in space interfaces, were removed. They add no
  information.
