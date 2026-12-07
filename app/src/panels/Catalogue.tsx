import { useEffect, useState } from 'react';
import type { Ctx } from '../ctx';
import { load } from '../model';
import { Badge, Section, fmt } from './common';

export function CataloguePanel({ ctx }: { ctx: Ctx }) {
  const { lang } = ctx;
  const es = lang === 'es';
  const [cat, setCat] = useState<any>();
  const [open, setOpen] = useState<string>();
  useEffect(() => { load('catalogue.json').then(setCat); }, []);
  if (!cat) return <div><h2>{ctx.t('catalogue')}</h2></div>;
  const kind = (k: string) => (k === 'remote_sensing' ? 'remote_sensing' : k) as any;
  return <div>
    <h2>{ctx.t('catalogue')}</h2>
    <p className="lede">{es ? `Registro central de ${cat.datasets.length} fuentes. Generado ${cat.generated.slice(0, 16).replace('T', ' ')} UTC por el pipeline.` : `Central registry of ${cat.datasets.length} sources. Generated ${cat.generated.slice(0, 16).replace('T', ' ')} UTC by the pipeline.`}</p>
    {ctx.refugeIssues.length > 0 && <p className="alert">{es ? 'Validación del CSV de refugios' : 'Refuge CSV validation'}: {ctx.refugeIssues.join(' · ')}</p>}
    {!ctx.refugeIssues.length && ctx.refuges && <p className="ok">✓ {es ? 'CSV de refugios validado con el parser existente: 445 / 269 / 176.' : 'Refuge CSV validated with the existing parser: 445 / 269 / 176.'}</p>}
    <Section title={es ? 'Fuentes' : 'Sources'}>
      <ul className="catalogue">{cat.datasets.map((d: any) => <li key={d.id} className={open === d.id ? 'open' : ''}>
        <button className="cat-head" onClick={() => setOpen(open === d.id ? undefined : d.id)} aria-expanded={open === d.id}>
          <Badge kind={kind(d.layer_kind)} lang={lang} /><span>{d.name}</span><small>{d.last_update}</small></button>
        {open === d.id && <dl className="props">
          <div><dt>id</dt><dd><code>{d.id}</code></dd></div>
          <div><dt>{es ? 'Organización' : 'Organisation'}</dt><dd>{d.organization}</dd></div>
          <div><dt>{es ? 'Licencia' : 'Licence'}</dt><dd>{d.license}</dd></div>
          <div><dt>{es ? 'Año de relevamiento' : 'Collection year'}</dt><dd>{d.collection_year}</dd></div>
          <div><dt>{es ? 'Cobertura' : 'Coverage'}</dt><dd>{d.coverage}</dd></div>
          <div><dt>CRS</dt><dd>{d.crs}</dd></div>
          <div><dt>{es ? 'Página' : 'Page'}</dt><dd>{/^https?:/.test(d.source_page) ? <a href={d.source_page} target="_blank" rel="noopener noreferrer">{d.source_page}</a> : d.source_page}</dd></div>
          <div><dt>{es ? 'Recurso' : 'Resource'}</dt><dd><code>{d.resource_url ?? '—'}</code></dd></div>
          <div><dt>{es ? 'Campos' : 'Fields'}</dt><dd>{(d.fields ?? []).join(', ')}</dd></div>
          <div><dt>{es ? 'Campos faltantes' : 'Missing fields'}</dt><dd>{(d.missing_fields ?? []).join(', ') || '—'}</dd></div>
          <div><dt>{es ? 'Procesamiento' : 'Processing'}</dt><dd>{d.processing}</dd></div>
          <div><dt>{es ? 'Verificación' : 'Verification'}</dt><dd>{d.verification}</dd></div>
          <div><dt>{es ? 'Limitaciones' : 'Limitations'}</dt><dd>{d.limitations || '—'}</dd></div>
          {d.download && <div><dt>{es ? 'Descarga' : 'Download'}</dt><dd>{d.download.status} · {fmt(d.download.bytes, lang)} B · {d.download.server_last_modified}<br /><code className="sha">sha256 {String(d.download.sha256).slice(0, 16)}…</code></dd></div>}
          {d.quality && Object.keys(d.quality).length > 0 && <div><dt>{es ? 'Calidad' : 'Quality'}</dt><dd>{Object.entries(d.quality).map(([k, v]) => <span key={k} className="qk">{k}: {String(v)}</span>)}</dd></div>}
        </dl>}
      </li>)}</ul>
    </Section>
    <Section title={es ? 'Pedidos de datos al gobierno' : 'Government data requests'}>
      <ol className="bullets">
        <li>{es ? 'Series horarias crudas y coordenadas/metadatos de los 9 sensores de Barrio 20 (APrA / Adaptación).' : 'Raw hourly series and coordinates/metadata of the 9 Barrio 20 sensors (APrA / Adaptation).'}</li>
        <li>{es ? 'Censo 2022 por radio: población 0–4, 5–14, 65+; hacinamiento; materiales; agua; saneamiento (IDECBA/INDEC).' : 'Census 2022 by radio: population 0–4, 5–14, 65+; overcrowding; materials; water; sanitation (IDECBA/INDEC).'}</li>
        <li>{es ? 'Huellas y alturas actualizadas de Barrio 20 post-reurbanización (IVC).' : 'Updated Barrio 20 footprints and heights after redevelopment (IVC).'}</li>
        <li>{es ? 'Estado oficial, horarios y servicios vigentes de refugios climáticos (fuente de la capa refugios_climaticos).' : 'Official status, hours and current services of climate refuges (owner of the refugios_climaticos layer).'}</li>
        <li>{es ? 'Inventario de copas (diámetro) o LiDAR/MDS para calibrar el modelo de sombra arbórea.' : 'Crown-diameter inventory or LiDAR/DSM to calibrate the tree-shade model.'}</li>
        <li>{es ? 'Pasillos internos de barrios populares (relevamientos de urbanización) para completar la red peatonal.' : 'Internal passages of barrios populares (urbanisation surveys) to complete the pedestrian network.'}</li>
      </ol>
    </Section>
  </div>;
}
