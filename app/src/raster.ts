import type { HeightCfg, PilotModel } from './model';
import type { ShadowResult } from './lib/shadow';
import { RAMP_SUN_HOURS, rampRGB } from './map';

/** Diagonal hatch for UNKNOWN exposure (never drawn as sun or shade). */
function hatch(i: number, nx: number): [number, number, number, number] {
  const r = Math.floor(i / nx), c = i % nx;
  return (r + c) % 6 < 2 ? [120, 120, 120, 170] : [235, 235, 235, 120];
}

function canvasFor(model: PilotModel, paint: (i: number) => [number, number, number, number]): HTMLCanvasElement {
  const g = model.grid;
  const c = document.createElement('canvas');
  c.width = g.nx; c.height = g.ny;
  const ctx = c.getContext('2d')!;
  const img = ctx.createImageData(g.nx, g.ny);
  for (let r = 0; r < g.ny; r++) {
    const dst = (g.ny - 1 - r) * g.nx; // grid row 0 is south; image row 0 is north
    for (let col = 0; col < g.nx; col++) {
      const [R, G, B, A] = paint(r * g.nx + col);
      const k = (dst + col) * 4;
      img.data[k] = R; img.data[k + 1] = G; img.data[k + 2] = B; img.data[k + 3] = A;
    }
  }
  ctx.putImageData(img, 0, 0);
  return c;
}

/** Instant shadows: shade = deep blue-grey (opacity ∝ 1 − sun); roofs and sunlit ground transparent. */
export function drawShadow(model: PilotModel, r: ShadowResult): HTMLCanvasElement {
  const g = model.grid;
  return canvasFor(model, i => (r.roof[i] ? [0, 0, 0, 0] : Number.isNaN(r.sun[i]) ? hatch(i, g.nx) : r.night ? [20, 26, 48, 150] : [32, 48, 84, Math.round((1 - r.sun[i]) * 175)]));
}

export function drawHours(model: PilotModel, hours: Float32Array, hc: HeightCfg): HTMLCanvasElement {
  const roof = model.roofMask(hc);
  const lut = Array.from({ length: 301 }, (_, k) => rampRGB(RAMP_SUN_HOURS, k * 0.05)); // 0–15 h in 3-minute steps
  return canvasFor(model, i => { if (roof[i]) return [0, 0, 0, 0]; if (Number.isNaN(hours[i])) return hatch(i, model.grid.nx); const [R, G, B] = lut[Math.min(300, Math.max(0, Math.round(hours[i] / 0.05)))]; return [R, G, B, 205]; });
}

/** Diverging difference (b − a) in hours: blue = fewer sun hours on date b, red = more. */
export function drawDiff(model: PilotModel, a: Float32Array, b: Float32Array, hc: HeightCfg): HTMLCanvasElement {
  const roof = model.roofMask(hc);
  return canvasFor(model, i => {
    if (roof[i]) return [0, 0, 0, 0];
    if (Number.isNaN(a[i]) || Number.isNaN(b[i])) return hatch(i, model.grid.nx);
    const d = Math.max(-6, Math.min(6, b[i] - a[i])) / 6;
    return d >= 0 ? [Math.round(247 - 69 * d), Math.round(247 - 223 * d), Math.round(247 - 204 * d), Math.round(40 + 170 * Math.abs(d))]
      : [Math.round(247 + 214 * d), Math.round(247 + 111 * d), Math.round(247 + 63 * d), Math.round(40 + 170 * Math.abs(d))];
  });
}
