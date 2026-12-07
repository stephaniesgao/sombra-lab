import type { Ctx } from '../ctx';
import { Badge } from './common';

const HIDE = new Set(['_color', '_indicator', '_displayValue', '_centroid', 'lat_original', 'lon_original', 'latitude', 'longitude', 'number']);
const LAYER_NAME: Record<string, [string, string]> = {
  refuges: ['Refugio / bebedero (SOMBRA)', 'Refuge / fountain (SOMBRA)'], 'drinking-water': ['Agua potable (OSM)', 'Drinking water (OSM)'], partners: ['Socio potencial', 'Potential partner'],
  inst: ['Institución', 'Institution'], bus: ['Parada de colectivo', 'Bus stop'], 'trees-canopy': ['Árbol', 'Tree'], 'buildings-3d': ['Volumen edificado', 'Building volume'],
  'census-fill': ['Radio censal', 'Census radio'], 'bp-fill': ['Barrio popular', 'Informal neighbourhood'], iv: ['Intervención hipotética', 'Hypothetical intervention'],
};

export function InfoPanel({ ctx }: { ctx: Ctx }) {
  const s = ctx.selected;
  if (!s) return null;
  const es = ctx.lang === 'es';
  const p = { ...s.props };
  for (const k of Object.keys(p)) { const v = p[k]; if (typeof v === 'string' && /^[[{]/.test(v)) { try { p[k] = JSON.parse(v); } catch { /* keep */ } } }
  const kind = s.layer === 'partners' ? (p.outreach_status === 'confirmed' ? 'observed' : 'hypothetical') : s.layer === 'iv' ? 'hypothetical' : s.layer === 'refuges' || s.layer === 'drinking-water' ? 'unverified' : s.layer === 'trees-canopy' ? 'modelled' : s.layer === 'census-fill' ? 'historical' : 'observed';
  const show = (v: any) => v === null || v === undefined || v === '' ? <em className="unknown">{es ? 'desconocido' : 'unknown'}</em> : typeof v === 'object' ? <code>{JSON.stringify(v)}</code> : String(v);
  return <aside className="info" aria-label="Selected object">
    <header><div><small>{(LAYER_NAME[s.layer] ?? [s.layer, s.layer])[es ? 0 : 1]}</small><h3>{p.name ?? p.label ?? p.nombre ?? p.sp ?? (s.layer === 'buildings-3d' ? `${p.h} m` : '')}</h3></div><button onClick={() => ctx.select(undefined)} aria-label={ctx.t('close')}>×</button></header>
    <Badge kind={kind as any} lang={ctx.lang} />
    {p.height_status === 'needs_review' && <p className="alert">{es ? `Altura original ${p.h_raw} m pendiente de verificación. Se muestra plana; no se usa como altura medida en el análisis.` : `Source height ${p.h_raw} m needs verification. Shown flat; not used as a measured analysis height.`}</p>}
    {s.layer === 'census-fill' && <div className="note"><strong>{p._indicator}</strong><p>{p._displayValue}</p><p>{es ? 'Valor agregado de todo el radio censal. No describe este punto, edificio, parque ni lago; no es un riesgo individual de salud.' : 'An aggregate for the entire census area. It does not describe this point, building, park, or lake, and is not an individual health-risk score.'}</p></div>}
    {s.layer === 'buildings-3d' && <p className="src">{p.src === 'nht2017' ? (es ? `Envolvente de núcleo habitacional, altura ${p.yr}. No es un edificio individual.` : `Housing-core envelope, height from ${p.yr}. Not an individual building.`) : (es ? 'Volumen por fotogrametría (Tejido Urbano, datos ≤2021). Altura física, no la permitida.' : 'Photogrammetric volume (Tejido Urbano, data ≤2021). Physical height, not permitted height.')}</p>}
    {s.layer === 'trees-canopy' && <p className="src">{es ? 'Diámetro de copa ESTIMADO a partir del DAP (no medido).' : 'Crown diameter ESTIMATED from DBH (not measured).'}</p>}
    {s.layer === 'partners' && <p className="src warn">{es ? 'Candidato: no implica disposición a participar, aire acondicionado ni acceso público.' : 'Candidate only: implies no willingness to participate, air conditioning or public access.'}</p>}
    {s.layer === 'refuges' && <p className="src warn">{es ? 'Listado en el mapa de la Ciudad; abierto, designación vigente y enfriamiento no verificados.' : 'Listed on the City map; opening, current designation and cooling not verified.'}</p>}
    <dl className="props">{Object.entries(p).filter(([k]) => !HIDE.has(k)).map(([k, v]) => <div key={k}><dt>{k}</dt><dd>{show(v)}</dd></div>)}</dl>
    {s.ll && <p className="src">{s.ll[1].toFixed(6)}, {s.ll[0].toFixed(6)}</p>}
  </aside>;
}
