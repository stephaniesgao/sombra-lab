# Solar position and shadow model

Code: `app/src/lib/solar.ts`, `app/src/lib/shadow.ts`, `app/src/model.ts`. Tests: `app/src/lib/core.test.ts`.

## Solar position

- **Algorithm.** NOAA Solar Calculator equations (Meeus-based): Julian century, geometric mean longitude and anomaly, equation of centre, apparent longitude, obliquity correction, declination, equation of time, and hour angle. Atmospheric refraction uses the NOAA piecewise correction.
- **Timezone.** All user-facing times are `America/Argentina/Buenos_Aires`. The offset is taken from `Intl.DateTimeFormat` for the instant, not hardcoded, so a future change in Argentine DST rules is picked up from the browser's tz database.
- **Validation.** Six instants (solstices, equinox, morning, noon and evening) are checked against NREL SPA (Reda & Andreas 2004) via pvlib. The NOAA results are within 0.05° in elevation and 0.1° in azimuth. Sunrise on 2026-12-21 is within 1 minute of SPA (05:37:25). Regenerate the references with `scripts/validation/spa_reference.py`.
- **Conventions.** Azimuth is degrees clockwise from true north. Altitude is the apparent altitude, with refraction. Sunrise and sunset use the geometric altitude −0.8333°.

## Shadow casting (direct beam only)

The model works on a **local tangent-plane grid** of 2 m cells over the pilot detail area (pilot polygon + 700 m). It uses an equirectangular local projection about the pilot centre, which has an error of less than 0.1 % over 3 km, as tested against Vincenty.

**Buildings: extruded prisms.**
- For sun altitude *a* and azimuth *A*, a vertical edge of height *h* casts a horizontal offset of −h·cot(a)·(sin A, cos A).
- A prism's shadow is the union of three shapes: the footprint, the translated footprint, and the quadrilaterals swept by each footprint edge.
- Each one is rasterised with scanline polygon fill.
- Roof cells are marked separately. The model only reports ground exposure, never roof exposure.

**Trees: crowns as spheres.**
- Crown radius is r and crown centre height is hc (see `canopy.md`).
- The shadow of a sphere on the ground is an ellipse centred at the projected centre. Its semi-axes are r across the sun direction and r/sin(a) along it.
- A cell under a crown receives transmissivity τ instead of 0. The default is τ = 0.25, adjustable from 0 to 0.6 in Heat Lab.
- Overlapping crowns multiply: two crowns give τ².

**Simulated shade structures.** These are horizontal slabs at a stated height, with a stated τ. The default is opaque.

**Output.** Each cell gets a sun fraction in [0, 1], where 1 is full direct beam. At night (sun altitude ≤ 0) every cell is flagged as night.

## Buildings with unknown height

The NHT 2013/2017 release gives **height 0 for all 316 housing envelopes in Barrio 20**, in ALT_2013, ALT_2017 and EXTR_2017 alike. The pipeline keeps these footprints with `h = null`; the data files never contain an invented height.

- **Default in the app: an assumed 6 m** (chosen by the project team so the barrio reads as a 3D place and its passages get plausible shade). The envelopes are extruded to 6 m in the 3D view and in all shadow, route and exposure calculations. They are drawn in amber, every panel that uses them says *ASSUMPTION*, and the campaign brief prints the assumed height next to any shade figure. The Heat Lab can switch it to 3 m, 9 m, or *None — show as unknown*.
- **Unknown mode** (assumed height = None). Ground inside these envelopes gets sun = NaN, meaning *unknown*. It is drawn hatched and excluded from "shaded share", and its share is reported separately. Walkway edges that cross it get NaN sun and are reported as "unknown" in route summaries. The shadows these envelopes would cast on surrounding passages are **missing**, so nearby sun is **over-estimated**.
- **Sensitivity.** Compare 3, 6 and 9 m and None before quoting any Barrio 20 shade figure. Results that change materially between them should not be reported as findings.

## Cumulative exposure and date comparison

- Sun fraction is summed over time steps of 15, 30 or 60 minutes between sunrise and sunset. The result is **direct-sun hours under a clear sky**.
- Cloud cover is not modelled.
- "Compare" subtracts two dates cell by cell, giving date B − date A in hours.

## What this is not

This model computes direct shortwave beam only. It does not model diffuse or reflected radiation, longwave radiation from hot surfaces, wind, humidity, mean radiant temperature, or thermal comfort (UTCI/PET). It is **not** air temperature, and its results must not be described as safety or health outcomes. Integrating SOLWEIG (UMEP) would add mean radiant temperature (see `../architecture/implementation-plan.md`, Phase 3).
