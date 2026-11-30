import { useEffect, useRef, useState } from 'react';
import type { DualGrid } from '../types/pattern';
import { checkBuildability } from '../utils/solver/checkBuildability';
import type { Side, SolveResult } from '../utils/solver/types';
import { decideSnapshot, patternFingerprint, readSnapshot, snapshotOf, snapshotResult } from '../utils/buildSnapshot';
import { toSolverGrids, toStoredCells } from '../utils/stripeSections';
import { loadBuildSnapshot, saveBuildSnapshot } from '../utils/patterns';
import { storageGet, storageSet, storageRemove, STORAGE_KEYS } from '../utils/storage';

// Offline or on a poor connection, don't keep Build Center waiting.
const CLOUD_LIMIT_MS = 4_000;
const cloudSnapshot = (userId: string, clientId: string) =>
  Promise.race([
    loadBuildSnapshot(userId, clientId),
    new Promise<{ snapshot: unknown; error: string | null }>(resolve =>
      setTimeout(() => resolve({ snapshot: null, error: 'timeout' }), CLOUD_LIMIT_MS)),
  ]);

type State = { grid: DualGrid; result: SolveResult | null; changed: boolean };

// The build Build Center shows: the saved one while the painting is the same,
// otherwise a new one from the solver, which is then saved.
export function useBuildSnapshot(options: {
  userId: string | null;
  clientId: string | null;
  grid: DualGrid | null;
  palette: (string | null)[] | null;
  enabled: boolean; // the pattern is fully painted
  preferredSide: Side;
  ready: boolean; // marked rows and the preference are loaded
  markedRows: number;
  clearProgress: () => void;
}) {
  const { userId, clientId, grid, palette, enabled, preferredSide, ready, clearProgress } = options;
  const [state, setState] = useState<State | null>(null);
  const [attempt, setAttempt] = useState(0);
  // read when the effect runs; marking a row must not run it again
  const marked = useRef(options.markedRows);
  marked.current = options.markedRows;

  useEffect(() => {
    if (!userId || !clientId || !grid || !palette || !enabled || !ready) return;
    const abort = new AbortController();
    const key = STORAGE_KEYS.buildSnapshot(clientId);
    (async () => {
      const [cloud, local] = await Promise.all([cloudSnapshot(userId, clientId), storageGet<unknown>(key)]);
      if (abort.signal.aborted) return;
      const saved = readSnapshot(cloud.snapshot);
      const fingerprint = patternFingerprint(grid);
      const decision = decideSnapshot(saved, readSnapshot(local), fingerprint, marked.current);
      if (decision.action === 'ask') {
        setState({ grid, result: null, changed: true });
        return;
      }
      if (decision.action === 'use') {
        setState({ grid, result: snapshotResult(decision.snapshot), changed: false });
        storageSet(key, decision.snapshot);
        if (!cloud.error && saved?.fingerprint !== fingerprint) saveBuildSnapshot(userId, clientId, decision.snapshot);
        return;
      }
      const { grids, offsets } = toSolverGrids(grid);
      const answer = await checkBuildability(grids, palette, { signal: abort.signal, preferredSide });
      if (abort.signal.aborted) return;
      const result = toStoredCells(answer, offsets);
      setState({ grid, result, changed: false });
      const snapshot = snapshotOf(grid, result, preferredSide);
      if (snapshot) {
        storageSet(key, snapshot);
        // not if the cloud copy could not be read: it may hold the build in use
        if (!cloud.error) saveBuildSnapshot(userId, clientId, snapshot);
      }
    })();
    return () => abort.abort();
  }, [userId, clientId, grid, palette, enabled, ready, preferredSide, attempt]);

  // Forgets the saved build and the marked rows, then solves again.
  async function restart() {
    if (!userId || !clientId) return;
    await storageRemove(STORAGE_KEYS.buildSnapshot(clientId));
    await saveBuildSnapshot(userId, clientId, null);
    clearProgress();
    marked.current = 0;
    setState(null);
    setAttempt(n => n + 1);
  }

  const current = state && state.grid === grid ? state : null;
  return { result: current?.result ?? null, changed: current?.changed ?? false, restart };
}
