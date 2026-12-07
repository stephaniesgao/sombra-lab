"""OPTIONAL: Landsat C2 L2 land SURFACE temperature (and Sentinel-2 NDVI) for the pilot bbox.

Not run in the default build: it needs rasterio (GDAL), which is a heavy install.

  .venv/bin/pip install rasterio
  .venv/bin/python -I scripts/ingestion/landsat_lst.py --start 2026-01-01 --end 2026-02-28 --max-cloud 30

What it does
1. STAC search on Microsoft Planetary Computer (anonymous; short-lived SAS token fetched per run,
   never stored) for collection landsat-c2-l2 intersecting config/pilot.json analysis_bbox.
2. For each scene: reads lwir11 (ST_B10) and qa_pixel windowed to the bbox, masks fill/cloud/
   cloud-shadow/dilated-cloud bits, converts DN → Kelvin (×0.00341802 + 149.0) → °C.
3. Writes data/processed/remote_sensing/lst_<scene>.tif (EPSG:32721) and a JSON summary with
   scene id, acquisition time (UTC and local), cloud share inside the bbox, and min/median/max.

What it must NEVER be used for
- LST is the radiative temperature of surfaces (roofs, asphalt) at ~10:30 local overpass time.
  It is not air temperature, not what a pedestrian feels, and its thermal band is 100 m native.
  The app labels it 'Remote-sensed: land surface temperature' and never as a heat map of air.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import urllib.parse
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
OUT = ROOT / "data" / "processed" / "remote_sensing"
STAC = "https://planetarycomputer.microsoft.com/api/stac/v1/search"
TOKEN = "https://planetarycomputer.microsoft.com/api/sas/v1/token/{collection}"
UA = {"User-Agent": "sombra-lab-ingest/0.1 (research; low rate)", "Content-Type": "application/json"}
SCALE, OFFSET = 0.00341802, 149.0
QA_BAD = (1 << 0) | (1 << 1) | (1 << 3) | (1 << 4)  # fill, dilated cloud, cloud, cloud shadow


def _json(url: str, body: dict | None = None) -> dict:
    req = urllib.request.Request(url, data=json.dumps(body).encode() if body else None, headers=UA)
    with urllib.request.urlopen(req, timeout=60) as r:
        return json.load(r)


def search(bbox_wsen: list[float], start: str, end: str, max_cloud: float) -> list[dict]:
    res = _json(STAC, {
        "collections": ["landsat-c2-l2"], "bbox": bbox_wsen, "datetime": f"{start}/{end}",
        "query": {"eo:cloud_cover": {"lt": max_cloud}, "platform": {"in": ["landsat-8", "landsat-9"]}},
        "limit": 50,
    })
    return res.get("features", [])


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--start", required=True)
    ap.add_argument("--end", required=True)
    ap.add_argument("--max-cloud", type=float, default=30)  # scene-level; pixels are QA-masked
    ap.add_argument("--search-only", action="store_true", help="list scenes without rasterio")
    a = ap.parse_args(argv)
    cfg = json.loads((ROOT / "config" / "pilot.json").read_text())
    s, w, n, e = cfg["analysis_bbox"]
    scenes = search([w, s, e, n], a.start, a.end, a.max_cloud)
    print(f"{len(scenes)} scenes")
    for f in scenes:
        print(" ", f["id"], f["properties"]["datetime"], f"cloud {f['properties'].get('eo:cloud_cover')}%")
    if a.search_only or not scenes:
        return 0
    try:
        import numpy as np
        import rasterio
        from rasterio.warp import transform_bounds
        from rasterio.windows import from_bounds
    except ImportError:
        print("rasterio not installed: run with --search-only, or `pip install rasterio`.", file=sys.stderr)
        return 2
    token = _json(TOKEN.format(collection="landsat-c2-l2"))["token"]
    OUT.mkdir(parents=True, exist_ok=True)
    summary = []
    for f in scenes:
        href = lambda k: f"{f['assets'][k]['href']}?{token}"  # noqa: E731
        with rasterio.open(href("lwir11")) as st, rasterio.open(href("qa_pixel")) as qa:
            b = transform_bounds("EPSG:4326", st.crs, w, s, e, n)
            win = from_bounds(*b, transform=st.transform)
            dn = st.read(1, window=win).astype("float32")
            q = qa.read(1, window=win)
            bad = ((q & QA_BAD) != 0) | (dn == 0)
            c = dn * SCALE + OFFSET - 273.15
            c[bad] = np.nan
            prof = st.profile | {"dtype": "float32", "nodata": np.nan, "width": dn.shape[1], "height": dn.shape[0],
                                 "transform": st.window_transform(win), "driver": "GTiff", "compress": "deflate"}
            path = OUT / f"lst_{f['id']}.tif"
            with rasterio.open(path, "w", **prof) as dst:
                dst.write(c, 1)
            valid = c[~np.isnan(c)]
            when = dt.datetime.fromisoformat(f["properties"]["datetime"].replace("Z", "+00:00"))
            summary.append({
                "scene": f["id"], "acquired_utc": when.isoformat(),
                "acquired_local": when.astimezone(dt.timezone(dt.timedelta(hours=-3))).isoformat(),
                "masked_share": float(np.isnan(c).mean()), "file": path.name,
                "lst_c_min": float(valid.min()) if valid.size else None,
                "lst_c_median": float(np.median(valid)) if valid.size else None,
                "lst_c_max": float(valid.max()) if valid.size else None,
                "kind": "remote_sensing: LAND SURFACE temperature, not air temperature",
            })
    (OUT / "lst_summary.json").write_text(json.dumps(summary, indent=1))
    print(f"wrote {len(summary)} rasters → {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
