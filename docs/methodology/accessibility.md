# Accessibility, coverage and shade-aware routing

Code: `app/src/lib/graph.ts`, `routing.ts`, `coverage.ts`, `hours.ts`; pipeline `process_network`, `process_population`.

## Pedestrian network

- **Source.** OpenStreetMap `highway=*` within the pilot partner bbox, fetched through Overpass (snapshot timestamp stored in `network.json`). It keeps footways, paths, pedestrian streets, residential and service streets, living streets, steps, crossings and the higher classes, which pedestrians use along their sidewalks.
- **Excluded.** Motorways, trunk roads, and anything tagged `foot=no` or `access=private`.
- **Flags.** `wheelchair=yes`; `wheelchair=no` or steps; covered (`covered=yes`, arcades).
- **No invented paths.** Barrio 20's internal passages exist only where OSM mappers drew them. Unmapped passages are absent, which makes travel times inside the barrio **upper bounds**. Requesting urbanisation surveys is on the data request list.
- **Main component.** Routing and isochrones use the largest connected component, which holds about 97 % of nodes. Points more than 120 m from it are not snapped and count as "no network access (gap)".

## Travel time

- Distances are network shortest paths, computed with Dijkstra (binary heap, multi-source from all open facilities).
- Walking-speed presets: **adult 1.2 m/s**, **older adult 0.9 m/s**, **slow / with a child 0.6 m/s**. These are planning assumptions; the slow preset follows the conservative end of pedestrian-crossing design values.
- Crossing delays, slopes and waiting times are not modelled.
- Thresholds are 5, 10, 15 and 20 minutes.

## Population served

- Population is **dasymetric**. Census 2010 radio population is distributed to 25 m cells in proportion to the building footprint area in each cell. Barrio 20 envelopes are included even though their height is unknown.
- Cells carry their radio's NBI (unsatisfied basic needs) share.
- **Nothing is at household or building level.** Cells are aggregates of an aggregate.
- Coverage is the modelled residents whose cell centre is within T minutes of at least one facility that passes the availability filter.

## Opening hours

- Hours come from the refuge dataset and are parsed conservatively (`parse_hours`). Of 445 records, 124 are parsed, 321 are *not stated* and 0 are unparsed.
- The availability filter has three settings, all evaluated at a chosen weekday and time:
  - **All listed.** The default. It ignores hours and is labelled as such.
  - **Open or unknown hours.** An optimistic bound.
  - **Only open per stated hours.** A conservative bound.
- Reporting the two bounds side by side shows how much the answer depends on unknown hours. Unknown hours are never silently counted as open: the "stated open" setting excludes them.

## Shade-aware routing

Each edge gets a sun fraction s ∈ [0, 1] by sampling the instant's shadow grid along it. Cost is:

```
cost = length · (1 + λ · s)
```

- **Shortest:** λ = 0.
- **Shaded:** λ = 20, which strongly prefers shade.
- **Balanced:** start at a user-set λ (default 1.5) and halve it until the route is at most (1 + maxDetour) × the shortest length (default maxDetour 0.25). If even λ ≈ 0 exceeds that limit, fall back to the shortest route.
- **Unknown sun.** Edges with unknown sun (NaN), for example under height-unknown envelopes, are **costed as sun**, which is conservative. Their minutes are reported separately as "unknown".
- **Steps.** Optionally avoided by giving them infinite cost.

Routes report length, time, minutes in sun, minutes in shade and minutes unknown. They are **not** described as safe, and the UI says that heat-health risk depends on factors outside the model.

## Greedy maximum coverage (partner optimisation)

- **Candidates.** OSM and BA Data businesses (supermarkets, pharmacies and similar), excluding any marked *declined*.
- **Method.** At each step, pick the candidate that adds the most not-yet-covered residents within T minutes. Residents can optionally be weighted by (1 + w·NBI).
- **Guarantee.** Greedy achieves at least (1 − 1/e) ≈ 63 % of the optimum for maximum coverage (Nemhauser, Wolsey & Fisher 1978).
- **Explanation.** Each pick comes with its marginal gain, its overlap with existing coverage, and the facility it relieves.
- **Assumption.** The method assumes a candidate *would* offer access. Every result is labelled **hypothetical** until outreach status is *confirmed*.
