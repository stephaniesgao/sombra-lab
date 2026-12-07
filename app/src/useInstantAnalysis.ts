import { useEffect, useRef, useState } from 'react';
import type { HeightCfg, Intervention, PilotModel } from './model';
import type { Geometry, Request, Result } from './workers/instant';

/** One active job plus the latest input: dragging never queues obsolete frames. */
export function useInstantAnalysis(model: PilotModel | undefined, enabled: boolean, edges: boolean, date: string, minute: number, tau: number, iv: Intervention[], heights: HeightCfg) {
  const [result, setResult] = useState<Result>();
  const [error, setError] = useState<string>();
  const channel = useRef<{ worker: Worker; busy: boolean; pending?: Request; latest: number } | undefined>(undefined);
  const nextId = useRef(0);
  useEffect(() => {
    setResult(undefined); setError(undefined);
    if (!model || !enabled) return;
    const worker = new Worker(new URL('./workers/instant.ts', import.meta.url), { type: 'module' });
    const c = { worker, busy: false, latest: 0, pending: undefined as Request | undefined };
    channel.current = c;
    const effective = model.effective(heights);
    worker.postMessage({ geometry: { grid: model.grid, ...effective, crowns: model.crowns, edgeA: model.edgeA, edgeB: model.edgeB } satisfies Geometry });
    worker.onmessage = (event: MessageEvent<Result>) => {
      c.busy = false;
      if (event.data.id === c.latest) setResult(event.data);
      if (c.pending) { const job = c.pending; c.pending = undefined; c.busy = true; worker.postMessage(job); }
    };
    worker.onerror = e => { setError(e.message || 'Background analysis failed'); worker.terminate(); channel.current = undefined; };
    return () => { worker.terminate(); channel.current = undefined; };
  }, [model, enabled, heights]);

  useEffect(() => {
    const c = channel.current;
    setResult(undefined);
    if (!model || !enabled || !c) return;
    const job: Request = { id: ++nextId.current, sunPos: model.sunAt(date, minute), tau, extra: model.extraShading(iv), edges };
    c.latest = job.id;
    c.pending = undefined;
    const timer = window.setTimeout(() => {
      if (c.busy) c.pending = job;
      else { c.busy = true; c.worker.postMessage(job); }
    }, 60);
    return () => window.clearTimeout(timer);
  }, [model, enabled, edges, date, minute, tau, iv, heights]);
  return { shadow: result?.shadow, edgeSun: result?.edgeSun, error };
}
