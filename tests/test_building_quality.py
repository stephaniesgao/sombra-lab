import importlib.util
from pathlib import Path
import unittest

path = Path(__file__).resolve().parents[1]/'scripts/preprocessing/building_quality.py'
spec = importlib.util.spec_from_file_location('building_quality', path)
qc = importlib.util.module_from_spec(spec)
spec.loader.exec_module(qc)

class BuildingQualityTests(unittest.TestCase):
    def test_review_limits_preserve_realistic_towers(self):
        self.assertTrue(qc.height_needs_review(830, 'nht2017'))
        self.assertTrue(qc.height_needs_review(280, 'nht2017'))
        self.assertFalse(qc.height_needs_review(221.4, 'tejido'))
        self.assertFalse(qc.height_needs_review(None, 'nht2017'))

    def test_footprint_area_accounts_for_holes(self):
        outer = [[0, 0], [.001, 0], [.001, .001], [0, .001], [0, 0]]
        hole = [[.00025, .00025], [.00075, .00025], [.00075, .00075], [.00025, .00075], [.00025, .00025]]
        area = qc.footprint_area({'type': 'Polygon', 'coordinates': [outer]})
        with_hole = qc.footprint_area({'type': 'Polygon', 'coordinates': [outer, hole]})
        self.assertAlmostEqual(with_hole/area, .75, places=5)

    def test_multipolygon_area_is_sum_of_parts(self):
        ring = [[0, 0], [.00001, 0], [.00001, .00001], [0, .00001], [0, 0]]
        one = qc.footprint_area({'type': 'Polygon', 'coordinates': [ring]})
        two = qc.footprint_area({'type': 'MultiPolygon', 'coordinates': [[ring], [ring]]})
        self.assertAlmostEqual(two, 2*one)
