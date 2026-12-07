// Opening-hours evaluation for the pipeline's conservative parse (hours_parsed).
export type HoursParsed = { status: 'parsed' | 'unparsed' | 'not_stated'; rules: { days: number[]; open: string; close: string }[] };
export type OpenState = 'open' | 'closed' | 'unknown';

const mins = (s: string) => { const [h, m] = s.split(':').map(Number); return h * 60 + m; };

/** day: 0 = Monday … 6 = Sunday (matches the pipeline). Public holidays are not modelled → 'unknown' is never upgraded. */
export function openAt(h: HoursParsed | undefined, day: number, minute: number): OpenState {
  if (!h || h.status !== 'parsed' || !h.rules.length) return 'unknown';
  return h.rules.some(r => r.days.includes(day) && minute >= mins(r.open) && minute < mins(r.close)) ? 'open' : 'closed';
}

/** JS Date#getDay (0 = Sunday) → pipeline day index (0 = Monday). */
export const isoWeekday = (jsDay: number) => (jsDay + 6) % 7;
