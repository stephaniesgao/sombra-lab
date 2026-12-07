"""Normalise raw datasets into app-ready layers (data/processed/).

Usage:
  .venv/bin/python -I scripts/preprocessing/process.py            # everything
  .venv/bin/python -I scripts/preprocessing/process.py --skip-tiles

Coordinate reference systems
- Interchange: WGS84 (EPSG:4326), lon/lat, 6 decimals (~0.1 m).
- Metric work (areas, lengths, buffers): EPSG:9498 POSGAR 2007 / CABA 2019 (transverse
  Mercator centred on the city; the city's official projected CRS).
- NHT_2017 is read with its own .prj (Gauss-Krüger BA on Campo Inchauspe). EPSG:9498 must
  not be substituted for it (validated in tests/test_geo.py).

Outputs never contain personal contact data: phone, e-mail and social media fields are
dropped from institution layers.
"""
from __future__ import annotations

import csv
import os
import datetime as dt
import json

import re
import subprocess
import sys
import unicodedata
from collections import Counter
from pathlib import Path

import numpy as np
import shapefile  # pyshp
from pyproj import CRS, Geod, Transformer
from shapely import STRtree, wkt as shp_wkt
from shapely.geometry import Point, box, mapping, shape
from shapely.ops import transform as shp_transform, unary_union
from shapely.validation import make_valid

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
OUT = Path(os.environ.get("SOMBRA_PROCESSED_DIR", ROOT / "work" / "processed"))
CACHE = ROOT / "data" / "cache"
MAN = ROOT / "data" / "manifests"
GEOD = Geod(ellps="WGS84")
TO_M = Transformer.from_crs(4326, 9498, always_xy=True)
QUALITY: dict[str, dict] = {}


# ---------------------------------------------------------------- helpers
def norm_key(s: str) -> str:
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode()
    return re.sub(r"[^a-z0-9]+", "_", s.lower()).strip("_")


def r6(x: float) -> float:
    return round(float(x), 6)


def round_coords(obj):
    if isinstance(obj, (list, tuple)):
        if obj and isinstance(obj[0], (int, float)):
            return [r6(obj[0]), r6(obj[1])]
        return [round_coords(o) for o in obj]
    return obj


def geom_json(g) -> dict:
    m = mapping(g)
    return {"type": m["type"], "coordinates": round_coords(m["coordinates"])}


def write_geojson(path: Path, feats: list[dict], meta: dict | None = None) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    fc = {"type": "FeatureCollection", "features": feats}
    if meta:
        fc["meta"] = meta
    path.write_text(json.dumps(fc, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def load_geojson(path: Path) -> list[dict]:
    return json.loads(path.read_text(encoding="utf-8"))["features"]


def valid(g, label: str):
    q = QUALITY.setdefault(label, Counter())
    if g is None or g.is_empty:
        q["empty_geometry"] += 1
        return None
    if not g.is_valid:
        q["repaired_geometry"] += 1
        g = make_valid(g)
        if g.geom_type == "GeometryCollection":
            polys = [x for x in g.geoms if x.geom_type in ("Polygon", "MultiPolygon")]
            g = unary_union(polys) if polys else None
    return g


def area_m2(g) -> float:
    return abs(GEOD.geometry_area_perimeter(g)[0])


def to_metric(g):
    return shp_transform(TO_M.transform, g)


DROP_FIELDS = re.compile(r"(telefono|tel$|fax|email|mail|facebook|twitter|instagram|web)", re.I)


def clean_props(p: dict) -> dict:
    out = {}
    for k, v in p.items():
        nk = norm_key(k)
        if DROP_FIELDS.search(nk) or nk in ("wkt", "geometry"):
            continue
        if isinstance(v, str):
            v = unicodedata.normalize("NFC", v.strip())
            if v == "":
                v = None
        out[nk] = v
    return out


# ---------------------------------------------------------------- config
CFG = json.loads((ROOT / "config" / "pilot.json").read_text())
BP = load_geojson(RAW / "barrios_populares" / "barrios_populares_poligono.geojson")
PILOT_POLY = next(shape(f["geometry"]) for f in BP if f["properties"]["nombre"] == CFG["barrio_popular"])
S, W, N, E = CFG["analysis_bbox"]
ANALYSIS_BOX = box(W, S, E, N)
# Detail area = pilot polygon buffered in metres (computed in EPSG:9498, returned to WGS84)
_inv = Transformer.from_crs(9498, 4326, always_xy=True)
DETAIL = shp_transform(_inv.transform, to_metric(PILOT_POLY).buffer(CFG["detail_buffer_m"]))
DETAIL_BOX = box(*DETAIL.bounds)


# ---------------------------------------------------------------- refuges (existing SOMBRA dataset)
DAYS = {"lunes": 0, "martes": 1, "miercoles": 2, "jueves": 3, "viernes": 4, "sabado": 5, "sabados": 5, "domingo": 6, "domingos": 6}


def _t(s: str) -> str | None:
    m = re.match(r"^(\d{1,2})(?:[:.](\d{2}))?$", s)
    if not m:
        return None
    h, mi = int(m.group(1)), int(m.group(2) or 0)
    return f"{h:02d}:{mi:02d}" if 0 <= h <= 24 and mi < 60 else None


def parse_hours(raw: str) -> dict:
    """Conservative parser for common Spanish schedules. Anything not matched stays unknown."""
    if not raw or raw.strip() in ("Not stated", "-", ""):
        return {"status": "not_stated", "rules": []}
    s = raw.replace("\u2013", "-").replace("\u2014", "-")  # dashes before ASCII folding
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower()
    s = s.replace('"', " ").replace("hs", " ").replace("h.", " ").replace(" h ", " ")
    rules = []
    for part in re.split(r";|,(?=\s*(?:lunes|martes|miercoles|jueves|viernes|sabado|domingo|todos))| y (?=(?:sabado|domingo))", s):
        part = part.strip()
        if not part:
            continue
        days: list[int] = []
        if "todos los dias" in part or re.search(r"lunes a domingo", part):
            days = list(range(7))
        else:
            m = re.search(r"(lunes|martes|miercoles|jueves|viernes|sabados?|domingos?) a (lunes|martes|miercoles|jueves|viernes|sabados?|domingos?)", part)
            if m:
                a, b = DAYS[m.group(1)], DAYS[m.group(2)]
                days = list(range(a, b + 1)) if a <= b else list(range(a, 7)) + list(range(0, b + 1))
            else:
                days = sorted({DAYS[d] for d in re.findall(r"lunes|martes|miercoles|jueves|viernes|sabados?|domingos?", part)})
        if not days:
            continue
        if "24" in part and re.search(r"\b24\s*(h|$|\s)", part + " "):
            rules.append({"days": days, "open": "00:00", "close": "24:00"})
            continue
        times = re.findall(r"(\d{1,2}(?:[:.]\d{2})?)\s*(?:a|-)\s*(\d{1,2}(?:[:.]\d{2})?)", part)
        for o, c in times:
            to, tc = _t(o), _t(c)
            if to and tc:
                rules.append({"days": days, "open": to, "close": tc})
    return {"status": "parsed" if rules else "unparsed", "rules": rules}


def stated(services: str, pattern: str) -> str:
    return "yes (stated in source)" if re.search(pattern, services, re.I) else "unknown"


def process_refuges() -> list[dict]:
    src = ROOT / "config" / "refuges-source.csv"
    rows = list(csv.DictReader(src.open(encoding="utf-8-sig")))
    feats, q = [], QUALITY.setdefault("sombra_refuges", Counter())
    for r in rows:
        try:
            lat, lon = float(r["lat"]), float(r["lon"])
        except ValueError:
            q["invalid_coordinates"] += 1
            continue
        kind = r["kind"]
        layer = "fountain" if kind == "Bebedero público" else "shelter"
        sv = r["services"] or ""
        outdoor_kind = kind in ("Plaza", "Parque", "Bebedero público")
        hp = parse_hours(r["hours"])
        q[f"hours_{hp['status']}"] += 1
        props = {
            # preserved original fields (byte-identical strings)
            **{k: r[k] for k in ("id", "name", "kind", "address", "hours", "fountains", "services", "source", "number")},
            "lat_original": r["lat"], "lon_original": r["lon"],
            "layer": layer,
            # extended schema — unknown unless the source text states it
            "hours_parsed": hp,
            "indoor_outdoor": "outdoor (by category)" if outdoor_kind else ("indoor (air conditioning stated)" if re.search(r"aire acondicionado", sv, re.I) else "unknown"),
            "cooling_mechanism": ("air conditioning (stated)" if re.search(r"aire acondicionado", sv, re.I) else
                                  "ventilation (stated)" if re.search(r"ventila", sv, re.I) else
                                  "shade (stated)" if re.search(r"sombra", sv, re.I) else "unknown") if layer == "shelter" else "not applicable",
            "free_access": "unknown",
            "wheelchair": "unknown",
            "drinking_water": "yes (fountain location)" if layer == "fountain" else stated(sv, r"agua|bebedero|hidrata"),
            "toilets": stated(sv, r"ba[nñ]o"),
            "seating": stated(sv, r"banco"),
            "seasonal_availability": "unknown",
            "official_designation": "listed on GCBA refugios_climaticos map layer (compiled 2026-10-23); current designation unconfirmed",
            "verification_status": "source-listed, not field-verified",
            "last_verified": None,
            "compiled": "2026-10-23",
        }
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [lon, lat]}, "properties": props})
    q["records"] = len(feats)
    q["shelters"] = sum(f["properties"]["layer"] == "shelter" for f in feats)
    q["fountains"] = sum(f["properties"]["layer"] == "fountain" for f in feats)
    write_geojson(OUT / "city" / "refuges.geojson", feats, {"source": "sombra_refuges"})
    # ship the original CSV byte-for-byte so the Lab reuses the existing app's parser/validator
    (OUT / "city" / src.name).write_bytes(src.read_bytes())
    return feats


# ---------------------------------------------------------------- city polygons
def process_city_polygons() -> None:
    for did, rel, tol in [("barrios", "barrios/barrios.geojson", 0.00002),
                          ("barrios_populares", "barrios_populares/barrios_populares_poligono.geojson", 0.000005),
                          ("espacios_verdes", "espacios_verdes/espacio_verde_publico.geojson", 0.00001),
                          ("techos_verdes", "techos_verdes/mapa-techos-verdes.geojson", 0)]:
        feats = []
        for f in load_geojson(RAW / rel):
            g = valid(shape(f["geometry"]) if f.get("geometry") else None, did)
            if g is None:
                continue
            if tol:
                g = g.simplify(tol, preserve_topology=True)
            p = clean_props(f["properties"])
            if g.geom_type in ("Polygon", "MultiPolygon"):
                p["area_m2"] = round(area_m2(g))
            feats.append({"type": "Feature", "geometry": geom_json(g), "properties": p})
        QUALITY.setdefault(did, Counter())["features"] = len(feats)
        write_geojson(OUT / "city" / f"{did}.geojson", feats, {"source": did})


# ---------------------------------------------------------------- census radios
def process_census() -> list[dict]:
    feats = []
    for f in load_geojson(RAW / "census_radios_2010" / "caba_radios_censales.geojson"):
        p = f["properties"]
        g = valid(shp_wkt.loads(p["WKT"]) if p.get("WKT") else (shape(f["geometry"]) if f.get("geometry") else None), "census_radios_2010")
        if g is None:
            continue
        num = lambda k: float(p[k]) if p.get(k) not in (None, "") else None  # noqa: E731
        pop, hog, nbi = num("TOTAL_POB"), num("T_HOGAR"), num("H_CON_NBI")
        a = area_m2(g)
        props = {
            "radio_id": p["CO_FRAC_RA"], "comuna": p["COMUNA"], "fraccion": p["FRACCION"], "radio": p["RADIO"],
            "pop_2010": pop, "households_2010": hog, "households_nbi_2010": nbi,
            "dwellings_2010": num("T_VIVIENDA"), "area_m2": round(a),
            "density_per_km2": round(pop / a * 1e6, 1) if pop is not None and a > 0 else None,
            "nbi_share": round(nbi / hog, 4) if hog and nbi is not None else None,
            # not available at radio level in this resource — explicit nulls, never imputed
            "pop_0_4": None, "pop_65_plus": None, "overcrowding": None, "water_access": None,
            "sanitation": None, "housing_materials": None,
        }
        feats.append({"type": "Feature", "geometry": geom_json(g.simplify(0.000005, preserve_topology=True)), "properties": props, "_g": g})
    QUALITY.setdefault("census_radios_2010", Counter())["radios"] = len(feats)
    QUALITY["census_radios_2010"]["population_total"] = int(sum(f["properties"]["pop_2010"] or 0 for f in feats))
    write_geojson(OUT / "city" / "census_radios.geojson", [{k: v for k, v in f.items() if k != "_g"} for f in feats],
                  {"source": "census_radios_2010", "note": "Census 2010. Age, housing, water and sanitation fields are null: not in this resource."})
    return feats


# ---------------------------------------------------------------- institutions
def wkt_point_rows(path: Path) -> list[dict]:
    out = []
    with path.open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            g = r.get("geometry") or r.get("WKT") or ""
            try:
                pt = shp_wkt.loads(g)
            except Exception:  # noqa: BLE001
                lon, lat = r.get("long") or r.get("lng"), r.get("lat")
                if not lon or not lat:
                    continue
                pt = Point(float(lon), float(lat))
            out.append({"type": "Feature", "geometry": mapping(pt), "properties": r})
    return out


INSTITUTIONS = [
    ("cesac", "health_cesac", "cesac/centros_salud_nivel_1_cesac.geojson", "nombre"),
    ("hospitales", "health_hospital", "hospitales/hospitales.geojson", "nombre"),
    ("escuelas", "school", "escuelas/establecimientos_educativos.geojson", "nombre"),
    ("centros_jubilados", "senior_centre", "centros_jubilados/centros_de_jubilados.geojson", "nombre"),
    ("centros_dia", "senior_day_centre", "centros_dia/centros_de_dia_para_personas_mayores.csv", "nombre"),
    ("cpi", "early_childhood", "cpi/centros_de_primera_infancia.csv", "nombre"),
    ("bibliotecas", "library", "bibliotecas/bibliotecas.geojson", "nombre"),
    ("subte", "transit_subte", "subte/estaciones_de_subte.geojson", "estacion"),
    ("ferrocarril", "transit_rail", "ferrocarril/estaciones_ferroviarias.geojson", "nombre"),
]


def process_institutions() -> list[dict]:
    feats, seen = [], set()
    for did, cat, rel, name_key in INSTITUTIONS:
        path = RAW / rel
        rows = load_geojson(path) if path.suffix == ".geojson" else wkt_point_rows(path)
        q = QUALITY.setdefault(did, Counter())
        for f in rows:
            if not f.get("geometry"):
                q["missing_geometry"] += 1
                continue
            g = shape(f["geometry"])
            if g.geom_type != "Point":
                g = g.centroid
            if not (-34.75 < g.y < -34.5 and -58.56 < g.x < -58.33):
                q["outside_city_bbox"] += 1
                continue
            p = clean_props(f["properties"])
            name = p.get(norm_key(name_key)) or p.get("nombre") or "(sin nombre)"
            key = (cat, str(name).lower(), round(g.x, 5), round(g.y, 5))
            if key in seen:  # exact duplicate (same category, name and ~1 m position)
                q["exact_duplicates_removed"] += 1
                continue
            seen.add(key)
            keep = {k: p.get(k) for k in ("direccion", "dirreccion", "barrio", "comuna", "tipo", "nivel_moda", "gestion", "linea", "especialid", "destinatar", "horario") if p.get(k) is not None}
            feats.append({"type": "Feature", "geometry": geom_json(g),
                          "properties": {"category": cat, "name": name, "dataset": did, **keep}})
            q["features"] += 1
    write_geojson(OUT / "city" / "institutions.geojson", feats, {"note": "Contact fields removed."})
    # bus stops: pilot only (7k citywide is unnecessary weight)
    bus = []
    for f in load_geojson(RAW / "colectivos" / "paradas-de-colectivo.geojson"):
        g = shape(f["geometry"])
        if ANALYSIS_BOX.contains(g):
            p = f["properties"]
            lines = [str(p[k]) for k in ("L1", "L2", "L3", "L4", "L5", "L6") if p.get(k)]
            bus.append({"type": "Feature", "geometry": geom_json(g), "properties": {"category": "transit_bus", "name": p.get("DIRECCION"), "lines": lines, "dataset": "colectivos"}})
    QUALITY.setdefault("colectivos", Counter())["pilot_stops"] = len(bus)
    return feats + bus


# ---------------------------------------------------------------- buildings
def read_tejido() -> tuple[list, np.ndarray, list]:
    shp = next((RAW / "tejido" / "unzipped").rglob("*.shp"))
    r = shapefile.Reader(str(shp), encoding="utf-8")
    geoms, heights, smp = [], [], []
    q = QUALITY.setdefault("tejido", Counter())
    for sr in r.iterShapeRecords():
        rec = sr.record
        h = rec["altura"]
        if h is None or h <= 0:
            q["no_height_or_below_grade"] += 1
            continue
        try:
            g = shape(sr.shape.__geo_interface__)
        except Exception:  # noqa: BLE001
            q["unreadable_geometry"] += 1
            continue
        geoms.append(g)
        heights.append(float(h))
        smp.append(rec["smp"])
    q["volumes_with_height"] = len(geoms)
    return geoms, np.array(heights), smp


def read_nht() -> tuple[list, list[dict]]:
    base = next((RAW / "nht2017" / "unzipped").rglob("NHT_2017.shp"))
    crs = CRS.from_wkt(base.with_suffix(".prj").read_text(encoding="latin-1"))
    tr = Transformer.from_crs(crs, 4326, always_xy=True)
    r = shapefile.Reader(str(base))
    geoms, props = [], []
    q = QUALITY.setdefault("nht2017", Counter())
    for sr in r.iterShapeRecords():
        rec = sr.record
        h = rec["extr_2017"] if rec["extr_2017"] not in (None, 0) else rec["ALT_2013"]
        g = valid(shp_transform(tr.transform, shape(sr.shape.__geo_interface__)), "nht2017")
        if g is None:
            continue
        geoms.append(g)
        if not h or h <= 0:
            # Footprint present, height missing (all of Barrio 20 in the 2020 release). Kept with
            # h = None: drawn flat, used for dasymetric weighting, never given an invented height.
            q["envelopes_without_height"] += 1
            props.append({"h": None, "year": None})
        else:
            q["volumes_with_height"] += 1
            props.append({"h": round(float(h), 1), "year": 2017 if rec["ALT_2017"] else 2013})
    return geoms, props


def process_buildings(skip_tiles: bool, dasy_box) -> tuple[list[dict], list]:
    print("reading NHT 2013/2017 …", flush=True)
    nht_g, nht_p = read_nht()
    print("reading Tejido (1.39 M volumes) …", flush=True)
    tej_g, tej_h, tej_smp = read_tejido()
    # Tejido volumes are replaced only by NHT envelopes that carry a height; inside envelopes with
    # unknown height (e.g. Barrio 20) the Tejido volumes (often newer IVC housing) are kept.
    nht_known = [g for g, p in zip(nht_g, nht_p) if p["h"] is not None]
    nht_tree = STRtree(nht_known)
    cents = [g.centroid for g in tej_g]
    hit = nht_tree.query(cents, predicate="within")
    inside = np.zeros(len(tej_g), bool)
    inside[hit[0]] = True
    QUALITY["tejido"]["dropped_inside_nht_envelopes"] = int(inside.sum())
    print(f"tejido inside NHT envelopes (dropped): {int(inside.sum())}", flush=True)

    # buildings used for dasymetric population weighting (metric CRS), covering every
    # census radio that touches the detail area so radio built-area totals are complete
    dasy = [to_metric(g) for i, g in enumerate(tej_g) if not inside[i] and g.intersects(dasy_box)]
    dasy += [to_metric(g) for g in nht_g if g.intersects(dasy_box)]
    # detail area buildings for the shadow engine (compact)
    detail = []
    dt_tree = DETAIL_BOX
    for i, g in enumerate(tej_g):
        if inside[i] or not g.intersects(dt_tree):
            continue
        detail.append(("tejido", g, float(tej_h[i]), 2021))
    for g, p in zip(nht_g, nht_p):
        if g.intersects(dt_tree):
            detail.append(("nht2017", g, p["h"], p["year"]))
    feats = []
    for src, g, h, year in detail:
        polys = [g] if g.geom_type == "Polygon" else list(getattr(g, "geoms", []))
        for pg in polys:
            if pg.geom_type != "Polygon" or pg.area == 0:
                continue
            feats.append({"type": "Feature", "geometry": geom_json(pg), "properties": {"h": None if h is None else round(h, 1), "src": src, "yr": year}})
    write_geojson(OUT / "pilot" / "buildings.geojson", feats, {"sources": ["tejido", "nht2017"], "height": "metres above ground; physical (photogrammetric), not permitted envelope; null = unknown in source"})
    QUALITY.setdefault("pilot", Counter())["detail_buildings"] = len(feats)
    QUALITY["pilot"]["detail_buildings_height_unknown"] = sum(1 for f in feats if f["properties"]["h"] is None)
    QUALITY["pilot"]["pilot_polygon_envelopes_height_unknown"] = sum(1 for f in feats if f["properties"]["h"] is None and PILOT_POLY.intersects(shape(f["geometry"])))

    if not skip_tiles:
        CACHE.mkdir(parents=True, exist_ok=True)
        nd = CACHE / "buildings.ndjson"
        with nd.open("w", encoding="utf-8") as f:
            for i, g in enumerate(tej_g):
                if inside[i]:
                    continue
                f.write(json.dumps({"type": "Feature", "geometry": geom_json(g), "properties": {"h": round(float(tej_h[i]), 1), "src": "tejido", "yr": 2021}}) + "\n")
            for g, p in zip(nht_g, nht_p):
                props = {"h": p["h"], "src": "nht2017", "yr": p["year"]} if p["h"] is not None else {"h": 0, "src": "nht2017", "h_unknown": 1}
                f.write(json.dumps({"type": "Feature", "geometry": geom_json(g), "properties": props}) + "\n")
        out = OUT / "tiles" / "buildings.pmtiles"
        out.parent.mkdir(parents=True, exist_ok=True)
        cmd = ["tippecanoe", "-o", str(out), "--force", "-l", "buildings", "-Z13", "-z16",
               "--drop-densest-as-needed", "--extend-zooms-if-still-dropping", "--no-tile-size-limit",
               "--read-parallel", "-P", "--quiet", str(nd)]
        print("tiling buildings with tippecanoe …", flush=True)
        subprocess.run(cmd, check=True)
        QUALITY["tejido"]["pmtiles_bytes"] = out.stat().st_size
        subprocess.run([sys.executable, "-I", str(ROOT / "scripts/preprocessing/building_quality.py")], check=True)
    return feats, dasy


# ---------------------------------------------------------------- trees
def crown_radius(dbh_cm: float | None, h: float) -> float:
    """ESTIMATE (see docs/methodology/canopy.md): r = 0.5 + 0.06·DBH(cm), clamped to [0.75, 0.5·H]."""
    base = 0.5 + 0.06 * (dbh_cm or 0)
    return max(0.75, min(base, 0.5 * h))


def process_trees() -> list[dict]:
    out, q = [], QUALITY.setdefault("arbolado_lineal", Counter())
    minx, miny, maxx, maxy = DETAIL.bounds
    with (RAW / "arbolado_lineal" / "arbolado-publico-lineal-2017-2018.csv").open(encoding="utf-8-sig") as f:
        for r in csv.DictReader(f):
            q["rows"] += 1
            try:
                lon, lat = float(r["long"]), float(r["lat"])
            except ValueError:
                q["invalid_coordinates"] += 1
                continue
            if not (minx <= lon <= maxx and miny <= lat <= maxy):
                continue
            q["in_detail_area"] += 1
            try:
                h = float(r["altura_arbol"])
            except ValueError:
                h = 0
            if h <= 1:
                q["detail_missing_height_excluded"] += 1
                continue
            dbh = float(r["diametro_altura_pecho"]) if r["diametro_altura_pecho"] not in ("", None) else None
            cr = crown_radius(dbh, h)
            out.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [r6(lon), r6(lat)]},
                        "properties": {"sp": r["nombre_cientifico"], "h": h, "dbh": dbh, "cr": round(cr, 2), "cr_est": True,
                                       "hc": round(max(h - cr, 0.6 * h), 2)}})
    write_geojson(OUT / "pilot" / "trees.geojson", out, {"source": "arbolado_lineal", "crown": "estimated from DBH — see methodology"})
    return out


# ---------------------------------------------------------------- pedestrian network
WALKABLE = {"footway", "path", "pedestrian", "steps", "living_street", "residential", "service", "unclassified",
            "tertiary", "tertiary_link", "secondary", "secondary_link", "primary", "primary_link", "track", "corridor", "cycleway"}


def process_network() -> dict:
    d = json.loads((RAW / "osm_pilot" / "osm_highways_pilot.json").read_text())
    q = QUALITY.setdefault("osm_pilot", Counter())
    node_idx: dict[int, int] = {}
    nodes: list[list[float]] = []
    edges: list[list] = []
    types: list[str] = sorted(WALKABLE)
    crossings = [[r6(e["lon"]), r6(e["lat"])] for e in d["elements"] if e["type"] == "node"]

    def nid(osm_id: int, lon: float, lat: float) -> int:
        if osm_id not in node_idx:
            node_idx[osm_id] = len(nodes)
            nodes.append([r6(lon), r6(lat)])
        return node_idx[osm_id]

    for w in d["elements"]:
        if w["type"] != "way":
            continue
        t = w.get("tags", {})
        hw = t.get("highway")
        if hw not in WALKABLE:
            q["non_walkable_ways_excluded"] += 1
            continue
        if t.get("foot") == "no" or t.get("access") in ("private", "no") and t.get("foot") not in ("yes", "designated"):
            q["access_restricted_excluded"] += 1
            continue
        geom = w.get("geometry") or []
        ids = w.get("nodes") or []
        if len(geom) != len(ids):
            q["geometry_mismatch"] += 1
            continue
        q["walkable_ways"] += 1
        flags = 0
        if t.get("wheelchair") == "yes":
            flags |= 1
        if t.get("wheelchair") == "no" or hw == "steps":
            flags |= 2
        if t.get("covered") == "yes" or t.get("tunnel"):
            flags |= 4
        for (a, ga), (b, gb) in zip(zip(ids, geom), zip(ids[1:], geom[1:])):
            ia, ib = nid(a, ga["lon"], ga["lat"]), nid(b, gb["lon"], gb["lat"])
            if ia == ib:
                continue
            length = GEOD.inv(ga["lon"], ga["lat"], gb["lon"], gb["lat"])[2]
            edges.append([ia, ib, round(length, 2), types.index(hw), flags])
    # connected components; keep all, but mark the largest
    parent = list(range(len(nodes)))

    def find(x: int) -> int:
        while parent[x] != x:
            parent[x] = parent[parent[x]]
            x = parent[x]
        return x
    for a, b, *_ in edges:
        ra, rb = find(a), find(b)
        if ra != rb:
            parent[ra] = rb
    comp = Counter(find(i) for i in range(len(nodes)))
    main = comp.most_common(1)[0][0] if comp else None
    comp_of = [find(i) for i in range(len(nodes))]
    q["nodes"] = len(nodes)
    q["edges"] = len(edges)
    q["components"] = len(comp)
    q["main_component_share"] = round(comp[main] / max(1, len(nodes)), 4) if main is not None else 0
    net = {"nodes": nodes, "edges": edges, "types": types, "main": [1 if c == main else 0 for c in comp_of],
           "crossings": crossings, "osm_timestamp": d.get("osm3s", {}).get("timestamp_osm_base"),
           "flags": {"1": "wheelchair=yes (mapped)", "2": "wheelchair=no or steps", "4": "covered/tunnel"},
           "note": "All edges are mapped OSM ways (verified=mapped). No connections were invented."}
    (OUT / "pilot").mkdir(parents=True, exist_ok=True)
    (OUT / "pilot" / "network.json").write_text(json.dumps(net, separators=(",", ":")), encoding="utf-8")
    return net


# ---------------------------------------------------------------- population cells (dasymetric, modelled)
def process_population(census: list[dict], buildings_tree_src: tuple[list, list]) -> list:
    """25 m cells. Radio population is distributed by building footprint area (dasymetric);
    radios without any mapped building fall back to areal weighting. MODELLED estimate."""
    cell = CFG["cell_size_m"]
    box_m = to_metric(DETAIL_BOX)
    minx, miny, maxx, maxy = box_m.bounds
    radios = [f for f in census if f["_g"].intersects(DETAIL_BOX)]
    radios_m = [to_metric(f["_g"]) for f in radios]
    b_geoms_m = buildings_tree_src[0]
    btree = STRtree(b_geoms_m)
    built_in_radio = []
    for rg in radios_m:
        idx = btree.query(rg, predicate="intersects")
        built_in_radio.append(sum(b_geoms_m[i].intersection(rg).area for i in idx))
    rtree = STRtree(radios_m)
    cells = []
    nx, ny = int((maxx - minx) // cell), int((maxy - miny) // cell)
    inv = Transformer.from_crs(9498, 4326, always_xy=True)
    for ix in range(nx):
        for iy in range(ny):
            c = box(minx + ix * cell, miny + iy * cell, minx + (ix + 1) * cell, miny + (iy + 1) * cell)
            pop = 0.0
            nbi_w = 0.0
            rid = None
            for ri in rtree.query(c, predicate="intersects"):
                rp = radios[ri]["properties"]
                if not rp["pop_2010"]:
                    continue
                inter = c.intersection(radios_m[ri])
                if inter.is_empty:
                    continue
                if built_in_radio[ri] > 0:
                    bidx = btree.query(inter, predicate="intersects")
                    share = sum(b_geoms_m[i].intersection(inter).area for i in bidx) / built_in_radio[ri]
                else:
                    share = inter.area / radios_m[ri].area
                p = rp["pop_2010"] * share
                pop += p
                nbi_w += p * (rp["nbi_share"] or 0)
                rid = rp["radio_id"]
            if pop < 0.05:
                continue
            lon, lat = inv.transform(minx + (ix + 0.5) * cell, miny + (iy + 0.5) * cell)
            cells.append([r6(lon), r6(lat), round(pop, 2), round(nbi_w / pop, 3) if pop else 0, rid])
    QUALITY.setdefault("pilot", Counter())["population_cells"] = len(cells)
    QUALITY["pilot"]["population_in_cells"] = round(sum(c[2] for c in cells))
    (OUT / "pilot" / "population_cells.json").write_text(json.dumps({
        "cell_m": cell, "fields": ["lon", "lat", "pop_2010_modelled", "nbi_household_share", "radio_id"],
        "method": "Dasymetric: Census 2010 radio population allocated by building footprint area (tejido + NHT); areal weighting when a radio has no mapped buildings. Modelled estimate, not a count.",
        "cells": cells}, separators=(",", ":")), encoding="utf-8")
    return cells


# ---------------------------------------------------------------- partner candidates
PARTNER_TYPES = {
    "supermarket": ["free drinking water", "temporary cooled indoor access", "educational materials", "sponsorship"],
    "convenience": ["free drinking water", "educational materials"],
    "pharmacy": ["free drinking water", "educational materials", "heat-health information"],
    "chemist": ["educational materials"],
    "hardware": ["affordable cooling equipment", "discounted shade/cooling materials"],
    "doityourself": ["affordable cooling equipment", "discounted shade/cooling materials"],
    "mall": ["temporary cooled indoor access", "free drinking water", "sponsorship"],
    "department_store": ["temporary cooled indoor access", "sponsorship"],
    "variety_store": ["educational materials"],
    "fuel": ["free drinking water", "toilets (to confirm)"],
    "marketplace": ["educational materials", "free drinking water"],
}


def process_partners() -> list[dict]:
    d = json.loads((RAW / "osm_pilot" / "osm_pois_pilot.json").read_text())
    feats = []
    ps, pw, pn, pe = CFG["partner_bbox"]
    for e in d["elements"]:
        t = e.get("tags", {})
        cat = t.get("shop") or t.get("amenity")
        if cat not in PARTNER_TYPES:
            continue
        lat, lon = (e.get("lat"), e.get("lon")) if e["type"] == "node" else (e.get("center", {}).get("lat"), e.get("center", {}).get("lon"))
        if lat is None:
            continue
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [r6(lon), r6(lat)]}, "properties": {
            "pid": f"osm/{e['type']}/{e['id']}", "name": t.get("name") or f"({cat}, unnamed)", "chain": t.get("brand") or t.get("operator"),
            "category": cat, "opening_hours": t.get("opening_hours"), "opening_hours_status": "as mapped in OSM, unverified" if t.get("opening_hours") else "unknown",
            "wheelchair": t.get("wheelchair") or "unknown", "partnership_types": PARTNER_TYPES[cat], "source": "OpenStreetMap (ODbL)",
            "verification": "unverified — participation, air conditioning and public access unknown", "outreach_status": "not_contacted"}})
    osm_pharm = [(f["geometry"]["coordinates"], f["properties"]["name"].lower()) for f in feats if f["properties"]["category"] == "pharmacy"]
    dup = 0
    for f in load_geojson(RAW / "farmacias" / "farmacias.geojson"):
        g = shape(f["geometry"])
        if not (pw <= g.x <= pe and ps <= g.y <= pn):
            continue
        name = (f["properties"].get("objeto") or "Farmacia").strip()
        # dedupe only when an OSM pharmacy with a similar name is within 30 m
        if any(GEOD.inv(g.x, g.y, c[0], c[1])[2] < 30 and (name.lower()[:8] in n or n[:8] in name.lower()) for c, n in osm_pharm):
            dup += 1
            continue
        addr = " ".join(str(x) for x in (f["properties"].get("calle_nomb"), f["properties"].get("altura")) if x)
        feats.append({"type": "Feature", "geometry": {"type": "Point", "coordinates": [r6(g.x), r6(g.y)]}, "properties": {
            "pid": f"gcba-farmacias/{r6(g.x)},{r6(g.y)}", "name": name, "chain": None, "category": "pharmacy", "address": addr,
            "opening_hours": None, "opening_hours_status": "unknown", "wheelchair": "unknown", "partnership_types": PARTNER_TYPES["pharmacy"],
            "source": "BA Data — Farmacias (CC-BY-2.5-AR)", "verification": "unverified — participation, air conditioning and public access unknown",
            "outreach_status": "not_contacted"}})
    q = QUALITY.setdefault("partners", Counter())
    q["candidates"] = len(feats)
    q["pharmacy_duplicates_merged"] = dup
    write_geojson(OUT / "pilot" / "partners.geojson", feats, {"warning": "Candidates only. Never display as cooling or hydration resources unless participation is verified."})
    # hydration points mapped in OSM (verified=mapped only)
    water = [{"type": "Feature", "geometry": {"type": "Point", "coordinates": [r6(e.get("lon") or e["center"]["lon"]), r6(e.get("lat") or e["center"]["lat"])]},
              "properties": {"name": e.get("tags", {}).get("name") or "drinking_water (OSM)", "source": "OpenStreetMap (ODbL)", "verification": "mapped in OSM, not field-verified"}}
             for e in d["elements"] if e.get("tags", {}).get("amenity") == "drinking_water"]
    write_geojson(OUT / "pilot" / "osm_drinking_water.geojson", water)
    return feats


# ---------------------------------------------------------------- pilot meta + catalogue
def write_pilot_meta() -> None:
    meta = {
        "id": CFG["id"], "label": CFG["label"], "polygon": geom_json(PILOT_POLY), "detail_area": geom_json(DETAIL.simplify(0.00002)),
        "detail_bbox": [r6(x) for x in DETAIL.bounds], "analysis_bbox": [W, S, E, N], "area_m2": round(area_m2(PILOT_POLY)),
        "center": [r6(PILOT_POLY.centroid.x), r6(PILOT_POLY.centroid.y)], "shadow_cell_m": CFG["shadow_cell_m"], "cell_size_m": CFG["cell_size_m"],
        "manzanas": [geom_json(shape(f["geometry"])) for f in load_geojson(RAW / "barrios_populares_manzanas" / "barrios_populares_manzanas.geojson") if f["properties"].get("barrio") == CFG["barrio_popular"]],
    }
    (OUT / "pilot" / "pilot.json").write_text(json.dumps(meta, ensure_ascii=False, separators=(",", ":")), encoding="utf-8")


def process_climate() -> None:
    rows = list(csv.DictReader((RAW / "temp_historica" / "historico_temperaturas.csv").open(encoding="utf-8-sig")))
    (OUT / "city" / "temperature_monthly.json").write_text(json.dumps({"source": "temp_historica", "station": "city series (IDECBA)", "rows": rows}), encoding="utf-8")


def write_catalogue() -> None:
    reg = json.loads((MAN / "registry.json").read_text(encoding="utf-8"))
    man = json.loads((MAN / "manifest.json").read_text(encoding="utf-8")) if (MAN / "manifest.json").exists() else {"files": {}, "discovery": {}}
    cat = {"generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"), "datasets": []}
    for d in reg["datasets"]:
        f = man["files"].get(d["id"], {})
        cat["datasets"].append({**d, "download": {k: f.get(k) for k in ("bytes", "sha256", "server_last_modified", "downloaded", "status")} if f else None,
                                "quality": dict(QUALITY.get(d["id"], {}))})
    cat["pilot_quality"] = dict(QUALITY.get("pilot", {}))
    cat["partners_quality"] = dict(QUALITY.get("partners", {}))
    (OUT / "catalogue.json").write_text(json.dumps(cat, ensure_ascii=False, indent=1), encoding="utf-8")
    lines = ["# Data quality report", "", f"Generated {cat['generated']} by scripts/preprocessing/process.py.", ""]
    for k, v in QUALITY.items():
        lines.append(f"## {k}")
        lines += [f"- {kk}: {vv}" for kk, vv in v.items()] or ["- (no metrics)"]
        lines.append("")
    (MAN / "quality_report.md").write_text("\n".join(lines), encoding="utf-8")


def main() -> int:
    skip_tiles = "--skip-tiles" in sys.argv
    OUT.mkdir(parents=True, exist_ok=True)
    print("refuges …", flush=True); process_refuges()
    print("city polygons …", flush=True); process_city_polygons()
    print("census …", flush=True); census = process_census()
    print("institutions …", flush=True)
    inst = process_institutions()
    write_geojson(OUT / "city" / "institutions.geojson", [f for f in inst if f["properties"]["category"] != "transit_bus"])
    write_geojson(OUT / "pilot" / "bus_stops.geojson", [f for f in inst if f["properties"]["category"] == "transit_bus"])
    dasy_box = box(*unary_union([f["_g"] for f in census if f["_g"].intersects(DETAIL_BOX)]).bounds)
    print("buildings …", flush=True); bfeats, dasy = process_buildings(skip_tiles, dasy_box)
    print("trees …", flush=True); process_trees()
    print("network …", flush=True); process_network()
    print("partners …", flush=True); process_partners()
    print("population cells …", flush=True)
    process_population(census, (dasy, None))
    write_pilot_meta(); process_climate(); write_catalogue()
    print("done", flush=True)
    return 0


if __name__ == "__main__":
    sys.exit(main())
