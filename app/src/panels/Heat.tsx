import { useEffect, useMemo, useRef, useState } from 'react';
import type { Ctx } from '../ctx';
import { drawDiff, drawHours, drawShadow } from '../raster';
import { fmtMinutes } from '../lib/solar';
import { RAMP_SUN_HOURS, setData } from '../map';
import { load } from '../model';
import { store, useStore } from '../store';
import { Badge, Legend, Section, Src, fmt, pct } from './common';
import { pointInGeometry } from '../lib/geo';

type Mode = 'instant' | 'cumulative' | 'diff';

export function HeatPanel({ ctx }: { ctx: Ctx }) {
  const { model, lang, date, minute, tau, shadow } = ctx;
  const es = lang === 'es';
  const st = useStore();
  const [mode, setMode] = useState<Mode>('instant');
  const [playing, setPlaying] = useState(false);
  const active = useRef(true);
  useEffect(() => { active.current = true; return () => { active.current = false; }; }, []);
  const [stepMin, setStepMin] = useState(30);
  const [progress, setProgress] = useState<number>();
  const [date2, setDate2] = useState('2026-06-21');
  const [cum2, setCum2] = useState<Float32Array>();
  const [colorNet, setColorNet] = useState(false);
  const [temps, setTemps] = useState<any>();
  const times = useMemo(() => model?.sunTimes(date), [model, date]);

  useEffect(() => { load('city/temperature_monthly.json').then(setTemps); }, []);
  const [smn, setSmn] = useState<any>();
  useEffect(() => { load('climate/smn_hourly_caba.json').then(setSmn).catch(() => setSmn(null)); }, []);
  const smnMax = useMemo(() => {
    if (!smn?.rows?.length) return [];
    const by = new Map<string, any>();
    for (const r of smn.rows) { if (r.temp_c === null) continue; const k = `${r.station}|${r.date}`; const b = by.get(k); if (!b || r.temp_c > b.temp_c) by.set(k, r); }
    return [...by.values()].sort((a, b) => (a.date + a.station).localeCompare(b.date + b.station));
  }, [smn]);

  // play: advance 10 min every 250 ms between sunrise and sunset
  const timer = useRef<number>(undefined);
  useEffect(() => {
    if (!playing || !times?.sunrise) return;
    timer.current = window.setInterval(() => ctx.setMinute(ctx.minute + 10 > (times.sunset ?? 1200) ? Math.ceil(times.sunrise!) : ctx.minute + 10), 250);
    return () => window.clearInterval(timer.current);
  }, [playing, times, ctx]);

  // render raster
  useEffect(() => {
    if (!model) return;
    if (mode === 'instant' && shadow) ctx.showRaster(drawShadow(model, shadow));
    else if (mode === 'cumulative' && st.cumulative) ctx.showRaster(drawHours(model, st.cumulative.hours, st.cumulative.heights));
    else if (mode === 'diff' && st.cumulative && cum2) ctx.showRaster(drawDiff(model, st.cumulative.hours, cum2, st.cumulative.heights));
    else ctx.showRaster(undefined);
  }, [ctx.map, model, mode, shadow, st.cumulative, cum2]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => ctx.showRaster(undefined), []); // eslint-disable-line react-hooks/exhaustive-deps

  // optional: colour walkways by sun fraction at this instant
  useEffect(() => {
    if (!ctx.map || !model || !ctx.edgeSun) return;
    if (!colorNet) { ctx.map.setLayoutProperty('network', 'visibility', 'none'); return; }
    const g = model.graph; const es2 = ctx.edgeSun;
    const feats = Array.from({ length: g.eA.length }, (_, e) => ({ type: 'Feature', geometry: { type: 'LineString', coordinates: [g.lonlat[g.eA[e]], g.lonlat[g.eB[e]]] }, properties: { _color: Number.isNaN(es2[e]) ? '#bdbdbd' : `rgb(${Math.round(60 + 190 * es2[e])},${Math.round(90 + 60 * es2[e])},${Math.round(160 - 120 * es2[e])})` } }));
    setData(ctx.map, 'network', { type: 'FeatureCollection', features: feats });
    ctx.map.setLayoutProperty('network', 'visibility', 'visible');
  }, [ctx.map, model, ctx.edgeSun, colorNet]);

  const runCumulative = async () => {
    if (!model) return;
    setProgress(0);
    const hours = await model.cumulative(date, tau, stepMin, ctx.interventions, p => setProgress(p), ctx.heights);
    if (!active.current) return;
    store.set({ cumulative: { date, tau, stepMin, heights: ctx.heights, hours, computedAt: new Date().toISOString() } });
    setProgress(undefined); setMode('cumulative');
  };
  const runCompare = async () => {
    if (!model) return;
    if (!st.cumulative || st.cumulative.date !== date) await runCumulative();
    setProgress(0);
    setCum2(await model.cumulative(date2, tau, stepMin, ctx.interventions, p => setProgress(p), ctx.heights));
    setProgress(undefined); setMode('diff');
  };

  const shaded = useMemo(() => (model && shadow && !shadow.night ? model.shadedShare(shadow) : NaN), [model, shadow]);
  const unknown = useMemo(() => (model && shadow ? model.unknownShare(shadow) : NaN), [model, shadow]);

  // exposure of public green spaces (mean direct-sun hours) from the cumulative grid
  const exposed = useMemo(() => {
    if (!model || !st.cumulative) return [];
    const g = model.grid, h = st.cumulative.hours;
    const roof = model.roofMask(st.cumulative.heights);
    return model.green.features.filter(f => !/CANTERO/i.test(f.properties.clasificac ?? '')).map(f => {  // road medians are not places people stay
      let s = 0, n = 0;
      const [w, so, e, no] = bbox(f.geometry);
      const [x0, y0] = model.proj.toXY([w, so]), [x1, y1] = model.proj.toXY([e, no]);
      for (let r = Math.max(0, Math.floor((y0 - g.y0) / g.cell)); r <= Math.min(g.ny - 1, Math.floor((y1 - g.y0) / g.cell)); r++)
        for (let c = Math.max(0, Math.floor((x0 - g.x0) / g.cell)); c <= Math.min(g.nx - 1, Math.floor((x1 - g.x0) / g.cell)); c++) {
          const i = r * g.nx + c; if (roof[i] || Number.isNaN(h[i])) continue;
          const ll = model.proj.toLonLat([g.x0 + (c + 0.5) * g.cell, g.y0 + (r + 0.5) * g.cell]);
          if (pointInGeometry(ll, f.geometry)) { s += h[i]; n++; }
        }
      return { name: f.properties.nombre ?? '—', type: f.properties.clasificac, hours: n ? s / n : NaN, areaM2: n * g.cell * g.cell, ll: f.properties._centroid };
    }).filter(x => x.areaM2 > 50 && Number.isFinite(x.hours)).sort((a, b) => b.hours - a.hours).slice(0, 12);
  }, [model, st.cumulative]);

  if (!model) return <div><h2>{ctx.t('heat')}</h2></div>;
  const sp = shadow?.sunPos;
  return <div>
    <h2>{ctx.t('heat')}</h2>
    <p className="lede">{es ? 'Vea dónde llega el sol y dónde hay sombra en el área de estudio. Cambie la hora para explorar el día. Esto estima luz solar directa, no temperatura ni confort térmico.' : 'See where sunlight and shade fall in the study area. Change the time to explore the day. This estimates direct sunlight, not temperature or how hot it feels.'}</p>
    <details className="method-note"><summary>{es ? 'Cómo se calcula' : 'How this is calculated'}</summary><p>{es ? `Se proyectan edificios y copas de árboles según la posición solar sobre celdas de ${model.meta.shadow_cell_m} m, suponiendo cielo despejado. Las alturas estimadas y supuestas afectan los resultados.` : `Buildings and tree crowns cast shadows onto ${model.meta.shadow_cell_m} m cells using the sun’s position, assuming clear skies. Estimated and assumed heights affect the results.`}</p></details>
    <Section title={es ? 'Fecha y hora (America/Argentina/Buenos_Aires)' : 'Date & time (America/Argentina/Buenos_Aires)'}>
      <div className="row"><label>{ctx.t('date')} <input type="date" value={date} onChange={e => ctx.setDate(e.target.value)} /></label>
        <button onClick={() => setPlaying(!playing)}>{playing ? ctx.t('pause') : `▶ ${ctx.t('play')}`}</button></div>
      <label className="slider">{ctx.t('time')}: <b>{fmtMinutes(minute)}</b>
        <input type="range" min={0} max={1439} step={5} value={minute} onChange={e => ctx.setMinute(+e.target.value)} aria-label={ctx.t('time')} /></label>
      {sp && <dl className="kv small">
        <dt>{ctx.t('sunAlt')}</dt><dd>{fmt(sp.altitude, lang, 1)}°</dd>
        <dt>{ctx.t('sunAz')}</dt><dd>{fmt(sp.azimuth, lang, 1)}° {es ? '(desde el norte, horario)' : '(from north, clockwise)'}</dd>
        <dt>{ctx.t('sunrise')} / {ctx.t('sunset')}</dt><dd>{times?.sunrise ? fmtMinutes(times.sunrise) : '—'} / {times?.sunset ? fmtMinutes(times.sunset) : '—'}</dd>
      </dl>}
      <label className="slider">{ctx.t('transmissivity')}: <b>{tau.toFixed(2)}</b> <Badge kind="modelled" lang={lang} />
        <input type="range" min={0} max={0.6} step={0.05} value={tau} onChange={e => ctx.setTau(+e.target.value)} /></label>
      <Src>{es ? 'Fracción del haz directo que atraviesa la copa. Supuesto por defecto 0,25 (rango típico de copas con hojas: aprox. 0,05–0,4); no medido en Buenos Aires.' : 'Fraction of the direct beam passing through a crown. Default assumption 0.25 (typical leaf-on range ≈0.05–0.4); not measured in Buenos Aires.'}</Src>
      <HeightControls ctx={ctx} />
    </Section>
    <Section title={es ? 'Vista' : 'View'}>
      <div className="seg wide">
        <button aria-pressed={mode === 'instant'} onClick={() => setMode('instant')}>{ctx.t('shadows')}</button>
        <button aria-pressed={mode === 'cumulative'} onClick={() => (st.cumulative?.date === date ? setMode('cumulative') : runCumulative())}>{ctx.t('cumulative')}</button>
        <button aria-pressed={mode === 'diff'} onClick={runCompare}>{ctx.t('compare')}</button>
      </div>
      <div className="row">
        <label>{es ? 'Paso' : 'Step'} <select value={stepMin} onChange={e => setStepMin(+e.target.value)}><option value={15}>15 min</option><option value={30}>30 min</option><option value={60}>60 min</option></select></label>
        <button onClick={runCumulative}>{ctx.t('compute')}</button>
        <label>{es ? 'vs.' : 'vs.'} <input type="date" value={date2} onChange={e => setDate2(e.target.value)} /></label>
      </div>
      {progress !== undefined && <progress value={progress} max={1} />}
      {mode === 'instant' && <div className="legend-inline"><i style={{ background: 'rgba(32,48,84,0.7)' }} />{es ? 'sombra (más oscuro = menos sol directo)' : 'shade (darker = less direct sun)'} <i className="hatch" />{es ? 'desconocido' : 'unknown'}</div>}
      {mode === 'cumulative' && st.cumulative && <><Legend ramp={RAMP_SUN_HOURS} unit={es ? `horas de sol directo, ${st.cumulative.date}` : `direct-sun hours, ${st.cumulative.date}`} /><Src>{es ? `Suma de ${st.cumulative.stepMin}-min pasos entre amanecer y atardecer; cielo despejado supuesto (sin nubes).` : `Sum of ${st.cumulative.stepMin}-min steps between sunrise and sunset; clear sky assumed (no clouds).`}</Src></>}
      {mode === 'diff' && cum2 && <Src>{es ? `Rojo: más horas de sol el ${date2} que el ${date}; azul: menos.` : `Red: more sun hours on ${date2} than on ${date}; blue: fewer.`}</Src>}
      <label className="check"><input type="checkbox" checked={colorNet} onChange={e => setColorNet(e.target.checked)} /> {es ? 'Colorear veredas/calles por sol directo (instante)' : 'Colour walkways by direct sun (instant)'}</label>
    </Section>
    <Section title={es ? 'Indicadores del instante' : 'Instant indicators'} aside={<Badge kind="modelled" lang={lang} />}>
      <dl className="kv"><dt>{ctx.t('shadedShare')}</dt><dd>{shadow?.night ? (es ? 'noche' : 'night') : pct(shaded, lang)}<small className="warn-text">{heightNote(ctx)}</small></dd>
        <dt>{es ? 'Área del polígono con exposición desconocida (envolventes sin altura)' : 'Polygon area with unknown exposure (height-unknown envelopes)'}</dt><dd>{pct(unknown, lang)}</dd></dl>
      <Src>{es ? 'Suelo no techado de exposición conocida dentro del polígono, ponderado por (1 − fracción de sol). El suelo de exposición desconocida se excluye y se informa aparte.' : 'Unroofed ground of known exposure inside the polygon, weighted by (1 − sun fraction). Unknown-exposure ground is excluded and reported separately.'}</Src>
    </Section>
    {exposed.length > 0 && <Section title={es ? 'Plazas y parques más expuestos (horas de sol directo, sin canteros centrales)' : 'Most exposed squares and parks (direct-sun hours; road medians excluded)'}>
      <ol className="rank">{exposed.map((x, i) => <li key={i}><button className="link" onClick={() => ctx.flyTo(x.ll, 17.5)}>{x.name}</button> <small>{x.type}</small> <b>{fmt(x.hours, lang, 1)} h</b></li>)}</ol>
    </Section>}
    <Section title={es ? 'Capas ambientales' : 'Environmental layers'}>
      <ul className="status-list">
        <li><Badge kind="observed" lang={lang} /> {es ? 'Temperatura mensual (serie de la Ciudad, IDECBA) — abajo' : 'Monthly temperature (city series, IDECBA) — below'}</li>
        <li><Badge kind="observed" lang={lang} /> {es ? 'SMN horario: Observatorio y Aeroparque (script smn_hourly.py). Dos estaciones: no describe variación intraurbana.' : 'SMN hourly: Observatorio & Aeroparque (smn_hourly.py). Two stations: cannot describe intra-urban variation.'}</li>
        {smn === null && <li className="small">{es ? 'SMN: archivo no generado (correr smn_hourly.py).' : 'SMN: file not generated (run smn_hourly.py).'}</li>}
        {smnMax.length > 0 && <li><table className="tbl small"><thead><tr><th>{es ? 'Fecha' : 'Date'}</th><th>{es ? 'Estación' : 'Station'}</th><th>{es ? 'Máx. aire' : 'Max air'} °C</th><th>{es ? 'Hora' : 'Hour'}</th><th>HR %</th></tr></thead>
          <tbody>{smnMax.map((r: any) => <tr key={r.station + r.date}><td>{r.date}</td><td>{r.station === 'AEROPARQUE AERO' ? 'Aeroparque' : 'Observatorio'}</td><td>{fmt(r.temp_c, lang, 1)}</td><td>{String(r.hour_local).padStart(2, '0')}:00</td><td>{r.rh_pct ?? '—'}</td></tr>)}</tbody></table>
          <Src>{es ? `Observación puntual SMN (datohorario), ${smn.missing_dates.length} fechas faltantes. No representa la temperatura de cada barrio.` : `SMN point observations (datohorario), ${smn.missing_dates.length} missing dates. Does not represent the temperature in each neighborhood.`}</Src></li>}
        <li><Badge kind="missing" lang={lang} /> {es ? 'Sensores Barrio 20 (temperatura/humedad): pedido de datos' : 'Barrio 20 sensors (temperature/humidity): data request'}</li>
        <li><Badge kind="remote_sensing" lang={lang} /> {es ? 'Landsat LST / Sentinel-2 NDVI: script opcional no ejecutado. LST ≠ temperatura del aire.' : 'Landsat LST / Sentinel-2 NDVI: optional script not run. LST ≠ air temperature.'}</li>
        <li><Badge kind="missing" lang={lang} /> {es ? 'Alertas por calor SMN: sin feed público verificado' : 'SMN heat alerts: no verified public feed'}</li>
      </ul>
      {temps && <TempChart rows={temps.rows} lang={lang} />}
    </Section>
  </div>;
}

function bbox(g: any): [number, number, number, number] {
  let w = Infinity, s = Infinity, e = -Infinity, n = -Infinity;
  const walk = (c: any) => { if (typeof c[0] === 'number') { w = Math.min(w, c[0]); e = Math.max(e, c[0]); s = Math.min(s, c[1]); n = Math.max(n, c[1]); } else c.forEach(walk); };
  walk(g.coordinates);
  return [w, s, e, n];
}

function TempChart({ rows, lang }: { rows: any[]; lang: 'es' | 'en' }) {
  // Summer (DJF) mean of monthly maximum temperature by year — observed, one station series.
  const byYear = new Map<number, number[]>();
  for (const r of rows) { const m = +r.mes, y = m === 12 ? +r.anio + 1 : +r.anio; if ([12, 1, 2].includes(m) && r.temperatura_maxima) (byYear.get(y) ?? byYear.set(y, []).get(y)!).push(+r.temperatura_maxima); }
  const pts = [...byYear].filter(([, v]) => v.length === 3).map(([y, v]) => [y, v.reduce((a, b) => a + b) / 3] as const).sort((a, b) => a[0] - b[0]);
  if (pts.length < 2) return null;
  const W = 300, H = 110, x0 = pts[0][0], x1 = pts[pts.length - 1][0];
  const lo = Math.floor(Math.min(...pts.map(p => p[1]))), hi = Math.ceil(Math.max(...pts.map(p => p[1])));
  const X = (x: number) => 28 + ((x - x0) / (x1 - x0)) * (W - 36), Y = (v: number) => 8 + (1 - (v - lo) / (hi - lo)) * (H - 26);
  return <figure className="chart">
    <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label="Summer mean monthly maximum temperature">
      <line x1={28} x2={W - 8} y1={H - 18} y2={H - 18} stroke="#bbb" />
      {[lo, hi].map(v => <text key={v} x={2} y={Y(v) + 3} fontSize={9} fill="#666">{v}°</text>)}
      {[x0, x1].map(v => <text key={v} x={X(v) - 10} y={H - 5} fontSize={9} fill="#666">{v}</text>)}
      <polyline fill="none" stroke="#c0563c" strokeWidth={1.6} points={pts.map(([x, v]) => `${X(x)},${Y(v)}`).join(' ')} />
    </svg>
    <figcaption>{lang === 'es' ? 'Media estival (DEF) de la máxima mensual, °C. Serie de la Ciudad (IDECBA, archivo hasta 2020). Un solo punto: no es un mapa de calor.' : 'Summer (DJF) mean of monthly maximum, °C. City series (IDECBA, file to 2020). Single point: not a heat map.'}</figcaption>
  </figure>;
}

/** Envelopes with no surveyed height: satellite estimate (default on) and an explicit assumption for the rest. */
export function HeightControls({ ctx }: { ctx: Ctx }) {
  const { model, lang } = ctx; const es = lang === 'es';
  if (!model) return null;
  const nEst = model.estPrisms.length, nNone = model.unknownRings.length;
  if (nEst + nNone === 0) return null;
  const remaining = nNone + (ctx.useEst ? 0 : nEst);
  return <div className="warn">
    <b>{es ? `${fmt(nEst + nNone, lang)} envolventes sin altura relevada` : `${fmt(nEst + nNone, lang)} building envelopes have no surveyed height`}</b>
    <p className="small">{es ? 'El relevamiento NHT 2013/2017 trae altura 0 para estas envolventes de barrios populares.' : 'The NHT 2013/2017 survey has height 0 for these informal-settlement envelopes.'}</p>
    {nEst > 0 && <label className="check"><input type="checkbox" checked={ctx.useEst} onChange={e => ctx.setUseEst(e.target.checked)} />
      {es ? ` Usar ESTIMACIÓN satelital para ${fmt(nEst, lang)} (Google Open Buildings 2.5D, 2023)` : ` Use satellite ESTIMATE for ${fmt(nEst, lang)} (Google Open Buildings 2.5D, 2023)`} <Badge kind="modelled" lang={lang} /></label>}
    {nEst > 0 && ctx.useEst && <p className="small">{es ? 'Mediana de la altura estimada por modelo dentro de cada envolvente. Error medio publicado ≈1,5 m, no validado en América Latina. Violeta en el mapa.' : 'Median of the model-estimated height inside each envelope. Published mean error ≈1.5 m, not validated in Latin America. Violet on the map.'}</p>}
    {remaining > 0 && <label>{es ? `Altura supuesta para las ${fmt(remaining, lang)} restantes` : `Assumed height for the remaining ${fmt(remaining, lang)}`} <select value={ctx.assumedHeight} onChange={e => ctx.setAssumedHeight(+e.target.value)}>
      <option value={0}>{es ? 'Ninguna — mostrar como desconocida' : 'None — show as unknown'}</option>
      {[3, 6, 9].map(h => <option key={h} value={h}>{h} m ({es ? 'supuesto' : 'assumption'}{h === 6 ? (es ? ', por defecto' : ', default') : ''})</option>)}
    </select></label>}
    {remaining > 0 && <p className="small">{ctx.assumedHeight > 0
      ? (es ? `SUPUESTO: extruidas a ${ctx.assumedHeight} m (ámbar). No usar como evidencia.` : `ASSUMPTION: extruded to ${ctx.assumedHeight} m (amber). Do not use as evidence.`)
      : (es ? 'El suelo bajo esas envolventes se muestra rayado (exposición desconocida) y sus sombras faltan: el sol cercano está sobreestimado.' : 'Ground under these envelopes is hatched (exposure unknown) and their shadows are missing, so nearby sun is over-estimated.')}</p>}
  </div>;
}

/** Short label for any figure that depends on estimated or assumed heights ('' when none apply). */
export function heightNote(ctx: Ctx, hc = ctx.heights): string {
  const m = ctx.model; const es = ctx.lang === 'es';
  if (!m) return '';
  const parts: string[] = [];
  if (hc.est && m.estPrisms.length) parts.push(es ? `${m.estPrisms.length} alturas ESTIMADAS por satélite` : `${m.estPrisms.length} satellite-ESTIMATED heights`);
  const rem = m.unknownRings.length + (hc.est ? 0 : m.estPrisms.length);
  if (rem && hc.assumed > 0) parts.push(es ? `${rem} a altura SUPUESTA de ${hc.assumed} m` : `${rem} at an ASSUMED ${hc.assumed} m`);
  if (rem && hc.assumed <= 0) parts.push(es ? `${rem} sin altura (desconocido)` : `${rem} without height (unknown)`);
  return parts.length ? ` (${parts.join('; ')})` : '';
}
