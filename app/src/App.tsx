import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import type { Map as MLMap, MapMouseEvent } from 'maplibre-gl';
import maplibregl from 'maplibre-gl';
import { createMap, installLayers, setData, setRaster, setVisible, unknownHeightExpr, buildingColorExpr, placeRaster } from './map';
import { store } from './store';
import { useInstantAnalysis } from './useInstantAnalysis';
import { load, loadAreaIndex, loadPilot, loadRefuges, type AreaIndex, type FC, type HeightCfg, type Intervention, type PilotModel, type RefugeProps } from './model';
import { tr, type Lang } from './i18n';
import type { Ctx, Selected, SpeedKey, Workspace } from './ctx';
import { normalize, searchPlaces } from './shared/data';
import { ExplorePanel, LayerPanel, DEFAULT_LAYERS, type LayerKey } from './panels/Explore';
import { HeatPanel } from './panels/Heat';
import { VulnPanel } from './panels/Vulnerability';
import { AccessPanel } from './panels/Access';
import { PartnersPanel } from './panels/Partners';
import { SimPanel } from './panels/Simulator';
import { CataloguePanel } from './panels/Catalogue';
import { InfoPanel } from './panels/Info';
import { WorkspaceGuide } from './panels/WorkspaceGuide';

const WS: Workspace[] = ['explore', 'heat', 'vuln', 'access', 'partners', 'sim', 'catalogue'];
const today = () => new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Argentina/Buenos_Aires' }).format(new Date());
const CITY_CENTER: [number, number] = [-58.445, -34.615];
const PILOT_LAYERS_BY_WS: Partial<Record<Workspace, LayerKey[]>> = {
  heat: ['buildings', 'trees', 'pilot', 'refuges'], vuln: ['census', 'bp', 'pilot'], access: ['network', 'cells', 'refuges', 'water', 'pilot', 'buildings'],
  partners: ['partners', 'refuges', 'pilot', 'cells'], sim: ['iv', 'refuges', 'pilot', 'buildings', 'trees', 'cells'],
};

export function App() {
  const [lang, setLang] = useState<Lang>(() => (navigator.language?.startsWith('es') ? 'es' : 'en'));
  const t = useMemo(() => tr(lang), [lang]);
  const [ws, setWs] = useState<Workspace>('explore');
  const [map, setMap] = useState<MLMap>();
  const [basemapFallback, setBasemapFallback] = useState(false);
  const [refuges, setRefuges] = useState<FC<RefugeProps>>();
  const [refugeIssues, setRefugeIssues] = useState<string[]>([]);
  const [model, setModel] = useState<PilotModel>();
  const [loadError, setLoadError] = useState<string>();
  const [date, setDate] = useState(today);
  const [minute, setMinute] = useState(15 * 60);
  const [tau, setTau] = useState(0.25);
  const [assumedHeight, setAssumedHeight] = useState(6); // ASSUMED height for NHT envelopes without height (user decision: default 6 m, always labelled); 0 = keep unknown
  const [useEst, setUseEst] = useState(true); // use Open Buildings 2023 satellite ESTIMATES where available (labelled); assumption covers the rest
  const heights = useMemo<HeightCfg>(() => ({ est: useEst, assumed: assumedHeight }), [useEst, assumedHeight]);
  const [areas, setAreas] = useState<AreaIndex>();
  const [areaId, setAreaIdState] = useState<string>();
  const [refsReady, setRefsReady] = useState(false);
  const [speed, setSpeed] = useState<SpeedKey>('older');
  const [history, setHistory] = useState<{ past: Intervention[][]; present: Intervention[]; future: Intervention[][] }>(() => ({ past: [], present: [], future: [] }));
  const [outreach, setOutreachState] = useState<Record<string, string>>(() => JSON.parse(localStorage.getItem('sombra.outreach') ?? '{}'));
  const [selected, select] = useState<Selected>();
  const [layers, setLayers] = useState<Record<LayerKey, boolean>>(DEFAULT_LAYERS);
  const [query, setQuery] = useState('');
  const [city, setCity] = useState<{ barrios?: FC; bp?: FC; inst?: FC }>({});
  const [mode3d, setMode3d] = useState(true); // opens in 3D over the pilot
  const mapHost = useRef<HTMLDivElement>(null);
  const clickRef = useRef<((ll: [number, number]) => void) | undefined>(undefined);

  // ------------------------------------------------------------------ map + data
  useEffect(() => {
    if (!mapHost.current) return;
    const m = createMap(mapHost.current, CITY_CENTER, () => setBasemapFallback(true));
    m.on('load', () => { installLayers(m); setMap(m); });
    (window as any).__map = m;
    return () => m.remove();
  }, []);

  useEffect(() => {
    Promise.all([loadRefuges(), loadAreaIndex()]).then(([r, idx]) => {
      setRefuges(r.fc); setRefugeIssues(r.issues); setAreas(idx);
      const fromUrl = new URLSearchParams(location.search).get('area');
      setAreaIdState(idx ? (idx.areas.some(a => a.id === fromUrl) ? fromUrl! : idx.default) : undefined);
      setRefsReady(true);
    }).catch(e => setLoadError(String(e)));
  }, []);
  // (re)load the analysis model when the area changes; results tied to the old grid are discarded
  useEffect(() => {
    if (!refsReady || !refuges) return;
    setModel(undefined); setLoadError(undefined);
    store.set({ cumulative: undefined, access: undefined, route: undefined });
    setHistory({ past: [], present: [], future: [] });
    select(undefined);
    let cancelled = false;
    loadPilot(refuges, areaId).then(m => { if (!cancelled) setModel(m); }).catch(e => { if (!cancelled) setLoadError(String(e)); });
    return () => { cancelled = true; };
  }, [refsReady, areaId]); // eslint-disable-line react-hooks/exhaustive-deps
  const setAreaId = (id: string) => {
    const u = new URL(location.href); u.searchParams.set('area', id); window.history.replaceState(null, '', u);
    introDone.current = false; setAreaIdState(id);
  };

  useEffect(() => {
    if (!map) return;
    Promise.all([load('city/barrios.geojson'), load('city/barrios_populares.geojson'), load('city/espacios_verdes.geojson'), load('city/institutions.geojson')]).then(([b, bp, g, inst]) => {
      setData(map, 'barrios', b); setData(map, 'bp', bp); setData(map, 'green', g); setData(map, 'inst', inst);
      setCity({ barrios: b as FC, bp: bp as FC, inst: inst as FC });
    });
  }, [map]);
  useEffect(() => { if (map && refuges) setData(map, 'refuges', refuges); }, [map, refuges]);
  useEffect(() => {
    if (!map || !model) return;
    setData(map, 'pilot', { type: 'FeatureCollection', features: [{ type: 'Feature', geometry: model.meta.polygon, properties: {} }] });
    setData(map, 'water', model.water); setData(map, 'bus', model.busStops);
  }, [map, model]);

  // trees as 3D crowns (octagons) incl. hypothetical ones
  useEffect(() => {
    if (!map || !model) return;
    const oct = (ll: [number, number], r: number) => {
      const [x, y] = model.proj.toXY(ll);
      return [Array.from({ length: 9 }, (_, i) => model.proj.toLonLat([x + r * Math.cos((i * Math.PI) / 4), y + r * Math.sin((i * Math.PI) / 4)]))];
    };
    const feats = model.trees.features.map(f => ({ type: 'Feature', geometry: { type: 'Polygon', coordinates: oct(f.geometry.coordinates, f.properties.cr) }, properties: { base: Math.max(0, f.properties.hc - f.properties.cr), top: f.properties.hc + f.properties.cr, sp: f.properties.sp, h: f.properties.h, cr: f.properties.cr, hyp: false } }));
    for (const iv of history.present) if (iv.kind === 'tree') feats.push({ type: 'Feature', geometry: { type: 'Polygon', coordinates: oct(iv.ll, iv.r) }, properties: { base: Math.max(0.6 * iv.h, iv.h - 2 * iv.r), top: iv.h, sp: 'HYPOTHETICAL', h: iv.h, cr: iv.r, hyp: true } });
    setData(map, 'trees', { type: 'FeatureCollection', features: feats });
  }, [map, model, history.present]);

  // interventions layer
  useEffect(() => {
    if (!map) return;
    const tag: Record<string, string> = { cooling: '❄ hyp.', hydration: '💧 hyp.', partner: '🤝 hyp.', tree: '🌳 hyp.', shade: '⛱ hyp.' };
    setData(map, 'iv', { type: 'FeatureCollection', features: history.present.filter(x => x.kind !== 'hours').map(x => ({ type: 'Feature', geometry: { type: 'Point', coordinates: (x as any).ll }, properties: { id: x.id, kind: x.kind, label: x.label, tag: tag[x.kind] } })) });
  }, [map, history.present]);

  // layer visibility = user toggles + workspace emphasis
  useEffect(() => {
    if (!map) return;
    const emph = new Set(PILOT_LAYERS_BY_WS[ws] ?? []);
    const on = (k: LayerKey) => layers[k] || emph.has(k);
    setVisible(map, ['buildings-3d'], on('buildings'));
    setVisible(map, ['trees-canopy'], on('trees'));
    setVisible(map, ['green-fill'], on('green') || ws === 'vuln');
    // Do not imply that census household statistics describe public parks or wetlands.
    map.setPaintProperty('green-fill', 'fill-opacity', ws === 'vuln' ? 1 : 0.55);
    setVisible(map, ['barrios-line'], on('barrios'));
    setVisible(map, ['bp-fill', 'bp-line'], on('bp'));
    setVisible(map, ['refuges'], on('refuges'));
    setVisible(map, ['drinking-water'], on('water'));
    setVisible(map, ['inst'], on('inst'));
    setVisible(map, ['partners'], on('partners'));
    setVisible(map, ['bus'], on('bus'));
    setVisible(map, ['census-fill'], on('census'));
    setVisible(map, ['network'], on('network'));
    setVisible(map, ['cells'], on('cells'));
    setVisible(map, ['pilot-line'], on('pilot'));
    setVisible(map, ['iv', 'iv-label'], ws === 'sim' || on('iv'));
    if (map.getLayer('grid-layer') && !['heat', 'sim'].includes(ws)) map.setLayoutProperty('grid-layer', 'visibility', 'none');
  }, [map, ws, layers]);

  // 2D/3D
  useEffect(() => {
    if (!map) return;
    map.setPaintProperty('trees-canopy', 'fill-extrusion-height', mode3d ? ['get', 'top'] : 0);
    map.setPaintProperty('trees-canopy', 'fill-extrusion-base', mode3d ? ['get', 'base'] : 0);
    map.easeTo({ pitch: mode3d ? 60 : 0, bearing: mode3d ? -20 : 0, duration: 900 });
    placeRaster(map, mode3d);
  }, [map, mode3d]);

  // click / hover
  useEffect(() => {
    if (!map) return;
    const pickable = ['iv', 'refuges', 'drinking-water', 'partners', 'inst', 'bus', 'trees-canopy', 'buildings-3d', 'census-fill', 'bp-fill'];
    const onClick = (e: MapMouseEvent) => {
      if (clickRef.current) { clickRef.current([e.lngLat.lng, e.lngLat.lat]); return; }
      const f = map.queryRenderedFeatures(e.point, { layers: pickable.filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none') })[0];
      if (!f) { select(undefined); return; }
      if (f.layer.id === 'census-fill') {
        const waterLayers = map.getStyle().layers.filter(l => l.type === 'fill' && l['source-layer'] === 'water').map(l => l.id);
        if (waterLayers.length && map.queryRenderedFeatures(e.point, { layers: waterLayers }).length) { select(undefined); return; }
      }
      const ll: [number, number] = f.geometry.type === 'Point' ? (f.geometry as any).coordinates : [e.lngLat.lng, e.lngLat.lat];
      select({ layer: f.layer.id, props: f.properties as any, ll });
    };
    const popup = new maplibregl.Popup({ closeButton: false, closeOnClick: false, className: 'hover-tip', offset: 10 });
    const onMove = (e: MapMouseEvent) => {
      const f = map.queryRenderedFeatures(e.point, { layers: ['refuges', 'drinking-water', 'partners', 'inst', 'iv', 'bus'].filter(l => map.getLayer(l) && map.getLayoutProperty(l, 'visibility') !== 'none') })[0];
      map.getCanvas().style.cursor = clickRef.current ? 'crosshair' : f ? 'pointer' : '';
      if (!f) { popup.remove(); return; }
      const p = f.properties as any;
      popup.setLngLat(e.lngLat).setText(p.name ?? p.label ?? '').addTo(map);
    };
    map.on('click', onClick); map.on('mousemove', onMove);
    return () => { map.off('click', onClick); map.off('mousemove', onMove); popup.remove(); };
  }, [map]);

  useEffect(() => {
    if (!map) return;
    setData(map, 'sel', { type: 'FeatureCollection', features: selected?.ll ? [{ type: 'Feature', geometry: { type: 'Point', coordinates: selected.ll }, properties: {} }] : [] });
  }, [map, selected]);

  // ------------------------------------------------------------------ shared analysis state
  const { shadow, edgeSun, error: analysisError } = useInstantAnalysis(
    model, ['heat', 'access', 'sim'].includes(ws), ['heat', 'access'].includes(ws),
    date, minute, tau, history.present, heights,
  );
  useEffect(() => {
    if (!map?.getLayer('buildings-3d')) return;
    map.setPaintProperty('buildings-3d', 'fill-extrusion-height', mode3d ? unknownHeightExpr(assumedHeight, useEst) : 0);
    map.setPaintProperty('buildings-3d', 'fill-extrusion-color', buildingColorExpr(useEst));
  }, [map, assumedHeight, useEst, mode3d]);


  const flyTo = useCallback((ll: [number, number], zoom = 16) => map?.flyTo({ center: ll, zoom, duration: 1400 }), [map]);
  // first load: fly to the pilot in 3D (buildings only extrude from zoom 13)
  const introDone = useRef(false);
  useEffect(() => {
    if (!map || !model || introDone.current) return;
    introDone.current = true;
    const [w, s, e, n] = model.meta.detail_bbox;
    map.fitBounds([[w, s], [e, n]], { padding: 20, pitch: 60, bearing: -20, duration: 2200 });
  }, [map, model]);
  const goPilot = () => { if (model && map) { const [w, s, e, n] = model.meta.detail_bbox; map.fitBounds([[w, s], [e, n]], { padding: 40, pitch: mode3d ? 60 : 0, bearing: mode3d ? -20 : 0, duration: 1400 }); } };
  const resetCamera = () => { map?.flyTo({ center: CITY_CENTER, zoom: 11.2, pitch: 0, bearing: 0, duration: 1000 }); setMode3d(false); };
  const screenshot = () => {
    if (!map) return;
    map.once('render', () => { const a = document.createElement('a'); a.href = map.getCanvas().toDataURL('image/png'); a.download = `sombra-lab-${ws}-${date}.png`; a.click(); });
    map.triggerRepaint();
  };

  const ctx: Ctx = {
    lang, t, map, model, refuges, refugeIssues, date, setDate, minute, setMinute, tau, setTau, assumedHeight, setAssumedHeight, useEst, setUseEst, heights,
    areas, areaId, setAreaId, shadow, edgeSun, speed, setSpeed,
    interventions: history.present,
    pushIntervention: iv => setHistory(h => ({ past: [...h.past, h.present], present: [...h.present, iv], future: [] })),
    setInterventions: iv => setHistory(h => ({ past: [...h.past, h.present], present: iv, future: [] })),
    undo: () => setHistory(h => (h.past.length ? { past: h.past.slice(0, -1), present: h.past[h.past.length - 1], future: [h.present, ...h.future] } : h)),
    redo: () => setHistory(h => (h.future.length ? { past: [...h.past, h.present], present: h.future[0], future: h.future.slice(1) } : h)),
    canUndo: history.past.length > 0, canRedo: history.future.length > 0,
    outreach, setOutreach: (pid, s) => setOutreachState(o => { const n = { ...o, [pid]: s }; localStorage.setItem('sombra.outreach', JSON.stringify(n)); return n; }),
    select, selected,
    setMapClick: fn => { clickRef.current = fn; },
    showRaster: canvas => {
      if (!map || !model) return;
      const [w, s, e, n] = rasterBounds(model);
      setRaster(map, 'grid', canvas, [[w, n], [e, n], [e, s], [w, s]], 0.85);
    },
    flyTo,
  };

  // ------------------------------------------------------------------ search (reuses the existing app's local search for refuges)
  const results = useMemo(() => {
    const q = normalize(query);
    if (q.length < 2) return [];
    const out: { label: string; sub: string; ll: [number, number]; zoom: number; areaId?: string }[] = [];
    const bar = city.barrios?.features ?? [];
    const bp = city.bp?.features ?? [];
    const centroid = (g: any): [number, number] => { const r = g.type === 'Polygon' ? g.coordinates[0] : g.coordinates[0][0]; let x = 0, y = 0; for (const p of r) { x += p[0]; y += p[1]; } return [x / r.length, y / r.length]; };
    for (const f of bar) if (normalize(f.properties.nombre ?? '').includes(q)) out.push({ label: f.properties.nombre, sub: lang === 'es' ? 'Barrio' : 'Neighbourhood', ll: centroid(f.geometry), zoom: 14, areaId: areas?.areas.find(a => a.kind === 'barrio' && normalize(a.label.en) === normalize(f.properties.nombre))?.id });
    for (const f of bp) if (normalize(f.properties.nombre ?? '').includes(q)) out.push({ label: f.properties.nombre, sub: lang === 'es' ? 'Barrio popular' : 'Informal neighbourhood', ll: centroid(f.geometry), zoom: 15.5 });
    if (refuges) {
      const places = refuges.features.map(f => f.properties);
      for (const p of searchPlaces(places as any, query).slice(0, 12)) out.push({ label: p.name, sub: p.layer === 'fountain' ? t('hydration') : t('cooling'), ll: [p.longitude, p.latitude], zoom: 17 });
    }
    const inst = city.inst?.features ?? [];
    for (const f of inst) { if (out.length > 30) break; if (normalize(f.properties.name ?? '').includes(q)) out.push({ label: f.properties.name, sub: f.properties.category, ll: f.geometry.coordinates, zoom: 17 }); }
    return out.slice(0, 30);
  }, [query, city, refuges, lang, t, areas]);

  const Panel = { explore: ExplorePanel, heat: HeatPanel, vuln: VulnPanel, access: AccessPanel, partners: PartnersPanel, sim: SimPanel, catalogue: CataloguePanel }[ws];
  useEffect(() => { clickRef.current = undefined; }, [ws]);

  return <div className="app">
    <header className="topbar">
      <div className="brand"><span className="logo">◐</span><div><strong>SOMBRA Lab</strong><small>{t('tagline')}</small></div></div>
      <nav className="tabs" aria-label="Workspaces">{WS.map(w => <button key={w} className={w === ws ? 'active' : ''} onClick={() => setWs(w)}>{t(w as any)}</button>)}</nav>
      <div className="search">
        <input value={query} onChange={e => setQuery(e.target.value)} placeholder={t('search')} aria-label={t('search')} onKeyDown={e => { if (e.key === 'Enter' && results[0]) { flyTo(results[0].ll, results[0].zoom); if (results[0].areaId) setAreaId(results[0].areaId); setQuery(''); } if (e.key === 'Escape') setQuery(''); }} />
        {results.length > 0 && <ul className="search-results">{results.map((r, i) => <li key={i}><button onClick={() => { flyTo(r.ll, r.zoom); if (r.areaId) setAreaId(r.areaId); setQuery(''); }}><span>{r.label}</span><small>{r.sub}</small></button></li>)}</ul>}
      </div>
      <div className="lang"><button aria-pressed={lang === 'es'} onClick={() => setLang('es')}>ES</button><button aria-pressed={lang === 'en'} onClick={() => setLang('en')}>EN</button></div>
    </header>
    <main className="body">
      <aside className="panel" aria-label={t(ws as any)}>
        {analysisError && <div className="alert">Analysis failed: {analysisError}</div>}
        {loadError && <div className="alert">Data load failed: {loadError}. Run the pipeline (see README).</div>}
        {!model && !loadError && <div className="loading"><span className="spinner" />{t('loadingPilot')}</div>}
        <WorkspaceGuide ctx={ctx} workspace={ws} />
        <Panel key={`${ws}-${areaId ?? "pilot"}`} ctx={ctx} />
      </aside>
      <section className="mapwrap">
        <div ref={mapHost} className="map" />
        <div className="map-tools">
          {areas && <select className="area-select" aria-label={lang === 'es' ? 'Área de análisis' : 'Analysis area'} value={areaId} onChange={e => setAreaId(e.target.value)}>
            {(['pilot', 'barrio', 'barrio_popular'] as const).map(k => <optgroup key={k} label={{ pilot: lang === 'es' ? 'Piloto' : 'Pilot', barrio: 'Barrios', barrio_popular: lang === 'es' ? 'Barrios populares' : 'Informal neighbourhoods' }[k]}>
              {areas.areas.filter(a => a.kind === k).map(a => <option key={a.id} value={a.id}>{a.label[lang]}</option>)}
            </optgroup>)}
          </select>}
          <button onClick={goPilot} disabled={!model}>{t('goPilot')}{areas ? '' : `: ${model?.meta.label[lang] ?? '…'}`}</button>
          <div className="seg"><button aria-pressed={!mode3d} onClick={() => setMode3d(false)}>{t('view2d')}</button><button aria-pressed={mode3d} onClick={() => { setMode3d(true); }}>{t('view3d')}</button></div>
          <button onClick={resetCamera}>{t('reset')}</button>
          <button onClick={screenshot}>{t('screenshot')}</button>
        </div>
        <LayerPanel ctx={ctx} layers={layers} setLayers={setLayers} emphasised={PILOT_LAYERS_BY_WS[ws] ?? []} />
        {basemapFallback && <div className="map-note">Basemap unavailable (offline?) — analytical layers still work.</div>}
        <InfoPanel ctx={ctx} />
      </section>
    </main>
  </div>;
}

export function rasterBounds(model: PilotModel): [number, number, number, number] {
  const g = model.grid;
  const [w, s] = model.proj.toLonLat([g.x0, g.y0]);
  const [e, n] = model.proj.toLonLat([g.x0 + g.nx * g.cell, g.y0 + g.ny * g.cell]);
  return [w, s, e, n];
}
