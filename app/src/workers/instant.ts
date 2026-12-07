import { computeShadow, fillPolygon, roofMaskOf, segmentSun } from '../lib/shadow';
import type { Crown, Grid, Prism, Slab } from '../lib/shadow';
import type { XY } from '../lib/geo';
import type { SunPosition } from '../lib/solar';

export type Geometry = { grid: Grid; prisms: Prism[]; unknown: XY[][]; crowns: Crown[]; edgeA: XY[]; edgeB: XY[] };
export type Request = { id: number; sunPos: SunPosition; tau: number; extra: { crowns: Crown[]; slabs: Slab[] }; edges: boolean };
export type Result = { id: number; shadow: ReturnType<typeof computeShadow> & { sunPos: SunPosition }; edgeSun?: Float32Array };

let geometry: Geometry;
let roof: Uint8Array;
let unknown: Uint8Array;
self.onmessage = (event: MessageEvent<{ geometry: Geometry } | Request>) => {
  const message = event.data;
  if ('geometry' in message) {
    geometry = message.geometry;
    roof = roofMaskOf(geometry.grid, geometry.prisms);
    unknown = new Uint8Array(geometry.grid.nx * geometry.grid.ny);
    for (const ring of geometry.unknown) fillPolygon(geometry.grid, ring, unknown, 1);
    return;
  }
  const { grid, prisms, crowns, edgeA, edgeB } = geometry;
  const shadow = { ...computeShadow(grid, prisms, [...crowns, ...message.extra.crowns], message.sunPos, message.tau, message.extra.slabs, roof), sunPos: message.sunPos };
  for (let i = 0; i < unknown.length; i++) if (unknown[i]) shadow.sun[i] = NaN;
  const edgeSun = message.edges ? new Float32Array(edgeA.length) : undefined;
  if (edgeSun) for (let e = 0; e < edgeA.length; e++) edgeSun[e] = segmentSun(grid, shadow.sun, edgeA[e], edgeB[e]) ?? NaN;
  // Keep the cached roof in this worker; transfer only per-request buffers.
  self.postMessage({ id: message.id, shadow, edgeSun } satisfies Result, { transfer: [shadow.sun.buffer, ...(edgeSun ? [edgeSun.buffer] : [])] });
};
