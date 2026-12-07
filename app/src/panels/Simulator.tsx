import { useEffect, useMemo, useState } from 'react';
import { SPEEDS, type Ctx } from '../ctx';
import type { Intervention } from '../model';
import { RAMP_MINUTES, rampColor, setData } from '../map';
import { fmtMinutes } from '../lib/solar';
import { useStore } from '../store';
import { summarise } from '../lib/routing';
import { Badge, Section, Src, download, fmt, pct } from './common';

type Tool = 'cooling' | 'hydration' | 'partner' | 'tree' | 'shade' | 'hours' | undefined;
type Saved = { areaId?: string; name: string; interventions: Intervention[]; costs: Record<string, { amount: string; source: string }>; savedAt: string };
const KEY = 'sombra.scenarios';

export function SimPanel({ ctx }: { ctx: Ctx }) {
  const { model, lang, map, speed, date, minute, tau } = ctx;
  const es = lang === 'es';
  const st = useStore();
  const [tool, setTool] = useState<Tool>();
  const [threshold, setThreshold] = useState(10);
  const [tree, setTree] = useState({ h: 8, r: 3, tau: 0.25 });
  const [shade, setShade] = useState({ size: 6, h: 3, tau: 0.1 });
  const [costs, setCosts] = useState<Record<string, { amount: string; source: string }>>({});
  const [saved, setSaved] = useState<Saved[]>(() => JSON.parse(localStorage.getItem(KEY) ?? '[]'));
  const areaSaved = saved.filter(s => (s.areaId ?? 'barrio-20') === model?.meta.id);
  const [compareWith, setCompareWith] = useState<string>('');
  const v = SPEEDS[speed].v;

  useEffect(() => {
    if (!tool || tool === 'hours' || !model) { ctx.setMapClick(undefined); return; }
    ctx.setMapClick(ll => {
      const id = `iv-${Date.now()}`;
      if (tool === 'cooling') ctx.pushIntervention({ id, kind: 'cooling', ll, label: es ? 'Refugio hipotético' : 'Hypothetical refuge' });
      if (tool === 'hydration') ctx.pushIntervention({ id, kind: 'hydration', ll, label: es ? 'Punto de hidratación hipotético' : 'Hypothetical hydration point' });
      if (tool === 'tree') ctx.pushIntervention({ id, kind: 'tree', ll, label: es ? 'Árbol propuesto' : 'Proposed tree', ...tree });
      if (tool === 'shade') ctx.pushIntervention({ id, kind: 'shade', ll, label: es ? 'Estructura de sombra propuesta' : 'Proposed shade structure', ...shade });
      if (tool === 'partner') {
        let best: any, bd = Infinity;
        for (const f of model.partners.features) { const [x, y] = model.proj.toXY(f.geometry.coordinates); const [px, py] = model.proj.toXY(ll); const d = Math.hypot(x - px, y - py); if (d < bd) { bd = d; best = f; } }
        if (best && bd < 80) ctx.pushIntervention({ id, kind: 'partner', ll: best.geometry.coordinates, label: best.properties.name, pid: best.properties.pid });
      }
    });
    return () => ctx.setMapClick(undefined);
  }, [tool, tree, shade, model, es]); // eslint-disable-line react-hooks/exhaustive-deps

  const evaluate = (iv: Intervention[]) => {
    if (!model) return undefined;
    const f = { availability: 'all' as const, day: 0, minute: 0 };
    const cool = model.access(model.facilities('cooling', f, iv).list, v);
    const water = model.access(model.facilities('hydration', f, iv).list, v);
    const sh = model.shadow(date, minute, tau, iv, ctx.heights);
    const statsC = cool.statsPilot, statsW = water.statsPilot;
    let routeSun: number | undefined;
    if (st.route) { const es2 = model.edgeSun(sh.sun); const r = st.route.routes.balanced; const from = model.graph.nearest(model.proj.toXY(st.route.origin), 200); if (from) routeSun = summarise(model.graph, from.node, r.edges, es2, v, 'balanced', r.lambda).sunMin; }
    return { cool, water, statsC, statsW, shaded: sh.night ? NaN : model.shadedShare(sh), routeSun };
  };
  const baseline = useMemo(() => evaluate([]), [model, v, date, minute, tau, st.route]); // eslint-disable-line react-hooks/exhaustive-deps
  const scenario = useMemo(() => evaluate(ctx.interventions), [model, v, date, minute, tau, ctx.interventions, st.route]); // eslint-disable-line react-hooks/exhaustive-deps
  const other = useMemo(() => { const s = areaSaved.find(x => x.name === compareWith); return s ? evaluate(s.interventions) : undefined; }, [compareWith, saved, model, v, date, minute, tau]); // eslint-disable-line react-hooks/exhaustive-deps

  // map: cells coloured by walking-time improvement (minutes saved), grey if none
  useEffect(() => {
    if (!map || !model || !baseline || !scenario) return;
    setData(map, 'cells', { type: 'FeatureCollection', features: model.cells.map((c, i) => {
      const b = baseline.cool.minutes[i], s = scenario.cool.minutes[i];
      const saved = Number.isFinite(b) && Number.isFinite(s) ? b - s : 0;
      return { type: 'Feature', geometry: { type: 'Point', coordinates: c.ll }, properties: { _color: saved > 0.25 ? rampColor(RAMP_MINUTES, Math.max(0, 20 - saved * 2)) : 'rgba(150,150,150,0.35)', minutes_saved: Math.round(saved * 10) / 10, pop: c.pop } };
    }) });
  }, [map, model, baseline, scenario]);

  // keep shadow raster showing in simulator (instant)
  useEffect(() => { if (model && ctx.shadow) import('../raster').then(m => ctx.showRaster(m.drawShadow(model, ctx.shadow!))); }, [ctx.map, model, ctx.shadow]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => () => ctx.showRaster(undefined), []); // eslint-disable-line react-hooks/exhaustive-deps

  const saveScenario = () => {
    const name = prompt(es ? 'Nombre del escenario' : 'Scenario name', `${es ? 'Escenario' : 'Scenario'} ${saved.length + 1}`);
    if (!name) return;
    const next = [...saved.filter(s => s.name !== name || (s.areaId ?? 'barrio-20') !== model?.meta.id), { areaId: model?.meta.id, name, interventions: ctx.interventions, costs, savedAt: new Date().toISOString() }];
    setSaved(next); localStorage.setItem(KEY, JSON.stringify(next));
  };
  const loadScenario = (s: Saved) => { ctx.setInterventions(s.interventions); setCosts(s.costs ?? {}); };
  const hoursCandidates = useMemo(() => model?.refuges.features.filter(f => f.properties.layer === 'shelter' && model.inDetail(f.geometry.coordinates)) ?? [], [model]);

  if (!model || !baseline || !scenario) return <div><h2>{ctx.t('sim')}</h2></div>;
  const row = (label: string, b: number, s: number, o: number | undefined, f: (x: number) => string, better: 'up' | 'down') => {
    const d = s - b; const good = better === 'up' ? d > 0 : d < 0;
    return <tr><td>{label}</td><td>{f(b)}</td><td>{f(s)}</td><td className={Math.abs(d) < 1e-9 ? '' : good ? 'good' : 'bad'}>{Math.abs(d) < 1e-9 ? '—' : `${d > 0 ? '+' : ''}${f(d)}`}</td>{o !== undefined && <td>{f(o)}</td>}</tr>;
  };
  const T = threshold;
  return <div>
    <h2>{ctx.t('sim')}</h2>
    <p className="lede">{es ? 'Escenarios hipotéticos comparados contra la línea base con los mismos datos y métodos. No se inventan costos ni eficacia de enfriamiento.' : 'Hypothetical scenarios compared with the baseline using the same data and methods. No costs or cooling effectiveness are invented.'}</p>
    <Section title={ctx.t('addTool')}>
      <div className="tools">{(['cooling', 'hydration', 'partner', 'tree', 'shade', 'hours'] as Tool[]).map(x => <button key={x} aria-pressed={tool === x} onClick={() => setTool(tool === x ? undefined : x)}>
        {{ cooling: es ? '❄ Refugio' : '❄ Refuge', hydration: es ? '💧 Hidratación' : '💧 Hydration', partner: es ? '🤝 Socio' : '🤝 Partner', tree: es ? '🌳 Árbol' : '🌳 Tree', shade: es ? '⛱ Sombra' : '⛱ Shade', hours: es ? '🕘 Horario' : '🕘 Hours' }[x!]}</button>)}</div>
      {tool && tool !== 'hours' && <p className="hint">{ctx.t('clickToAdd')}{tool === 'partner' ? (es ? ' (cerca de un candidato)' : ' (near a candidate)') : ''}</p>}
      {tool === 'tree' && <div className="grid2"><label>{es ? 'Altura' : 'Height'} (m)<input type="number" value={tree.h} min={2} max={25} onChange={e => setTree({ ...tree, h: +e.target.value })} /></label><label>{es ? 'Radio de copa' : 'Crown radius'} (m)<input type="number" value={tree.r} min={0.5} max={10} step={0.5} onChange={e => setTree({ ...tree, r: +e.target.value })} /></label><label>τ<input type="number" value={tree.tau} min={0} max={1} step={0.05} onChange={e => setTree({ ...tree, tau: +e.target.value })} /></label></div>}
      {tool === 'shade' && <div className="grid2"><label>{es ? 'Lado' : 'Side'} (m)<input type="number" value={shade.size} min={1} max={40} onChange={e => setShade({ ...shade, size: +e.target.value })} /></label><label>{es ? 'Altura' : 'Height'} (m)<input type="number" value={shade.h} min={2} max={10} onChange={e => setShade({ ...shade, h: +e.target.value })} /></label><label>τ<input type="number" value={shade.tau} min={0} max={1} step={0.05} onChange={e => setShade({ ...shade, tau: +e.target.value })} /></label></div>}
      {tool === 'hours' && <select className="full" value="" onChange={e => { const f = hoursCandidates.find(x => x.properties.id === e.target.value); if (f) ctx.pushIntervention({ id: `iv-${Date.now()}`, kind: 'hours', refugeId: f.properties.id, label: `${es ? 'Horario extendido' : 'Extended hours'}: ${f.properties.name}` }); }}>
        <option value="">{es ? 'Elegir refugio para extender horario…' : 'Choose a refuge to extend hours…'}</option>{hoursCandidates.map(f => <option key={f.properties.id} value={f.properties.id}>{f.properties.name} — {f.properties.hours}</option>)}</select>}
      <div className="row"><button onClick={ctx.undo} disabled={!ctx.canUndo}>↶ {ctx.t('undo')}</button><button onClick={ctx.redo} disabled={!ctx.canRedo}>↷ {ctx.t('redo')}</button><button onClick={() => ctx.setInterventions([])} disabled={!ctx.interventions.length}>{es ? 'Restablecer' : 'Reset'}</button><button onClick={saveScenario} disabled={!ctx.interventions.length}>{ctx.t('save')}</button>
        <button disabled={!ctx.interventions.length} onClick={() => download(`sombra-scenario-${model.meta.id}.json`, JSON.stringify({ pilot: model.meta.id, kind: 'hypothetical scenario', date: ctx.date, minute: ctx.minute, tau: ctx.tau, interventions: ctx.interventions, costs, comparison: Object.fromEntries((['baseline', 'scenario'] as const).map(k => { const r = k === 'baseline' ? baseline : scenario; return [k, { cooling: r.statsC, hydration: r.statsW, shadedShare: r.shaded, routeSunMin: r.routeSun }]; })), exportedAt: new Date().toISOString() }, null, 1), 'application/json')}>JSON</button></div>
    </Section>
    <Section title={`${ctx.t('scenario')} (${ctx.interventions.length})`} aside={<Badge kind="hypothetical" lang={lang} />}>
      <ul className="iv-list">{ctx.interventions.map(x => <li key={x.id}>
        <div><b>{x.label}</b> <small>{x.kind}</small><button className="mini" onClick={() => ctx.setInterventions(ctx.interventions.filter(y => y.id !== x.id))}>×</button></div>
        <div className="grid2"><input placeholder={es ? 'Costo (ARS, manual)' : 'Cost (ARS, manual)'} value={costs[x.id]?.amount ?? ''} onChange={e => setCosts({ ...costs, [x.id]: { amount: e.target.value, source: costs[x.id]?.source ?? '' } })} /><input placeholder={es ? 'Fuente del costo' : 'Cost source'} value={costs[x.id]?.source ?? ''} onChange={e => setCosts({ ...costs, [x.id]: { amount: costs[x.id]?.amount ?? '', source: e.target.value } })} /></div>
      </li>)}</ul>
      {!ctx.interventions.length && <p className="hint">{es ? 'Sin intervenciones: el escenario es igual a la línea base.' : 'No interventions: the scenario equals the baseline.'}</p>}
    </Section>
    <Section title={es ? 'Línea base vs. escenario (área seleccionada)' : 'Baseline vs. scenario (selected area)'} aside={<Badge kind="modelled" lang={lang} />}>
      <div className="row"><label>{es ? 'Umbral' : 'Threshold'} <select value={threshold} onChange={e => setThreshold(+e.target.value)}>{[5, 10, 15, 20].map(t => <option key={t} value={t}>{t} min</option>)}</select></label>
        <label>{es ? 'Comparar con' : 'Compare with'} <select value={compareWith} onChange={e => setCompareWith(e.target.value)}><option value="">—</option>{areaSaved.map(s => <option key={s.name}>{s.name}</option>)}</select></label></div>
      <table className="tbl"><thead><tr><th></th><th>{ctx.t('baseline')}</th><th>{ctx.t('scenario')}</th><th>Δ</th>{other && <th>{compareWith}</th>}</tr></thead><tbody>
        {row(es ? `Pob. ≤${T} min de refugio` : `Pop. ≤${T} min to refuge`, baseline.statsC.byThreshold[T].pop, scenario.statsC.byThreshold[T].pop, other?.statsC.byThreshold[T].pop, x => fmt(x, lang), 'up')}
        {row(es ? `…en hogares con NBI` : `…in UBN households`, baseline.statsC.byThreshold[T].nbiPop, scenario.statsC.byThreshold[T].nbiPop, other?.statsC.byThreshold[T].nbiPop, x => fmt(x, lang), 'up')}
        {row(es ? 'Tiempo medio a refugio (min)' : 'Mean time to refuge (min)', baseline.statsC.meanMin, scenario.statsC.meanMin, other?.statsC.meanMin, x => fmt(x, lang, 1), 'down')}
        {row(es ? `Pob. ≤${T} min de hidratación` : `Pop. ≤${T} min to hydration`, baseline.statsW.byThreshold[T].pop, scenario.statsW.byThreshold[T].pop, other?.statsW.byThreshold[T].pop, x => fmt(x, lang), 'up')}
        {row(`${es ? 'Suelo en sombra (exposición conocida)' : 'Ground in shade (known exposure)'} ${fmtMinutes(minute)}`, baseline.shaded, scenario.shaded, other?.shaded, x => pct(x, lang), 'up')}
        {baseline.routeSun !== undefined && row(es ? 'Min. al sol, ruta equilibrada guardada' : 'Sun min., saved balanced route', baseline.routeSun, scenario.routeSun!, other?.routeSun, x => fmt(x, lang, 1), 'down')}
      </tbody></table>
      <ul className="status-list">
        <li><Badge kind="missing" lang={lang} /> {es ? 'Mejora para personas mayores y niñas/os: requiere edades por radio (no disponibles). Use la velocidad «Persona mayor» como sensibilidad.' : 'Improvement for older adults and children: needs age by radio (unavailable). Use the “Older adult” speed as a sensitivity.'}</li>
      </ul>
      <Src>{es ? `Velocidad ${SPEEDS[speed].es}. Mapa: celdas coloreadas por minutos ahorrados. Se supone que un socio hipotético ofrece refrigeración y agua. La sombra se refiere solo a radiación directa geométrica; no se estiman reducciones de temperatura ni de morbimortalidad.` : `Speed ${SPEEDS[speed].en}. Map: cells coloured by minutes saved. A hypothetical partner is assumed to offer both cooling and drinking water. Shade refers to geometric direct beam only; no temperature, morbidity or mortality reductions are estimated.`}</Src>
    </Section>
    {saved.length > 0 && <Section title={es ? 'Escenarios guardados' : 'Saved scenarios'}>
      <ul className="iv-list">{areaSaved.map(s => <li key={s.name}><div><b>{s.name}</b> <small>{s.interventions.length} · {s.savedAt.slice(0, 10)}</small><button className="mini" onClick={() => loadScenario(s)}>{es ? 'Cargar' : 'Load'}</button><button className="mini" onClick={() => { const n = saved.filter(x => x !== s); setSaved(n); localStorage.setItem(KEY, JSON.stringify(n)); }}>×</button></div></li>)}</ul>
    </Section>}
  </div>;
}
