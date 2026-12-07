import { useEffect, useMemo, useState } from 'react';
import { SPEEDS, type Ctx } from '../ctx';
import { setData } from '../map';
import { greedyMaxCoverage, type Candidate, type RankedCandidate } from '../lib/coverage';
import { Badge, Section, Src, download, fmt, pct } from './common';

export const OUTREACH = ['not_contacted', 'contacted', 'interested', 'under_discussion', 'confirmed', 'declined'] as const;
const OUT_LABEL: Record<string, [string, string]> = {
  not_contacted: ['No contactado', 'Not contacted'], contacted: ['Contactado', 'Contacted'], interested: ['Interesado', 'Interested'],
  under_discussion: ['En conversación', 'Under discussion'], confirmed: ['Participante confirmado', 'Confirmed participant'], declined: ['Declinó', 'Declined'],
};

export function PartnersPanel({ ctx }: { ctx: Ctx }) {
  const { model, lang, map, speed } = ctx;
  const es = lang === 'es';
  const cats = useMemo(() => [...new Set(model?.partners.features.map(f => f.properties.category) ?? [])].sort(), [model]);
  const [sel, setSel] = useState<string[]>(['supermarket', 'pharmacy', 'mall', 'department_store']);
  const [k, setK] = useState(5);
  const [minutes, setMinutes] = useState(10);
  const [vw, setVw] = useState(1);
  const [hoursKnown, setHoursKnown] = useState(false);
  const [target, setTarget] = useState<'pilot' | 'detail'>('pilot');
  const [ranked, setRanked] = useState<RankedCandidate[]>();
  const v = SPEEDS[speed].v;

  const partners = useMemo(() => model ? { ...model.partners, features: model.partners.features.map(f => ({ ...f, properties: { ...f.properties, outreach_status: ctx.outreach[f.properties.pid] ?? 'not_contacted' } as Record<string, any> })) } : undefined, [model, ctx.outreach]);
  useEffect(() => { if (map && partners) setData(map, 'partners', partners); }, [map, partners]);

  const run = () => {
    if (!model || !partners) return;
    const base = model.access(model.facilities('cooling', { availability: 'all', day: 0, minute: 0 }, ctx.interventions).list, v);
    const cands: Candidate[] = partners.features
      .filter(f => sel.includes(f.properties.category) && (!hoursKnown || f.properties.opening_hours) && f.properties.outreach_status !== 'declined')
      .map(f => ({ id: f.properties.pid, ll: f.geometry.coordinates, name: f.properties.name, category: f.properties.category }));
    const inArea = target === 'pilot' ? (c: any) => model.inPilot(c.ll) : undefined;
    const r = greedyMaxCoverage(model.graph, model.cells, base.minutes, cands, { minutes, speed: v, k, vulnerabilityWeight: vw, inArea });
    setRanked(r.ranked);
  };
  useEffect(() => { setRanked(undefined); }, [sel, k, minutes, vw, hoursKnown, target, v]);

  const exportCsv = () => {
    if (!partners) return;
    const rows = [['pid', 'name', 'chain', 'category', 'lat', 'lon', 'opening_hours', 'opening_hours_status', 'partnership_types', 'outreach_status', 'verification', 'source', 'rank', 'modelled_gain_pop']];
    const rk = new Map(ranked?.map(r => [r.id, r]) ?? []);
    for (const f of partners.features) { const p = f.properties; const r = rk.get(p.pid); rows.push([p.pid, p.name, p.chain ?? '', p.category, f.geometry.coordinates[1], f.geometry.coordinates[0], p.opening_hours ?? '', p.opening_hours_status, (p.partnership_types ?? []).join('; '), p.outreach_status, p.verification, p.source, r?.rank ?? '', r ? Math.round(r.gain) : ''].map(String)); }
    download('sombra-partner-candidates.csv', rows.map(r => r.map(x => `"${x.replace(/"/g, '""')}"`).join(',')).join('\n'), 'text/csv');
  };

  if (!model || !partners) return <div><h2>{ctx.t('partners')}</h2></div>;
  const byStatus = OUTREACH.map(s => [s, partners.features.filter(f => f.properties.outreach_status === s).length] as const);
  return <div>
    <h2>{ctx.t('partners')}</h2>
    <p className="lede">{es ? 'Candidatos del sector privado según categoría y ubicación (OSM + BA Data). Una categoría no implica aire acondicionado, acceso libre ni voluntad de participar.' : 'Private-sector candidates by category and location (OSM + BA Data). A category implies no air conditioning, free access or willingness to participate.'}</p>
    <Section title={es ? 'Optimización de cobertura (máxima cobertura, voraz)' : 'Coverage optimisation (greedy maximum coverage)'} aside={<Badge kind="modelled" lang={lang} />}>
      <label>{ctx.t('categories')}</label>
      <div className="chips">{cats.map(c => <label key={c} className="chip"><input type="checkbox" checked={sel.includes(c)} onChange={e => setSel(e.target.checked ? [...sel, c] : sel.filter(x => x !== c))} />{c} <small>({partners.features.filter(f => f.properties.category === c).length})</small></label>)}</div>
      <div className="grid2">
        <label>{ctx.t('maxPartners')} <input type="number" min={1} max={20} value={k} onChange={e => setK(+e.target.value)} /></label>
        <label>{ctx.t('maxWalk')} <input type="number" min={2} max={30} value={minutes} onChange={e => setMinutes(+e.target.value)} /></label>
        <label>{ctx.t('vulnWeight')} <input type="number" min={0} max={5} step={0.5} value={vw} onChange={e => setVw(+e.target.value)} /></label>
        <label>{ctx.t('area')} <select value={target} onChange={e => setTarget(e.target.value as any)}><option value="pilot">{es ? 'Área seleccionada' : 'Selected area'}</option><option value="detail">{es ? 'Área de detalle' : 'Detail area'}</option></select></label>
      </div>
      <label className="check"><input type="checkbox" checked={hoursKnown} onChange={e => setHoursKnown(e.target.checked)} /> {es ? 'Solo con horario mapeado (OSM, sin verificar)' : 'Only with mapped hours (OSM, unverified)'}</label>
      <p className="src">{es ? `Velocidad: ${SPEEDS[speed].es}. Población objetivo: residentes ${model.popYear} modelados.` : `Speed: ${SPEEDS[speed].en}. Target population: modelled ${model.popYear} residents.`}</p>
      <button className="primary" onClick={run}>{ctx.t('run')}</button>
      {ranked && <>
        <ol className="rank">{ranked.map(r => <li key={r.id}>
          <div><button className="link" onClick={() => ctx.flyTo(r.ll, 17.5)}>{r.name}</button> <small>{r.category}</small> <Badge kind="hypothetical" lang={lang} /></div>
          <div className="small">+{fmt(r.gain, lang)} {ctx.t('people')} · {es ? 'solapamiento' : 'overlap'} {pct(r.overlapShare, lang)}</div>
          <p className="src">{r.explanation}</p>
          <button className="mini" onClick={() => ctx.pushIntervention({ id: `iv-${Date.now()}`, kind: 'partner', ll: r.ll, label: r.name, pid: r.id })}>{es ? '→ probar en simulador' : '→ test in simulator'}</button>
        </li>)}</ol>
        {ranked.length === 0 && <p>{es ? 'Ningún candidato agrega cobertura con estos parámetros.' : 'No candidate adds coverage with these parameters.'}</p>}
        <Src>{es ? 'Ganancia marginal = residentes modelados que pasan a estar a ≤ X min de un recurso, descontando los ya cubiertos por refugios existentes y por socios elegidos antes (algoritmo voraz, aproximación (1−1/e)). Pondera por NBI si el peso > 0. Supone que el socio ofrecería acceso — hipótesis a verificar.' : 'Marginal gain = modelled residents newly within ≤ X min of a resource, net of those already covered by existing refuges and earlier picks (greedy, (1−1/e) approximation). NBI-weighted if weight > 0. Assumes the partner would offer access — a hypothesis to verify.'}</Src>
      </>}
    </Section>
    <Section title={ctx.t('outreach')}>
      <ul className="status-counts">{byStatus.map(([s, n]) => <li key={s}><span>{OUT_LABEL[s][es ? 0 : 1]}</span><b>{n}</b></li>)}</ul>
      <div className="tracker">{partners.features.filter(f => f.properties.outreach_status !== 'not_contacted' || ranked?.some(r => r.id === f.properties.pid)).map(f => <div key={f.properties.pid} className="tr-row">
        <button className="link" onClick={() => ctx.flyTo(f.geometry.coordinates, 17.5)}>{f.properties.name}</button>
        <select value={f.properties.outreach_status} onChange={e => ctx.setOutreach(f.properties.pid, e.target.value)}>{OUTREACH.map(s => <option key={s} value={s}>{OUT_LABEL[s][es ? 0 : 1]}</option>)}</select>
      </div>)}</div>
      <Src>{es ? 'Se guarda en este navegador (localStorage). Solo «Participante confirmado» se dibuja relleno; el resto, hueco (hipotético).' : 'Stored in this browser (localStorage). Only “Confirmed participant” is drawn filled; others hollow (hypothetical).'}</Src>
      <button onClick={exportCsv}>{ctx.t('download')} CSV</button>
    </Section>
  </div>;
}
