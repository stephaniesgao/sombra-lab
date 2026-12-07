import type { Map as MLMap } from 'maplibre-gl';
import type { AreaIndex, FC, HeightCfg, Intervention, PilotModel, RefugeProps } from './model';
import type { Lang, Key } from './i18n';
import type { ShadowResult } from './lib/shadow';
import type { SunPosition } from './lib/solar';

export type Workspace = 'explore' | 'heat' | 'vuln' | 'access' | 'partners' | 'sim' | 'catalogue';
export type Selected = { layer: string; props: Record<string, any>; ll?: [number, number] } | undefined;
export type SpeedKey = 'adult' | 'older' | 'slow';
/** Assumed walking speeds (m/s). Configurable assumptions, not measurements; see docs/methodology/accessibility.md. */
export const SPEEDS: Record<SpeedKey, { v: number; es: string; en: string }> = {
  adult: { v: 1.2, es: 'Adulto (1,2 m/s)', en: 'Adult (1.2 m/s)' },
  older: { v: 0.9, es: 'Persona mayor (0,9 m/s)', en: 'Older adult (0.9 m/s)' },
  slow: { v: 0.6, es: 'Movilidad reducida / con cochecito (0,6 m/s)', en: 'Reduced mobility / with pram (0.6 m/s)' },
};

export type Ctx = {
  lang: Lang; t: (k: Key) => string; map?: MLMap; model?: PilotModel; refuges?: FC<RefugeProps>; refugeIssues: string[];
  date: string; setDate: (d: string) => void; minute: number; setMinute: (m: number) => void; tau: number; setTau: (v: number) => void; assumedHeight: number; setAssumedHeight: (v: number) => void;
  useEst: boolean; setUseEst: (v: boolean) => void; heights: HeightCfg;
  areas?: AreaIndex; areaId?: string; setAreaId: (id: string) => void;
  shadow?: ShadowResult & { sunPos: SunPosition }; edgeSun?: Float32Array;
  speed: SpeedKey; setSpeed: (s: SpeedKey) => void;
  interventions: Intervention[]; pushIntervention: (iv: Intervention) => void; setInterventions: (iv: Intervention[]) => void;
  undo: () => void; redo: () => void; canUndo: boolean; canRedo: boolean;
  outreach: Record<string, string>; setOutreach: (pid: string, s: string) => void;
  select: (s: Selected) => void; selected: Selected;
  setMapClick: (fn: ((ll: [number, number]) => void) | undefined) => void;
  showRaster: (canvas: HTMLCanvasElement | undefined) => void;
  flyTo: (ll: [number, number], zoom?: number) => void;
};
