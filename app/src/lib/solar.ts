// Solar position: NOAA Solar Calculator algorithm (Meeus, "Astronomical Algorithms"),
// as published by NOAA ESRL/GML. Stated accuracy ≈ ±0.01° for years 1800–2100 (without
// refraction uncertainty near the horizon). Validated in solar.test.ts against pvlib (SPA).
export const BA_TZ = 'America/Argentina/Buenos_Aires';

export type SunPosition = {
  /** Apparent elevation above horizon in degrees, including atmospheric refraction. */
  altitude: number;
  /** Azimuth in degrees clockwise from true north (0 = N, 90 = E, 180 = S, 270 = W). */
  azimuth: number;
  /** Geometric (airless) elevation in degrees. */
  geometric: number;
  declination: number;
  equationOfTime: number;
};

const rad = (d: number) => (d * Math.PI) / 180;
const deg = (r: number) => (r * 180) / Math.PI;

export function sunPosition(date: Date, lat: number, lon: number): SunPosition {
  const jd = date.getTime() / 86400000 + 2440587.5;
  const T = (jd - 2451545) / 36525;
  const L0 = (((280.46646 + T * (36000.76983 + T * 0.0003032)) % 360) + 360) % 360;
  const M = 357.52911 + T * (35999.05029 - 0.0001537 * T);
  const e = 0.016708634 - T * (0.000042037 + 0.0000001267 * T);
  const C = Math.sin(rad(M)) * (1.914602 - T * (0.004817 + 0.000014 * T))
    + Math.sin(rad(2 * M)) * (0.019993 - 0.000101 * T)
    + Math.sin(rad(3 * M)) * 0.000289;
  const trueLong = L0 + C;
  const omega = 125.04 - 1934.136 * T;
  const lambda = trueLong - 0.00569 - 0.00478 * Math.sin(rad(omega));
  const eps0 = 23 + (26 + (21.448 - T * (46.815 + T * (0.00059 - T * 0.001813))) / 60) / 60;
  const eps = eps0 + 0.00256 * Math.cos(rad(omega));
  const decl = deg(Math.asin(Math.sin(rad(eps)) * Math.sin(rad(lambda))));
  const y = Math.tan(rad(eps / 2)) ** 2;
  const eot = 4 * deg(
    y * Math.sin(2 * rad(L0)) - 2 * e * Math.sin(rad(M)) + 4 * e * y * Math.sin(rad(M)) * Math.cos(2 * rad(L0))
    - 0.5 * y * y * Math.sin(4 * rad(L0)) - 1.25 * e * e * Math.sin(2 * rad(M)),
  );
  const utcMinutes = date.getUTCHours() * 60 + date.getUTCMinutes() + date.getUTCSeconds() / 60 + date.getUTCMilliseconds() / 60000;
  const tst = (((utcMinutes + eot + 4 * lon) % 1440) + 1440) % 1440;
  let ha = tst / 4 - 180;
  if (ha < -180) ha += 360;
  const cosZ = Math.sin(rad(lat)) * Math.sin(rad(decl)) + Math.cos(rad(lat)) * Math.cos(rad(decl)) * Math.cos(rad(ha));
  const zenith = deg(Math.acos(Math.min(1, Math.max(-1, cosZ))));
  const sinZ = Math.sin(rad(zenith));
  let azimuth: number;
  if (sinZ < 1e-9) azimuth = 180;
  else {
    const cosAz = (Math.sin(rad(lat)) * Math.cos(rad(zenith)) - Math.sin(rad(decl))) / (Math.cos(rad(lat)) * sinZ);
    const a = deg(Math.acos(Math.min(1, Math.max(-1, cosAz))));
    azimuth = ha > 0 ? (a + 180) % 360 : (540 - a) % 360;
  }
  const elev = 90 - zenith;
  // NOAA refraction approximation
  let refr = 0;
  if (elev <= 85) {
    const te = Math.tan(rad(elev));
    if (elev > 5) refr = 58.1 / te - 0.07 / te ** 3 + 0.000086 / te ** 5;
    else if (elev > -0.575) refr = 1735 + elev * (-518.2 + elev * (103.4 + elev * (-12.79 + elev * 0.711)));
    else refr = -20.772 / te;
    refr /= 3600;
  }
  return { altitude: elev + refr, geometric: elev, azimuth, declination: decl, equationOfTime: eot };
}

/** Offset (minutes) of a time zone from UTC at a given instant, via Intl (handles any DST rules). */
export function tzOffsetMinutes(instant: Date, timeZone = BA_TZ): number {
  const parts = Object.fromEntries(
    new Intl.DateTimeFormat('en-US', { timeZone, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', second: '2-digit' })
      .formatToParts(instant).map(p => [p.type, p.value]),
  );
  const asUtc = Date.UTC(+parts.year, +parts.month - 1, +parts.day, +parts.hour, +parts.minute, +parts.second);
  return Math.round((asUtc - instant.getTime()) / 60000);
}

/** Convert a local wall-clock time in Buenos Aires ("YYYY-MM-DD", minutes after midnight) to a UTC instant. */
export function localToInstant(isoDate: string, minutes: number, timeZone = BA_TZ): Date {
  const [y, m, d] = isoDate.split('-').map(Number);
  const guess = new Date(Date.UTC(y, m - 1, d, 0, minutes));
  const off = tzOffsetMinutes(guess, timeZone);
  const first = new Date(guess.getTime() - off * 60000);
  const off2 = tzOffsetMinutes(first, timeZone);
  return off2 === off ? first : new Date(guess.getTime() - off2 * 60000);
}

/** Sunrise/sunset (local minutes), found numerically with the standard convention used by SPA and
 *  almanacs: geometric centre elevation = −0.8333° (34′ refraction + 16′ semi-diameter). */
export function sunTimes(isoDate: string, lat: number, lon: number): { sunrise?: number; sunset?: number; noon: number } {
  const alt = (m: number) => sunPosition(localToInstant(isoDate, m), lat, lon).geometric + 0.8333;
  let noon = 0, best = -99;
  for (let m = 0; m <= 1440; m += 5) { const a = alt(m); if (a > best) { best = a; noon = m; } }
  const root = (lo: number, hi: number) => {
    for (let i = 0; i < 40; i++) { const mid = (lo + hi) / 2; if ((alt(lo) > 0) === (alt(mid) > 0)) lo = mid; else hi = mid; }
    return (lo + hi) / 2;
  };
  const sunrise = alt(0) < 0 && best > 0 ? root(0, noon) : undefined;
  const sunset = alt(1440) < 0 && best > 0 ? root(noon, 1440) : undefined;
  return { sunrise, sunset, noon };
}

export const fmtMinutes = (m: number) => `${String(Math.floor(m / 60)).padStart(2, '0')}:${String(Math.round(m % 60)).padStart(2, '0')}`;
