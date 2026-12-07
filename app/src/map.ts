import maplibregl, { type Map as MLMap, type StyleSpecification } from 'maplibre-gl';
import { Protocol } from 'pmtiles';
import 'maplibre-gl/dist/maplibre-gl.css';

let protocolAdded = false;
export const BASEMAP = 'https://tiles.openfreemap.org/styles/positron';
const EMPTY: any = { type: 'FeatureCollection', features: [] };
const FALLBACK: StyleSpecification = { version: 8, sources: {}, layers: [{ id: 'background', type: 'background', paint: { 'background-color': '#eef0ee' } }] };

// Sequential ramps (perceptually ordered, colour-blind safe: single-hue-family progressions).
export const RAMP_SUN_HOURS: [number, string][] = [[0, '#2c3e66'], [2, '#4a6fa5'], [4, '#9cbcd6'], [6, '#f3e7b3'], [8, '#f6b26b'], [10, '#e3693a'], [12, '#b4202a'], [14, '#6b0f1a']];
export const RAMP_MINUTES: [number, string][] = [[0, '#0b5d4b'], [5, '#2a9d78'], [10, '#a6d96a'], [15, '#fdd168'], [20, '#f08c48'], [30, '#c1373a']];
export const CAT_COLORS: Record<string, string> = {
  health_cesac: '#c2185b', health_hospital: '#880e4f', school: '#5e35b1', early_childhood: '#8e24aa', senior_centre: '#00838f', senior_day_centre: '#006064',
  library: '#6d4c41', transit_subte: '#455a64', transit_rail: '#37474f', transit_bus: '#78909c',
};

export function createMap(container: HTMLElement, center: [number, number], onFallback: () => void): MLMap {
  if (!protocolAdded) { maplibregl.addProtocol('pmtiles', new Protocol().tile); protocolAdded = true; }
  const map = new maplibregl.Map({ container, style: BASEMAP, center, zoom: 11.2, pitch: 0, maxPitch: 75, canvasContextAttributes: { preserveDrawingBuffer: true }, attributionControl: false });
  let loaded = false;
  map.once('load', () => { loaded = true; });
  map.on('error', e => { if (!loaded && /openfreemap|style/i.test(String((e as any)?.error?.message ?? ''))) { map.setStyle(FALLBACK); onFallback(); } });
  map.addControl(new maplibregl.NavigationControl({ visualizePitch: true, showCompass: true }), 'top-right');
  map.addControl(new maplibregl.ScaleControl({ unit: 'metric', maxWidth: 140 }), 'bottom-right');
  map.addControl(new maplibregl.FullscreenControl(), 'top-right');
  map.addControl(new maplibregl.AttributionControl({ compact: true, customAttribution: 'Datos: GCBA BA Data (CC-BY 2.5 AR) · © OpenStreetMap contributors (ODbL) · OpenFreeMap' }));
  return map;
}

const before = (map: MLMap) => (map.getLayer('highway-name-minor') ? 'highway-name-minor' : undefined);

export function installLayers(map: MLMap): void {
  if (map.getSource('buildings')) return;
  for (const id of ['building', 'building-3d']) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', 'none');
  const src = (id: string) => map.addSource(id, { type: 'geojson', data: EMPTY });
  ['barrios', 'bp', 'pilot', 'green', 'census', 'cells', 'network', 'routes', 'refuges', 'inst', 'partners', 'iv', 'bus', 'trees', 'od', 'sel', 'water'].forEach(src);
  map.addSource('buildings', { type: 'vector', url: `pmtiles://${import.meta.env.VITE_TILES_URL || `${location.origin}${import.meta.env.BASE_URL}tiles/buildings-qc.pmtiles`}` });
  const b = before(map);
  // Census statistics describe administrative areas, not water surfaces.
  // Keep basemap water above the choropleth so lakes retain their water styling.
  const censusBefore = map.getStyle().layers.find(l => l.type === 'fill' && l['source-layer'] === 'water')?.id ?? b;
  map.addLayer({ id: 'census-fill', type: 'fill', source: 'census', layout: { visibility: 'none' }, paint: { 'fill-color': ['coalesce', ['get', '_color'], 'rgba(0,0,0,0)'], 'fill-opacity': 0.62, 'fill-outline-color': 'rgba(60,60,60,0.25)' } }, censusBefore);
  map.addLayer({ id: 'green-fill', type: 'fill', source: 'green', layout: { visibility: 'visible' }, paint: { 'fill-color': '#9ccc8b', 'fill-opacity': 0.55 } }, b);
  map.addLayer({ id: 'barrios-line', type: 'line', source: 'barrios', layout: { visibility: 'visible' }, paint: { 'line-color': '#6b6b6b', 'line-width': 0.8, 'line-dasharray': [3, 2] } });
  map.addLayer({ id: 'bp-fill', type: 'fill', source: 'bp', layout: { visibility: 'visible' }, paint: { 'fill-color': '#e07a5f', 'fill-opacity': 0.1 } }, b);
  map.addLayer({ id: 'bp-line', type: 'line', source: 'bp', layout: { visibility: 'visible' }, paint: { 'line-color': '#c0563c', 'line-width': 1.2 } });
  map.addLayer({ id: 'cells', type: 'circle', source: 'cells', layout: { visibility: 'none' }, paint: { 'circle-radius': ['interpolate', ['linear'], ['zoom'], 13, 2, 17, 9], 'circle-color': ['coalesce', ['get', '_color'], '#999'], 'circle-opacity': 0.75 } }, b);
  map.addLayer({ id: 'network', type: 'line', source: 'network', layout: { visibility: 'none', 'line-cap': 'round' }, paint: { 'line-color': ['coalesce', ['get', '_color'], '#7a7a7a'], 'line-width': ['interpolate', ['linear'], ['zoom'], 13, 1, 17, 4], 'line-opacity': 0.9 } });
  map.addLayer({ id: 'buildings-3d', type: 'fill-extrusion', source: 'buildings', 'source-layer': 'buildings', minzoom: 13, filter: ['!=', ['get', 'display_exclude'], 1], paint: {
    // height-unknown envelopes (h_unknown=1): drawn as thin amber slabs, never as real volumes
    'fill-extrusion-color': buildingColorExpr(true),
    'fill-extrusion-height': unknownHeightExpr(0), 'fill-extrusion-base': 0, 'fill-extrusion-opacity': 0.92, 'fill-extrusion-vertical-gradient': true } });
  map.addLayer({ id: 'pilot-line', type: 'line', source: 'pilot', paint: { 'line-color': '#111', 'line-width': 2.2 } });
  map.addLayer({ id: 'trees-canopy', type: 'fill-extrusion', source: 'trees', layout: { visibility: 'visible' }, minzoom: 14, paint: {
    'fill-extrusion-color': ['case', ['==', ['get', 'hyp'], true], '#9bd770', '#4f8a3c'], 'fill-extrusion-base': ['get', 'base'], 'fill-extrusion-height': ['get', 'top'], 'fill-extrusion-opacity': 0.85 } });
  map.addLayer({ id: 'routes', type: 'line', source: 'routes', layout: { 'line-cap': 'round', 'line-join': 'round' }, paint: {
    'line-color': ['match', ['get', 'kind'], 'shortest', '#333333', 'shaded', '#1565c0', 'balanced', '#00897b', '#999'], 'line-width': ['match', ['get', 'kind'], 'shortest', 4, 6],
    'line-opacity': 0.9, 'line-dasharray': ['match', ['get', 'kind'], 'shortest', ['literal', [1, 1.5]], ['literal', [1, 0]]] } });
  map.addLayer({ id: 'bus', type: 'circle', source: 'bus', layout: { visibility: 'none' }, paint: { 'circle-radius': 3, 'circle-color': '#78909c', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'inst', type: 'circle', source: 'inst', layout: { visibility: 'visible' }, paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 11, 2.5, 16, 7], 'circle-color': ['match', ['get', 'category'], ...Object.entries(CAT_COLORS).flat(), '#666'] as any,
    'circle-stroke-color': '#fff', 'circle-stroke-width': 1.2 } });
  map.addLayer({ id: 'partners', type: 'circle', source: 'partners', layout: { visibility: 'none' }, paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 12, 3, 16, 7],
    'circle-color': ['case', ['==', ['get', 'outreach_status'], 'confirmed'], '#ef6c00', 'rgba(255,255,255,0.9)'],
    'circle-stroke-color': ['case', ['==', ['get', 'outreach_status'], 'declined'], '#9e9e9e', '#ef6c00'], 'circle-stroke-width': 2 } });
  map.addLayer({ id: 'drinking-water', type: 'circle', source: 'water', layout: { visibility: 'visible' }, paint: { 'circle-radius': 4, 'circle-color': '#29b6f6', 'circle-stroke-color': '#fff', 'circle-stroke-width': 1 } });
  map.addLayer({ id: 'refuges', type: 'circle', source: 'refuges', paint: {
    'circle-radius': ['interpolate', ['linear'], ['zoom'], 10, 3, 16, 8], 'circle-color': ['match', ['get', 'layer'], 'fountain', '#0288d1', '#2e7d32'],
    'circle-stroke-color': '#ffffff', 'circle-stroke-width': 1.5 } });
  map.addLayer({ id: 'iv', type: 'circle', source: 'iv', paint: { 'circle-radius': 9, 'circle-color': 'rgba(255,255,255,0.85)', 'circle-stroke-color': '#d81b60', 'circle-stroke-width': 3 } });
  map.addLayer({ id: 'iv-label', type: 'symbol', source: 'iv', layout: { 'text-field': ['get', 'tag'], 'text-size': 11, 'text-offset': [0, 1.4], 'text-font': ['Noto Sans Regular'] }, paint: { 'text-color': '#ad1457', 'text-halo-color': '#fff', 'text-halo-width': 1.5 } });
  map.addLayer({ id: 'od', type: 'circle', source: 'od', paint: { 'circle-radius': 7, 'circle-color': ['match', ['get', 'role'], 'origin', '#111', '#fff'], 'circle-stroke-color': '#111', 'circle-stroke-width': 2.5 } });
  map.addLayer({ id: 'sel', type: 'circle', source: 'sel', paint: { 'circle-radius': 13, 'circle-color': 'rgba(0,0,0,0)', 'circle-stroke-color': '#ffb300', 'circle-stroke-width': 3 } });
}

export function setData(map: MLMap, id: string, data: any): void {
  if (!(map as any).style) return; // map removed (unmount / HMR)
  const s = map.getSource(id) as maplibregl.GeoJSONSource | undefined;
  s?.setData(data);
}

export function setVisible(map: MLMap, ids: string[], on: boolean): void {
  if (!(map as any).style) return; // map removed (unmount / HMR)
  for (const id of ids) if (map.getLayer(id)) map.setLayoutProperty(id, 'visibility', on ? 'visible' : 'none');
}

/** Show a grid as a georeferenced raster. corners: [NW, NE, SE, SW] lon/lat. */
export function setRaster(map: MLMap, id: string, canvas: HTMLCanvasElement | undefined, corners: [number, number][], opacity = 1): void {
  if (!(map as any).style) return; // map removed (unmount / HMR)
  const layerId = `${id}-layer`;
  if (!canvas) { if (map.getLayer(layerId)) map.setLayoutProperty(layerId, 'visibility', 'none'); return; }
  const url = canvas.toDataURL('image/png');
  const src = map.getSource(id) as maplibregl.ImageSource | undefined;
  if (src) src.updateImage({ url, coordinates: corners as any });
  else {
    map.addSource(id, { type: 'image', url, coordinates: corners as any });
    map.addLayer({ id: layerId, type: 'raster', source: id, paint: { 'raster-opacity': opacity, 'raster-resampling': 'nearest', 'raster-fade-duration': 0 } });
  }
  placeRaster(map, map.getPitch() > 5);
  map.setLayoutProperty(layerId, 'visibility', 'visible');
}

/** 3D: raster drapes under extrusions. 2D: raster above flat footprints so the unknown-exposure hatch stays visible. */
export function placeRaster(map: MLMap, is3d: boolean): void {
  if (!map.getLayer('grid-layer')) return;
  const before = is3d ? 'buildings-3d' : 'pilot-line';
  if (map.getLayer(before)) map.moveLayer('grid-layer', before);
}

/**
 * Extrusion height: surveyed height; for envelopes with no surveyed height, the satellite estimate (h_est) when
 * enabled, else the explicit assumption, else a 0.4 m marker.
 */
export function unknownHeightExpr(assumed: number, est = false): any {
  const fallback = assumed > 0 ? assumed : 0.4;
  return ['case', ['==', ['get', 'height_status'], 'needs_review'], 0.4, ['>', ['coalesce', ['get', 'h'], 0], ['case', ['==', ['get', 'src'], 'nht2017'], 100, 300]], 0.4, ['==', ['get', 'h_unknown'], 1], est ? ['coalesce', ['get', 'h_est'], fallback] : fallback, ['get', 'h']];
}

/** Colour: surveyed (neutral), satellite ESTIMATE (violet), ASSUMED/unknown (amber). */
export function buildingColorExpr(est = false): any {
  const unknown = est ? ['case', ['has', 'h_est'], COLOR_EST, COLOR_ASSUMED] : COLOR_ASSUMED;
  return ['case', ['==', ['get', 'h_unknown'], 1], unknown, ['match', ['get', 'src'], 'nht2017', '#d8c9b6', '#dcdad6']];
}
export const COLOR_EST = '#a58bd6';
export const COLOR_ASSUMED = '#e0a040';

export function rampColor(ramp: [number, string][], v: number): string {
  if (!Number.isFinite(v)) return '#bdbdbd';
  if (v <= ramp[0][0]) return ramp[0][1];
  for (let i = 1; i < ramp.length; i++) {
    if (v <= ramp[i][0]) {
      const [a, ca] = ramp[i - 1], [bb, cb] = ramp[i];
      const t = (v - a) / (bb - a);
      const p = (c: string) => [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16));
      const A = p(ca), B = p(cb);
      return `rgb(${A.map((x, k) => Math.round(x + (B[k] - x) * t)).join(',')})`;
    }
  }
  return ramp[ramp.length - 1][1];
}

export function rampRGB(ramp: [number, string][], v: number): [number, number, number] {
  const c = rampColor(ramp, v);
  if (c.startsWith('#')) return [1, 3, 5].map(k => parseInt(c.slice(k, k + 2), 16)) as [number, number, number];
  return c.slice(4, -1).split(',').map(Number) as [number, number, number];
}
