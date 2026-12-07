// Network-based accessibility and coverage optimisation over modelled population cells.
// Walking time = (network distance + straight-line snap from cell centre and from facility to the
// nearest mapped walkway) / speed. Cells farther than SNAP_LIMIT from any mapped walkway are
// reported as network gaps and excluded from coverage (we do not invent paths).
import { dijkstra, type Graph } from './graph';
import type { LonLat, XY } from './geo';

export const SNAP_LIMIT = 120;
export const THRESHOLDS = [5, 10, 15, 20];

export type PopCell = { ll: LonLat; xy: XY; pop: number; nbi: number; radio: string; /** share aged 65+ (Census 2022 cells; NaN when unavailable) */ p65: number; node: number; snap: number; gap: boolean };
export type Facility = { id: string; ll: LonLat; label?: string };
export type SnappedFacility = Facility & { node: number; snap: number };

export function snapCells(g: Graph, raw: [number, number, number, number, string, number?][]): PopCell[] {
  return raw.map(([lon, lat, pop, nbi, radio, p65]) => {
    const xy = g.proj.toXY([lon, lat]);
    const n = g.nearest(xy, SNAP_LIMIT);
    return { ll: [lon, lat] as LonLat, xy, pop, nbi, radio, p65: p65 ?? NaN, node: n?.node ?? -1, snap: n?.dist ?? Infinity, gap: !n };
  });
}

export function snapFacilities(g: Graph, fs: Facility[], maxSnap = 250): { ok: SnappedFacility[]; unsnapped: Facility[] } {
  const ok: SnappedFacility[] = [], unsnapped: Facility[] = [];
  for (const f of fs) {
    const n = g.nearest(g.proj.toXY(f.ll), maxSnap);
    if (n) ok.push({ ...f, node: n.node, snap: n.dist }); else unsnapped.push(f);
  }
  return { ok, unsnapped };
}

/** Walking metres from each node to its nearest facility (multi-source). */
export function nodeDistances(g: Graph, fs: SnappedFacility[], maxM = Infinity) {
  return dijkstra(g, fs.map((f, i) => ({ node: f.node, cost: f.snap, id: i })), undefined, maxM);
}

export function cellMinutes(cells: PopCell[], nodeDist: Float64Array, speed: number): Float64Array {
  const out = new Float64Array(cells.length).fill(Infinity);
  cells.forEach((c, i) => { if (!c.gap) out[i] = (nodeDist[c.node] + c.snap) / speed / 60; });
  return out;
}

export type CoverageStats = { total: number; gapPop: number; byThreshold: Record<number, { pop: number; share: number; nbiPop: number }>; meanMin: number };

export function coverageStats(cells: PopCell[], minutes: Float64Array, inArea?: (c: PopCell) => boolean): CoverageStats {
  let total = 0, gap = 0, tw = 0, tsum = 0;
  const by: CoverageStats['byThreshold'] = {};
  THRESHOLDS.forEach(t => { by[t] = { pop: 0, share: 0, nbiPop: 0 }; });
  cells.forEach((c, i) => {
    if (inArea && !inArea(c)) return;
    total += c.pop;
    if (c.gap) { gap += c.pop; return; }
    const m = minutes[i];
    if (Number.isFinite(m)) { tw += c.pop; tsum += c.pop * Math.min(m, 60); }
    THRESHOLDS.forEach(t => { if (m <= t) { by[t].pop += c.pop; by[t].nbiPop += c.pop * c.nbi; } });
  });
  THRESHOLDS.forEach(t => { by[t].share = total ? by[t].pop / total : 0; });
  return { total, gapPop: gap, byThreshold: by, meanMin: tw ? tsum / tw : NaN };
}

export type Candidate = { id: string; ll: LonLat; name: string; category: string };
export type RankedCandidate = Candidate & {
  rank: number; gain: number; gainNbi: number; reachPop: number; overlapShare: number; cells: number; snap: number; explanation: string;
};

/**
 * Greedy maximum-coverage selection (Nemhauser–Wolsey (1 − 1/e) approximation for this
 * submodular objective). Objective: Σ weight(cell) over cells newly brought within `minutes`.
 * weight = pop × (1 + vulnerabilityWeight × NBI share). Existing facilities define the baseline.
 */
export function greedyMaxCoverage(g: Graph, cells: PopCell[], baselineMinutes: Float64Array, candidates: Candidate[], opts: { minutes: number; speed: number; k: number; vulnerabilityWeight: number; inArea?: (c: PopCell) => boolean }): { ranked: RankedCandidate[]; marginalOfAll: Map<string, number> } {
  const maxM = opts.minutes * 60 * opts.speed;
  const weight = (c: PopCell) => c.pop * (1 + opts.vulnerabilityWeight * c.nbi);
  const byNode = new Map<number, number[]>();
  cells.forEach((c, i) => { if (!c.gap && (!opts.inArea || opts.inArea(c))) (byNode.get(c.node) ?? byNode.set(c.node, []).get(c.node)!).push(i); });
  // reach sets per candidate
  const reach = new Map<string, number[]>();
  const snaps = new Map<string, number>();
  for (const cand of candidates) {
    const n = g.nearest(g.proj.toXY(cand.ll), 250);
    if (!n) { reach.set(cand.id, []); continue; }
    snaps.set(cand.id, n.dist);
    const r = dijkstra(g, [{ node: n.node, cost: n.dist }], undefined, maxM);
    const list: number[] = [];
    byNode.forEach((ids, node) => { const d = r.dist[node]; if (Number.isFinite(d)) for (const i of ids) if (d + cells[i].snap <= maxM) list.push(i); });
    reach.set(cand.id, list);
  }
  const covered = new Uint8Array(cells.length);
  cells.forEach((_, i) => { if (baselineMinutes[i] <= opts.minutes) covered[i] = 1; });
  const marginalOfAll = new Map<string, number>();
  for (const cand of candidates) marginalOfAll.set(cand.id, (reach.get(cand.id) ?? []).reduce((s, i) => s + (covered[i] ? 0 : weight(cells[i])), 0));
  const ranked: RankedCandidate[] = [];
  const pool = new Set(candidates.map(c => c.id));
  for (let step = 0; step < opts.k && pool.size; step++) {
    let best: Candidate | undefined, bestGain = 0;
    for (const cand of candidates) {
      if (!pool.has(cand.id)) continue;
      let gain = 0;
      for (const i of reach.get(cand.id)!) if (!covered[i]) gain += weight(cells[i]);
      if (gain > bestGain) { bestGain = gain; best = cand; }
    }
    if (!best || bestGain <= 0) break;
    const list = reach.get(best.id)!;
    let gainPop = 0, gainNbi = 0, reachPop = 0, already = 0;
    for (const i of list) {
      reachPop += cells[i].pop;
      if (covered[i]) already += cells[i].pop;
      else { gainPop += cells[i].pop; gainNbi += cells[i].pop * cells[i].nbi; covered[i] = 1; }
    }
    pool.delete(best.id);
    const overlap = reachPop ? already / reachPop : 0;
    ranked.push({
      ...best, rank: step + 1, gain: gainPop, gainNbi, reachPop, overlapShare: overlap, cells: list.length, snap: snaps.get(best.id) ?? NaN,
      explanation: `Reaches ≈${Math.round(reachPop)} modelled residents within ${opts.minutes} min; ${Math.round(overlap * 100)}% of them are already within ${opts.minutes} min of an existing or previously selected resource, so the marginal gain is ≈${Math.round(gainPop)} residents (≈${Math.round(gainNbi)} in NBI households).`,
    });
  }
  return { ranked, marginalOfAll };
}
