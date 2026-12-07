// Pedestrian graph and shortest paths (Dijkstra with a binary heap; all weights ≥ 0).
import { LocalProjection, type LonLat, type XY } from './geo';

export type NetworkJson = {
  nodes: LonLat[]; edges: [number, number, number, number, number][]; types: string[]; main: number[];
  crossings: LonLat[]; osm_timestamp?: string; note?: string;
};

export class Graph {
  readonly n: number;
  readonly xy: XY[];
  readonly lonlat: LonLat[];
  readonly eA: Int32Array; readonly eB: Int32Array; readonly eLen: Float64Array; readonly eType: Uint8Array; readonly eFlags: Uint8Array;
  readonly adjStart: Int32Array; readonly adjEdge: Int32Array;
  readonly inMain: Uint8Array;
  readonly types: string[];
  private bucket = new Map<string, number[]>();
  private readonly bucketSize = 60;

  constructor(net: NetworkJson, readonly proj: LocalProjection) {
    this.n = net.nodes.length;
    this.lonlat = net.nodes;
    this.xy = net.nodes.map(p => proj.toXY(p));
    this.types = net.types;
    const m = net.edges.length;
    this.eA = new Int32Array(m); this.eB = new Int32Array(m); this.eLen = new Float64Array(m);
    this.eType = new Uint8Array(m); this.eFlags = new Uint8Array(m);
    const deg = new Int32Array(this.n + 1);
    net.edges.forEach(([a, b, len, t, f], i) => { this.eA[i] = a; this.eB[i] = b; this.eLen[i] = len; this.eType[i] = t; this.eFlags[i] = f; deg[a]++; deg[b]++; });
    this.adjStart = new Int32Array(this.n + 1);
    for (let i = 0; i < this.n; i++) this.adjStart[i + 1] = this.adjStart[i] + deg[i];
    const fill = this.adjStart.slice(0, this.n);
    this.adjEdge = new Int32Array(2 * m);
    for (let i = 0; i < m; i++) { this.adjEdge[fill[this.eA[i]]++] = i; this.adjEdge[fill[this.eB[i]]++] = i; }
    this.inMain = Uint8Array.from(net.main);
    this.xy.forEach(([x, y], i) => {
      if (!this.inMain[i]) return;
      const k = `${Math.floor(x / this.bucketSize)},${Math.floor(y / this.bucketSize)}`;
      (this.bucket.get(k) ?? this.bucket.set(k, []).get(k)!).push(i);
    });
  }

  other(e: number, v: number) { return this.eA[e] === v ? this.eB[e] : this.eA[e]; }

  /** Nearest node of the main connected component within maxDist metres. */
  nearest(p: XY, maxDist = 400): { node: number; dist: number } | undefined {
    const bx = Math.floor(p[0] / this.bucketSize), by = Math.floor(p[1] / this.bucketSize);
    const rings = Math.ceil(maxDist / this.bucketSize);
    let best: { node: number; dist: number } | undefined;
    for (let r = 0; r <= rings; r++) {
      for (let i = bx - r; i <= bx + r; i++) for (let j = by - r; j <= by + r; j++) {
        if (Math.max(Math.abs(i - bx), Math.abs(j - by)) !== r) continue;
        for (const n of this.bucket.get(`${i},${j}`) ?? []) {
          const d = Math.hypot(this.xy[n][0] - p[0], this.xy[n][1] - p[1]);
          if (d <= maxDist && (!best || d < best.dist)) best = { node: n, dist: d };
        }
      }
      if (best && best.dist <= r * this.bucketSize) break;
    }
    return best;
  }
}

class Heap {
  private k: number[] = []; private v: number[] = [];
  get size() { return this.k.length; }
  push(key: number, val: number) {
    const k = this.k, v = this.v; k.push(key); v.push(val);
    let i = k.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (k[p] <= key) break; k[i] = k[p]; v[i] = v[p]; i = p; }
    k[i] = key; v[i] = val;
  }
  pop(): [number, number] {
    const k = this.k, v = this.v; const top: [number, number] = [k[0], v[0]];
    const lk = k.pop()!, lv = v.pop()!;
    if (k.length) {
      let i = 0; const n = k.length;
      for (;;) { let c = 2 * i + 1; if (c >= n) break; if (c + 1 < n && k[c + 1] < k[c]) c++; if (k[c] >= lk) break; k[i] = k[c]; v[i] = v[c]; i = c; }
      k[i] = lk; v[i] = lv;
    }
    return top;
  }
}

export type DijkstraResult = { dist: Float64Array; prevEdge: Int32Array; source: Int32Array };

/** Multi-source Dijkstra. weight(e) must be ≥ 0 (asserted). Stops expanding beyond maxCost. */
export function dijkstra(g: Graph, sources: { node: number; cost: number; id?: number }[], weight: (e: number) => number = e => g.eLen[e], maxCost = Infinity, blocked?: (e: number) => boolean): DijkstraResult {
  const dist = new Float64Array(g.n).fill(Infinity);
  const prevEdge = new Int32Array(g.n).fill(-1);
  const source = new Int32Array(g.n).fill(-1);
  const h = new Heap();
  for (const s of sources) {
    if (s.cost < dist[s.node]) { dist[s.node] = s.cost; source[s.node] = s.id ?? s.node; h.push(s.cost, s.node); }
  }
  while (h.size) {
    const [d, u] = h.pop();
    if (d > dist[u] || d > maxCost) continue;
    for (let k = g.adjStart[u]; k < g.adjStart[u + 1]; k++) {
      const e = g.adjEdge[k];
      if (blocked?.(e)) continue;
      const w = weight(e);
      if (!(w >= 0)) throw new Error(`negative or invalid edge weight on edge ${e}`);
      const v = g.other(e, u);
      const nd = d + w;
      if (nd < dist[v]) { dist[v] = nd; prevEdge[v] = e; source[v] = source[u]; h.push(nd, v); }
    }
  }
  return { dist, prevEdge, source };
}

export function pathEdges(g: Graph, r: DijkstraResult, target: number): number[] {
  const out: number[] = [];
  let v = target;
  while (r.prevEdge[v] !== -1) { const e = r.prevEdge[v]; out.push(e); v = g.other(e, v); }
  return out.reverse();
}

export function pathCoords(g: Graph, from: number, edges: number[]): LonLat[] {
  const pts: LonLat[] = [g.lonlat[from]];
  let v = from;
  for (const e of edges) { v = g.other(e, v); pts.push(g.lonlat[v]); }
  return pts;
}
