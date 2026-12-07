"""Fetch OpenStreetMap data via Overpass (ODbL, © OSM contributors).

Usage:
  .venv/bin/python -I scripts/ingestion/osm_overpass.py [--force]          # pilot bbox (config/pilot.json)
  .venv/bin/python -I scripts/ingestion/osm_overpass.py --city [--force]   # whole city, in 4×4 tiles

Respects public Overpass etiquette: sequential requests, exponential backoff and
fallback between public instances. Results are cached in data/raw/osm_pilot/ or
data/raw/osm_city/ and not refetched unless --force.
"""
from __future__ import annotations

import json
import sys
import time
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
ENDPOINTS = [
    "https://overpass-api.de/api/interpreter",
    "https://maps.mail.ru/osm/tools/overpass/api/interpreter",
    "https://overpass.kumi.systems/api/interpreter",
    "https://overpass.private.coffee/api/interpreter",
]
UA = {"User-Agent": "sombra-lab-research/0.1"}
# City bbox (S, W, N, E) with a small margin around the CABA boundary
CITY_BBOX = [-34.709, -58.535, -34.523, -58.330]
POI_FILTER = (
    'nwr["shop"~"supermarket|convenience|chemist|hardware|doityourself|mall|department_store|variety_store"]{b};'
    'nwr["amenity"~"pharmacy|drinking_water|community_centre|social_facility|library|marketplace|fuel|shelter|bench"]{b};'
)


def highways(b: str) -> str:
    return f'[out:json][timeout:300];(way["highway"]{b};node["highway"="crossing"]{b};);out body geom;'


def pois(b: str) -> str:
    return '[out:json][timeout:300];(' + POI_FILTER.replace("{b}", b) + ');out center tags;'


def fetch(q: str) -> dict:
    delay = 5
    for ep in ENDPOINTS:
        for _ in range(2):
            try:
                data = urllib.parse.urlencode({"data": q}).encode()
                with urllib.request.urlopen(urllib.request.Request(ep, data=data, headers=UA), timeout=300) as r:
                    body = r.read()
                if body[:1] == b"{":
                    out = json.loads(body)
                    if out.get("remark") and "runtime error" in out["remark"]:
                        raise RuntimeError(out["remark"])
                    out["_endpoint"] = ep
                    return out
                print(f"{ep}: non-JSON response: {body[:200]!r}", file=sys.stderr)
            except Exception as e:  # noqa: BLE001
                print(f"{ep}: {e}", file=sys.stderr)
            time.sleep(delay)
            delay *= 2
    raise RuntimeError("all Overpass endpoints failed")


def run(jobs: dict[str, str], out: Path, force: bool) -> None:
    out.mkdir(parents=True, exist_ok=True)
    for name, q in jobs.items():
        dest = out / name
        if dest.exists() and not force:
            print(f"{name}: cached")
            continue
        dest.write_text(json.dumps(fetch(q)), encoding="utf-8")
        print(f"{name}: downloaded", flush=True)
        time.sleep(3)


def main() -> int:
    force = "--force" in sys.argv
    if "--city" in sys.argv:
        s, w, n, e = CITY_BBOX
        jobs = {}
        k = 4
        for i in range(k):
            for j in range(k):
                ts, tn = s + (n - s) * i / k, s + (n - s) * (i + 1) / k
                tw, te = w + (e - w) * j / k, w + (e - w) * (j + 1) / k
                jobs[f"highways_{i}{j}.json"] = highways(f"({ts:.5f},{tw:.5f},{tn:.5f},{te:.5f})")
        jobs["pois_city.json"] = pois(f"({s},{w},{n},{e})")
        run(jobs, ROOT / "data" / "raw" / "osm_city", force)
        return 0
    cfg = json.loads((ROOT / "config" / "pilot.json").read_text())
    s, w, n, e = cfg["analysis_bbox"]
    ps, pw, pn, pe = cfg["partner_bbox"]
    run({"osm_highways_pilot.json": highways(f"({s},{w},{n},{e})"),
         "osm_pois_pilot.json": pois(f"({ps},{pw},{pn},{pe})")}, ROOT / "data" / "raw" / "osm_pilot", force)
    return 0


if __name__ == "__main__":
    sys.exit(main())
