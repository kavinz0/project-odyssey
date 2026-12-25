# Technical model

What the engine computes, in which frame and unit, and where each model stops being valid. Everything here
describes `simulation/odyssey_sim`. The version is `MODEL_VERSION` 1.0.0 with constants set `WGS84/EGM96-1`; both are
stored with every run.

This is an educational model. It is not validated for flight, and every limit and tolerance is a scenario
assumption, not a requirement of any real vehicle or programme.

## Units, constants and frames

SI units everywhere inside the engine: m, m/s, kg, N, rad, s. Degrees appear only in scenario files, recorded
display columns and the interface.

| Constant | Value | Source |
| --- | --- | --- |
| Earth gravitational parameter μ | 3.986004418 × 10¹⁴ m³/s² | WGS 84 |
| Equatorial radius R | 6 378 137 m | WGS 84 |
| Flattening | 1 / 298.257223563 | WGS 84 |
| Rotation rate | 7.292115 × 10⁻⁵ rad/s | WGS 84 |
| J2 | 1.08262668 × 10⁻³ | EGM96 |
| Standard gravity g₀ (for specific impulse) | 9.80665 m/s² | Definition |

| Frame | Definition |
| --- | --- |
| ECI | Earth-centred, inertial, z along the rotation axis |
| ECEF | ECI turned about z by the IAU 2000 Earth rotation angle |
| LVLH | Centred on the target. x radial outward, z along the orbit normal, y completes the set (along the velocity for a circular orbit) |
| Body | Fixed to each spacecraft. The docking port is on +x |

Quaternions are scalar-last and map body components to ECI components. Precession, nutation, polar motion and the
difference between UTC and UT1 are ignored, so longitudes are for display and not for tracking.

The Sun direction uses a low-precision almanac formula (about 0.01° between 1950 and 2050). Earth's shadow is a cylinder.
Neither affects the motion; there is no solar radiation pressure.

## Orbital motion

Target and chaser are propagated separately as point masses in ECI:

$$\ddot{\mathbf r} = -\frac{\mu}{r^3}\mathbf r + \mathbf a_{J2} + \mathbf a_{drag} + \mathbf a_{thrust}$$

* **J2** (optional): first zonal harmonic only.
* **Drag** (optional): static exponential atmosphere by altitude band, 150 to 1000 km, turning with Earth.
  Acceleration is $-\tfrac12 \rho\,\frac{C_d A}{m}\,v_{rel}\mathbf v_{rel}$. Real density varies by large factors with solar activity.
* **Not modelled:** higher gravity terms, Moon and Sun gravity, radiation pressure, gravity between the vehicles, plume
  effects.

Truth never uses the linearised relative equations. The relative state is the difference of the two inertial states,
rotated to LVLH with the frame's rotation taken into account.

### Integrators

| Name | Order | Use |
| --- | --- | --- |
| RK4 (default, step ≤ 1 s) | 4 | General use |
| Velocity Verlet | 2 | Symplectic: energy error stays bounded, position error is larger |
| Dormand-Prince 5(4) | 5, adaptive | Tolerance-driven step; reports an error if the step collapses |

Thrust is held constant during a control step.

Position error against the analytic two-body solution after one orbit (420 km, e = 0.001), measured with this engine:

| Method | Step or tolerance | Position error | Relative energy error |
| --- | --- | --- | --- |
| RK4 | 1 s | 1.6 × 10⁻⁶ m | 3 × 10⁻¹⁵ |
| RK4 | 10 s | 1.7 cm | 3 × 10⁻¹¹ |
| RK4 | 30 s | 1.5 m | 8 × 10⁻⁹ |
| Verlet | 1 s | 18 m | 1 × 10⁻¹⁴ |
| Verlet | 10 s | 1.8 km | 9 × 10⁻¹³ |
| Dormand-Prince | rtol 10⁻¹⁰ | 2.6 mm | 1 × 10⁻¹⁰ |

Verlet shows why energy conservation alone does not prove accuracy: its error is almost entirely in phase.

These are integration errors only. With point-mass gravity the difference to a real orbit is far larger.

## Relative motion: Clohessy-Wiltshire

Planning, filtering, LQR, MPC and the predicted paths use the linear equations about a circular orbit with mean motion n:

$$\ddot x = 3n^2x + 2n\dot y + a_x,\qquad \ddot y = -2n\dot x + a_y,\qquad \ddot z = -n^2 z + a_z$$

The state transition matrix and the input matrix for constant acceleration are used in closed form. A transfer between two
points in time T follows from the partitioned matrix, $\mathbf v_0 = \Phi_{rv}^{-1}(\mathbf r_f - \Phi_{rr}\mathbf r_0)$. Transfer times for
which $\Phi_{rv}$ is nearly singular (condition number above 10⁶) are refused.

**Validity.** The neglected terms are second order: four times the separation gives about sixteen times the error, which a test
confirms. The engine marks the model as out of range when separation exceeds 1 % of the orbit radius or eccentricity exceeds
0.01. Truth stays correct beyond that; planning and filtering degrade. The preset "Linear model outside its range" shows it.

## Chaser

* **Translation:** one thrust vector in any direction, limited in magnitude, with optional magnitude and pointing errors.
  No individual thrusters, minimum impulse or valve timing.
* **Mass:** $\dot m = -F/(I_{sp}g_0)$. Inertia and ballistic coefficient stay constant.
* **Rotation:** rigid body with principal axes, Euler's equations, RK4 at steps of at most 1 s. A PD controller (bandwidth 0.09 rad/s, critically
  damped) commands torque, limited per axis; slew rate is limited. No wheels, fuel motion or flexible parts.
* **Pointing:** along the line of sight when far, in the mating attitude when near.
* Thrust produces no torque, and torque produces no force.

The target holds an LVLH attitude with a fixed offset and an optional constant rate. It does not react to contact.

## Navigation

Sensors add noise to the simulated truth. No hardware is imitated.

| Sensor | Measures | Filter |
| --- | --- | --- |
| Relative state | Position and velocity in LVLH | Linear Kalman filter |
| Range and bearing | Range, azimuth atan2(x, y), elevation asin(z/range) | Extended Kalman filter |

Noise has a floor plus a part proportional to range. Dropouts and outliers have set probabilities. The same number of random
values is drawn whatever happens, so runs with the same seed see the same noise even with different guidance.

The filter state is relative position and velocity in LVLH, predicted with the Clohessy-Wiltshire equations and the **commanded** acceleration.
The filter never sees truth. Process noise is white acceleration. Updates use the Joseph form. A measurement whose normalised innovation
exceeds the chi-square gate is rejected; after ten rejections in a row one is accepted, so the filter cannot lock itself out.

Consistency is judged by NEES (expected 6) and NIS (expected 6, or 3 for range and bearing). In a single run NEES is usually below 6,
because process noise is set to cover thrust errors that are small most of the time: the filter is a little cautious.

The target's attitude is known to guidance with a slowly varying error (correlation time 60 s).

## Guidance

All five laws follow one reference path, so differences in the results come from the law:

1. **Transfer.** Scan transfer times, discard arcs entering the keep-out sphere, take the lowest total Δv. If none stays outside,
   the arc with the lowest Δv is flown and a warning is logged. Straight-line transfer is the alternative.
2. **Approach.** Move along the docking axis with $v(s)=\min\left(v_{max}, \sqrt{v_{end}^2+2as}\right)$, at most 75 % of the closing-speed limit.
3. **Final translation.** The same profile, ending at the contact speed.

| Law | Command | Knows orbital motion | Knows limits |
| --- | --- | --- | --- |
| Proportional | Velocity from position error, thrust from velocity error | no | no |
| PID | PD plus clamped integral action | no; learns constant offsets | no |
| LQR | Riccati gain on Clohessy-Wiltshire with feedforward | yes | no |
| CW targeting | Pulses that meet the reference a short time ahead, coasting between | yes | no |
| MPC | Quadratic program over a horizon | yes | thrust, corridor, closing speed |

MPC solves a condensed problem with an operator-splitting solver written after the OSQP algorithm. Corridor and speed limits are softened
with a heavy quadratic penalty, so a solution always exists. The corridor cone is approximated by four planes. Every law's command is limited to the
available thrust.

A saving in Δv is specific to a scenario and its gains. The comparison page shows measurements, not a general ranking.

## Docking

Geometry is measured between the ports, not the centres of mass: gap along the target's port axis, lateral offset, closing and lateral speed,
angle between the axes, roll, and relative body rate. Rotation of both vehicles is included.

### Mission phases

Inactive → Initializing → Rendezvous → Approach → Alignment → Validation → Completed, with Aborted and Failed as other ends.

| Transition | Condition |
| --- | --- |
| to Rendezvous | At least 10 accepted measurements and a navigation 3σ below half its limit |
| to Approach | Within max(3 m, 3 % of the hold distance) and 0.10 m/s of the hold point for 20 s |
| to Alignment | Within 0.5 m of the alignment distance along the axis and 1 m of the reference for 5 s |
| to Validation | Orientation, roll, rate, lateral offset, speed and navigation all inside tolerance for the dwell time (30 s by default) |
| to Completed | Contact with all eight contact conditions met and no active violation |
| to Failed | Contact with any condition broken, or contact before Validation |

Time alone never advances a phase. The last step is shortened to land on the moment of contact. Success is decided in one place from truth:

| Contact condition | Default |
| --- | --- |
| Lateral offset | ≤ 0.12 m |
| Closing speed | 0.02 to 0.12 m/s |
| Lateral speed | ≤ 0.04 m/s |
| Orientation, roll | ≤ 3° each |
| Relative rate | ≤ 0.2 °/s |
| Navigation 3σ | ≤ 0.4 m |

The simulation ends at contact. Capture, latching and structural loads are not modelled.

### Constraints

Checked on truth at every control step: approach corridor (cone), closing speed as a function of gap, orientation, keep-out sphere, maximum
range, navigation 3σ and linear-model validity. The scenario decides whether a violation is recorded, pauses the run or aborts it. An
abort commands a retreat along the port axis at 0.3 m/s for 60 s and records 240 s.

The keep-out sphere applies during rendezvous only. Outside the corridor phases there is no general collision check between the vehicle
shapes.

## Determinism

A run is fixed by scenario, seed, model version and operator commands. Three independent random streams drive sensors, thrust errors and attitude knowledge.
Checkpoints contain the full state, so a run continued in pieces equals one uninterrupted run bit for bit. Across different processors or
library versions the last digits may differ.

## Reported metrics

* Tracking error compares truth with the reference, from 300 s after guidance starts. Settling time is the last moment outside 1 m.
* Estimation error and NEES skip the first 60 s. NIS uses accepted measurements only.
* Energy and momentum drift are shown only where the enabled forces conserve them.
* A metric that is not defined for a run is left empty, never set to zero.

## Sources

The Research Library in the application lists 19 publications with DOI. The ones behind the core models: Clohessy and Wiltshire 1960 (relative
motion), Fehse 2003 (approach structure), Kalman 1960 and Bar-Shalom et al. 2002 (estimation and consistency), Dormand and Prince 1980, Verlet
1967 (integrators), Stellato et al. 2020 (OSQP), Markley and Crassidis 2014 (attitude), Montenbruck and Gill 2000 (orbits).
