"""Physical constants, SI units. Changing a value here requires a MODEL_VERSION bump.

Sources
    MU_EARTH, R_EARTH, FLATTENING, OMEGA_EARTH: WGS 84, NIMA TR8350.2 (3rd ed., amended).
    J2: unnormalised second zonal harmonic consistent with EGM96.
    G0: standard gravity, CGPM 1901.
"""

CONSTANTS_VERSION = "WGS84/EGM96-1"

MU_EARTH = 3.986004418e14  # m^3/s^2
R_EARTH = 6_378_137.0  # m, equatorial
FLATTENING = 1.0 / 298.257223563
OMEGA_EARTH = 7.292115e-5  # rad/s
J2 = 1.08262668e-3
G0 = 9.80665  # m/s^2, defines specific impulse
