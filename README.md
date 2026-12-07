# SOMBRA Lab

**Urban heat, shade, and walking-access planning for Buenos Aires.**

[Open the live application](https://stephaniesgao.github.io/sombra-lab/) · [Source repository](https://github.com/stephaniesgao/sombra-lab)

SOMBRA Lab brings population statistics, building geometry, trees, pedestrian networks, cooling refuges, drinking-water locations, and potential community partners into one interactive map. It helps users investigate who may need additional support, where direct sunlight reaches the ground, and how easily people can reach useful resources. Users can then compare hypothetical interventions before considering implementation.

The current application covers **all 48 official Buenos Aires neighborhoods**, the original Barrio 20 pilot, and 34 additional informal-neighborhood study areas: **83 prepared areas in total**. Detailed analysis runs one study area at a time; census indicators can also be viewed across the city. The interface is available in English and Spanish.

The project grew from the SOMBRA climate-refuge map for the Minerva Global Civic Project. This repository contains the standalone Lab application and its prepared public datasets.

> Results distinguish historical records, model outputs, satellite estimates, explicit assumptions, hypothetical proposals, and missing information. Direct-sun exposure is not air temperature, and no output guarantees that a place or route is safe in extreme heat. Read the [known limitations](docs/limitations.md) before using results in a decision.

## Explore

Explore is the starting map and overview of the selected study area.

- **Neighborhood selection and search:** load a prepared neighborhood through the sidebar, map selector, or neighborhood search result. Search also finds listed refuges and institutions. Panning the map alone does not change the analysis area.
- **Map controls:** switch between 2D and 3D, zoom, rotate, reset the camera, return to the study area, view the whole city, enter fullscreen, and download a PNG map screenshot.
- **Layer controls:** display buildings, trees, green spaces, official and informal neighborhood boundaries, refuges, drinking-water points, institutions, candidate partners, bus stops, census areas, walking networks, modeled population cells, and proposed interventions. Workspaces automatically emphasize relevant layers.
- **Feature inspection:** click supported features to see their recorded attributes, source information, and uncertainty notes.
- **Area summary:** inspect study-area size, mapped building volumes and trees, estimated population, listed refuges and fountains, and institutions.
- **Building quality controls:** distinguish surveyed, estimated, assumed, and unknown heights. Small tall geometry fragments are hidden in 3D only; unusually high source values are flagged for review and shown flat, with original values preserved. Full-sized tower footprints remain visible.

Population figures are distributed from census-area totals. They are estimates, not counts of occupants in individual buildings.

## Heat Lab

Heat Lab calculates geometric direct-beam sunlight and shade using the selected location, date, time, building geometry, and estimated tree crowns.

- **Instant shadows:** choose a date and move the time slider to see changing ground exposure. Play or pause an animation through the day.
- **Solar context:** inspect sun altitude, azimuth, sunrise, and sunset.
- **Daily sunlight:** calculate estimated direct-sun hours per grid cell using 15-, 30-, or 60-minute time steps.
- **Date comparison:** compare daily exposure between two dates to investigate seasonal differences.
- **Tree transmission:** adjust the fraction of direct sunlight assumed to pass through foliage. The default of 0.25 means 25% of the direct beam passes through a crown.
- **Height assumptions:** enable available satellite height estimates; leave remaining heights unknown or use explicitly labeled assumptions of 3, 6, or 9 metres. This supports sensitivity checks rather than presenting assumed heights as measurements.
- **Instant indicators:** report outdoor ground in shade and ground whose exposure is unknown.
- **Street exposure:** optionally color the mapped walking network by direct-sun exposure at the selected instant.
- **Park comparison:** after daily exposure has been calculated, rank mapped squares and parks by estimated mean direct-sun hours, excluding road medians.
- **Environmental context:** display available historical city temperature information and downloaded SMN station observations. These are prepared observations, not a live temperature map for every neighborhood.

The model assumes clear skies. It does not calculate air temperature, thermal comfort, humidity, wind, or health outcomes. Larger study areas use coarser grids, with the resolution shown in the workspace. Exposure outside the selected shadow grid remains unknown.

## Vulnerability

Vulnerability maps population and household conditions that may be relevant to heat-protection planning. Prepared neighborhood packages use **Census 2022**; a historical Census 2010 fallback is retained for the legacy pilot package.

Users can compare the selected neighborhood's associated census areas or switch to the citywide view. Available indicators include:

- Total population and population density.
- Children aged 0–4 and adults aged 65 and over.
- Household unmet basic needs: NBI in Spanish, UBN in English, including a share and an approximate count.
- Household overcrowding and lack of network-supplied water.
- Population-weighted direct-sun hours and walking-access indicators after those results have been calculated for the selected area.
- An optional composite prioritization index.

**Color interpretation:** values are grouped into five relative bands. Red indicates a comparatively high value of the selected indicator among the areas being compared; it is not a temperature measurement or an absolute heat-danger category. Statistics apply to whole census areas, which may include residential streets, parks, wetlands, and other land uses. Mapped water and public green spaces are displayed separately to reduce misleading interpretations. Missing or suppressed values are not presented as zero.

**Composite index:** combine available unmet-basic-needs, population-density, sunlight-exposure, and walking-access indicators using adjustable weights. Indicators are normalized over the displayed comparison set, so both the selected geography and weights affect the results. The index is an analytical planning construct, not an official classification or an individual health-risk score.

**Sensitivity analysis:** vary weights across 300 runs and inspect how consistently census areas remain in the priority group. A ranked list shows high-valued areas and their population figures. Clicking a census feature displays the selected indicator and value alongside its attributes.

## Accessibility

Accessibility estimates walking access through the connected **OpenStreetMap pedestrian network**, rather than treating every location inside a circular radius as reachable.

**Resource types:** cooling refuges, hydration locations, healthcare facilities, and public green spaces.

**Walking-speed assumptions:** adult at 1.2 m/s, older adult at 0.9 m/s, and reduced mobility or walking with a pram at 0.6 m/s. These are sensitivity presets, not measurements of every person's ability.

**Opening-hour filters:** for cooling and hydration resources, include all listed locations, locations stated to be open or with unknown hours, or only locations stated to be open. Selected date and time determine which recorded hours apply. Holidays and current operating conditions are not modeled.

**Population coverage:** estimate counts and shares within 5, 10, 15, and 20 minutes, for both the selected area and its surrounding detail area. Show mean walking times and population affected by gaps in the mapped network. Cells more than 120 m from mapped walkways are reported as gaps, and resources without a sufficiently nearby walkway are reported separately; connections are not invented.

**Route comparison:** click a start and destination to compare shortest, shade-prioritized, and balanced routes. Adjust the penalty for sunlight exposure and the balanced route's maximum detour. Optionally avoid steps or ways marked unsuitable for wheelchair access in OSM. Results show distance, walking time, sun exposure, shade exposure, and time with unknown exposure. Unknown sections are conservatively penalized rather than counted as shade.

**Nearest-refuge comparison:** compare the nearest refuge by straight-line distance with the nearest refuge through the walking network. An optional Google Maps link opens external directions and shares the selected coordinates with Google.

Results depend on network completeness, recorded resource information, and the chosen assumptions. They do not guarantee mobility, resource availability, or route safety in extreme heat.

## Partnerships

Partnerships supports identifying and organizing potential businesses or organizations that could expand access to cooling or drinking water.

- **Candidate filters:** select available business categories, such as supermarkets, pharmacies, shopping centers, and other mapped types. Optionally require mapped opening hours and exclude declined candidates.
- **Coverage parameters:** choose a maximum number of proposed partners, target walking time, study-area scope, and weight assigned to unmet basic needs.
- **Candidate ranking:** use a greedy maximum-coverage heuristic to identify additional modeled population that candidate partners could bring within the selected walking threshold. Account for overlap with existing resources and previously selected candidates.
- **Result inspection:** view rank, estimated additional population coverage, overlap, and an explanation of the modeled contribution. Center the map on a candidate or add it to an intervention scenario.
- **Outreach tracking:** record not contacted, contacted, interested, under discussion, confirmed participant, or declined. User-confirmed participants are visually distinguished from hypothetical candidates.
- **CSV export:** download candidate identifiers, names, categories, coordinates, available hours, source and verification fields, outreach statuses, and ranking results where available.

Business category does not establish air conditioning, free water, public access, or willingness to participate. Outreach statuses are entered by the user and are not independently verified by the app. The ranking is a planning heuristic, not a guarantee of the best real-world partnership arrangement.

## Intervention Simulator

The simulator compares hypothetical changes with the existing modeled baseline.

**Intervention tools:** add a cooling refuge, hydration point, proposed partner, tree, shade structure, or extended-hours proposal for an existing refuge. Configure proposed tree height, crown radius, and sunlight transmission; configure shade-structure size, height, and transmission.

**Editing and records:** place proposals on the map, remove them individually, undo and redo, reset a scenario, and enter manual cost amounts with their sources. Costs are user-entered records, not automatically estimated construction budgets.

**Comparisons:** choose a 5-, 10-, 15-, or 20-minute threshold and compare the baseline, current scenario, and a saved scenario. Outputs include population within the threshold of cooling and hydration, an approximate unmet-basic-needs-weighted population measure, mean walking time to a refuge, ground in shade at the selected instant, and sunlight exposure along a previously calculated balanced route when available. Map cells show estimated walking-time savings.

**Save and export:** name, save, reload, compare, and delete scenarios associated with the selected study area. Export a JSON record containing interventions, selected assumptions, manually entered costs, and comparison results.

Extended-hours proposals can be recorded, but current simulator coverage comparisons include all listed resources, so they do not yet calculate full time-specific benefits from changing opening hours. Population comparisons are aggregate estimates; choosing an older-adult speed does not make them age-specific population counts. Hypothetical partners are assumed to offer cooling and water for scenario purposes. The simulator does not estimate reductions in air temperature, illness, or mortality.

## Data Catalogue

The catalogue provides source traceability and explains how datasets were prepared.

Expand entries to inspect organization, license, collection year, coverage, coordinate system, source page, resource URL, fields, missing fields, processing steps, verification status, and limitations. Where recorded, entries also include download status, file size, modification information, checksum information, and quality statistics.

The compiled refuge CSV contains **445 listed locations: 269 refuge/shelter entries and 176 fountain locations**. Structural validation checks the expected fields and counts; it does not verify current opening hours, water availability, or site conditions.

The catalogue also records data and verification needs, including local sensor observations, updated building surveys, refuge operating information, tree-crown measurements, and more complete pedestrian passages.

## Data, architecture, and privacy

Inputs include Census 2022 aggregates, historical building and housing-envelope surveys, street and park tree inventories, OpenStreetMap pedestrian and point-of-interest data, the compiled SOMBRA refuge dataset, public institution and green-space records, and available temperature observations. Collection dates differ: the application contains prepared snapshots rather than real-time conditions everywhere.

The application is a static React/TypeScript site using MapLibre GL and PMTiles, published on GitHub Pages. Analyses run in the browser. Instant shadow and street-exposure calculations use a background worker. Losslessly compressed city datasets keep deployment manageable; the corrected 3D tile archive supports HTTP Range requests.

No account or central application database is required. Saved scenarios and outreach statuses remain in the visitor's browser unless exported; they do not automatically synchronize across users. Raw source downloads, caches, secrets, and visitors' browser-saved data are not published in this repository.

## Run locally

```bash
cd app
npm ci
npm run dev
```

Open the URL printed by Vite, normally port 5181. No API keys or Python pipeline are needed to use the prepared data. Shared refuge parsing and location helpers are included in `app/src/shared`.

## Validate and publish

```bash
npm --prefix app test
npm --prefix app run build
```

Push to `main` to run frontend tests, build with `/sombra-lab/` as its base path, and deploy through `.github/workflows/pages.yml`. See the [deployment guide](docs/deployment.md) for production-preview commands.

Python pipeline scripts and tests are included for reproducibility. Raw downloads and caches are not committed. Pipeline outputs are staged uncompressed in `work/processed` by default; override with `SOMBRA_PROCESSED_DIR`. Run `python3 scripts/package_data.py <processed-directory>` to package refreshed data for the app. Regenerate the quality-controlled display tiles with `scripts/preprocessing/building_quality.py`; full `process.py` runs invoke it automatically.

## Documentation

- [Architecture and implementation plan](docs/architecture/implementation-plan.md)
- [Data availability matrix](docs/datasets/data-availability-matrix.md) (generated from `data/manifests/registry.json`)
- [Government data requests](docs/datasets/government-data-requests.md)
- [Data quality report](data/manifests/quality_report.md) (generated by the pipeline)
- Methodology:
  - [Solar and shadow](docs/methodology/solar-and-shadow.md)
  - [Canopy](docs/methodology/canopy.md)
  - [Accessibility and routing](docs/methodology/accessibility.md)
  - [Vulnerability index](docs/methodology/vulnerability-index.md)
  - [Validation](docs/methodology/validation.md)
- [Known limitations](docs/limitations.md)
- [Campaign and partnership workflow](docs/campaign-workflow.md)
- [Pilot demonstration script](docs/pilot-demo.md)
- [Deployment](docs/deployment.md)

## Licences and attribution

The code is in this repository. The data has these licences:
- GCBA open data (BA Data): CC-BY 2.5 AR.
- OpenStreetMap: ODbL, © OpenStreetMap contributors.
- SMN: open data.
- Basemap: OpenFreeMap / OpenMapTiles (© OSM).

Attribution is shown in the map and the catalogue.
