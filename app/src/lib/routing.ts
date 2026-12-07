// Shade-aware routing. Edge cost = length × (1 + λ·s), s = mean direct-sun fraction along the edge
// at the selected time (0 = full shade, 1 = full sun). λ = 0 → shortest; large λ → most shaded.
// The balanced route searches λ downward until its length is within the allowed detour.
// Edges outside the shadow model have unknown exposure: they are costed as sunny (s = 1) and their
// minutes are reported separately as "unknown", never as shade.
import { dijkstra, pathCoords, pathEdges, type Graph } from './graph';
import type { LonLat } from './geo';

export type EdgeSun = Float32Array; // NaN = unknown (outside shadow model)

export type RouteSummary = {
  kind: 'shortest' | 'shaded' | 'balanced'; lambda: number; edges: number[]; coords: LonLat[];
  lengthM: number; minutes: number; sunMin: number; shadeMin: number; unknownMin: number;
};

export function summarise(g: Graph, from: number, edges: number[], edgeSun: EdgeSun, speed: number, kind: RouteSummary['kind'], lambda: number): RouteSummary {
  let len = 0, sun = 0, shade = 0, unk = 0;
  for (const e of edges) {
    const l = g.eLen[e], s = edgeSun[e];
    len += l;
    if (Number.isNaN(s)) unk += l; else { sun += l * s; shade += l * (1 - s); }
  }
  const m = (d: number) => d / speed / 60;
  return { kind, lambda, edges, coords: pathCoords(g, from, edges), lengthM: len, minutes: m(len), sunMin: m(sun), shadeMin: m(shade), unknownMin: m(unk) };
}

export function route(g: Graph, from: number, to: number, edgeSun: EdgeSun, lambda: number, speed: number, kind: RouteSummary['kind'], avoidSteps = false): RouteSummary | undefined {
  const w = (e: number) => { const s = edgeSun[e]; return g.eLen[e] * (1 + lambda * (Number.isNaN(s) ? 1 : s)); };
  const r = dijkstra(g, [{ node: from, cost: 0 }], w, Infinity, avoidSteps ? e => (g.eFlags[e] & 2) !== 0 : undefined);
  if (!Number.isFinite(r.dist[to])) return undefined;
  return summarise(g, from, pathEdges(g, r, to), edgeSun, speed, kind, lambda);
}

export function compareRoutes(g: Graph, from: number, to: number, edgeSun: EdgeSun, opts: { speed: number; lambda: number; maxDetour: number; avoidSteps?: boolean }) {
  const shortest = route(g, from, to, edgeSun, 0, opts.speed, 'shortest', opts.avoidSteps);
  if (!shortest) return undefined;
  const shaded = route(g, from, to, edgeSun, 20, opts.speed, 'shaded', opts.avoidSteps)!;
  let lam = opts.lambda, balanced = route(g, from, to, edgeSun, lam, opts.speed, 'balanced', opts.avoidSteps)!;
  const limit = shortest.lengthM * (1 + opts.maxDetour);
  for (let i = 0; i < 12 && balanced.lengthM > limit && lam > 0.01; i++) {
    lam /= 2;
    balanced = route(g, from, to, edgeSun, lam, opts.speed, 'balanced', opts.avoidSteps)!;
  }
  if (balanced.lengthM > limit) balanced = { ...shortest, kind: 'balanced', lambda: 0 };
  return { shortest, shaded, balanced };
}
