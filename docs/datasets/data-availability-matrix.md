# Data availability matrix

Generated from `data/manifests/registry.json` by `scripts/validation/availability_matrix.py`. Do not edit by hand. *Status* says whether the dataset was downloaded in this build.

| Dataset | Kind | Organisation | Licence | Collected / updated | Coverage | Missing fields | Status |
|---|---|---|---|---|---|---|---|
| Tejido Urbano (building volumes by height) (`tejido`) | Observed | GCBA, Subsecretaría de Planeamiento Urbano / DG Antropología Urbana | CC-BY-2.5-AR | up to 2021 (publisher note); field 'origen' = Fotogrametría; resource 2021-05-10 | Whole CABA, ~1.39 M volumes. Barrios populares largely absent (63 volumes inside Barrio 20). | construction year; roof material; survey date per feature; vertical accuracy | downloaded |
| Tejido urbano de los Barrios Populares (NHT 2013/2017) (`nht2017`) | Observed (historical) | GCBA, Ministerio de Desarrollo Humano y Hábitat | CC-BY-2.5-AR | Aerial photogrammetry flights 2013 and 2017; resource 2020-12-22 | Barrios populares only; 31,151 volumes. 316 volume centroids inside Barrio 20. | HEIGHT for all 316 envelopes in Barrio 20 (ALT_2013 = ALT_2017 = EXTR_2017 = 0); individual dwelling footprints; storeys; materials; post-2017 changes | downloaded |
| Barrios Populares (polygons) (`barrios_populares`) | Observed | GCBA, Ministerio de Desarrollo Humano y Hábitat | CC-BY-2.5-AR | 2020 (resource); 2020-07-17 | 132 polygons, CABA | population; survey date | downloaded |
| Barrios Populares — manzanas (`barrios_populares_manzanas`) | Observed | GCBA, Ministerio de Desarrollo Humano y Hábitat | CC-BY-2.5-AR | unknown; 2026-12-02 | 468 blocks | — | downloaded |
| Barrios (official neighbourhoods) (`barrios`) | Observed | GCBA, Secretaría de Innovación | CC-BY-2.5-AR | 2019; 2019-07-25 | 48 barrios | — | downloaded |
| Información Censal por Radio 2010 (`census_radios_2010`) | Observed (historical) | GCBA, IDECBA (DG Estadística y Censos) | CC-BY-2.5-AR | Census 2010; 2021-08-25 | 3,554 radios, CABA | age groups (0-4, 65+); housing materials; overcrowding; water; sanitation; 2022 values | downloaded |
| Arbolado público lineal 2017-2018 (`arbolado_lineal`) | Observed | GCBA, Ministerio de Espacio Público e Higiene Urbana | CC-BY-2.5-AR | 2017-2018 census; 2020-02-03 (file) | Street trees, CABA (not parks, not inside most barrios populares) | crown diameter; crown base height; leaf phenology; planting date | downloaded |
| Espacios Verdes Públicos (`espacios_verdes`) | Observed | GCBA | CC-BY-2.5-AR | unknown; 2022-07-12 | 2,176 polygons | canopy cover; shade structures; drinking water | downloaded |
| SOMBRA compiled climate refuges and fountains (existing app) (`sombra_refuges`) | Observed | SOMBRA team (compilation) / GCBA (source) | Derived from GCBA open map; confirm licence with GCBA | 2026-10-23; 2026-10-23 | 445 records: 269 shelters (incl. 3 museums, 1 park, 1 square), 176 fountain locations | opening hours (321 'Not stated'); indoor/outdoor; cooling mechanism; wheelchair access; toilets; seating; seasonality; official designation; last field verification | downloaded |
| Centros de Salud y Acción Comunitaria (CeSAC) (`cesac`) | Observed | GCBA, Ministerio de Salud | CC-BY-2.5-AR | unknown; 2020-09-04 | 50 points | hours | downloaded |
| Hospitales (`hospitales`) | Observed | GCBA, Ministerio de Salud | CC-BY-2.5-AR | unknown; 2022-07-12 | 36 points | — | downloaded |
| Establecimientos Educativos (`escuelas`) | Observed | GCBA, Ministerio de Educación | CC-BY-2.5-AR | unknown; 2020-11-09 | 2,746 points | enrolment; hours | downloaded |
| Centros de Jubilados (`centros_jubilados`) | Observed | GCBA, Subsecretaría de Personas Mayores | CC-BY-2.5-AR | unknown; 2026-12-01 | 288 points | hours | downloaded |
| Centros de Día (personas mayores) (`centros_dia`) | Observed | GCBA, Subsecretaría de Personas Mayores | CC-BY-2.5-AR | unknown; 2026-12-02 | CABA | — | downloaded |
| Centros de Primera Infancia (`cpi`) | Observed | GCBA, Subsecretaría de Familia y Comunidad | CC-BY-2.5-AR | unknown; 2026-12-02 | CABA | — | downloaded |
| Bibliotecas (`bibliotecas`) | Observed | GCBA, Ministerio de Cultura | CC-BY-2.5-AR | unknown; 2025-03-20 | 58 points | — | downloaded |
| Farmacias (`farmacias`) | Observed | Federación Argentina de Cámaras de Farmacias (via BA Data) | CC-BY-2.5-AR | unknown; 2026-12-02 | 1,240 points | hours; air conditioning; willingness to partner | downloaded |
| Estaciones de Subte (`subte`) | Observed | SBASE | CC-BY-2.5-AR | —; 2022-11-15 | 90 stations | — | downloaded |
| Paradas de colectivo (`colectivos`) | Observed | GCBA, Secretaría de Transporte | CC-BY-2.5-AR | —; 2019-08-08 | 7,011 stops | shelter/roof at stop | downloaded |
| Estaciones de ferrocarril (`ferrocarril`) | Observed | GCBA, Secretaría de Transporte | CC-BY-2.5-AR | —; 2019-09-17 | CABA | — | downloaded |
| Mapa de Techos Verdes (`techos_verdes`) | Observed | GCBA, APrA | CC-BY-2.5-AR | —; 2021-01-21 | CABA (small inventory) | — | downloaded |
| Registro histórico de temperatura (monthly, since 1991) (`temp_historica`) | Observed | IDECBA | CC-BY-2.5-AR | 1991-; 2020-09-24 (file) | One station series (city), monthly | humidity; hourly values; post-2020 in this file | downloaded |
| SMN hourly observations (datohorario) (`smn_hourly`) | Observed | Servicio Meteorológico Nacional | SMN open data — confirm terms | rolling; daily | ~116 stations incl. BUENOS AIRES OBSERVATORIO and AEROPARQUE AERO | station coordinates in same file; solar radiation | downloaded |
| Red de monitoreo de temperatura y humedad en Barrio 20 (`barrio20_sensors`) | **MISSING** | GCBA (Adaptación) with TUC/IKI partners | unknown | unknown start; hourly; unknown | 9 fixed sensors in Barrio 20 (e.g. EP N.º 11 DE 21, CeSAC N.º 18) | raw time series; sensor coordinates; siting metadata; calibration | not available |
| Landsat Collection 2 Level-2 Surface Temperature (ST_B10) (`landsat_st`) | Remote-sensed | USGS / NASA | USGS public domain | 1982-; rolling (16-day revisit, 2 satellites) | Global; 30 m (TIRS 100 m resampled) | — | on demand / script |
| Sentinel-2 L2A (NDVI) (`sentinel2_l2a`) | Remote-sensed | ESA / Copernicus | Copernicus open licence | 2015-; rolling | Global, 10 m | — | on demand / script |
| OpenStreetMap — highways, footways, crossings, shops, amenities (pilot) (`osm_pilot`) | Observed | OpenStreetMap contributors | ODbL 1.0 — © OpenStreetMap contributors | snapshot (see manifest timestamp_osm_base); per snapshot | Pilot bbox only | sidewalk completeness; passage widths inside barrios populares | downloaded |
| Censo 2022 by radio (age groups, housing) (`census_2022_radio`) | **MISSING** | INDEC | INDEC | 2022; — | CABA radios (to be confirmed) | not retrieved | not available |
| Ciudad 3D (reference only) (`ciudad3d`) | Excluded | GCBA | BSD-2-Clause per IDB page; no LICENSE file in repo | —; — | CABA | — | not available |

## Limitations by dataset

- **Tejido Urbano (building volumes by height)**: These are existing buildings from photogrammetry, NOT Ciudad 3D permitted envelopes. Vertical/planimetric accuracy not published. Up to 2021: later demolitions/new construction missing.
- **Tejido urbano de los Barrios Populares (NHT 2013/2017)**: Features are envelopes of housing cores ('envolvente del núcleo habitacional'), not individual buildings. Barrio 20 has undergone re-urbanisation (IVC) since 2017; heights and footprints are historical. Treat shadows inside barrios populares as approximate. Barrio 20 has NO building heights in this release, so shadow results inside the pilot polygon rest on an assumed height (6 m by default). Request: IVC post-re-urbanisation survey (footprints + storeys/heights).
- **Barrios Populares (polygons)**: Boundaries are administrative; may not match lived extent.
- **Barrios Populares — manzanas**: —
- **Barrios (official neighbourhoods)**: —
- **Información Censal por Radio 2010**: 2010 data, 16 years old; Barrio 20 grew substantially. No age breakdown at radio level in this resource → older-adult/child layers require a government data request or REDATAM 2022 extraction.
- **Arbolado público lineal 2017-2018**: DBH is not canopy size; crown is an estimate with large uncertainty. 2017-18 snapshot.
- **Espacios Verdes Públicos**: A green space is not necessarily shaded.
- **SOMBRA compiled climate refuges and fountains (existing app)**: Do not assume open, officially designated or adequately cooled.
- **Centros de Salud y Acción Comunitaria (CeSAC)**: 2020 file.
- **Hospitales**: —
- **Establecimientos Educativos**: 2020 geometry; a 2025 padrón exists without geometry.
- **Centros de Jubilados**: —
- **Centros de Día (personas mayores)**: —
- **Centros de Primera Infancia**: —
- **Bibliotecas**: —
- **Farmacias**: Never a confirmed cooling resource.
- **Estaciones de Subte**: —
- **Paradas de colectivo**: 2019; routes change frequently.
- **Estaciones de ferrocarril**: —
- **Mapa de Techos Verdes**: Inventory is not exhaustive.
- **Registro histórico de temperatura (monthly, since 1991)**: Single point; cannot describe intra-urban variation.
- **SMN hourly observations (datohorario)**: Two stations for the city: no street-scale air temperature.
- **Red de monitoreo de temperatura y humedad en Barrio 20**: Unavailable.
- **Landsat Collection 2 Level-2 Surface Temperature (ST_B10)**: LAND SURFACE temperature at ~10:30 local overpass, not air temperature; 100 m native thermal resolution.
- **Sentinel-2 L2A (NDVI)**: Not yet run in this build (rasterio not installed).
- **OpenStreetMap — highways, footways, crossings, shops, amenities (pilot)**: Informal passages may be unmapped; gaps flagged where population cells are >120 m from any mapped walkway.
- **Censo 2022 by radio (age groups, housing)**: Unavailable here.
- **Ciudad 3D (reference only)**: Permitted envelope ≠ existing building.
