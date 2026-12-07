import { useEffect, useMemo, useState } from 'react';
import { SPEEDS, type Ctx, type SpeedKey } from '../ctx';
import { RAMP_MINUTES, rampColor, setData } from '../map';
import { isoWeekday, type ResourceFilter } from '../model';
import { fmtMinutes } from '../lib/solar';
import { compareRoutes, type RouteSummary } from '../lib/routing';
import { THRESHOLDS } from '../lib/coverage';
import { store } from '../store';
import { nearestShelter, walkingDirections } from '../shared/location';
import { Badge, Legend, Section, Src, fmt, pct } from './common';

type Kind = 'cooling' | 'hydration' | 'health' | 'green';

export function AccessPanel({ ctx }: { ctx: Ctx }) {
  const { model, lang, map, date, minute, speed, edgeSun } = ctx;
  const es = lang === 'es';
  const [kind, setKind] = useState<Kind>('cooling');
  const [availability, setAvailability] = useState<ResourceFilter['availability']>('all');
  const [routing, setRouting] = useState(false);
  const [od, setOd] = useState<{ o?: [number, number]; d?: [number, number] }>({});
  const [lambda, setLambda] = useState(1.5);
  const [maxDetour, setMaxDetour] = useState(0.25);
  const [avoidSteps, setAvoidSteps] = useState(false);
  const v = SPEEDS[speed].v;
  const day = isoWeekday(new Date(`${date}T12:00:00-03:00`).getUTCDay()); // weekday in Buenos Aires (UTC−3, no DST)

  const res = useMemo(() => {
    if (!model) return undefined;
    const f = model.facilities(kind, { availability, day, minute }, ctx.interventions);
    const a = model.access(f.list, v);
    return { ...a, facilities: f.list, excluded: f.excluded };
  }, [model, kind, availability, day, minute, v, ctx.interventions]);

  useEffect(() => { if (res) store.set({ access: { kind, speed: v, availability, minutes: res.minutes, at: new Date().toISOString() } }); }, [res, kind, v, availability]);

  // colour network by walking minutes and cells by minutes / gap
  useEffect(() => {
    if (!map || !model || !res) return;
    const g = model.graph;
    const feats = Array.from({ length: g.eA.length }, (_, e) => {
      const m = Math.min(res.nodeDist[g.eA[e]], res.nodeDist[g.eB[e]]) / v / 60;
      return { type: 'Feature', geometry: { type: 'LineString', coordinates: [g.lonlat[g.eA[e]], g.lonlat[g.eB[e]]] }, properties: { _color: Number.isFinite(m) ? rampColor(RAMP_MINUTES, m) : '#bdbdbd', m } };
    });
    setData(map, 'network', { type: 'FeatureCollection', features: feats });
    setData(map, 'cells', { type: 'FeatureCollection', features: model.cells.map((c, i) => ({ type: 'Feature', geometry: { type: 'Point', coordinates: c.ll }, properties: { _color: c.gap ? '#6d6d6d' : rampColor(RAMP_MINUTES, res.minutes[i]), pop: Math.round(c.pop * 10) / 10, minutes: Number.isFinite(res.minutes[i]) ? Math.round(res.minutes[i] * 10) / 10 : null, gap: c.gap, radio: c.radio } })) });
  }, [map, model, res, v]);

  // route picking
  useEffect(() => {
    if (!routing) { ctx.setMapClick(undefined); return; }
    ctx.setMapClick(ll => setOd(cur => (!cur.o || cur.d ? { o: ll } : { ...cur, d: ll })));
    return () => ctx.setMapClick(undefined);
  }, [routing]); // eslint-disable-line react-hooks/exhaustive-deps

  const routes = useMemo(() => {
    if (!model || !edgeSun || !od.o || !od.d) return undefined;
    const a = model.graph.nearest(model.proj.toXY(od.o), 200), b = model.graph.nearest(model.proj.toXY(od.d), 200);
    if (!a || !b) return { error: es ? 'Origen o destino a más de 200 m de una vía peatonal mapeada.' : 'Origin or destination is more than 200 m from a mapped walkway.' };
    const r = compareRoutes(model.graph, a.node, b.node, edgeSun, { speed: v, lambda, maxDetour, avoidSteps });
    return r ? { ...r, snapA: a.dist, snapB: b.dist } : { error: es ? 'Sin conexión en la red mapeada.' : 'No connection in the mapped network.' };
  }, [model, edgeSun, od, v, lambda, maxDetour, avoidSteps, es]);

  useEffect(() => {
    if (!map) return;
    const rs = routes && !('error' in routes) ? [routes.shortest, routes.balanced, routes.shaded] : [];
    setData(map, 'routes', { type: 'FeatureCollection', features: rs.map(r => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: r.coords }, properties: { kind: r.kind } })) });
    setData(map, 'od', { type: 'FeatureCollection', features: [od.o && { type: 'Feature', geometry: { type: 'Point', coordinates: od.o }, properties: { role: 'origin' } }, od.d && { type: 'Feature', geometry: { type: 'Point', coordinates: od.d }, properties: { role: 'dest' } }].filter(Boolean) });
    if (routes && !('error' in routes) && od.o && od.d) store.set({ route: { origin: od.o, dest: od.d, date, minute, routes: { shortest: routes.shortest, balanced: routes.balanced, shaded: routes.shaded } } });
  }, [map, routes, od, date, minute]);
  useEffect(() => () => { if (map) { setData(map, 'routes', { type: 'FeatureCollection', features: [] }); setData(map, 'od', { type: 'FeatureCollection', features: [] }); } }, [map]);

  // existing app's straight-line nearest shelter vs network nearest, from the origin
  const nearestCompare = useMemo(() => {
    if (!od.o || !ctx.refuges || !model || !res || kind !== 'cooling') return undefined;
    const places = ctx.refuges.features.map(f => f.properties) as any[];
    const straight = nearestShelter(places, { latitude: od.o[1], longitude: od.o[0], accuracy: 0, method: 'map' });
    const n = model.graph.nearest(model.proj.toXY(od.o), 200);
    const src = n ? res.source[n.node] : -1;
    const net = src >= 0 ? res.snapped[src] : undefined;
    return { straight, net, netMin: n ? (res.nodeDist[n.node] + n.dist) / v / 60 : NaN };
  }, [od.o, ctx.refuges, model, res, kind, v]);

  if (!model || !res) return <div><h2>{ctx.t('access')}</h2></div>;
  const S = res.statsPilot, A = res.statsAll;
  return <div>
    <h2>{ctx.t('access')}</h2>
    <p className="lede">{es ? 'Tiempos de caminata sobre la red peatonal mapeada en OSM (Dijkstra), no círculos. Son estimaciones: no garantizan movilidad, seguridad ni que el recurso esté abierto.' : 'Walking times over the OSM-mapped pedestrian network (Dijkstra), not circles. Estimates only: they do not guarantee mobility, safety or that a resource is open.'}</p>
    <Section title={ctx.t('resource')}>
      <select className="full" value={kind} onChange={e => setKind(e.target.value as Kind)}>
        <option value="cooling">{ctx.t('cooling')}</option><option value="hydration">{ctx.t('hydration')}</option><option value="health">{ctx.t('health')}</option><option value="green">{ctx.t('green')}</option>
      </select>
      {(kind === 'cooling' || kind === 'hydration') && <><label>{ctx.t('availability')} ({['lun', 'mar', 'mié', 'jue', 'vie', 'sáb', 'dom'][day]} {fmtMinutes(minute)})</label>
        <select className="full" value={availability} onChange={e => setAvailability(e.target.value as any)}>
          <option value="all">{ctx.t('allListed')}</option><option value="open_or_unknown">{ctx.t('openOrUnknown')}</option><option value="stated_open">{ctx.t('statedOpen')}</option>
        </select>
        <Src>{es ? `Horario declarado parseable en ${model.refuges.features.filter(f => f.properties.hours_parsed?.status === 'parsed').length} de ${model.refuges.features.length} registros; feriados no modelados. Excluidos por filtro: ${res.excluded}.` : `Parsable stated hours for ${model.refuges.features.filter(f => f.properties.hours_parsed?.status === 'parsed').length} of ${model.refuges.features.length} records; holidays not modelled. Excluded by filter: ${res.excluded}.`}</Src></>}
      <label>{ctx.t('walkSpeed')} <Badge kind="modelled" lang={lang} /></label>
      <select className="full" value={speed} onChange={e => ctx.setSpeed(e.target.value as SpeedKey)}>{(Object.keys(SPEEDS) as SpeedKey[]).map(k => <option key={k} value={k}>{SPEEDS[k][lang]}</option>)}</select>
      <label>{ctx.t('date')}/{ctx.t('time')}: <input type="date" value={date} onChange={e => ctx.setDate(e.target.value)} /> <input type="range" min={0} max={1439} step={15} value={minute} onChange={e => ctx.setMinute(+e.target.value)} /> {fmtMinutes(minute)}</label>
    </Section>
    <Section title={es ? 'Población dentro de X minutos' : 'Population within X minutes'} aside={<Badge kind="modelled" lang={lang} />}>
      <table className="tbl"><thead><tr><th>min</th><th>{es ? 'Área seleccionada' : 'Selected area'}</th><th>{es ? 'Área de detalle' : 'Detail area'}</th></tr></thead>
        <tbody>{THRESHOLDS.map(t => <tr key={t}><td>≤ {t}</td><td>{fmt(S.byThreshold[t].pop, lang)} <small>({pct(S.byThreshold[t].share, lang)})</small></td><td>{fmt(A.byThreshold[t].pop, lang)} <small>({pct(A.byThreshold[t].share, lang)})</small></td></tr>)}
          <tr><td>{es ? 'media' : 'mean'}</td><td>{fmt(S.meanMin, lang, 1)} min</td><td>{fmt(A.meanMin, lang, 1)} min</td></tr>
          <tr><td>{es ? 'sin red' : 'no network'}</td><td>{fmt(S.gapPop, lang)}</td><td>{fmt(A.gapPop, lang)}</td></tr></tbody></table>
      <Legend ramp={RAMP_MINUTES} unit={es ? 'minutos de caminata' : 'walking minutes'} />
      <Src>{es ? `Población: Censo ${model.popYear}, dasimétrico (estimación). «Sin red»: celdas a >120 m de una vía peatonal mapeada (gris oscuro) — posibles pasillos no mapeados; no se inventan conexiones. Recursos considerados: ${res.snapped.length}; sin vía a <250 m: ${res.unsnapped.length}.` : `Population: Census ${model.popYear}, dasymetric (estimate). “No network”: cells >120 m from a mapped walkway (dark grey) — likely unmapped passages; no connections are invented. Resources considered: ${res.snapped.length}; no walkway within 250 m: ${res.unsnapped.length}.`}</Src>
    </Section>
    <Section title={es ? 'Rutas: corta vs. sombreada' : 'Routes: shortest vs. shaded'}>
      <div className="row"><button aria-pressed={routing} onClick={() => setRouting(!routing)}>{routing ? '✓ ' : ''}{ctx.t('routeHint')}</button><button onClick={() => setOd({})}>{ctx.t('clearRoute')}</button></div>
      <label className="slider">{es ? 'Peso de exposición al sol (λ, equilibrada)' : 'Sun-exposure weight (λ, balanced)'}: <b>{lambda.toFixed(1)}</b><input type="range" min={0} max={6} step={0.1} value={lambda} onChange={e => setLambda(+e.target.value)} /></label>
      <label className="slider">{es ? 'Desvío máximo (equilibrada)' : 'Max detour (balanced)'}: <b>{Math.round(maxDetour * 100)} %</b><input type="range" min={0} max={1} step={0.05} value={maxDetour} onChange={e => setMaxDetour(+e.target.value)} /></label>
      <label className="check"><input type="checkbox" checked={avoidSteps} onChange={e => setAvoidSteps(e.target.checked)} /> {es ? 'Evitar escaleras / wheelchair=no (según OSM)' : 'Avoid steps / wheelchair=no (per OSM)'}</label>
      {routes && 'error' in routes && <p className="alert">{routes.error}</p>}
      {routes && !('error' in routes) && <table className="tbl"><thead><tr><th></th><th>m</th><th>min</th><th>{ctx.t('inSun')}</th><th>{ctx.t('inShade')}</th><th>?</th></tr></thead>
        <tbody>{([routes.shortest, routes.balanced, routes.shaded] as RouteSummary[]).map(r => <tr key={r.kind} className={`r-${r.kind}`}><td>{ctx.t(r.kind)}</td><td>{fmt(r.lengthM, lang)}</td><td>{fmt(r.minutes, lang, 1)}</td><td>{fmt(r.sunMin, lang, 1)}</td><td>{fmt(r.shadeMin, lang, 1)}</td><td>{fmt(r.unknownMin, lang, 1)}</td></tr>)}</tbody></table>}
      {routes && !('error' in routes) && <Src>{es ? `Sol a las ${fmtMinutes(minute)} del ${date}, cielo despejado. «?» = tramos fuera del modelo de sombras o bajo envolventes sin altura (exposición desconocida; se costean como sol, nunca como sombra). Ninguna ruta es «segura» frente al calor extremo.` : `Sun at ${fmtMinutes(minute)} on ${date}, clear sky. “?” = segments outside the shadow model or under height-unknown envelopes (unknown exposure; costed as sun, never counted as shade). No route is “safe” in extreme heat.`}</Src>}
      {nearestCompare && <div className="note">
        {nearestCompare.straight && <p>{es ? 'Más cercano en línea recta (lógica de la app existente)' : 'Nearest by straight line (existing app logic)'}: <b>{nearestCompare.straight.place.name}</b> ({fmt(nearestCompare.straight.distance, lang)} m)</p>}
        {nearestCompare.net && <p>{es ? 'Más cercano por la red' : 'Nearest by network'}: <b>{nearestCompare.net.label}</b> (≈{fmt(nearestCompare.netMin, lang, 1)} min)</p>}
        {nearestCompare.straight && od.o && <a href={walkingDirections({ latitude: od.o[1], longitude: od.o[0], accuracy: 0 }, nearestCompare.straight.place)} target="_blank" rel="noopener noreferrer">{es ? 'Abrir indicaciones en Google Maps (comparte coordenadas con Google)' : 'Open directions in Google Maps (shares coordinates with Google)'}</a>}
      </div>}
    </Section>
  </div>;
}
