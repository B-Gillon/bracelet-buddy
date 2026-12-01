// THE ONE ENTRY POINT for the app: one async function. To use a server instead
// of the browser, replace this file with a fetch that returns the same
// SolveResult.
import { isUnfinished } from './lattice';
import {
  unresolvedResult,
  type Cell,
  type Grids,
  type Side,
  type SolveResult,
  type StripedGrids,
  type UnresolvedReason,
} from './types';

export const SOLVER_WORKER_URL = '/solver/solver-worker.js';
export const SOLVE_LIMIT_MS = 20_000;
export const LOAD_LIMIT_MS = 15_000; // to download and start the solver

export type WorkerLike = {
  postMessage(message: unknown): void;
  terminate(): void;
  onmessage: ((event: { data: any }) => void) | null;
  onerror: ((event: any) => void) | null;
};

export type CheckOptions = {
  signal?: AbortSignal;
  timeLimitMs?: number;
  loadLimitMs?: number;
  createWorker?: () => WorkerLike;
  preferredSide?: Side; // stripe patterns only
  // proven invalid, with the cells to highlight still being looked for; the
  // answer the promise resolves with follows
  onInvalid?: (partial: SolveResult) => void;
};

// null where there are no web workers (a native build): the answer is then
// 'unresolved'.
function defaultWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(SOLVER_WORKER_URL, { type: 'module' }) as unknown as WorkerLike;
}

// Never rejects and never turns a failure into 'invalid'. An unresolved answer
// says why in `reason`. Unfinished patterns must be refused by the caller; here
// they are only reported as 'unresolved', with no reason.
export function checkBuildability(
  grids: Grids | StripedGrids, // a plain diamond pattern, or sections with stripe rows
  palette: Cell[],
  options: CheckOptions = {},
): Promise<SolveResult> {
  const timeLimitMs = options.timeLimitMs ?? SOLVE_LIMIT_MS;
  if (isUnfinished(grids)) return Promise.resolve(unresolvedResult());

  return new Promise((resolve) => {
    const started = Date.now();
    const elapsed = () => (Date.now() - started) / 1000;
    let worker: WorkerLike | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading: ReturnType<typeof setTimeout> | undefined;
    let best = unresolvedResult(); // 'unresolved' until the worker says otherwise
    let done = false;
    let ready = false; // the solver has loaded

    const finish = (result: SolveResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(loading);
      worker?.terminate();
      resolve(result);
    };
    // Hard stop, whatever the solver is doing. A proven 'invalid' is kept.
    const stop = (reason: UnresolvedReason) =>
      finish({ ...best, ...(best.verdict === 'unresolved' && { reason }), seconds: elapsed() });
    // a failure before the solver is ready is a failure to load it
    const failed = () => stop(ready ? 'error' : 'load');

    try {
      worker = (options.createWorker ?? defaultWorker)();
    } catch {
      worker = null;
    }
    if (!worker) return stop('load');

    // the caller ignores the answer once it has aborted
    options.signal?.addEventListener('abort', () => finish(best));
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        ready = true;
        clearTimeout(loading);
        timer = setTimeout(() => stop('timeout'), timeLimitMs + 100); // starts once loaded
        const pattern =
          'sections' in grids
            ? { strings: grids.strings, sections: grids.sections, palette, preferredSide: options.preferredSide }
            : { main: grids.main, gap: grids.gap, palette };
        worker?.postMessage({ pattern, timeLimitMs });
      } else if (data.type === 'invalid') {
        best = data.result;
        if (!done) options.onInvalid?.(best);
      }
      // the solver itself only gives up when its time is spent
      else if (data.type === 'done')
        finish(data.result.verdict === 'unresolved' ? { ...data.result, reason: 'timeout' } : data.result);
      else if (data.type === 'error') {
        console.warn('[solver]', data.message);
        failed();
      }
    };
    worker.onerror = (event) => {
      console.warn('[solver] worker failed:', event?.message ?? 'failed to load');
      failed();
    };
    loading = setTimeout(() => stop('load'), options.loadLimitMs ?? LOAD_LIMIT_MS);
  });
}
