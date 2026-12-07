# Validation and tests

## Automated

| Suite | Command | Covers |
|---|---|---|
| Geographic core (21 tests) | `npm --prefix sombra-lab/app test` | Solar vs NREL SPA (6 instants plus sunrise); local projection vs Vincenty; prism shadow length = h·cot(alt) and direction; tree shadow transmissivity; night; Dijkstra on a known graph, including rejecting negative weights; shade-aware routing (shaded route avoids a sunny edge; balanced respects the detour cap); snapping limit; greedy coverage including marginal gains; opening-hours evaluation across midnight; composite normalisation and missing-value handling; top-k stability determinism |
| Pipeline (12 tests) | `cd sombra-lab && .venv/bin/python -I -m unittest discover -s tests` | Hours parser (en dash, 24 h, wrap-around days, unrecognised stays unknown); crown allometry bounds; contact fields stripped; **NHT CRS** (own .prj puts more than 90 % of sampled envelopes inside barrio-popular polygons, EPSG:9498 less than 5 %); SMN parser; registry completeness; every script the registry references exists |

## Manual checks done during the build

- **CRS checks.**
  - Tejido (EPSG:4326 GeoJSON) overlays the OSM building outlines and road network.
  - NHT_2017 lands inside barrio-popular polygons only with its own .prj: 97 % with it, 0 % with EPSG:9498.
  - Census radios and barrios align with OSM street centrelines.
- **Shadows.** Shadow length and direction are checked geometrically in unit tests (h·cot(alt), anti-solar azimuth). They are also inspected visually in the app at low sun, where shadows point away from the sun and lengthen towards sunset.
- **Refuge dataset integrity.** All 445 records survive, with ids preserved. The original CSV is copied byte for byte (SHA-256 matches `public/buenos-aires-climate-shelters.csv`).

## Not validated (known)

- Shadows against field photographs or measured sky-view factor. Suggested: hemispherical photographs at 10 points in Barrio 20 on a clear day.
- Crown allometry against measured crowns.
- Travel times against observed walking times in Barrio 20, where internal passages are incomplete.
- Dasymetric population against 2022 radio totals, which are not yet available.
