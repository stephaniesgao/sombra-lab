import Papa from 'papaparse';
export const columns = ['id','name','kind','address','hours','fountains','services','lat','lon','source','number'] as const;
export type Layer = 'shelter' | 'fountain';
export type Place = Record<typeof columns[number], string> & { latitude: number; longitude: number; layer: Layer };
export const normalize = (s: string) => s.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
export const isUnknown = (s: string) => !s.trim() || /^(not stated|[-–—]+)$/i.test(s.trim());
export function classify(kind: string): Layer | undefined {
  const k = normalize(kind);
  if (k === 'bebedero publico') return 'fountain';
  if (['refugio climatico','museo','parque','plaza'].includes(k)) return 'shelter';
}
export function parseData(csv: string) {
  const parsed = Papa.parse<Record<string,string>>(csv.replace(/^\uFEFF/, ''), { header: true, skipEmptyLines: 'greedy' });
  const issues: string[] = parsed.errors.map(e => `CSV record ${e.row === undefined ? '?' : e.row + 2}: ${e.message}`);
  const missing = columns.filter(c => !parsed.meta.fields?.includes(c));
  if (missing.length) return { places: [] as Place[], issues: [...issues, `Missing columns: ${missing.join(', ')}`] };
  const ids = new Set<string>();
  const places: Place[] = [];
  parsed.data.forEach((row, i) => {
    const errors: string[] = [];
    if (!row.id?.trim()) errors.push('missing id');
    else if (ids.has(row.id)) errors.push(`duplicate id ${row.id}`);
    ids.add(row.id);
    const numeric = (s: string | undefined) => s !== undefined && s.trim() !== '' && /^[+-]?(?:\d+\.?\d*|\.\d+)(?:e[+-]?\d+)?$/i.test(s.trim());
    const latitude = Number(row.lat), longitude = Number(row.lon);
    if (!numeric(row.lat) || !numeric(row.lon) || !Number.isFinite(latitude) || !Number.isFinite(longitude) || Math.abs(latitude)>90 || Math.abs(longitude)>180) errors.push('invalid coordinates');
    const layer = classify(row.kind || '');
    if (!layer) errors.push(`unsupported kind: ${row.kind}`);
    if (columns.some(c => row[c] === undefined) || '__parsed_extra' in row) errors.push('wrong field count');
    if (errors.length) issues.push(`CSV record ${i+2}: ${errors.join('; ')}`);
    else places.push({ ...row, latitude, longitude, layer } as Place);
  });
  const shelters = places.filter(p => p.layer==='shelter').length;
  const fountains = places.filter(p => p.layer==='fountain').length;
  if (places.length!==445 || shelters!==269 || fountains!==176) issues.push(`Expected 445 markers / 269 shelters / 176 fountain locations; found ${places.length} / ${shelters} / ${fountains}.`);
  return { places, issues };
}
const aliases: Record<Layer,string> = {
  shelter: 'climate refuge climate refuges climate refugees climate shelter climate shelters cooling center cooling centers refugio climatico refugios climaticos',
  fountain: 'drinking fountain bebedero bebedero publico'
};
export function matches(p: Place, query: string) {
  const kindAlias: Record<string,string> = {Museo:'museum',Parque:'park',Plaza:'square'};
  const haystack = normalize([p.name,p.address,p.kind,kindAlias[p.kind] || '',p.services,aliases[p.layer]].join(' '));
  return normalize(query).split(/\s+/).every(term => haystack.includes(term));
}
export const safeSource = (source: string) => { try { const u = new URL(source); return ['http:','https:'].includes(u.protocol) ? u.href : undefined; } catch { return undefined; } };

// The landing view is the standard basemap; dataset records appear only after a search.
export function searchPlaces(places: Place[], query: string) {
  const normalized=normalize(query);
  if(!normalized)return [];
  const fountainQueries=['bebedero','bebederos','bebedero publico','bebederos publicos','drinking fountain','drinking fountains'];
  if(fountainQueries.includes(normalized))return places.filter(place=>place.layer==='fountain');
  return places.filter(place=>matches(place,query));
}
