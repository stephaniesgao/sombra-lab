import { describe, expect, it } from 'vitest';
import { localToInstant, sunPosition, sunTimes } from './solar';
import { LocalProjection, haversine, vincenty } from './geo';
import { computeShadow, fillPolygon, makeGrid, rasterizePolygon, shadowVector } from './shadow';
import { Graph, dijkstra, pathEdges, type NetworkJson } from './graph';
import { compareRoutes } from './routing';
import { coverageStats, greedyMaxCoverage, type PopCell } from './coverage';
import { openAt } from './hours';
import { composite, topKStability } from './vulnerability';

// Reference values generated with pvlib 0.x `get_solarposition(method='nrel_numpy')` (NREL SPA,
// Reda & Andreas 2004) at Barrio 20 (−34.6750, −58.4660). See docs/methodology/validation.md.
const SPA = [
  { local: ['2026-12-21', 9 * 60], elev: 38.7987, az: 93.7032 },
  { local: ['2026-12-21', 13 * 60], elev: 78.6312, az: 350.667 },
  { local: ['2026-12-21', 18 * 60 + 30], elev: 17.4485, az: 253.1382 },
  { local: ['2026-06-21', 12 * 60], elev: 30.4287, az: 14.835 },
  { local: ['2026-03-20', 8 * 60], elev: 12.1314, az: 81.5793 },
  { local: ['2027-01-15', 15 * 60 + 45], elev: 52.0701, az: 280.176 },
] as const;

describe('solar position (NOAA) vs NREL SPA', () => {
  it.each(SPA)('$local', ({ local, elev, az }) => {
    const p = sunPosition(localToInstant(local[0], local[1]), -34.675, -58.466);
    expect(Math.abs(p.altitude - elev)).toBeLessThan(0.05);
    const dAz = Math.abs(((p.azimuth - az + 540) % 360) - 180);
    expect(dAz).toBeLessThan(0.1);
  });
  it('Buenos Aires local time is UTC−3', () => {
    expect(localToInstant('2026-12-21', 9 * 60).toISOString()).toBe('2026-12-21T12:00:00.000Z');
  });
  it('sunrise on the summer solstice matches SPA (05:37:25 local) within 1 minute', () => {
    const t = sunTimes('2026-12-21', -34.675, -58.466);
    expect(Math.abs(t.sunrise! - (5 * 60 + 37.41))).toBeLessThan(1);
  });
});

describe('local projection', () => {
  const proj = new LocalProjection(-58.466, -34.675);
  it('matches Vincenty within 0.05 % over 3 km', () => {
    const a: [number, number] = [-58.48, -34.69], b: [number, number] = [-58.45, -34.66];
    const [ax, ay] = proj.toXY(a), [bx, by] = proj.toXY(b);
    const local = Math.hypot(bx - ax, by - ay);
    const ref = vincenty(a, b);
    expect(Math.abs(local - ref) / ref).toBeLessThan(0.0005);
    expect(Math.abs(haversine(a, b) - ref) / ref).toBeLessThan(0.004);
  });
  it('round-trips', () => {
    const p: [number, number] = [-58.47123, -34.67789];
    const q = proj.toLonLat(proj.toXY(p));
    expect(q[0]).toBeCloseTo(p[0], 9); expect(q[1]).toBeCloseTo(p[1], 9);
  });
});

describe('shadow rasteriser', () => {
  const g = makeGrid(-50, -50, 50, 50, 0.5);
  const box = (x0: number, y0: number, s: number): [number, number][] => [[x0, y0], [x0 + s, y0], [x0 + s, y0 + s], [x0, y0 + s]];
  it('shadow length equals h / tan(altitude) and points away from the sun', () => {
    const [dx, dy] = shadowVector({ altitude: 45, azimuth: 0 }, 10); // sun due north → shadow due south
    expect(dx).toBeCloseTo(0, 9); expect(dy).toBeCloseTo(-10, 9);
    const [ex] = shadowVector({ altitude: 30, azimuth: 90 }, 10); // sun east → shadow west, 17.32 m
    expect(ex).toBeCloseTo(-10 / Math.tan(Math.PI / 6), 6);
  });
  it('a 10 m cube at 45° (sun north) shades a 10 m strip south of it, and nothing north', () => {
    const r = computeShadow(g, [{ ring: box(0, 0, 10), h: 10 }], [], { altitude: 45, azimuth: 0 });
    const at = (x: number, y: number) => r.sun[Math.floor((y - g.y0) / g.cell) * g.nx + Math.floor((x - g.x0) / g.cell)];
    expect(at(5, -5)).toBe(0);     // inside shadow
    expect(at(5, -9.6)).toBe(0);
    expect(at(5, -10.6)).toBe(1);  // beyond tip
    expect(at(5, 12)).toBe(1);     // sun side
    // shaded ground area (excluding roof) ≈ 10 × 10 m
    let shadedGround = 0;
    r.sun.forEach((v, i) => { if (v === 0 && !r.roof[i]) shadedGround += g.cell * g.cell; });
    expect(shadedGround).toBeGreaterThan(95); expect(shadedGround).toBeLessThan(105);
  });
  it('tree crown applies transmissivity multiplicatively', () => {
    const r = computeShadow(g, [], [{ x: 0, y: 0, r: 3, hc: 0.01, tau: 0.3 }, { x: 0, y: 0, r: 3, hc: 0.01, tau: 0.5 }], { altitude: 89, azimuth: 0 });
    const i = Math.floor((0 - g.y0) / g.cell) * g.nx + Math.floor((0 - g.x0) / g.cell);
    expect(r.sun[i]).toBeCloseTo(0.15, 5);
  });
  it('night is fully without direct sun', () => {
    expect(computeShadow(g, [], [], { altitude: -3, azimuth: 0 }).night).toBe(true);
  });
});

// A tiny 2×2 grid street network, 100 m blocks, origin at the pilot centre.
const proj = new LocalProjection(-58.466, -34.675);
const ll = (x: number, y: number) => proj.toLonLat([x, y]);
const NET: NetworkJson = {
  nodes: [ll(0, 0), ll(100, 0), ll(200, 0), ll(0, 100), ll(100, 100), ll(200, 100)],
  edges: [[0, 1, 100, 0, 0], [1, 2, 100, 0, 0], [3, 4, 100, 0, 0], [4, 5, 100, 0, 0], [0, 3, 100, 0, 0], [1, 4, 100, 0, 0], [2, 5, 100, 0, 0]],
  types: ['residential'], main: [1, 1, 1, 1, 1, 1], crossings: [],
};

describe('graph and routing', () => {
  const g = new Graph(NET, proj);
  it('dijkstra finds known shortest distances', () => {
    const r = dijkstra(g, [{ node: 0, cost: 0 }]);
    expect(Array.from(r.dist)).toEqual([0, 100, 200, 100, 200, 300]);
    expect(pathEdges(g, r, 5).length).toBe(3);
  });
  it('rejects negative weights', () => {
    expect(() => dijkstra(g, [{ node: 0, cost: 0 }], () => -1)).toThrow();
  });
  it('shaded route prefers the shaded street of equal length; unknown is not counted as shade', () => {
    const sun = new Float32Array(7).fill(1);
    sun[2] = 0; sun[3] = 0; sun[4] = 0; // top row and left side shaded
    const res = compareRoutes(g, 0, 5, sun, { speed: 1, lambda: 2, maxDetour: 0.3 })!;
    expect(res.shortest.lengthM).toBe(300);
    expect(res.shaded.sunMin).toBeLessThan(res.shortest.sunMin + 1e-9);
    expect(res.shaded.shadeMin * 60).toBeCloseTo(300, 6);
    const unknown = new Float32Array(7).fill(NaN);
    const u = compareRoutes(g, 0, 5, unknown, { speed: 1, lambda: 2, maxDetour: 0.3 })!;
    expect(u.shortest.unknownMin * 60).toBeCloseTo(300, 6);
    expect(u.shortest.shadeMin).toBe(0);
  });
});

describe('coverage', () => {
  const g = new Graph(NET, proj);
  const cell = (node: number, pop: number, nbi = 0): PopCell => ({ ll: g.lonlat[node], xy: g.xy[node], pop, nbi, p65: NaN, radio: 'r', node, snap: 0, gap: false });
  const cells = [cell(0, 10), cell(2, 50, 0.5), cell(5, 40, 1), { ...cell(4, 7), gap: true }];
  it('counts population within thresholds and reports gaps separately', () => {
    const minutes = Float64Array.from([0, 3, 6, Infinity]);
    const s = coverageStats(cells, minutes);
    expect(s.total).toBe(107); expect(s.gapPop).toBe(7);
    expect(s.byThreshold[5].pop).toBe(60); expect(s.byThreshold[10].pop).toBe(100);
  });
  it('greedy selection maximises marginal gain and accounts for overlap', () => {
    const baseline = Float64Array.from([0, Infinity, Infinity, Infinity]); // node 0 already covered
    const cands = [
      { id: 'near-existing', ll: g.lonlat[1], name: 'A', category: 'x' },
      { id: 'east', ll: g.lonlat[2], name: 'B', category: 'x' },
    ];
    // threshold = 100 m at 1 m/s. Candidate at node 2 reaches nodes 1, 2, 5 → cells 50 + 40 = 90.
    // Candidate at node 1 reaches nodes 0, 1, 2, 4 → only cell@2 (50) is new; node 0 is already covered.
    const res = greedyMaxCoverage(g, cells, baseline, cands, { minutes: 100 / 60, speed: 1, k: 2, vulnerabilityWeight: 0 });
    expect(res.ranked[0].id).toBe('east');
    expect(res.ranked[0].gain).toBe(90);
    expect(res.marginalOfAll.get('near-existing')).toBe(50);
    expect(res.ranked.length).toBe(1); // second candidate adds nothing new
  });
});

describe('hours and composite index', () => {
  it('evaluates parsed schedules and keeps unknown unknown', () => {
    const h = { status: 'parsed' as const, rules: [{ days: [0, 1, 2, 3, 4], open: '09:00', close: '16:00' }] };
    expect(openAt(h, 0, 10 * 60)).toBe('open');
    expect(openAt(h, 5, 10 * 60)).toBe('closed');
    expect(openAt({ status: 'not_stated', rules: [] }, 0, 600)).toBe('unknown');
  });
  it('composite never imputes missing values and stability is in [0,1]', () => {
    const ind = [{ key: 'a', values: [1, 2, null], higherIsWorse: true }, { key: 'b', values: [3, 1, 2], higherIsWorse: true }];
    const s = composite(ind, { a: 1, b: 1 });
    expect(s[2]).toBeNull();
    const st = topKStability(ind, { a: 1, b: 1 }, 1, 50);
    st.forEach(v => { expect(v).toBeGreaterThanOrEqual(0); expect(v).toBeLessThanOrEqual(1); });
  });
});

describe('span fill', () => {
  it('fillPolygon covers exactly the cells rasterizePolygon visits (concave ring)', () => {
    const g = makeGrid(0, 0, 100, 100, 2);
    const ring: [number, number][] = [[10, 10], [90, 12], [60, 50], [88, 90], [12, 85], [40, 48]];
    const a = new Uint8Array(g.nx * g.ny), b = new Uint8Array(g.nx * g.ny);
    rasterizePolygon(g, ring, i => { a[i] = 1; });
    fillPolygon(g, ring, b, 1);
    expect(b.reduce((s, v) => s + v, 0)).toBeGreaterThan(500);
    expect(Array.from(a)).toEqual(Array.from(b));
  });
});
