"""Citywide analysis: Census 2022 indicators, a 5 m population surface, and one analysis
package per area (every official barrio, Barrio 20 and the larger barrios populares).

Usage:
  .venv/bin/python -I scripts/preprocessing/areas.py                  # all areas
  .venv/bin/python -I scripts/preprocessing/areas.py --only palermo barrio-20
  .venv/bin/python -I scripts/preprocessing/areas.py --min-bp-ha 5    # barrios populares ≥ 5 ha (default)

Run process.py first (city layers, refuges, institutions, tiles). Needs, in data/raw/:
tejido, nht2017, arbolado_lineal, arbolado_espacios_verdes, census_2022_radio, osm_city
(osm_overpass.py --city), usos_suelo_2022, farmacias, colectivos, and optionally
open_buildings/nht_height_estimates.json (open_buildings.py).

Each package (data/processed/areas/<id>/) has the same files the app's model reads:
  pilot.json            area meta (polygon, shadow-grid bbox and cell size, network bbox)
  buildings.geojson     surveyed volumes (h), height-unknown envelopes (h = null) with an optional
                        satellite estimate (h_est), within the shadow grid + 150 m
  trees.geojson         street trees (2017–18) and park trees (2011), crowns estimated from DBH
  network.json          mapped OSM walkways within the area + 1.7 km (20 min at 1.4 m/s)
  population_cells.json Census 2022 dasymetric cells (MODELLED)
  partners.geojson      HYPOTHETICAL partner candidates (OSM, BA Data land use 2022–24, pharmacies)
  osm_drinking_water.geojson, bus_stops.geojson

No package holds household- or building-level demographics: population is a modelled surface
from radio totals, and radio shares with fewer than SUPPRESS_HH households are suppressed.
"""
from __future__ import annotations

import csv
import json
import math
import re
import sys
from collections import Counter, defaultdict
from pathlib import Path

import numpy as np
import pyarrow.parquet as pq
import shapefile
import shapely
from pyproj import CRS, Transformer
from rasterio import features as rfeatures
from rasterio.transform import from_origin
from shapely import STRtree, wkb
from shapely.geometry import Point, box, shape
from shapely.ops import transform as shp_transform, unary_union

sys.path.insert(0, str(Path(__file__).resolve().parent))
import process as P  # noqa: E402  (shared helpers: geometry IO, tejido/NHT readers, partner types)

RAW, OUT = P.RAW, P.OUT
AREAS = OUT / "areas"
TO_M = Transformer.from_crs(4326, 9498, always_xy=True)
TO_LL = Transformer.from_crs(9498, 4326, always_xy=True)
PX = 5.0                      # population surface pixel (m)
MAX_GRID_CELLS = 2_500_000    # shadow grid budget per area
WALK_BUFFER_M = 1700          # 20 min at 1.4 m/s, plus slack
SUPPRESS_HH = 10              # radios with fewer households get null shares
Q: dict[str, Counter] = defaultdict(Counter)


def vec_to_m(geoms):
    return shapely.transform(geoms, lambda xy: np.column_stack(TO_M.transform(xy[:, 0], xy[:, 1])))


def to_ll(g):
    return shp_transform(TO_LL.transform, g)


def slug(s: str) -> str:
    return P.norm_key(s).replace("_", "-")


def round_up(x: float, step: float) -> float:
    return math.ceil(x / step) * step


# ---------------------------------------------------------------- Census 2022 by radio
CENSUS_VARS = {
    "PERSONA_EDADGRU": None, "PERSONA_EDADQUI": None, "HOGAR_H20CP": None, "HOGAR_NBI_TOT": None,
    "HOGAR_H11": None, "PERSONA_P19": None, "HOGAR_TIPHOGAR": None, "HOGAR_H14": None, "HOGAR_IPMH": None,
}


def census_2022() -> list[dict]:
    d = RAW / "census_2022_radio"
    rad = pq.read_table(d / "radios.parquet", columns=["COD_2022", "PROV", "DEPTO", "POB_TOT_P", "VIV_TOT_P", "geometry"]).to_pylist()
    rad = [r for r in rad if r["PROV"] == "02"]
    data = pq.read_table(d / "census-data.parquet", filters=[("prov_code", "=", 2)],
                         columns=["id_geo", "codigo_variable", "valor_categoria", "conteo"]).to_pylist()
    tab: dict[str, dict[str, Counter]] = defaultdict(lambda: defaultdict(Counter))
    for r in data:
        if r["codigo_variable"] in CENSUS_VARS:
            tab[str(r["id_geo"])][r["codigo_variable"]][str(r["valor_categoria"])] += int(r["conteo"] or 0)

    def share(t: Counter, cats: set[str], excl: set[str] = frozenset()) -> float | None:
        tot = sum(v for k, v in t.items() if k not in excl)
        return round(sum(t[c] for c in cats) / tot, 4) if tot else None

    feats = []
    for r in rad:
        g = wkb.loads(r["geometry"])
        g = P.valid(g, "census_2022_radio")
        if g is None:
            continue
        t = tab.get(r["COD_2022"], {})
        persons = sum(t.get("PERSONA_EDADGRU", Counter()).values())
        hh = sum(t.get("HOGAR_NBI_TOT", Counter()).values())
        a = P.area_m2(g)
        props = {"radio_id": r["COD_2022"], "comuna": int(r["DEPTO"]) // 7, "pop_2022": r["POB_TOT_P"],
                 "persons_counted": persons, "households_2022": hh, "dwellings_2022": r["VIV_TOT_P"], "area_m2": round(a),
                 "density_per_km2": round(r["POB_TOT_P"] / a * 1e6, 1) if a > 0 and r["POB_TOT_P"] is not None else None}
        ok = hh >= SUPPRESS_HH
        age, qui = t.get("PERSONA_EDADGRU", Counter()), t.get("PERSONA_EDADQUI", Counter())
        props.update({
            "pct_0_4": share(qui, {"1"}) if ok else None,
            "pct_65_plus": share(age, {"3"}) if ok else None,
            "pct_75_plus": share(qui, {str(k) for k in range(16, 23)}) if ok else None,
            "overcrowding_share": share(t.get("HOGAR_H20CP", Counter()), {"5", "6"}) if ok else None,
            "nbi_share": share(t.get("HOGAR_NBI_TOT", Counter()), {"1"}) if ok else None,
            "roof_no_ceiling_share": share(t.get("HOGAR_H11", Counter()), {"2", "4", "6", "8", "10"}, {"99"}) if ok else None,
            "metal_roof_share": share(t.get("HOGAR_H11", Counter()), {"5", "6"}, {"99"}) if ok else None,
            "no_health_cover_share": share(t.get("PERSONA_P19", Counter()), {"3"}) if ok else None,
            "one_person_hh_share": share(t.get("HOGAR_TIPHOGAR", Counter()), {"1"}) if ok else None,
            "water_not_network_share": share(t.get("HOGAR_H14", Counter()), {"2", "3", "4", "5", "6"}) if ok else None,
            "convergent_deprivation_share": share(t.get("HOGAR_IPMH", Counter()), {"4"}) if ok else None,
            "suppressed": not ok,
        })
        Q["census_2022_radio"]["suppressed_radios"] += int(not ok)
        feats.append({"type": "Feature", "geometry": P.geom_json(g.simplify(0.000005, preserve_topology=True)), "properties": props, "_g": g})
    Q["census_2022_radio"]["radios"] = len(feats)
    Q["census_2022_radio"]["population_total"] = int(sum(f["properties"]["pop_2022"] or 0 for f in feats))
    P.write_geojson(OUT / "city" / "census_radios_2022.geojson", [{k: v for k, v in f.items() if k != "_g"} for f in feats], {
        "source": "census_2022_radio", "note": f"INDEC Censo 2022 by radio (via source.coop mirror). Shares are of persons or households counted in each radio. Radios with fewer than {SUPPRESS_HH} households have null shares (suppressed)."})
    return feats


# ---------------------------------------------------------------- citywide inputs
def read_buildings():
    print("reading NHT and Tejido …", flush=True)
    est_path = RAW / "open_buildings" / "nht_height_estimates.json"
    est = json.loads(est_path.read_text())["estimates"] if est_path.exists() else {}
    base = next((RAW / "nht2017" / "unzipped").rglob("NHT_2017.shp"))
    tr = Transformer.from_crs(CRS.from_wkt(base.with_suffix(".prj").read_text(encoding="latin-1")), 4326, always_xy=True)
    nht_g, nht_p = [], []
    for i, sr in enumerate(shapefile.Reader(str(base)).iterShapeRecords()):
        rec = sr.record
        h = rec["extr_2017"] if rec["extr_2017"] not in (None, 0) else rec["ALT_2013"]
        g = P.valid(shp_transform(tr.transform, shape(sr.shape.__geo_interface__)), "nht2017_areas")
        if g is None:
            continue
        nht_g.append(g)
        if h and h > 0:
            nht_p.append({"h": round(float(h), 1), "src": "nht2017", "yr": 2017 if rec["ALT_2017"] else 2013})
        else:
            p = {"h": None, "src": "nht2017", "yr": None}
            e = est.get(str(i))
            if e:
                p.update({"h_est": e["h_est"], "h_est_src": "open_buildings_2023"})
                Q["buildings"]["nht_unknown_with_satellite_estimate"] += 1
            else:
                Q["buildings"]["nht_unknown_without_estimate"] += 1
            nht_p.append(p)
    tej_g, tej_h, _ = P.read_tejido()
    known = STRtree([g for g, p in zip(nht_g, nht_p) if p["h"] is not None])
    hit = known.query(shapely.centroid(np.array(tej_g, dtype=object)), predicate="within")
    inside = np.zeros(len(tej_g), bool)
    inside[hit[0]] = True
    geoms = [g for i, g in enumerate(tej_g) if not inside[i]] + nht_g
    props = [{"h": round(float(tej_h[i]), 1), "src": "tejido", "yr": 2021} for i in range(len(tej_g)) if not inside[i]] + nht_p
    Q["buildings"]["volumes"] = len(geoms)
    return np.array(geoms, dtype=object), props


def read_trees():
    rows = []
    with (RAW / "arbolado_lineal" / "arbolado-publico-lineal-2017-2018.csv").open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            try:
                lon, lat, h = float(r["long"]), float(r["lat"]), float(r["altura_arbol"] or 0)
            except ValueError:
                continue
            dbh = float(r["diametro_altura_pecho"]) if r["diametro_altura_pecho"] not in ("", None) else None
            rows.append((lon, lat, h, dbh, r["nombre_cientifico"], "street"))
    pe = RAW / "arbolado_espacios_verdes" / "arbolado-en-espacios-verdes.csv"
    if pe.exists():
        with pe.open(encoding="utf-8-sig") as f:
            for r in csv.DictReader(f):
                try:
                    lon, lat, h = float(r["long"]), float(r["lat"]), float(r["altura_tot"] or 0)
                except ValueError:
                    continue
                dbh = float(r["diametro"]) if r.get("diametro") not in ("", None) else None
                rows.append((lon, lat, h, dbh, r.get("nombre_cie"), "park"))
    rows = [r for r in rows if r[2] > 1]
    Q["trees"]["street"] = sum(1 for r in rows if r[5] == "street")
    Q["trees"]["park"] = sum(1 for r in rows if r[5] == "park")
    return rows


WALKABLE = P.WALKABLE


def read_network():
    nodes: dict[int, tuple[float, float]] = {}
    edges: list[tuple] = []
    crossings: dict[int, tuple[float, float]] = {}
    seen: set[int] = set()
    types = sorted(WALKABLE)
    files = sorted((RAW / "osm_city").glob("highways_*.json"))
    stamp = None
    for fp in files:
        d = json.loads(fp.read_text())
        stamp = stamp or d.get("osm3s", {}).get("timestamp_osm_base")
        for e in d["elements"]:
            if e["type"] == "node":
                crossings[e["id"]] = (e["lon"], e["lat"])
                continue
            if e["type"] != "way" or e["id"] in seen:
                continue
            seen.add(e["id"])
            t = e.get("tags", {})
            hw = t.get("highway")
            if hw not in WALKABLE:
                continue
            if t.get("foot") == "no" or t.get("access") in ("private", "no") and t.get("foot") not in ("yes", "designated"):
                continue
            geom, ids = e.get("geometry") or [], e.get("nodes") or []
            if len(geom) != len(ids):
                continue
            flags = (1 if t.get("wheelchair") == "yes" else 0) | (2 if t.get("wheelchair") == "no" or hw == "steps" else 0) | (4 if t.get("covered") == "yes" or t.get("tunnel") else 0)
            for k, (a, ga) in enumerate(zip(ids, geom)):
                nodes[a] = (ga["lon"], ga["lat"])
                if k:
                    b, gb = ids[k - 1], geom[k - 1]
                    if a != b:
                        edges.append((b, a, round(P.GEOD.inv(gb["lon"], gb["lat"], ga["lon"], ga["lat"])[2], 2), types.index(hw), flags))
    Q["osm_city"]["tiles"] = len(files)
    Q["osm_city"]["walkable_ways"] = len(seen)
    Q["osm_city"]["edges"] = len(edges)
    ids = np.array(list(nodes.keys()), dtype=np.int64)
    xy = np.array([nodes[i] for i in ids])
    return {"ids": ids, "xy": xy, "edges": edges, "types": types, "crossings": crossings, "stamp": stamp}


USOS = [  # (regex on TIPO2, OSM-style category used by the app's partner types)
    (r"^(SUPERMERCADO|HIPERMERCADO|AUTOSERVICIO)", "supermarket"),
    (r"^(MINIMERCADO|ALMACEN)", "convenience"),
    (r"^FARMACIA", "pharmacy"),
    (r"^(FERRETERIA|PINTURERIA)", "hardware"),
    (r"ESTACION DE SERVICIO", "fuel"),
    (r"^(SHOPPING|CENTRO COMERCIAL)", "mall"),
]


def read_partners(inst_bus_unused=None):
    feats = []
    d = json.loads((RAW / "osm_city" / "pois_city.json").read_text())
    for e in d["elements"]:
        t = e.get("tags", {})
        cat = t.get("shop") or t.get("amenity")
        if cat not in P.PARTNER_TYPES:
            continue
        lat, lon = (e.get("lat"), e.get("lon")) if e["type"] == "node" else (e.get("center", {}).get("lat"), e.get("center", {}).get("lon"))
        if lat is None:
            continue
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [P.r6(lon), P.r6(lat)]}, "properties": {
            "pid": f"osm/{e['type']}/{e['id']}", "name": t.get("name") or f"({cat}, unnamed)", "chain": t.get("brand") or t.get("operator"),
            "category": cat, "opening_hours": t.get("opening_hours"), "opening_hours_status": "as mapped in OSM, unverified" if t.get("opening_hours") else "unknown",
            "wheelchair": t.get("wheelchair") or "unknown", "partnership_types": P.PARTNER_TYPES[cat], "source": "OpenStreetMap (ODbL)",
            "verification": "unverified — participation, air conditioning and public access unknown", "outreach_status": "not_contacted"}})
    water = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [P.r6(e.get("lon") or e["center"]["lon"]), P.r6(e.get("lat") or e["center"]["lat"])]},
              "properties": {"name": e.get("tags", {}).get("name") or "drinking_water (OSM)", "source": "OpenStreetMap (ODbL)", "verification": "mapped in OSM, not field-verified"}}
             for e in d["elements"] if e.get("tags", {}).get("amenity") == "drinking_water"]
    n_osm = len(feats)

    def near_same(lon, lat, cat, idx, r=25):
        for j in idx.query(Point(lon, lat).buffer(0.0004)):
            f = feats[j]
            if f["properties"]["category"] == cat and P.GEOD.inv(lon, lat, *f["geometry"]["coordinates"])[2] < r:
                return True
        return False

    # pharmacies (GCBA)
    idx = STRtree([Point(f["geometry"]["coordinates"]) for f in feats])
    added = []
    for f in P.load_geojson(RAW / "farmacias" / "farmacias.geojson"):
        g = shape(f["geometry"])
        if near_same(g.x, g.y, "pharmacy", idx):
            Q["partners"]["gcba_pharmacy_duplicates"] += 1
            continue
        name = (f["properties"].get("objeto") or "Farmacia").strip()
        addr = " ".join(str(x) for x in (f["properties"].get("calle_nomb"), f["properties"].get("altura")) if x)
        added.append(partner(f"gcba-farmacias/{P.r6(g.x)},{P.r6(g.y)}", name, "pharmacy", g, addr, "BA Data — Farmacias (CC-BY-2.5-AR)"))
    feats += added
    # land use 2022–2024
    shp = next((RAW / "usos_suelo_2022" / "unzipped").glob("*.shp"), None)
    if shp:
        tr = Transformer.from_crs(CRS.from_wkt(shp.with_suffix(".prj").read_text()), 4326, always_xy=True)
        idx = STRtree([Point(f["geometry"]["coordinates"]) for f in feats])
        rd = shapefile.Reader(str(shp), encoding="utf-8")
        tipo_counts = Counter()
        added = []
        for sr in rd.iterShapeRecords():
            rec = sr.record.as_dict()
            if (rec.get("ESTADO") or "").upper() != "ACTIVO":
                continue
            t2 = (rec.get("TIPO2") or "").upper()
            cat = next((c for rx, c in USOS if re.search(rx, t2)), None)
            if not cat or not sr.shape.points:
                continue
            lon, lat = tr.transform(*sr.shape.points[0])
            if near_same(lon, lat, cat, idx):
                Q["partners"]["land_use_duplicates_of_osm_or_gcba"] += 1
                continue
            tipo_counts[t2] += 1
            addr = " ".join(str(x) for x in (rec.get("CALLE"), rec.get("PUERTA")) if x)
            added.append(partner(f"usos2022/{rec.get('OBJECTID')}", f"({t2.lower()}, {addr})" if addr else f"({t2.lower()})", cat, Point(lon, lat), addr,
                                 "BA Data — Relevamiento de usos del suelo 2022–2024 (CC-BY-2.5-AR)"))
        feats += added
        Q["partners"]["land_use_added"] = len(added)
        Q["partners"]["land_use_types"] = dict(tipo_counts.most_common(12))
    Q["partners"]["osm"] = n_osm
    Q["partners"]["total"] = len(feats)
    return feats, water


def partner(pid, name, cat, g, addr, source):
    return {"type": "Feature", "geometry": {"type": "Point", "coordinates": [P.r6(g.x), P.r6(g.y)]}, "properties": {
        "pid": pid, "name": name, "chain": None, "category": cat, "address": addr, "opening_hours": None, "opening_hours_status": "unknown",
        "wheelchair": "unknown", "partnership_types": P.PARTNER_TYPES[cat], "source": source,
        "verification": "unverified — participation, air conditioning and public access unknown", "outreach_status": "not_contacted"}}


def read_bus():
    out = []
    for f in P.load_geojson(RAW / "colectivos" / "paradas-de-colectivo.geojson"):
        g = shape(f["geometry"])
        p = f["properties"]
        out.append({"type": "Feature", "geometry": P.geom_json(g), "properties": {"category": "transit_bus", "name": p.get("DIRECCION"),
                    "lines": [str(p[k]) for k in ("L1", "L2", "L3", "L4", "L5", "L6") if p.get(k)], "dataset": "colectivos"}})
    return out


# ---------------------------------------------------------------- population surface (5 m, MODELLED)
def population_surface(radios: list[dict], bgeoms_m):
    """Census 2022 radio population allocated to 5 m pixels by building footprint (dasymetric);
    radios with no mapped building pixels fall back to areal weighting."""
    rg_m = vec_to_m(np.array([f["_g"] for f in radios], dtype=object))
    minx, miny, maxx, maxy = unary_union(list(rg_m)).bounds
    minx, miny = math.floor(minx / 50) * 50 - 50, math.floor(miny / 50) * 50 - 50
    maxx, maxy = math.ceil(maxx / 50) * 50 + 50, math.ceil(maxy / 50) * 50 + 50
    w, h = int((maxx - minx) / PX), int((maxy - miny) / PX)
    tf = from_origin(minx, maxy, PX, PX)
    print(f"population surface {w}×{h} px …", flush=True)
    R = rfeatures.rasterize(((g, i + 1) for i, g in enumerate(rg_m)), out_shape=(h, w), transform=tf, fill=0, dtype="int32")
    B = rfeatures.rasterize(((g, 1) for g in bgeoms_m), out_shape=(h, w), transform=tf, fill=0, dtype="uint8")
    n = len(radios) + 1
    built = np.bincount(R[B == 1], minlength=n)
    allpx = np.bincount(R.ravel(), minlength=n)
    pop = np.array([0.0] + [float(f["properties"]["pop_2022"] or 0) for f in radios])
    per_built = np.where(built > 0, pop / np.maximum(built, 1), 0)
    per_area = np.where((built == 0) & (allpx > 0), pop / np.maximum(allpx, 1), 0)
    surf = np.where(B == 1, per_built[R], 0) + per_area[R]
    surf[R == 0] = 0
    Q["population"]["radios_areal_fallback"] = int(((built == 0) & (pop > 0))[1:].sum())
    Q["population"]["surface_total"] = round(float(surf.sum()))
    return {"surf": surf.astype(np.float32), "R": R, "tf": (minx, maxy), "w": w, "h": h}


def cells_for(ps, radios, cell_m: int, bounds_m):
    minx, maxy = ps["tf"]
    k = int(cell_m / PX)
    x0, y0, x1, y1 = bounds_m
    c0 = max(0, int((x0 - minx) // PX) // k * k)
    c1 = min(ps["w"], int(math.ceil((x1 - minx) / PX / k)) * k)
    r0 = max(0, int((maxy - y1) // PX) // k * k)
    r1 = min(ps["h"], int(math.ceil((maxy - y0) / PX / k)) * k)
    S = ps["surf"][r0:r1, c0:c1]
    Rr = ps["R"][r0:r1, c0:c1]
    hh, ww = S.shape[0] // k, S.shape[1] // k
    S, Rr = S[:hh * k, :ww * k], Rr[:hh * k, :ww * k]
    nbi = np.array([0.0] + [f["properties"]["nbi_share"] or 0 for f in radios], dtype=np.float32)
    p65 = np.array([0.0] + [f["properties"]["pct_65_plus"] or 0 for f in radios], dtype=np.float32)
    blk = lambda a: a.reshape(hh, k, ww, k).sum(axis=(1, 3))  # noqa: E731
    pop = blk(S)
    wn, w65 = blk(S * nbi[Rr]), blk(S * p65[Rr])
    out = []
    for i, j in zip(*np.nonzero(pop >= 0.05)):
        cx = minx + (c0 + (j + 0.5) * k) * PX
        cy = maxy - (r0 + (i + 0.5) * k) * PX
        lon, lat = TO_LL.transform(cx, cy)
        rid = int(Rr[i * k + k // 2, j * k + k // 2])
        out.append([P.r6(lon), P.r6(lat), round(float(pop[i, j]), 2), round(float(wn[i, j] / pop[i, j]), 3),
                    radios[rid - 1]["properties"]["radio_id"] if rid else None, round(float(w65[i, j] / pop[i, j]), 3)])
    return out


# ---------------------------------------------------------------- areas
def area_list(min_bp_ha: float):
    areas = []
    for f in P.load_geojson(OUT / "city" / "barrios.geojson"):
        name = f["properties"].get("nombre") or f["properties"].get("barrio")
        areas.append({"id": slug(name), "kind": "barrio", "label": {"es": name.title(), "en": name.title()}, "geom": shape(f["geometry"]),
                      "buffer": 100, "cell": None})
    for f in P.load_geojson(RAW / "barrios_populares" / "barrios_populares_poligono.geojson"):
        name = f["properties"]["nombre"]
        g = shape(f["geometry"])
        if name == P.CFG["barrio_popular"]:
            areas.append({"id": P.CFG["id"], "kind": "pilot", "label": P.CFG["label"], "geom": g, "buffer": P.CFG["detail_buffer_m"], "cell": P.CFG["shadow_cell_m"]})
        elif P.area_m2(g) >= min_bp_ha * 1e4:
            areas.append({"id": "bp-" + slug(name), "kind": "barrio_popular", "label": {"es": f"{name} (barrio popular)", "en": f"{name} (informal neighbourhood)"},
                          "geom": g, "buffer": 300, "cell": None})
    return areas


def build_area(a, B, T, NET, PARTNERS, WATER, BUS, radios, ps, manzanas):
    pg = P.valid(a["geom"], "areas")
    pm = P.to_metric(pg)
    detail_m = pm.buffer(a["buffer"])
    dx0, dy0, dx1, dy1 = detail_m.bounds
    cell = a["cell"] or max(2.0, round_up(math.sqrt((dx1 - dx0) * (dy1 - dy0) / MAX_GRID_CELLS), 0.5))
    detail = to_ll(detail_m)
    dbox = box(*detail.bounds)
    reach = to_ll(pm.buffer(a["buffer"] + 150)).bounds  # buildings that can shade the grid
    walk = to_ll(pm.buffer(WALK_BUFFER_M)).bounds
    pop_cell = 25 if pg.area < 0.0005 else 50  # ~5 km²
    # buildings
    bfeats = []
    unknown = est = 0
    for i in B["tree"].query(box(*reach)):
        g, p = B["g"][i], B["p"][i]
        for pg_ in ([g] if g.geom_type == "Polygon" else list(getattr(g, "geoms", []))):
            if pg_.geom_type != "Polygon" or pg_.area == 0:
                continue
            bfeats.append({"type": "Feature", "geometry": P.geom_json(pg_), "properties": p})
            if p["h"] is None:
                unknown += 1
                est += "h_est" in p
    # trees
    tw, ts, te, tn = dbox.bounds
    tsel = np.nonzero((T["xy"][:, 0] >= tw) & (T["xy"][:, 0] <= te) & (T["xy"][:, 1] >= ts) & (T["xy"][:, 1] <= tn))[0]
    tfeats = []
    for i in tsel:
        lon, lat, h, dbh, sp, kind = T["rows"][i]
        cr = P.crown_radius(dbh, h)
        tfeats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [P.r6(lon), P.r6(lat)]},
                       "properties": {"sp": sp, "h": h, "dbh": dbh, "cr": round(cr, 2), "cr_est": True, "hc": round(max(h - cr, 0.6 * h), 2), "set": kind}})
    # network
    w, s, e, n = walk
    xy = NET["xy"]
    inb = (xy[:, 0] >= w) & (xy[:, 0] <= e) & (xy[:, 1] >= s) & (xy[:, 1] <= n)
    keep_ids = set(NET["ids"][inb].tolist())
    node_idx: dict[int, int] = {}
    nodes, edges = [], []
    coord = dict(zip(NET["ids"][inb].tolist(), xy[inb].tolist()))
    for a_, b_, ln, ty, fl in NET["edges"]:
        if a_ in keep_ids and b_ in keep_ids:
            for o in (a_, b_):
                if o not in node_idx:
                    node_idx[o] = len(nodes)
                    nodes.append([P.r6(coord[o][0]), P.r6(coord[o][1])])
            edges.append([node_idx[a_], node_idx[b_], ln, ty, fl])
    parent = list(range(len(nodes)))

    def find(x):
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for a_, b_, *_ in edges:
        ra, rb = find(a_), find(b_)
        if ra != rb:
            parent[ra] = rb
    comp = Counter(find(i) for i in range(len(nodes)))
    main = comp.most_common(1)[0][0] if comp else None
    crossings = [[P.r6(x), P.r6(y)] for (x, y) in NET["crossings"].values() if w <= x <= e and s <= y <= n]
    net = {"nodes": nodes, "edges": edges, "types": NET["types"], "main": [1 if find(i) == main else 0 for i in range(len(nodes))],
           "crossings": crossings, "osm_timestamp": NET["stamp"],
           "flags": {"1": "wheelchair=yes (mapped)", "2": "wheelchair=no or steps", "4": "covered/tunnel"},
           "note": "All edges are mapped OSM ways (verified=mapped). No connections were invented."}
    # population cells over the shadow-grid area
    cells = cells_for(ps, radios, pop_cell, detail_m.bounds)
    # points
    def within(f, bb):
        x, y = f["geometry"]["coordinates"]
        return bb[0] <= x <= bb[2] and bb[1] <= y <= bb[3]
    pbox = to_ll(pm.buffer(1000)).bounds
    partners = [f for f in PARTNERS if within(f, pbox)]
    water = [f for f in WATER if within(f, walk)]
    bus = [f for f in BUS if within(f, to_ll(pm.buffer(500)).bounds)]
    meta = {"id": a["id"], "kind": a["kind"], "label": a["label"], "polygon": P.geom_json(pg), "detail_area": P.geom_json(detail.simplify(0.00002)),
            "detail_bbox": [P.r6(x) for x in detail.bounds], "analysis_bbox": [P.r6(x) for x in walk], "area_m2": round(P.area_m2(pg)),
            "center": [P.r6(pg.centroid.x), P.r6(pg.centroid.y)], "shadow_cell_m": cell, "cell_size_m": pop_cell,
            "manzanas": [m for m, mg in manzanas if pg.intersects(mg)] if a["kind"] != "barrio" else [],
            "population_source": "census_2022", "built": __import__("datetime").date.today().isoformat()}
    d = AREAS / a["id"]
    d.mkdir(parents=True, exist_ok=True)
    (d / "pilot.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")
    P.write_geojson(d / "buildings.geojson", bfeats, {"sources": ["tejido", "nht2017", "open_buildings_2023 (h_est only)"],
                    "height": "h = surveyed metres above ground (null = unknown in source); h_est = satellite MODEL ESTIMATE for envelopes with unknown h"})
    P.write_geojson(d / "trees.geojson", tfeats, {"source": ["arbolado_lineal", "arbolado_espacios_verdes"], "crown": "estimated from DBH — see methodology"})
    (d / "network.json").write_text(json.dumps(net, separators=(",", ":")), encoding="utf-8")
    (d / "population_cells.json").write_text(json.dumps({
        "cell_m": pop_cell, "fields": ["lon", "lat", "pop_2022_modelled", "nbi_household_share", "radio_id", "pct_65_plus"],
        "method": "Dasymetric: Census 2022 radio population allocated to 5 m pixels by building footprint (tejido + NHT), areal weighting where a radio has no mapped buildings, summed to cells. Modelled estimate, not a count.",
        "cells": cells}, separators=(",", ":")), encoding="utf-8")
    P.write_geojson(d / "partners.geojson", partners, {"warning": "Candidates only. Never display as cooling or hydration resources unless participation is verified."})
    P.write_geojson(d / "osm_drinking_water.geojson", water)
    P.write_geojson(d / "bus_stops.geojson", bus)
    pop_in = sum(c[2] for c in cells if pg.contains(Point(c[0], c[1])))
    gx, gy = (dx1 - dx0) / cell, (dy1 - dy0) / cell
    return {"id": a["id"], "kind": a["kind"], "label": a["label"], "bbox": meta["detail_bbox"], "center": meta["center"], "area_m2": meta["area_m2"],
            "shadow_cell_m": cell, "grid_cells": int(gx * gy), "buildings": len(bfeats), "height_unknown": unknown, "height_estimated": est,
            "trees": len(tfeats), "network_edges": len(edges), "pop_2022_modelled": round(pop_in), "partners": len(partners)}


def main() -> int:
    only = None
    if "--only" in sys.argv:
        only = set(sys.argv[sys.argv.index("--only") + 1:])
        only = {x for x in only if not x.startswith("--")}
    min_bp = float(sys.argv[sys.argv.index("--min-bp-ha") + 1]) if "--min-bp-ha" in sys.argv else 5.0
    print("census 2022 …", flush=True)
    radios = census_2022()
    geoms, props = read_buildings()
    print("indexing buildings …", flush=True)
    B = {"g": geoms, "p": props, "tree": STRtree(geoms)}
    ps = population_surface(radios, vec_to_m(geoms))
    print("trees, network, partners …", flush=True)
    rows = read_trees()
    T = {"rows": rows, "xy": np.array([(r[0], r[1]) for r in rows])}
    NET = read_network()
    PARTNERS, WATER = read_partners()
    BUS = read_bus()
    manz = [(P.geom_json(shape(f["geometry"])), shape(f["geometry"])) for f in P.load_geojson(RAW / "barrios_populares_manzanas" / "barrios_populares_manzanas.geojson")]
    index_path = AREAS / "index.json"
    prev = {x["id"]: x for x in json.loads(index_path.read_text())["areas"]} if index_path.exists() else {}
    for a in area_list(min_bp):
        if only and a["id"] not in only:
            continue
        print(f"area {a['id']} …", flush=True)
        prev[a["id"]] = build_area(a, B, T, NET, PARTNERS, WATER, BUS, radios, ps, manz)
    order = {"pilot": 0, "barrio": 1, "barrio_popular": 2}
    AREAS.mkdir(parents=True, exist_ok=True)
    index_path.write_text(json.dumps({"default": P.CFG["id"], "areas": sorted(prev.values(), key=lambda x: (order[x["kind"]], x["label"]["es"]))},
                                     ensure_ascii=False, indent=0), encoding="utf-8")
    (P.MAN / "areas_quality.json").write_text(json.dumps({k: dict(v) for k, v in Q.items()}, ensure_ascii=False, indent=1), encoding="utf-8")
    print(json.dumps({k: dict(v) for k, v in Q.items()}, ensure_ascii=False, indent=1))
    return 0


if __name__ == "__main__":
    sys.exit(main())
