import { expect, it, vi } from 'vitest';
import { computeShadow, fillPolygon, makeGrid, segmentSun } from '../lib/shadow';
import type { Geometry, Request, Result } from './instant';

it('preserves shadow and edge exposure through repeated worker requests, including unknown heights and night', async () => {
  const postMessage = vi.fn();
  const worker = { onmessage: undefined as ((event: { data: unknown }) => void) | undefined, postMessage };
  vi.stubGlobal('self', worker);
  try {
    await import('./instant');
    const geometry: Geometry = {
      grid: makeGrid(0, 0, 40, 40, 2),
      prisms: [{ ring: [[10, 10], [18, 10], [18, 18], [10, 18]], h: 8 }],
      unknown: [[[24, 24], [30, 24], [30, 30], [24, 30]]],
      crowns: [{ x: 20, y: 15, r: 4, hc: 5 }],
      edgeA: [[0, 12], [25, 25]], edgeB: [[38, 12], [29, 29]],
    };
    worker.onmessage!({ data: { geometry } });
    for (const altitude of [45, 20, -5]) {
      const job: Request = { id: altitude, sunPos: { altitude, azimuth: 80, geometric: altitude, declination: 0, equationOfTime: 0 }, tau: 0.4, extra: { crowns: [{ x: 21, y: 15, r: 3, hc: 4, tau: 0.1 }], slabs: [] }, edges: true };
      worker.onmessage!({ data: job });
      const result = postMessage.mock.lastCall![0] as Result;
      const expected = computeShadow(geometry.grid, geometry.prisms, [...geometry.crowns, ...job.extra.crowns], job.sunPos, job.tau);
      for (const ring of geometry.unknown) fillPolygon(geometry.grid, ring, expected.sun, NaN);
      expect(result.shadow.sun).toEqual(expected.sun);
      expect(result.shadow.roof).toEqual(expected.roof);
      expect(result.shadow.night).toBe(expected.night);
      expect(result.edgeSun).toEqual(Float32Array.from(geometry.edgeA.map((a, i) => segmentSun(geometry.grid, expected.sun, a, geometry.edgeB[i]) ?? NaN)));
    }
  } finally { vi.unstubAllGlobals(); }
});
