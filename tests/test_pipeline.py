"""Pipeline tests (standard library unittest; no extra dependency).

  .venv/bin/python -I -m unittest discover -s tests -v

Tests that need raw downloads are skipped when data/raw is absent (run ingest.py first).
"""
from __future__ import annotations

import importlib.util
import json
import sys
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
RAW = ROOT / "data" / "raw"
HAVE_RAW = (RAW / "barrios_populares").exists() and (RAW / "nht2017").exists()


def _load(name: str, rel: str):
    spec = importlib.util.spec_from_file_location(name, ROOT / rel)
    mod = importlib.util.module_from_spec(spec)
    sys.modules[name] = mod
    spec.loader.exec_module(mod)
    return mod


smn = _load("smn_hourly", "scripts/ingestion/smn_hourly.py")
proc = _load("process", "scripts/preprocessing/process.py") if HAVE_RAW else None


class TestSMN(unittest.TestCase):
    SAMPLE = (
        "FECHA     HORA  TEMP   HUM   PNM    DD    FF     NOMBRE\n"
        "         [HOA]  [C]   [%]  [hPa]  [gr] [km/hr]\n"
        "04122026    15  31.2   38  1009.1  360   19     BUENOS AIRES OBSERVATORIO\n"
        "04122026    15  30.0   45  1009.0   20   22     AEROPARQUE AERO\n"
        "04122026    15  28.0   45  1009.0   20   22     LA PLATA AERO\n"
    )

    def test_parse_filters_to_caba_and_reorders_date(self):
        rows = smn.parse(self.SAMPLE)
        self.assertEqual([r["station"] for r in rows], ["BUENOS AIRES OBSERVATORIO", "AEROPARQUE AERO"])
        self.assertEqual(rows[0]["date"], "2026-12-04")
        self.assertEqual(rows[0]["hour_local"], 15)
        self.assertAlmostEqual(rows[0]["temp_c"], 31.2)

    def test_missing_value_stays_none(self):
        rows = smn.parse("04122026    15  31.2   ---  1009.1  360   19     AEROPARQUE AERO\n")
        self.assertIsNone(rows[0]["rh_pct"])


@unittest.skipUnless(HAVE_RAW, "raw data not downloaded")
class TestHours(unittest.TestCase):
    def test_not_stated(self):
        self.assertEqual(proc.parse_hours("Not stated")["status"], "not_stated")

    def test_weekday_range_with_en_dash(self):
        r = proc.parse_hours("Lunes a viernes 9 – 17 hs")
        self.assertEqual(r["status"], "parsed")
        self.assertEqual(r["rules"], [{"days": [0, 1, 2, 3, 4], "open": "09:00", "close": "17:00"}])

    def test_24h(self):
        r = proc.parse_hours("Todos los días 24 hs")
        self.assertEqual(r["rules"], [{"days": list(range(7)), "open": "00:00", "close": "24:00"}])

    def test_unrecognised_stays_unknown(self):
        self.assertEqual(proc.parse_hours("Consultar en el lugar")["status"], "unparsed")

    def test_wraparound_days(self):
        r = proc.parse_hours("Viernes a lunes de 10 a 14")
        self.assertEqual(r["rules"][0]["days"], [4, 5, 6, 0])


@unittest.skipUnless(HAVE_RAW, "raw data not downloaded")
class TestTreesAndPrivacy(unittest.TestCase):
    def test_crown_radius_bounds(self):
        self.assertAlmostEqual(proc.crown_radius(50, 12), 3.5)       # 0.5 + 0.06·50
        self.assertEqual(proc.crown_radius(None, 10), 0.75)          # unknown DBH → minimum
        self.assertEqual(proc.crown_radius(200, 4), 2.0)             # capped at 0.5·H

    def test_contact_fields_dropped(self):
        p = proc.clean_props({"Nombre": "X", "Telefono": "123", "EMAIL": "a@b", "web": "w", "Direccion": " Calle 1 "})
        self.assertNotIn("telefono", p)
        self.assertNotIn("email", p)
        self.assertNotIn("web", p)
        self.assertEqual(p["direccion"], "Calle 1")


@unittest.skipUnless(HAVE_RAW, "raw data not downloaded")
class TestNHTCRS(unittest.TestCase):
    """NHT_2017 must be read with its own .prj. EPSG:9498 shifts it out of the barrios."""

    def test_prj_places_envelopes_inside_barrios_populares(self):
        import shapefile
        from pyproj import CRS, Transformer
        from shapely.geometry import Point, shape
        from shapely import STRtree

        base = next((RAW / "nht2017" / "unzipped").rglob("NHT_2017.shp"))
        polys = [shape(f["geometry"]) for f in proc.BP]
        tree = STRtree(polys)
        r = shapefile.Reader(str(base))
        own = Transformer.from_crs(CRS.from_wkt(base.with_suffix(".prj").read_text(encoding="latin-1")), 4326, always_xy=True)
        wrong = Transformer.from_crs(9498, 4326, always_xy=True)

        def share(tr):
            n = hit = 0
            for k, s in enumerate(r.iterShapes()):
                if k % 50:
                    continue  # sample every 50th envelope
                x0, y0, x1, y1 = s.bbox
                p = Point(*tr.transform((x0 + x1) / 2, (y0 + y1) / 2))
                n += 1
                hit += any(polys[i].contains(p) for i in tree.query(p))
            return hit / n

        self.assertGreater(share(own), 0.9)
        self.assertLess(share(wrong), 0.05)


class TestRegistry(unittest.TestCase):
    def test_every_dataset_documents_provenance(self):
        reg = json.loads((ROOT / "data" / "manifests" / "registry.json").read_text())
        required = {"id", "name", "license", "organization", "coverage", "limitations", "layer_kind"}
        kinds = {"observed", "historical", "remote_sensing", "modelled", "missing", "excluded"}
        for d in reg["datasets"]:
            self.assertTrue(required <= d.keys(), d["id"])
            self.assertIn(d["layer_kind"], kinds, d["id"])

    def test_referenced_scripts_exist(self):
        import re
        reg = (ROOT / "data" / "manifests" / "registry.json").read_text()
        for path in set(re.findall(r"scripts/[\w/]+\.py", reg)):
            self.assertTrue((ROOT / path).exists(), path)


if __name__ == "__main__":
    unittest.main()
