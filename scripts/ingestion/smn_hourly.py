"""Fetch SMN hourly observations (datohorario) for Buenos Aires stations.

Usage:
  .venv/bin/python -I scripts/ingestion/smn_hourly.py 2026-12-01 2026-12-05
  .venv/bin/python -I scripts/ingestion/smn_hourly.py --days 7        # last 7 days

Output
- Raw daily files are cached untouched in data/raw/smn_hourly/datohorarioYYYYMMDD.txt
  (only downloaded once per date).
- data/processed/climate/smn_hourly_caba.json: hourly rows for the two CABA stations.

Honesty notes
- These are point observations at two stations (Observatorio Central, Villa Ortúzar;
  Aeroparque, on the river). They do NOT describe street-level or intra-urban variation and
  must never be shown as a temperature surface.
- SMN publishes the open-data file only for a rolling window; older dates may 404. Missing
  dates are reported, not filled.
"""
from __future__ import annotations

import argparse
import datetime as dt
import json
import sys
import time
import urllib.error
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
RAW = ROOT / "data" / "raw" / "smn_hourly"
OUT = ROOT / "data" / "processed" / "climate" / "smn_hourly_caba.json"
URL = "https://ssl.smn.gob.ar/dpd/descarga_opendata.php?file=observaciones/datohorario{d}.txt"
UA = {"User-Agent": "sombra-lab-ingest/0.1 (research; low rate)"}
STATIONS = ("BUENOS AIRES OBSERVATORIO", "AEROPARQUE AERO")


def fetch(day: dt.date) -> Path | None:
    RAW.mkdir(parents=True, exist_ok=True)
    p = RAW / f"datohorario{day:%Y%m%d}.txt"
    if p.exists() and p.stat().st_size > 1000:
        return p
    req = urllib.request.Request(URL.format(d=f"{day:%Y%m%d}"), headers=UA)
    try:
        with urllib.request.urlopen(req, timeout=60) as r:
            data = r.read()
    except urllib.error.URLError as e:
        print(f"  {day}: unavailable ({e})", file=sys.stderr)
        return None
    if len(data) < 1000:  # SMN returns a short body for dates outside the window
        print(f"  {day}: not published", file=sys.stderr)
        return None
    p.write_bytes(data)
    time.sleep(1.0)
    return p


def _num(s: str) -> float | None:
    s = s.strip()
    try:
        return float(s)
    except ValueError:
        return None


def parse(text: str) -> list[dict]:
    """Parse the fixed-width file. Columns are whitespace-separated up to NOMBRE (which has spaces)."""
    rows = []
    for line in text.splitlines():
        parts = line.split()
        if len(parts) < 8 or not parts[0].isdigit() or len(parts[0]) != 8:
            continue  # header / separator lines
        fecha, hora = parts[0], parts[1]
        name = " ".join(parts[7:]).strip()
        if name not in STATIONS:
            continue
        rows.append({
            "station": name,
            "date": f"{fecha[4:8]}-{fecha[2:4]}-{fecha[0:2]}",  # FECHA is DDMMYYYY
            "hour_local": int(hora),
            "temp_c": _num(parts[2]),
            "rh_pct": _num(parts[3]),
            "pressure_hpa": _num(parts[4]),
            "wind_dir_deg": _num(parts[5]),
            "wind_kmh": _num(parts[6]),
        })
    return rows


def main(argv: list[str] | None = None) -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("start", nargs="?")
    ap.add_argument("end", nargs="?")
    ap.add_argument("--days", type=int, default=0)
    a = ap.parse_args(argv)
    today = dt.date.today()
    if a.days:
        days = [today - dt.timedelta(days=k) for k in range(a.days, 0, -1)]
    else:
        s = dt.date.fromisoformat(a.start or (today - dt.timedelta(days=1)).isoformat())
        e = dt.date.fromisoformat(a.end or s.isoformat())
        days = [s + dt.timedelta(days=k) for k in range((e - s).days + 1)]
    rows, missing = [], []
    for d in days:
        p = fetch(d)
        if p is None:
            missing.append(d.isoformat())
            continue
        rows += parse(p.read_text(encoding="latin-1"))
    OUT.parent.mkdir(parents=True, exist_ok=True)
    OUT.write_text(json.dumps({
        "source": "Servicio Meteorológico Nacional, datohorario open data",
        "stations": list(STATIONS),
        "kind": "observed (point stations — not a surface)",
        "requested": [d.isoformat() for d in days],
        "missing_dates": missing,
        "generated": dt.datetime.now(dt.timezone.utc).isoformat(timespec="seconds"),
        "rows": rows,
    }, ensure_ascii=False, indent=0))
    print(f"{len(rows)} rows, {len(missing)} missing dates → {OUT.relative_to(ROOT)}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
