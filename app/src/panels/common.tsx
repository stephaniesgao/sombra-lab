import type { ReactNode } from 'react';

export type Kind = 'observed' | 'historical' | 'modelled' | 'hypothetical' | 'missing' | 'remote_sensing' | 'unverified' | 'excluded';
const KIND_LABEL: Record<Kind, [string, string]> = {
  observed: ['observado', 'observed'], historical: ['histórico', 'historical'], modelled: ['modelado', 'modelled'], hypothetical: ['hipotético', 'hypothetical'],
  missing: ['faltante', 'missing'], remote_sensing: ['satelital', 'remote sensing'], unverified: ['sin verificar', 'unverified'], excluded: ['excluido', 'excluded'],
};
export const Badge = ({ kind, lang }: { kind: Kind; lang: 'es' | 'en' }) => <span className={`badge k-${kind}`}>{KIND_LABEL[kind][lang === 'es' ? 0 : 1]}</span>;

export const Section = ({ title, children, aside }: { title: string; children: ReactNode; aside?: ReactNode }) =>
  <section className="sec"><header><h3>{title}</h3>{aside}</header>{children}</section>;

export const Src = ({ children }: { children: ReactNode }) => <p className="src">{children}</p>;

export const fmt = (n: number, lang: 'es' | 'en', digits = 0) => (Number.isFinite(n) ? new Intl.NumberFormat(lang === 'es' ? 'es-AR' : 'en', { maximumFractionDigits: digits, minimumFractionDigits: digits }).format(n) : '—');
export const pct = (n: number, lang: 'es' | 'en') => (Number.isFinite(n) ? `${fmt(n * 100, lang, 0)} %` : '—');

export function download(name: string, text: string, type = 'text/markdown') {
  const a = document.createElement('a');
  a.href = URL.createObjectURL(new Blob([text], { type }));
  a.download = name; a.click();
  setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}

export const Legend = ({ ramp, unit, labels }: { ramp: [number, string][]; unit: string; labels?: string[] }) =>
  <div className="legend" role="img" aria-label={`Legend ${unit}`}>
    <div className="ramp" style={{ background: `linear-gradient(90deg, ${ramp.map(([, c]) => c).join(',')})` }} />
    <div className="ticks">{(labels ?? ramp.map(([v]) => String(v))).map((l, i) => <span key={i}>{l}</span>)}</div>
    <small>{unit}</small>
  </div>;
