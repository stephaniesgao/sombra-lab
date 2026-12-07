"""Build a quality-controlled display tileset without overwriting source data.

Input: data/cache/buildings.ndjson (from process.py).
Output: data/processed/tiles/buildings-qc.pmtiles and a quality manifest.
Small tall fragments are hidden only in the 3D display, not removed from analysis.
Heights over the conservative review limits are unknown until verified; never rescaled.
"""
import json
import math
import subprocess
from collections import Counter
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]


def height_needs_review(h, source):
    return isinstance(h, (int, float)) and (not math.isfinite(h) or h <= 0 or h > (100 if source == 'nht2017' else 300))


def footprint_area(geometry):
    # Local equirectangular area is sufficient for a display-only 25 m² cutoff.
    polygons = [geometry['coordinates']] if geometry['type'] == 'Polygon' else geometry['coordinates']
    total = 0
    for rings in polygons:
        areas = []
        for ring in rings:
            if len(ring) < 3:
                areas.append(0); continue
            ox, oy = ring[0]
            kx = 111320 * math.cos(math.radians(oy))
            xy = [((x-ox)*kx, (y-oy)*110950) for x, y, *_ in ring]
            areas.append(abs(sum(xy[i-1][0]*p[1]-p[0]*xy[i-1][1] for i, p in enumerate(xy)))/2)
        if areas:
            total += max(0, areas[0]-sum(areas[1:]))
    return total


def main():
    intermediate = ROOT/'work'/'buildings-qc.ndjson'
    intermediate.parent.mkdir(exist_ok=True)
    counts = Counter()
    reviewed = []
    with (ROOT/'data/cache/buildings.ndjson').open() as source, intermediate.open('w') as out:
        for line in source:
            feature = json.loads(line)
            p = feature['properties']
            h = p.get('h')
            counts['features'] += 1
            if h and height_needs_review(h, p.get('src')):
                reviewed.append({'properties': dict(p), 'geometry': feature['geometry']})
                p.update(h_raw=h, h=0, h_unknown=1, height_status='needs_review')
                p.pop('h_est', None)
                counts['heights_needing_review'] += 1
            elif h and h >= 60 and footprint_area(feature['geometry']) < 25:
                p['display_exclude'] = 1
                counts['small_tall_fragments_hidden_in_3d_only'] += 1
            out.write(json.dumps(feature, separators=(',', ':'))+'\n')
    print(dict(counts), flush=True)
    target = ROOT/'data/processed/tiles/buildings-qc.pmtiles'
    pending = target.with_name('buildings-qc.pending.pmtiles')
    subprocess.run(['tippecanoe', '-o', str(pending), '--force', '-l', 'buildings', '-Z13', '-z16',
                    '--drop-densest-as-needed', '--extend-zooms-if-still-dropping', '--no-tile-size-limit',
                    '--read-parallel', '-P', '--quiet', str(intermediate)], check=True)
    pending.replace(target)
    (ROOT/'data/manifests/building_quality.json').write_text(json.dumps({
        'counts': dict(counts), 'review_limits_m': {'tejido': 300, 'nht2017': 100},
        'display_only_fragment_rule': 'h >= 60 m and footprint < 25 m2; analysis geometry retained',
        'reviewed_source_features': reviewed,
    }, ensure_ascii=False, indent=2))
    intermediate.unlink()
    print(f'Ready: {target}', flush=True)


if __name__ == '__main__':
    main()
