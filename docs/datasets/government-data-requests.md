# Government data requests

Each item says what is missing, why it matters, which agency probably holds it, and the minimum acceptable format. Nothing here requires personally identifiable information: everything is requested as aggregates or as geometry.

| # | Request | Why it matters | Likely holder | Minimum format |
|---|---|---|---|---|
| 1 | **Barrio 20 temperature and humidity sensors.** Raw hourly series and station metadata (coordinates, mounting height, shielding, calibration) for the monitoring network shown in the public Power BI dashboard | It is the only observed intra-barrio air temperature. The dashboard exposes no public raw-data API, and this tool does not scrape it | APrA, Gerencia de Cambio Climático / Adaptación | CSV per sensor (timestamp UTC, T °C, RH %), plus a GeoJSON of locations |
| 2 | **Census 2022 by radio.** Population 0–4, 5–14 and 65+; overcrowding; dwelling materials; water and sanitation access | Age is the main heat-vulnerability factor and is missing at radio level. Census 2010 is 16 years old, and Barrio 20 has been re-urbanised since | INDEC / IDECBA | CSV keyed by radio code, plus radio polygons (2022 vintage) |
| 3 | **Barrio 20 buildings after re-urbanisation.** Footprints with storeys or heights, including new IVC housing | NHT 2013/2017 has **no heights for any of Barrio 20's 316 envelopes**, so shadows inside the pilot are incomplete | IVC (Instituto de Vivienda de la Ciudad) | GeoJSON/SHP, footprint + height (m) or storeys + survey year, with CRS stated |
| 4 | **Internal passages (pasillos) of Barrio 20.** Width and surface where available | Walking times inside the barrio use only OSM-mapped paths, so they are upper bounds | IVC / Secretaría de Integración Social y Urbana | Line GeoJSON |
| 5 | **Official climate refuge registry.** Status, opening hours, cooling type (AC / natural), accessibility, water, toilets, seasonal dates, and a responsible contact (role, not person) | 321 of 445 refuges have no stated hours, and services are recorded as stated, not verified | Owner of the *refugios climáticos* layer (APrA / Desarrollo Humano) | CSV keyed by the existing id |
| 6 | **Crown diameters or canopy height model.** LiDAR, a photogrammetric DSM, or a tree inventory with measured crowns | Calibrates the tree-shade model, which currently estimates crowns from DBH | Dirección General de Arbolado / Catastro / Fotogrametría | GeoTIFF DSM ≤ 1 m, or a crown-diameter field in the tree census |
| 7 | **Park and square trees** (arbolado en espacios verdes) | The open street-tree census excludes parks | Dirección General de Espacios Verdes | Point GeoJSON with height and DBH |
| 8 | **Health-system heat signals at aggregate level.** Weekly heat-related ED visits by comuna, with suppression of small counts | Lets campaigns be evaluated without patient data. Not used for any claim of mortality or morbidity reduction | Ministerio de Salud (Epidemiología) | CSV by comuna and week, suppressing counts under 5 |

## How this tool handles each gap meanwhile

| Gap | Current handling |
|---|---|
| 1 | Shown as **missing** in the catalogue and Heat Lab. Only the two SMN stations and the IDECBA monthly series are shown, labelled *point observations* |
| 2 | Vulnerability uses 2010 population, density and NBI. Age is shown as *not available*, never estimated |
| 3 | The app extrudes the envelopes to an **assumed 6 m** by default, labelled as an assumption everywhere it is used. It can be switched to 3 or 9 m, or to *unknown* (hatched and excluded from shade shares) |
| 4 | Network gaps are reported, and no paths are invented |
| 5 | Unknown hours stay unknown, and filters report optimistic and conservative bounds |
| 6 and 7 | Crown radii are estimated from DBH, with τ as a global assumption |
| 8 | Not used |
