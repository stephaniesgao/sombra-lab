import { expect, it } from 'vitest';
import { PilotModel, type FC, type PilotMeta } from './model';
import { LocalProjection, type XY } from './lib/geo';

it('rasterizes study boundaries with holes and separate polygons like the cell-center geometry test', () => {
  const proj = new LocalProjection(-58.45, -34.6);
  const ring = (points: XY[]) => points.map(p => proj.toLonLat(p));
  const first = [ring([[0, 0], [20, 0], [20, 20], [0, 20], [0, 0]]), ring([[6, 6], [12, 6], [12, 12], [6, 12], [6, 6]])];
  const second = [ring([[25, 5], [35, 5], [30, 18], [25, 5]])];
  const empty: FC<any> = { type: 'FeatureCollection', features: [] };
  for (const polygon of [{ type: 'Polygon', coordinates: first }, { type: 'MultiPolygon', coordinates: [first, second] }]) {
    // Keep sample centers off exact polygon edges, whose floating-point classification is ambiguous.
    const meta = { center: [-58.45, -34.6], detail_bbox: [...proj.toLonLat([-3.25, -3.25]), ...proj.toLonLat([40, 25])], shadow_cell_m: 2, polygon } as PilotMeta;
    const model = new PilotModel(meta, empty, empty, { nodes: [], edges: [], types: [], main: [], crossings: [] }, { cells: [] }, empty, empty, empty, empty, empty, empty);
    const mask = model.pilotMask(), g = model.grid;
    for (let r = 0; r < g.ny; r++) for (let c = 0; c < g.nx; c++) {
      const ll = proj.toLonLat([g.x0 + (c + 0.5) * g.cell, g.y0 + (r + 0.5) * g.cell]);
      expect(Boolean(mask[r * g.nx + c])).toBe(model.inPilot(ll));
    }
  }
});
