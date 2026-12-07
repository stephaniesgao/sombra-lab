# Architecture and implementation plan

## Starting point (investigated)

**The existing SOMBRA app** lives in the repo root (`src/`, `public/`). It is a React 19 + Vite + Google Maps JS app.
- It shows 445 records (269 climate shelters and 176 fountains) from `public/buenos-aires-climate-shelters.csv`.
- It has search, nearest-shelter lookup and Google walking directions.
- It is **left untouched**. SOMBRA Lab is a separate app in `sombra-lab/app` that imports the existing parsing and search code (`../../src/data.ts`, `../../src/location.ts`) so the two cannot drift. The public app keeps working as before.

**Ciudad 3D** (GCBA, `github.com/gcba/ciudad3d`) was reviewed and is **excluded as a geometry source**.
- Its 3D layer shows *permitted building envelopes* under the Código Urbanístico (zoning capacity), not what is physically built. Using it for shadows would be wrong.
- What was reused is the *approach*: MapLibre GL with fill-extrusion. Its code was not reused, and its licence was not a constraint.

**Real heights** come from two sources:
- GCBA **Tejido Urbano**: about 1.39 M photogrammetric volumes with surveyed heights.
- **NHT 2013/2017** for barrios populares.

## Components

```
sombra-lab/
  config/pilot.json              pilot definition (Barrio 20; bboxes; cell sizes)
  data/raw/<dataset>/            untouched downloads + SHA-256 (gitignored)
  data/cache/                    intermediate files (gitignored)
  data/processed/                app-ready outputs (city/, pilot/, climate/, tiles/)
  data/manifests/                registry.json (curated), manifest.json (downloads), quality_report.md
  scripts/ingestion/             ingest.py (CKAN/CDN), osm_overpass.py, smn_hourly.py, landsat_lst.py (optional)
  scripts/preprocessing/         process.py (CRS, cleaning, joins, tiling)
  scripts/validation/            spa_reference.py, availability_matrix.py
  tests/                         pipeline unit tests
  app/                           React + MapLibre GL + PMTiles; analysis modules in app/src/lib
  docs/
```

**Data flow.**
1. The registry drives `ingest.py`, which writes to `raw/` and the manifest.
2. `process.py` writes `processed/`, the quality report and the catalogue.
3. The app reads `processed/` as static files. No backend.

**Analysis runs in the browser** (TypeScript, `app/src/lib`):
- `solar`: NOAA position.
- `shadow`: prism and crown rasteriser.
- `graph` and `routing`: CSR Dijkstra and shade-aware routes.
- `coverage`: isochrones and greedy maximum coverage.
- `hours`: opening-hours evaluation.
- `vulnerability`: composite index and stability.

All modules are pure functions with unit tests. Running in the browser keeps hosting at zero cost and lets planners change assumptions interactively.

**CRS policy.**
- WGS84 (EPSG:4326) for every interchange file.
- EPSG:9498 (POSGAR 2007 / Argentina 5) for metric operations in the pipeline (buffers, areas).
- A local tangent plane in the browser.
- Source CRSs are read from each dataset's own .prj, never assumed. NHT_2017 is the cautionary case: it uses Campo Inchauspe Gauss-Krüger, not POSGAR.

**Layer kinds.** Every dataset and layer is labelled *observed*, *historical*, *remote-sensed*, *modelled*, *missing* or *excluded*. The app shows this badge next to each.

## Phases

| Phase | Scope | Status |
|---|---|---|
| 0 | Investigation, registry, availability matrix, data requests | done |
| 1 | Pipeline: ingestion, CRS, cleaning, quality report; 3D city tiles; Barrio 20 pilot package | done |
| 2 | Lab workspaces: Explore (3D, search, layers), Heat Lab (shadows, cumulative, compare), Vulnerability (indicators, composite + sensitivity), Accessibility (isochrones, hours filters, shade routes), Partners (optimisation + outreach), Simulator (undo/redo, scenarios), Campaign Studio, Data Catalogue; ES/EN | done |
| 3 | Optional: Landsat LST / Sentinel-2 NDVI (script ready; needs rasterio) and SOLWEIG via UMEP for mean radiant temperature on the pilot (needs a DSM, so data request 6) | not run |
| 4 | Optional: AI assistant that answers only from the catalogue and the current analysis state, with citations | not implemented |
| 5 | Scale to other barrios: the pipeline is parameterised by `config/pilot.json` (barrio name, bboxes, buffer), so edit it and rerun `process.py`. Only Barrio 20 has been run, and multi-pilot switching in the app is future work | future |

## Graceful degradation

- **Missing PMTiles.** The 3D city layer is absent and pilot analysis still works.
- **Basemap unavailable.** The app uses a plain background.
- **Missing optional datasets** (SMN, LST) are shown as *not loaded* in the catalogue.
- **Unknown attributes** (hours, heights, access) are carried as `null` or `unknown` end to end and displayed as such.
