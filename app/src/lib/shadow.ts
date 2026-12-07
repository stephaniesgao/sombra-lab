// Ground-level direct-beam shadow model on a regular grid (local metres).
//
// Geometry (flat ground; Buenos Aires relief inside the pilot is a few metres and is ignored):
// - A building is a vertical prism (footprint polygon, flat roof at height h). Its ground shadow is
//   exactly the union of the footprint, the footprint translated by s = −h·cot(alt)·(sin az, cos az),
//   and the quadrilaterals swept by every footprint edge between the two. We rasterise each of
//   those polygons (scanline at cell centres), so the shadow follows the computed sun vector, not
//   an offset chosen to look plausible.
// - A tree crown is modelled as a sphere (radius r, centre height hc). The ground shadow of a sphere
//   under parallel rays is an ellipse with semi-axes r (across the beam) and r / sin(alt) (along it),
//   centred at the crown centre translated by −hc·cot(alt). Cells inside are multiplied by the
//   crown's transmissivity τ (fraction of direct beam passing through foliage), so overlapping
//   crowns compound multiplicatively. Trunks are ignored.
// Output: `sun` ∈ [0,1] per cell = fraction of the direct beam reaching the ground. This is
// direct-beam geometry only — not air temperature, not radiant temperature, not thermal comfort.
import type { XY } from './geo';

export type Grid = { x0: number; y0: number; cell: number; nx: number; ny: number };
export type Prism = { ring: XY[]; h: number };
export type Crown = { x: number; y: number; r: number; hc: number; tau?: number };
/** Thin horizontal canopy (e.g. a shade sail or pergola roof) at height h; posts ignored. */
export type Slab = { ring: XY[]; h: number; tau: number };
export type Sun = { altitude: number; azimuth: number };
export type ShadowResult = { sun: Float32Array; roof: Uint8Array; night: boolean };

export function makeGrid(minX: number, minY: number, maxX: number, maxY: number, cell: number): Grid {
  return { x0: minX, y0: minY, cell, nx: Math.ceil((maxX - minX) / cell), ny: Math.ceil((maxY - minY) / cell) };
}

/** Calls fn(index) for every cell whose centre lies inside the polygon (even-odd rule). */
export function rasterizePolygon(g: Grid, ring: XY[], fn: (i: number) => void): void {
  const n = ring.length;
  if (n < 3) return;
  let minY = Infinity, maxY = -Infinity;
  for (const [, y] of ring) { if (y < minY) minY = y; if (y > maxY) maxY = y; }
  let r0 = Math.max(0, Math.ceil((minY - g.y0) / g.cell - 0.5));
  const r1 = Math.min(g.ny - 1, Math.floor((maxY - g.y0) / g.cell - 0.5));
  const xs: number[] = [];
  for (; r0 <= r1; r0++) {
    const cy = g.y0 + (r0 + 0.5) * g.cell;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const [xi, yi] = ring[i], [xj, yj] = ring[j];
      if ((yi > cy) !== (yj > cy)) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    xs.sort((a, b) => a - b);
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - g.x0) / g.cell - 0.5));
      const c1 = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / g.cell - 0.5));
      const base = r0 * g.nx;
      for (let c = c0; c <= c1; c++) fn(base + c);
    }
  }
}

/** Same coverage as rasterizePolygon, but writes `value` into whole spans (TypedArray.fill): much faster. */
export function fillPolygon(g: Grid, ring: XY[], arr: Float32Array | Uint8Array, value: number, xs: number[] = []): void {
  const n = ring.length;
  if (n < 3) return;
  let minY = Infinity, maxY = -Infinity;
  for (let i = 0; i < n; i++) { const y = ring[i][1]; if (y < minY) minY = y; if (y > maxY) maxY = y; }
  let r0 = Math.max(0, Math.ceil((minY - g.y0) / g.cell - 0.5));
  const r1 = Math.min(g.ny - 1, Math.floor((maxY - g.y0) / g.cell - 0.5));
  for (; r0 <= r1; r0++) {
    const cy = g.y0 + (r0 + 0.5) * g.cell;
    xs.length = 0;
    for (let i = 0, j = n - 1; i < n; j = i++) {
      const xi = ring[i][0], yi = ring[i][1], xj = ring[j][0], yj = ring[j][1];
      if ((yi > cy) !== (yj > cy)) xs.push(xi + ((cy - yi) * (xj - xi)) / (yj - yi));
    }
    if (xs.length === 2) { if (xs[0] > xs[1]) { const t = xs[0]; xs[0] = xs[1]; xs[1] = t; } } else xs.sort((a, b) => a - b);
    const base = r0 * g.nx;
    for (let k = 0; k + 1 < xs.length; k += 2) {
      const c0 = Math.max(0, Math.ceil((xs[k] - g.x0) / g.cell - 0.5));
      const c1 = Math.min(g.nx - 1, Math.floor((xs[k + 1] - g.x0) / g.cell - 0.5));
      if (c1 >= c0) arr.fill(value, base + c0, base + c1 + 1);
    }
  }
}

export function shadowVector(sun: Sun, height: number): XY {
  const t = Math.tan((sun.altitude * Math.PI) / 180);
  const len = height / t;
  const a = (sun.azimuth * Math.PI) / 180;
  return [-Math.sin(a) * len, -Math.cos(a) * len];
}

export function roofMaskOf(g: Grid, prisms: Prism[]): Uint8Array {
  const roof = new Uint8Array(g.nx * g.ny);
  const xs: number[] = [];
  for (const p of prisms) fillPolygon(g, p.ring, roof, 1, xs);
  return roof;
}

export function computeShadow(g: Grid, prisms: Prism[], crowns: Crown[], sun: Sun, defaultTau = 0.25, slabs: Slab[] = [], roofCache?: Uint8Array): ShadowResult {
  const size = g.nx * g.ny;
  const sunArr = new Float32Array(size);
  const roof = roofCache ?? roofMaskOf(g, prisms);
  if (sun.altitude <= 0) return { sun: sunArr, roof, night: true };
  sunArr.fill(1);
  const xs: number[] = [];
  const quad: XY[] = [[0, 0], [0, 0], [0, 0], [0, 0]];
  for (const p of prisms) {
    const [dx, dy] = shadowVector(sun, p.h);
    const r = p.ring;
    const shifted: XY[] = r.map(([x, y]) => [x + dx, y + dy]);
    fillPolygon(g, r, sunArr, 0, xs);
    fillPolygon(g, shifted, sunArr, 0, xs);
    for (let i = 0, j = r.length - 1; i < r.length; j = i++) {
      quad[0] = r[j]; quad[1] = r[i]; quad[2] = shifted[i]; quad[3] = shifted[j];
      fillPolygon(g, quad, sunArr, 0, xs);
    }
  }
  const sinAlt = Math.sin((sun.altitude * Math.PI) / 180);
  const az = (sun.azimuth * Math.PI) / 180;
  const ux = Math.sin(az), uy = Math.cos(az); // horizontal unit vector towards the sun
  for (const c of crowns) {
    const tau = c.tau ?? defaultTau;
    const [dx, dy] = shadowVector(sun, c.hc);
    const cx = c.x + dx, cy = c.y + dy;
    const a = c.r / Math.max(sinAlt, 0.05); // along-beam semi-axis (capped near the horizon)
    const b = c.r;
    const ext = a;
    const cmin = Math.max(0, Math.floor((cx - ext - g.x0) / g.cell)), cmax = Math.min(g.nx - 1, Math.ceil((cx + ext - g.x0) / g.cell));
    const rmin = Math.max(0, Math.floor((cy - ext - g.y0) / g.cell)), rmax = Math.min(g.ny - 1, Math.ceil((cy + ext - g.y0) / g.cell));
    for (let rr = rmin; rr <= rmax; rr++) {
      const py = g.y0 + (rr + 0.5) * g.cell - cy;
      for (let cc = cmin; cc <= cmax; cc++) {
        const px = g.x0 + (cc + 0.5) * g.cell - cx;
        const along = px * ux + py * uy;
        const across = -px * uy + py * ux;
        if ((along * along) / (a * a) + (across * across) / (b * b) <= 1) sunArr[rr * g.nx + cc] *= tau;
      }
    }
  }
  for (const sl of slabs) {
    const [dx, dy] = shadowVector(sun, sl.h);
    rasterizePolygon(g, sl.ring.map(([x, y]) => [x + dx, y + dy] as XY), i => { sunArr[i] *= sl.tau; });
  }
  return { sun: sunArr, roof, night: false };
}

/** Sample the sun fraction at a local point; undefined outside the grid. */
export function sampleGrid(g: Grid, arr: Float32Array, x: number, y: number): number | undefined {
  const c = Math.floor((x - g.x0) / g.cell), r = Math.floor((y - g.y0) / g.cell);
  if (c < 0 || r < 0 || c >= g.nx || r >= g.ny) return undefined;
  return arr[r * g.nx + c];
}

/** Mean sun fraction along a segment (samples every ~cell); undefined if any part is outside the grid. */
export function segmentSun(g: Grid, arr: Float32Array, a: XY, b: XY): number | undefined {
  const len = Math.hypot(b[0] - a[0], b[1] - a[1]);
  const n = Math.max(1, Math.ceil(len / g.cell));
  let s = 0;
  for (let k = 0; k < n; k++) {
    const t = (k + 0.5) / n;
    const v = sampleGrid(g, arr, a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t);
    if (v === undefined) return undefined;
    s += v;
  }
  return s / n;
}
