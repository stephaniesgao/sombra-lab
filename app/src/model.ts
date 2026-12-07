// Loads processed layers and builds the pilot analysis model.
import { decodeDataset } from './lib/dataset';
import { reviewBuildingHeight } from './lib/buildingQuality';
import { parseData, type Place } from './shared/data';
import { LocalProjection, pointInGeometry, type LonLat, type XY } from './lib/geo';
import { Graph, type NetworkJson } from './lib/graph';
import { computeShadow, fillPolygon, makeGrid, rasterizePolygon, roofMaskOf, segmentSun, type Crown, type Grid, type Prism, type ShadowResult, type Slab } from './lib/shadow';
import { localToInstant, sunPosition, sunTimes } from './lib/solar';
import { cellMinutes, coverageStats, nodeDistances, snapCells, snapFacilities, type Facility, type PopCell } from './lib/coverage';
import { openAt, isoWeekday, type HoursParsed } from './lib/hours';

export type FC<P = Record<string, any>> = { type: 'FeatureCollection'; features: { type: 'Feature'; geometry: any; properties: P }[]; meta?: any };
const cache = new Map<string, Promise<any>>();
/** Yield to the event loop without setTimeout clamping (background tabs throttle timers to ≥1 s). */
function yieldToBrowser(): Promise<void> {
  return new Promise(res => { const ch = new MessageChannel(); ch.port1.onmessage = () => res(); ch.port2.postMessage(0); });
}
export function load<T = any>(path: string): Promise<T> {
  if (!cache.has(path)) cache.set(path, fetch(`${import.meta.env.BASE_URL}${path}.gz`).then(r => decodeDataset(r, path)));
  const result = cache.get(path)!;
  result.catch(() => { if (cache.get(path) === result) cache.delete(path); });
  while (cache.size > 24) cache.delete(cache.keys().next().value!);
  return result;
}

export type RefugeProps = Place & {
  layer: 'shelter' | 'fountain'; hours_parsed: HoursParsed; indoor_outdoor: string; cooling_mechanism: string; free_access: string;
  wheelchair: string; drinking_water: string; toilets: string; seating: string; seasonal_availability: string;
  official_designation: string; verification_status: string; last_verified: string | null;
};

/** Existing SOMBRA dataset, read with the existing app's parser/validator, joined to the extended schema by id. */
export async function loadRefuges(): Promise<{ fc: FC<RefugeProps>; issues: string[] }> {
  const [csv, ext] = await Promise.all([load<string>('city/buenos-aires-climate-shelters.csv'), load<FC>('city/refuges.geojson')]);
  const { places, issues } = parseData(csv);
  const byId = new Map(ext.features.map(f => [f.properties.id as string, f.properties]));
  return {
    issues,
    fc: { type: 'FeatureCollection', features: places.map(p => ({ type: 'Feature' as const, geometry: { type: 'Point', coordinates: [p.longitude, p.latitude] }, properties: { ...byId.get(p.id), ...p } as RefugeProps })) },
  };
}

export type PilotMeta = {
  id: string; label: { es: string; en: string }; polygon: any; detail_area: any; detail_bbox: [number, number, number, number];
  analysis_bbox: [number, number, number, number]; area_m2: number; center: LonLat; shadow_cell_m: number; cell_size_m: number; manzanas: any[];
  kind?: 'pilot' | 'barrio' | 'barrio_popular'; population_source?: 'census_2022' | 'census_2010';
};

export type Intervention =
  | { id: string; kind: 'cooling' | 'hydration'; ll: LonLat; label: string }
  | { id: string; kind: 'partner'; ll: LonLat; label: string; pid: string }
  | { id: string; kind: 'tree'; ll: LonLat; label: string; h: number; r: number; tau: number }
  | { id: string; kind: 'shade'; ll: LonLat; label: string; size: number; h: number; tau: number }
  | { id: string; kind: 'hours'; refugeId: string; label: string };

/**
 * How to treat NHT envelopes with no surveyed height.
 * est: use the Open Buildings 2023 satellite ESTIMATE (h_est) where one exists.
 * assumed: extrude the remaining unknown envelopes to this ASSUMED height (m); 0 = keep them unknown.
 */
export type HeightCfg = { est: boolean; assumed: number };
export const heightKey = (hc: HeightCfg) => `${hc.est ? 1 : 0}|${hc.assumed}`;

export type ResourceFilter = { availability: 'all' | 'open_or_unknown' | 'stated_open'; day: number; minute: number };

export class PilotModel {
  proj: LocalProjection; grid: Grid; prisms: Prism[]; estPrisms: Prism[]; unknownRings: XY[][]; crowns: Crown[]; graph: Graph; cells: PopCell[];
  edgeA: XY[]; edgeB: XY[];
  constructor(
    public meta: PilotMeta, public buildings: FC, public trees: FC, public net: NetworkJson, public popRaw: any,
    public partners: FC, public refuges: FC<RefugeProps>, public institutions: FC, public water: FC, public green: FC, public busStops: FC,
  ) {
    this.buildings = buildings = { ...buildings, features: buildings.features.map(f => ({ ...f, properties: reviewBuildingHeight(f.properties) })) };
    this.proj = new LocalProjection(meta.center[0], meta.center[1]);
    const [w, s, e, n] = meta.detail_bbox;
    const [x0, y0] = this.proj.toXY([w, s]); const [x1, y1] = this.proj.toXY([e, n]);
    this.grid = makeGrid(x0, y0, x1, y1, meta.shadow_cell_m);
    const ring = (f: any) => (f.geometry.coordinates[0] as LonLat[]).map(p => this.proj.toXY(p));
    // Buildings with a surveyed height cast shadows. Envelopes whose height is missing in the source
    // (all of Barrio 20 in NHT) are kept separately: the ground they cover is 'unknown', never 'sun'.
    this.prisms = buildings.features.filter(f => f.properties.h !== null).map(f => ({ ring: ring(f), h: f.properties.h }));
    // Unknown in the survey but with a satellite model estimate (Open Buildings 2023): used only when HeightCfg.est.
    this.estPrisms = buildings.features.filter(f => f.properties.h === null && f.properties.h_est != null).map(f => ({ ring: ring(f), h: f.properties.h_est }));
    // Unknown with no estimate at all.
    this.unknownRings = buildings.features.filter(f => f.properties.h === null && f.properties.h_est == null).map(ring);
    this.crowns = trees.features.map(f => { const [x, y] = this.proj.toXY(f.geometry.coordinates); return { x, y, r: f.properties.cr, hc: f.properties.hc }; });
    this.graph = new Graph(net, this.proj);
    this.cells = snapCells(this.graph, popRaw.cells);
    this.edgeA = Array.from(this.graph.eA, a => this.graph.xy[a]);
    this.edgeB = Array.from(this.graph.eB, b => this.graph.xy[b]);
  }

  /** Census vintage behind the population cells. */
  get popYear(): number { return this.meta.population_source === 'census_2022' ? 2022 : 2010; }

  inPilot = (ll: LonLat) => pointInGeometry(ll, this.meta.polygon);
  inDetail = (ll: LonLat) => pointInGeometry(ll, this.meta.detail_area);

  sunAt(date: string, minute: number) { return sunPosition(localToInstant(date, minute), this.meta.center[1], this.meta.center[0]); }
  sunTimes(date: string) { return sunTimes(date, this.meta.center[1], this.meta.center[0]); }

  extraShading(iv: Intervention[]): { crowns: Crown[]; slabs: Slab[] } {
    const crowns: Crown[] = [], slabs: Slab[] = [];
    for (const x of iv) {
      if (x.kind === 'tree') { const [cx, cy] = this.proj.toXY(x.ll); crowns.push({ x: cx, y: cy, r: x.r, hc: Math.max(x.h - x.r, 0.6 * x.h), tau: x.tau }); }
      if (x.kind === 'shade') { const [cx, cy] = this.proj.toXY(x.ll); const s = x.size / 2; slabs.push({ ring: [[cx - s, cy - s], [cx + s, cy - s], [cx + s, cy + s], [cx - s, cy + s]], h: x.h, tau: x.tau }); }
    }
    return { crowns, slabs };
  }

  /** Buildings that cast shadows, and footprints whose ground exposure stays unknown, under a height configuration. */
  private _eff = new Map<string, { prisms: Prism[]; unknown: XY[][] }>();
  effective(hc: HeightCfg): { prisms: Prism[]; unknown: XY[][] } {
    const k = heightKey(hc);
    let e = this._eff.get(k);
    if (!e) {
      const unk = hc.est ? this.unknownRings : [...this.unknownRings, ...this.estPrisms.map(p => p.ring)];
      const prisms = [...this.prisms, ...(hc.est ? this.estPrisms : [])];
      e = hc.assumed > 0 ? { prisms: [...prisms, ...unk.map(r => ({ ring: r, h: hc.assumed }))], unknown: [] } : { prisms, unknown: unk };
      this._eff.set(k, e);
    }
    return e;
  }

  /**
   * Ground under envelopes that remain unknown is NaN (unknown exposure), and the shadows they would cast are
   * missing (nearby sun over-estimated). Estimates and assumed heights are labelled wherever results are shown.
   */
  shadow(date: string, minute: number, tau: number, iv: Intervention[] = [], hc: HeightCfg = { est: false, assumed: 0 }): ShadowResult & { sunPos: ReturnType<typeof sunPosition> } {
    const sunPos = this.sunAt(date, minute);
    const ex = this.extraShading(iv);
    const { prisms } = this.effective(hc);
    const r = computeShadow(this.grid, prisms, [...this.crowns.map(c => ({ ...c, tau })), ...ex.crowns], sunPos, tau, ex.slabs, this.roofMask(hc));
    const u = this.unknownMask(hc);
    for (let i = 0; i < u.length; i++) if (u[i]) r.sun[i] = NaN;
    return { ...r, sunPos };
  }

  private _unknown = new Map<string, Uint8Array>();
  unknownMask(hc: HeightCfg): Uint8Array {
    const k = heightKey(hc);
    let m = this._unknown.get(k);
    if (!m) {
      m = new Uint8Array(this.grid.nx * this.grid.ny);
      const mm = m;
      for (const ring of this.effective(hc).unknown) rasterizePolygon(this.grid, ring, i => { mm[i] = 1; });
      this._unknown.set(k, m);
    }
    return m;
  }

  /** Daily direct-sun hours per cell, stepping through the day. Yields to the UI between steps. */
  async cumulative(date: string, tau: number, stepMin: number, iv: Intervention[], onProgress?: (p: number) => void, hc: HeightCfg = { est: false, assumed: 0 }): Promise<Float32Array> {
    const t = this.sunTimes(date);
    const out = new Float32Array(this.grid.nx * this.grid.ny);
    if (t.sunrise === undefined || t.sunset === undefined) return out;
    const steps: number[] = [];
    for (let m = t.sunrise + stepMin / 2; m < t.sunset; m += stepMin) steps.push(m);
    for (let k = 0; k < steps.length; k++) {
      const r = this.shadow(date, steps[k], tau, iv, hc);
      if (!r.night) for (let i = 0; i < out.length; i++) out[i] += r.sun[i] * (stepMin / 60);
      onProgress?.((k + 1) / steps.length);
      await yieldToBrowser();
    }
    return out;
  }

  /** Mean sun fraction per edge (NaN where the edge leaves the shadow-model area). */
  edgeSun(sun: Float32Array): Float32Array {
    const out = new Float32Array(this.graph.eA.length);
    for (let e = 0; e < out.length; e++) { const v = segmentSun(this.grid, sun, this.edgeA[e], this.edgeB[e]); out[e] = v === undefined ? NaN : v; }
    return out;
  }

  /** Share of open (non-roof) ground in the pilot polygon in direct-beam shade, weighted by 1 − sun. */
  shadedShare(r: ShadowResult, mask?: Uint8Array): number {
    const m = mask ?? this.pilotMask();
    let s = 0, n = 0;
    for (let i = 0; i < r.sun.length; i++) if (m[i] && !r.roof[i] && !Number.isNaN(r.sun[i])) { s += 1 - r.sun[i]; n++; }
    return n ? s / n : NaN;
  }

  /** Share of the masked ground whose exposure is unknown (height-unknown envelopes). */
  unknownShare(r: ShadowResult, mask?: Uint8Array): number {
    const m = mask ?? this.pilotMask();
    let u = 0, n = 0;
    for (let i = 0; i < r.sun.length; i++) if (m[i] && !r.roof[i]) { n++; if (Number.isNaN(r.sun[i])) u++; }
    return n ? u / n : NaN;
  }

  /** Roof cells (footprints of every building that casts a shadow under hc); excluded from ground statistics. */
  private _roof = new Map<string, Uint8Array>();
  roofMask(hc: HeightCfg = { est: false, assumed: 0 }): Uint8Array {
    const k = heightKey(hc);
    let m = this._roof.get(k);
    if (!m) { m = roofMaskOf(this.grid, this.effective(hc).prisms); this._roof.set(k, m); }
    return m;
  }

  private _pilotMask?: Uint8Array;
  pilotMask(): Uint8Array {
    if (this._pilotMask) return this._pilotMask;
    const g = this.grid; const m = new Uint8Array(g.nx * g.ny);
    const geometry = this.meta.polygon;
    const polygons: LonLat[][][] = geometry.type === 'Polygon' ? [geometry.coordinates] : geometry.type === 'MultiPolygon' ? geometry.coordinates : [];
    // Projection is linear in lon/lat; scanline coverage preserves the original cell-center test.
    // Rasterize each polygon separately so one polygon's holes cannot erase another polygon.
    const part = polygons.length === 1 ? m : new Uint8Array(m.length);
    for (const rings of polygons) {
      if (!rings.length) continue;
      part.fill(0);
      fillPolygon(g, rings[0].map(p => this.proj.toXY(p)), part, 1);
      for (const hole of rings.slice(1)) fillPolygon(g, hole.map(p => this.proj.toXY(p)), part, 0);
      if (part !== m) for (let i = 0; i < m.length; i++) m[i] |= part[i];
    }
    return (this._pilotMask = m);
  }

  /** Facilities of a category, honouring availability filter and interventions. */
  facilities(kind: 'cooling' | 'hydration' | 'health' | 'green', f: ResourceFilter, iv: Intervention[] = []): { list: (Facility & { status: string })[]; excluded: number } {
    const hoursOverride = new Set(iv.filter(x => x.kind === 'hours').map(x => (x as any).refugeId));
    const keep = (h: HoursParsed | undefined, id: string) => {
      if (f.availability === 'all' || hoursOverride.has(id)) return true;
      const s = openAt(h, f.day, f.minute);
      return f.availability === 'stated_open' ? s === 'open' : s !== 'closed';
    };
    const list: (Facility & { status: string })[] = [];
    let excluded = 0;
    const [w, s, e, n] = this.meta.analysis_bbox;
    const pad = 0.02;
    const near = ([lon, lat]: LonLat) => lon > w - pad && lon < e + pad && lat > s - pad && lat < n + pad;
    if (kind === 'cooling' || kind === 'hydration') {
      for (const ft of this.refuges.features) {
        const p = ft.properties; const ll = ft.geometry.coordinates as LonLat;
        if (!near(ll)) continue;
        if (kind === 'cooling' && p.layer !== 'shelter') continue;
        if (kind === 'hydration' && p.layer !== 'fountain' && !/yes/.test(p.drinking_water)) continue;
        if (!keep(p.hours_parsed, p.id)) { excluded++; continue; }
        list.push({ id: p.id, ll, label: p.name, status: hoursOverride.has(p.id) ? 'hypothetical extended hours' : p.verification_status });
      }
      if (kind === 'hydration') for (const ft of this.water.features) list.push({ id: `osm-water-${ft.geometry.coordinates.join(',')}`, ll: ft.geometry.coordinates, label: ft.properties.name, status: 'mapped in OSM' });
    } else if (kind === 'health') {
      for (const ft of this.institutions.features) {
        const ll = ft.geometry.coordinates as LonLat;
        if (near(ll) && /^health_/.test(ft.properties.category)) list.push({ id: `${ft.properties.dataset}-${ft.properties.name}`, ll, label: ft.properties.name, status: 'official dataset (hours not modelled)' });
      }
    } else {
      for (const ft of this.green.features) {
        const c = ft.properties._centroid as LonLat;
        if (c && near(c)) list.push({ id: `green-${ft.properties.id ?? ft.properties.nombre}`, ll: c, label: ft.properties.nombre ?? 'Espacio verde', status: 'green space centroid (entrances not mapped)' });
      }
    }
    for (const x of iv) {
      if ((x.kind === 'cooling' && kind === 'cooling') || (x.kind === 'hydration' && kind === 'hydration')) list.push({ id: x.id, ll: x.ll, label: x.label, status: 'HYPOTHETICAL' });
      if (x.kind === 'partner' && (kind === 'cooling' || kind === 'hydration')) list.push({ id: x.id, ll: x.ll, label: x.label, status: 'HYPOTHETICAL partner' });
    }
    return { list, excluded };
  }

  access(facs: Facility[], speed: number) {
    const { ok, unsnapped } = snapFacilities(this.graph, facs);
    const r = nodeDistances(this.graph, ok);
    const minutes = cellMinutes(this.cells, r.dist, speed);
    return { nodeDist: r.dist, source: r.source, snapped: ok, unsnapped, minutes, statsPilot: coverageStats(this.cells, minutes, c => this.inPilot(c.ll)), statsAll: coverageStats(this.cells, minutes) };
  }
}

export type AreaIndexEntry = {
  id: string; kind: 'pilot' | 'barrio' | 'barrio_popular'; label: { es: string; en: string }; bbox: [number, number, number, number]; center: LonLat;
  area_m2: number; shadow_cell_m: number; grid_cells: number; buildings: number; height_unknown: number; height_estimated: number; trees: number;
  network_edges: number; pop_2022_modelled: number; partners: number;
};
export type AreaIndex = { default: string; areas: AreaIndexEntry[] };

/** Area packages built by scripts/preprocessing/areas.py; falls back to the legacy pilot/ folder. */
export async function loadAreaIndex(): Promise<AreaIndex | undefined> {
  try { return await load<AreaIndex>('areas/index.json'); } catch { return undefined; }
}

export async function loadPilot(refuges: FC<RefugeProps>, areaId?: string): Promise<PilotModel> {
  const dir = areaId ? `areas/${areaId}` : 'pilot';
  const [meta, buildings, trees, net, pop, partners, inst, water, green, bus] = await Promise.all([
    load<PilotMeta>(`${dir}/pilot.json`), load<FC>(`${dir}/buildings.geojson`), load<FC>(`${dir}/trees.geojson`), load<NetworkJson>(`${dir}/network.json`),
    load(`${dir}/population_cells.json`), load<FC>(`${dir}/partners.geojson`), load<FC>('city/institutions.geojson'), load<FC>(`${dir}/osm_drinking_water.geojson`),
    load<FC>('city/espacios_verdes.geojson'), load<FC>(`${dir}/bus_stops.geojson`),
  ]);
  const [w, s, e, n] = meta.analysis_bbox;
  const greenPilot: FC = { type: 'FeatureCollection', features: [] };
  for (const f of green.features) {
    const ring = f.geometry.type === 'Polygon' ? f.geometry.coordinates[0] : f.geometry.coordinates[0][0];
    let cx = 0, cy = 0; for (const [x, y] of ring) { cx += x; cy += y; } cx /= ring.length; cy /= ring.length;
    if (cx > w && cx < e && cy > s && cy < n) greenPilot.features.push({ ...f, properties: { ...f.properties, _centroid: [cx, cy] } });
  }
  return new PilotModel(meta, buildings, trees, net, pop, partners, refuges, inst, water, greenPilot, bus);
}

export { isoWeekday };
