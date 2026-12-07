import { useMemo, useState } from 'react';
import type { Ctx } from '../ctx';
import { Badge, Section, Src, fmt, type Kind } from './common';
import { CAT_COLORS } from '../map';

export type LayerKey = 'buildings' | 'trees' | 'green' | 'barrios' | 'bp' | 'pilot' | 'refuges' | 'water' | 'inst' | 'partners' | 'bus' | 'census' | 'network' | 'cells' | 'iv';
export const DEFAULT_LAYERS: Record<LayerKey, boolean> = {
  buildings: true, trees: true, green: true, barrios: true, bp: true, pilot: true, refuges: true, water: false, inst: false, partners: false, bus: false, census: false, network: false, cells: false, iv: false,
};
const META: Record<LayerKey, { es: string; en: string; kind: Kind; src: string }> = {
  buildings: { es: 'Edificios (altura física)', en: 'Buildings (physical height)', kind: 'observed', src: 'GCBA Tejido ≤2021 · NHT 2013/2017' },
  trees: { es: 'Arbolado de calle (copa estimada)', en: 'Street trees (estimated crown)', kind: 'modelled', src: 'Arbolado lineal 2017-18' },
  green: { es: 'Espacios verdes públicos', en: 'Public green spaces', kind: 'observed', src: 'BA Data 2022' },
  barrios: { es: 'Barrios', en: 'Neighbourhoods', kind: 'observed', src: 'BA Data 2019' },
  bp: { es: 'Barrios populares', en: 'Informal neighbourhoods', kind: 'observed', src: 'BA Data 2020' },
  pilot: { es: 'Límite del área de estudio', en: 'Study-area boundary', kind: 'observed', src: 'BA Data — Barrios / Barrios Populares' },
  refuges: { es: 'Refugios y bebederos SOMBRA', en: 'SOMBRA refuges & fountains', kind: 'unverified', src: 'GCBA map, comp. 2026-10-23' },
  water: { es: 'Agua potable (OSM)', en: 'Drinking water (OSM)', kind: 'unverified', src: 'OSM snapshot' },
  inst: { es: 'Instituciones', en: 'Institutions', kind: 'observed', src: 'BA Data (varios años)' },
  partners: { es: 'Socios potenciales', en: 'Potential partners', kind: 'hypothetical', src: 'OSM + BA Data Farmacias' },
  bus: { es: 'Paradas de colectivo (área)', en: 'Bus stops (study area)', kind: 'historical', src: 'BA Data 2019' },
  census: { es: 'Radios censales', en: 'Census radios', kind: 'historical', src: 'Censo 2010' },
  network: { es: 'Red peatonal', en: 'Pedestrian network', kind: 'observed', src: 'OSM snapshot' },
  cells: { es: 'Población (celdas 25 m)', en: 'Population (25 m cells)', kind: 'modelled', src: 'Censo 2010, dasimétrico' },
  iv: { es: 'Intervenciones', en: 'Interventions', kind: 'hypothetical', src: 'Escenario del usuario' },
};

export function LayerPanel({ ctx, layers, setLayers, emphasised }: { ctx: Ctx; layers: Record<LayerKey, boolean>; setLayers: (f: (l: Record<LayerKey, boolean>) => Record<LayerKey, boolean>) => void; emphasised: LayerKey[] }) {
  const [open, setOpen] = useState(false);
  return <div className={`layer-panel ${open ? 'open' : ''}`}>
    <button className="layer-toggle" aria-expanded={open} onClick={() => setOpen(!open)}>☰ {ctx.t('layers')}</button>
    {open && <ul>{(Object.keys(META) as LayerKey[]).map(k => {
      const forced = emphasised.includes(k);
      return <li key={k}><label><input type="checkbox" checked={layers[k] || forced} disabled={forced} onChange={e => setLayers(l => ({ ...l, [k]: e.target.checked }))} />
        <span>{META[k][ctx.lang]}</span></label><span className="meta"><Badge kind={META[k].kind} lang={ctx.lang} /><small>{META[k].src}</small></span></li>;
    })}</ul>}
  </div>;
}

export function ExplorePanel({ ctx }: { ctx: Ctx }) {
  const { model, lang, refuges } = ctx;
  const stats = useMemo(() => {
    if (!model || !refuges) return undefined;
    const inP = (ll: [number, number]) => model.inPilot(ll);
    const inD = (ll: [number, number]) => model.inDetail(ll);
    const ref = refuges.features.filter(f => inD(f.geometry.coordinates));
    return {
      buildings: model.buildings.features.length,
      nht: model.buildings.features.filter(f => f.properties.src === 'nht2017').length,
      unknownH: model.unknownRings.length,
      trees: model.trees.features.length,
      popPilot: model.cells.filter(c => inP(c.ll)).reduce((s, c) => s + c.pop, 0),
      popDetail: model.cells.reduce((s, c) => s + c.pop, 0),
      shelters: ref.filter(f => f.properties.layer === 'shelter').length,
      fountains: ref.filter(f => f.properties.layer === 'fountain').length,
      inst: model.institutions.features.filter(f => inD(f.geometry.coordinates)).length,
      area: model.meta.area_m2,
    };
  }, [model, refuges]);
  const es = lang === 'es';
  return <div>
    <h2>{ctx.t('explore')}</h2>
    <p className="lede">{es ? 'Explore lugares de refugio, edificios y árboles. Use «Ir al área» para volver al área de estudio y alterne 2D/3D para cambiar la vista. Algunas alturas son estimadas o supuestas; revise la leyenda.' : 'Explore refuge locations, buildings, and trees. Use “Go to area” to return to the study area, and switch between 2D and 3D views. Some heights are estimated or assumed; check the legend.'}</p>
    {stats && <Section title={model!.meta.label[lang]}>
      <dl className="kv">
        <dt>{es ? 'Superficie del área de estudio' : 'Study-area size'}</dt><dd>{fmt(stats.area / 10000, lang, 1)} ha</dd>
        <dt>{es ? 'Edificios y conjuntos mapeados' : 'Mapped buildings and building groups'}</dt><dd>{fmt(stats.buildings, lang)} <small>({fmt(stats.nht, lang)} NHT 2013/17)</small></dd>
        <dt>{es ? 'Conjuntos sin altura medida ni estimada' : 'Building groups without measured or estimated heights'}</dt><dd className={stats.unknownH ? 'warn-text' : ''}>{fmt(stats.unknownH, lang)}</dd>
        <dt>{es ? 'Árboles mapeados (área de detalle)' : 'Mapped trees (detail area)'}</dt><dd>{fmt(stats.trees, lang)}</dd>
        <dt>{es ? `Población estimada (${model?.popYear})` : `Estimated population (${model?.popYear})`} <Badge kind="modelled" lang={lang} /></dt><dd>≈{fmt(stats.popPilot, lang)}</dd>
        <dt>{es ? `Población del área y alrededores (${model?.popYear})` : `Population in area and surroundings (${model?.popYear})`} <Badge kind="modelled" lang={lang} /></dt><dd>≈{fmt(stats.popDetail, lang)}</dd>
        <dt>{es ? 'Refugios / bebederos listados (detalle)' : 'Listed refuges / fountains (detail)'}</dt><dd>{stats.shelters} / {stats.fountains}</dd>
        <dt>{es ? 'Instituciones (detalle)' : 'Institutions (detail)'}</dt><dd>{stats.inst}</dd>
      </dl>
      <Src>{es ? `Población: Censo ${model?.popYear} distribuida por superficie edificada. Es una estimación, no un conteo por edificio; las alturas y árboles provienen de relevamientos históricos.` : `Population: Census ${model?.popYear} distributed by building footprint. This is an estimate, not a building-level count; heights and trees come from historical surveys.`}</Src>
    </Section>}
    <p className="src">{es ? 'En 3D se ocultan fragmentos pequeños y altos que pueden parecer pilares. Las alturas atípicas pendientes de verificación se muestran planas; no se sustituyen por alturas inventadas.' : 'Small, tall geometry fragments are hidden in 3D to reduce pillar artifacts. Unverified height outliers are shown flat; replacement heights are not invented.'}</p>
    <Section title={es ? 'Leyenda' : 'Legend'}>
      <ul className="legend-list">
        <li><i style={{ background: '#2e7d32' }} />{es ? 'Refugio climático listado (sin verificación de campo)' : 'Listed climate refuge (not field-verified)'}</li>
        <li><i style={{ background: '#0288d1' }} />{es ? 'Bebedero listado' : 'Listed fountain location'}</li>
        <li><i style={{ background: '#29b6f6' }} />{es ? 'Agua potable mapeada en OSM' : 'Drinking water mapped in OSM'}</li>
        <li><i className="hollow" style={{ borderColor: '#ef6c00' }} />{es ? 'Socio potencial (hipotético)' : 'Potential partner (hypothetical)'}</li>
        <li><i style={{ background: '#ef6c00' }} />{es ? 'Socio confirmado' : 'Confirmed partner'}</li>
        <li><i style={{ background: '#e0a040', borderRadius: 2 }} />{ctx.assumedHeight > 0 ? (es ? `Envolvente sin altura en la fuente — dibujada a ${ctx.assumedHeight} m (supuesto)` : `Envelope with no height in source — drawn at ${ctx.assumedHeight} m (assumption)`) : (es ? 'Envolvente sin altura en la fuente (se muestra plana)' : 'Envelope with no height in source (shown flat)')}</li>
        <li><i style={{ background: '#d8c9b6', borderRadius: 2 }} />{es ? 'Volumen NHT 2013/17 (altura relevada)' : 'NHT 2013/17 volume (surveyed height)'}</li>
        {Object.entries(CAT_COLORS).map(([k, c]) => <li key={k}><i style={{ background: c }} />{({ health_cesac: ['Centro de salud', 'Community health center'], health_hospital: ['Hospital', 'Hospital'], school: ['Escuela', 'School'], early_childhood: ['Primera infancia', 'Early childhood center'], senior_centre: ['Centro de mayores', 'Senior center'], senior_day_centre: ['Centro de día', 'Senior day center'], library: ['Biblioteca', 'Library'], transit_subte: ['Subte', 'Subway'], transit_rail: ['Tren', 'Train'], transit_bus: ['Colectivo', 'Bus'] } as Record<string, string[]>)[k]?.[es ? 0 : 1] ?? k}</li>)}
        <li><i style={{ background: '#dcdad6' }} />{es ? 'Edificio (Tejido, fotogrametría ≤2021)' : 'Building (Tejido, photogrammetry ≤2021)'}</li>
        <li><i style={{ background: '#d8c9b6' }} />{es ? 'Envolvente barrio popular (NHT 2013/2017)' : 'Informal settlement envelope (NHT 2013/2017)'}</li>
      </ul>
    </Section>
    <Section title={es ? 'Qué falta' : 'What is missing'}>
      <ul className="bullets">
        <li>{es ? 'Sensores de Barrio 20 (9 sensores): solo tablero Power BI; requiere pedido formal de datos.' : 'Barrio 20 sensors (9 units): Power BI dashboard only; requires a formal data request.'}</li>
        <li>{model?.popYear === 2022 ? (es ? 'Indicadores del Censo 2022 agregados por radio; no describen hogares individuales.' : 'Census 2022 indicators are aggregated by census area; they do not describe individual households.') : (es ? 'El paquete histórico usa Censo 2010. Seleccione un barrio para usar los paquetes de Censo 2022.' : 'The legacy package uses Census 2010. Select a neighborhood to use the Census 2022 packages.')}</li>
        <li>{es ? 'Temperatura superficial (Landsat) y NDVI: script opcional, no ejecutado en esta versión.' : 'Land-surface temperature (Landsat) and NDVI: optional script, not run in this build.'}</li>
      </ul>
    </Section>
  </div>;
}
