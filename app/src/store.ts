// Shared analysis results. Each entry records the parameters that produced it.
import { useSyncExternalStore } from 'react';
import type { RouteSummary } from './lib/routing';
import type { HeightCfg } from './model';

export type Store = {
  cumulative?: { date: string; tau: number; stepMin: number; heights: HeightCfg; hours: Float32Array; computedAt: string };
  access?: { kind: string; speed: number; availability: string; minutes: Float64Array; at: string };
  route?: { origin: [number, number]; dest: [number, number]; date: string; minute: number; routes: Record<string, RouteSummary> };
};
let state: Store = {};
const subs = new Set<() => void>();
export const store = {
  get: () => state,
  set: (patch: Partial<Store>) => { state = { ...state, ...patch }; subs.forEach(f => f()); },
  subscribe: (f: () => void) => { subs.add(f); return () => { subs.delete(f); }; },
};
export const useStore = () => useSyncExternalStore(store.subscribe, store.get);
