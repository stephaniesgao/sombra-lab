// Geographic helpers. Interchange is WGS84 lon/lat. Metric work in the browser uses a local
// tangent-plane projection centred on the pilot (east/north metres), with WGS84 meridional and
// prime-vertical radii of curvature at the origin. Over the ~4 km pilot this differs from a
// geodesic by < 0.05 % (asserted in geo.test.ts); it is NOT used citywide.
export type LonLat = [number, number];
export type XY = [number, number];

const A = 6378137;
const F = 1 / 298.257223563;
const E2 = F * (2 - F);

export class LocalProjection {
  readonly kx: number;
  readonly ky: number;
  constructor(readonly lon0: number, readonly lat0: number) {
    const phi = (lat0 * Math.PI) / 180;
    const s = Math.sin(phi);
    const w = Math.sqrt(1 - E2 * s * s);
    const N = A / w;
    const M = (A * (1 - E2)) / (w * w * w);
    this.kx = (N * Math.cos(phi) * Math.PI) / 180;
    this.ky = (M * Math.PI) / 180;
  }
  toXY([lon, lat]: LonLat): XY { return [(lon - this.lon0) * this.kx, (lat - this.lat0) * this.ky]; }
  toLonLat([x, y]: XY): LonLat { return [this.lon0 + x / this.kx, this.lat0 + y / this.ky]; }
}

/** Haversine distance (m), kept identical to the existing app's distanceMeters for consistency. */
export function haversine(a: LonLat, b: LonLat): number {
  const r = (d: number) => (d * Math.PI) / 180;
  const dLat = r(b[1] - a[1]), dLon = r(b[0] - a[0]);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[1])) * Math.cos(r(b[1])) * Math.sin(dLon / 2) ** 2;
  return 6371000 * 2 * Math.atan2(Math.sqrt(Math.min(1, h)), Math.sqrt(Math.max(0, 1 - h)));
}

/** Vincenty inverse distance on WGS84 (m): reference for validation. */
export function vincenty(a: LonLat, b: LonLat): number {
  const b0 = A * (1 - F);
  const L = ((b[0] - a[0]) * Math.PI) / 180;
  const U1 = Math.atan((1 - F) * Math.tan((a[1] * Math.PI) / 180));
  const U2 = Math.atan((1 - F) * Math.tan((b[1] * Math.PI) / 180));
  const sU1 = Math.sin(U1), cU1 = Math.cos(U1), sU2 = Math.sin(U2), cU2 = Math.cos(U2);
  let lambda = L, prev = 0, iter = 0;
  let sinS = 0, cosS = 0, sigma = 0, cos2a = 0, cos2sm = 0;
  do {
    const sl = Math.sin(lambda), cl = Math.cos(lambda);
    sinS = Math.sqrt((cU2 * sl) ** 2 + (cU1 * sU2 - sU1 * cU2 * cl) ** 2);
    if (sinS === 0) return 0;
    cosS = sU1 * sU2 + cU1 * cU2 * cl;
    sigma = Math.atan2(sinS, cosS);
    const sinA = (cU1 * cU2 * sl) / sinS;
    cos2a = 1 - sinA * sinA;
    cos2sm = cos2a ? cosS - (2 * sU1 * sU2) / cos2a : 0;
    const C = (F / 16) * cos2a * (4 + F * (4 - 3 * cos2a));
    prev = lambda;
    lambda = L + (1 - C) * F * sinA * (sigma + C * sinS * (cos2sm + C * cosS * (-1 + 2 * cos2sm * cos2sm)));
  } while (Math.abs(lambda - prev) > 1e-12 && ++iter < 200);
  const u2 = (cos2a * (A * A - b0 * b0)) / (b0 * b0);
  const Ak = 1 + (u2 / 16384) * (4096 + u2 * (-768 + u2 * (320 - 175 * u2)));
  const Bk = (u2 / 1024) * (256 + u2 * (-128 + u2 * (74 - 47 * u2)));
  const dS = Bk * sinS * (cos2sm + (Bk / 4) * (cosS * (-1 + 2 * cos2sm * cos2sm) - (Bk / 6) * cos2sm * (-3 + 4 * sinS * sinS) * (-3 + 4 * cos2sm * cos2sm)));
  return b0 * Ak * (sigma - dS);
}

export function pointInRing(p: XY, ring: XY[]): boolean {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if ((yi > p[1]) !== (yj > p[1]) && p[0] < ((xj - xi) * (p[1] - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

/** Point in GeoJSON Polygon/MultiPolygon (lon/lat), even-odd with holes. */
export function pointInGeometry(p: LonLat, g: { type: string; coordinates: any }): boolean {
  const polys: LonLat[][][] = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
  return polys.some(rings => rings.reduce((acc, ring) => (pointInRing(p, ring) ? !acc : acc), false));
}

export function ringArea(ring: XY[]): number {
  let s = 0;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) s += (ring[j][0] + ring[i][0]) * (ring[j][1] - ring[i][1]);
  return Math.abs(s / 2);
}
