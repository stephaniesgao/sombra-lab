"""Estimate heights for NHT envelopes that have none, from Google Open Buildings 2.5D Temporal.

Usage: .venv/bin/python -I scripts/ingestion/open_buildings.py [--force]

Source: Google Open Buildings 2.5D Temporal, epoch 2023-06-30 (CC-BY-4.0).
Cloud-optimised GeoTIFFs in EPSG:32721, 0.5 m pixels (≈4 m effective resolution), bands
building_fractional_count, building_height, building_presence. Only small windows around
barrios populares are read over HTTP (no full-tile download).

Method (per NHT envelope whose height is 0/missing in the NHT release):
  h_est = median(building_height) over pixels inside the envelope with building_presence > 0.5,
  only if at least MIN_PX such pixels exist. Otherwise the envelope stays unknown.
Output: data/raw/open_buildings/nht_height_estimates.json keyed by NHT record index.

These are MODEL ESTIMATES (reported MAE ≈ 1.5 m, validated outside Latin America only).
Downstream they are stored as h_est with source "open_buildings_2023", never as surveyed h.
"""
from __future__ import annotations

import json
import sys
import urllib.request
from collections import defaultdict
from pathlib import Path

import numpy as np
import rasterio
import shapefile
from pyproj import CRS, Transformer
from rasterio.features import geometry_mask
from rasterio.windows import from_bounds
from shapely.geometry import box, shape
from shapely.ops import transform as shp_transform, unary_union

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw"
OUT = RAW / "open_buildings"
BASE = "https://storage.googleapis.com/open-buildings-temporal-data/v1"
MANIFESTS = ["93", "95", "bd", "bf"]
PRESENCE = 0.5
MIN_PX = 20  # 5 m² at 0.5 m pixels
UA = {"User-Agent": "sombra-lab-ingest/0.1"}


def manifests() -> list[dict]:
    OUT.mkdir(parents=True, exist_ok=True)
    tiles = []
    for tok in MANIFESTS:
        dest = OUT / f"manifest_{tok}.json"
        if not dest.exists():
            url = f"{BASE}/manifests/{tok}_EPSG_32721_2023_06_30.json"
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=120) as r:
                dest.write_bytes(r.read())
        m = json.loads(dest.read_text())
        prefix = m["uriPrefix"].replace("gs://", "https://storage.googleapis.com/")
        for ts in m["tilesets"]:
            for s in ts["sources"]:
                a, d = s["affineTransform"], s["dimensions"]
                x0, y1 = a["translateX"], a["translateY"]
                tiles.append({"url": prefix + s["uris"][0], "bounds": (x0, y1 - d["height"] * 0.5, x0 + d["width"] * 0.5, y1)})
    return tiles


def unknown_envelopes() -> dict[int, object]:
    base = next((RAW / "nht2017" / "unzipped").rglob("NHT_2017.shp"))
    crs = CRS.from_wkt(base.with_suffix(".prj").read_text(encoding="latin-1"))
    tr = Transformer.from_crs(crs, 32721, always_xy=True)
    out = {}
    for i, sr in enumerate(shapefile.Reader(str(base)).iterShapeRecords()):
        rec = sr.record
        h = rec["extr_2017"] if rec["extr_2017"] not in (None, 0) else rec["ALT_2013"]
        if h and h > 0:
            continue
        g = shp_transform(tr.transform, shape(sr.shape.__geo_interface__)).buffer(0)
        if not g.is_empty:
            out[i] = g
    return out


def main() -> int:
    dest = OUT / "nht_height_estimates.json"
    if dest.exists() and "--force" not in sys.argv:
        print("cached:", dest.relative_to(ROOT))
        return 0
    tiles = manifests()
    env = unknown_envelopes()
    print(f"NHT envelopes without height: {len(env)}", flush=True)
    # cluster envelopes: union buffered by 50 m → connected groups (≈ one per barrio popular)
    groups = list(getattr(unary_union([g.buffer(50) for g in env.values()]), "geoms", []))
    if not groups:
        groups = [unary_union([g.buffer(50) for g in env.values()])]
    members = defaultdict(list)
    for i, g in env.items():
        c = g.representative_point()
        for k, gr in enumerate(groups):
            if gr.contains(c):
                members[k].append(i)
                break
    est: dict[str, dict] = {}
    for k, ids in members.items():
        gb = box(*unary_union([env[i] for i in ids]).bounds).buffer(5)
        hits = [t for t in tiles if box(*t["bounds"]).intersects(gb)]
        # read each intersecting tile's window; pixels are assembled per envelope
        hs: dict[int, list] = defaultdict(list)
        for t in hits:
            url = "/vsicurl/" + t["url"]
            with rasterio.Env(GDAL_DISABLE_READDIR_ON_OPEN="EMPTY_DIR", CPL_VSIL_CURL_ALLOWED_EXTENSIONS=".tif"):
                with rasterio.open(url) as ds:
                    tb = box(*ds.bounds).intersection(gb)
                    if tb.is_empty:
                        continue
                    win = from_bounds(*tb.bounds, transform=ds.transform).round_offsets().round_lengths()
                    if win.width <= 0 or win.height <= 0:
                        continue
                    height = ds.read(2, window=win)
                    pres = ds.read(3, window=win)
                    wt = ds.window_transform(win)
            for i in ids:
                g = env[i].intersection(tb)
                if g.is_empty:
                    continue
                m = ~geometry_mask([g], out_shape=height.shape, transform=wt, all_touched=False)
                sel = m & (pres > PRESENCE) & np.isfinite(height)
                hs[i].append(height[sel])
        for i in ids:
            vals = np.concatenate(hs[i]) if hs[i] else np.array([])
            n_in = int(env[i].area / 0.25)
            if len(vals) >= MIN_PX:
                est[str(i)] = {"h_est": round(float(np.median(vals)), 1), "px": int(len(vals)),
                               "presence_share": round(len(vals) / max(n_in, 1), 2)}
        print(f"group {k + 1}/{len(members)}: {len(ids)} envelopes, tiles {len(hits)}, estimated so far {len(est)}", flush=True)
    dest.write_text(json.dumps({"source": "Google Open Buildings 2.5D Temporal, 2023-06-30, CC-BY-4.0",
                                "method": f"median building_height where building_presence > {PRESENCE}, min {MIN_PX} px",
                                "kind": "modelled estimate (satellite)", "unknown_envelopes": len(env),
                                "estimates": est}, indent=0), encoding="utf-8")
    print(f"estimated {len(est)} of {len(env)} → {dest.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
