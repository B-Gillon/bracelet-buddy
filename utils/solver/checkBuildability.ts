// THE ONE ENTRY POINT for the app: one async function. To use a server instead
// of the browser, replace this file with a fetch that returns the same
// SolveResult.
import { unpaintedCells } from './lattice';
import { unresolvedResult, type Cell, type Grids, type SolveResult } from './types';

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
};

// null where there are no web workers (a native build): the answer is then
// 'unresolved'.
function defaultWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(SOLVER_WORKER_URL, { type: 'module' }) as unknown as WorkerLike;
}

// Never rejects and never turns a failure into 'invalid'. Unfinished patterns
// must be refused by the caller; here they are only reported as 'unresolved'.
export function checkBuildability(grids: Grids, palette: Cell[], options: CheckOptions = {}): Promise<SolveResult> {
  const timeLimitMs = options.timeLimitMs ?? SOLVE_LIMIT_MS;
  if (unpaintedCells(grids).length > 0) return Promise.resolve(unresolvedResult());

  return new Promise((resolve) => {
    const started = Date.now();
    const elapsed = () => (Date.now() - started) / 1000;
    let worker: WorkerLike | null = null;
    let timer: ReturnType<typeof setTimeout> | undefined;
    let loading: ReturnType<typeof setTimeout> | undefined;
    let best = unresolvedResult(); // 'unresolved' until the worker says otherwise
    let done = false;

    const finish = (result: SolveResult) => {
      if (done) return;
      done = true;
      clearTimeout(timer);
      clearTimeout(loading);
      worker?.terminate();
      resolve(result);
    };
    // Hard stop, whatever the solver is doing. A proven 'invalid' is kept.
    const stop = () => finish({ ...best, seconds: elapsed() });

    try {
      worker = (options.createWorker ?? defaultWorker)();
    } catch {
      worker = null;
    }
    if (!worker) return stop();

    options.signal?.addEventListener('abort', stop);
    worker.onmessage = ({ data }) => {
      if (data.type === 'ready') {
        clearTimeout(loading);
        timer = setTimeout(stop, timeLimitMs + 100); // starts once loaded
        worker?.postMessage({ pattern: { main: grids.main, gap: grids.gap, palette }, timeLimitMs });
      } else if (data.type === 'invalid') best = data.result;
      else if (data.type === 'done') finish(data.result);
      else if (data.type === 'error') {
        console.warn('[solver]', data.message);
        stop();
      }
    };
    worker.onerror = (event) => {
      console.warn('[solver] worker failed:', event?.message ?? 'failed to load');
      stop();
    };
    loading = setTimeout(stop, options.loadLimitMs ?? LOAD_LIMIT_MS);
  });
}
