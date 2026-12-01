import { useEffect, useRef, useState } from 'react';
import type { DualGrid } from '../types/pattern';
import { checkBuildability } from '../utils/solver/checkBuildability';
import type { Side, SolveResult } from '../utils/solver/types';
import {
  decideSnapshot, patternFingerprint, readSnapshot, snapshotGrid, snapshotOf, snapshotResult, type BuildSnapshot,
} from '../utils/buildSnapshot';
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

type State = {
  grid: DualGrid; // the painting this answer was worked out for
  result: SolveResult | null;
  buildGrid: DualGrid | null; // set when the build shown is for an earlier painting
  asking: BuildSnapshot | null; // the saved build, while asking whether to restart
  searching?: boolean; // invalid, and the cells to highlight are not known yet
};

// The build Build Center shows: the saved one while it still ties the painting,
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

  // A saved build, with the painting it is for when that is not this one.
  const shown = (grid: DualGrid, snapshot: BuildSnapshot): State => ({
    grid,
    result: snapshotResult(snapshot),
    buildGrid: snapshot.fingerprint === patternFingerprint(grid) ? null : snapshotGrid(snapshot),
    asking: null,
  });

  useEffect(() => {
    if (!userId || !clientId || !grid || !palette || !enabled || !ready) return;
    const abort = new AbortController();
    const key = STORAGE_KEYS.buildSnapshot(clientId);
    (async () => {
      const [cloud, local] = await Promise.all([cloudSnapshot(userId, clientId), storageGet<unknown>(key)]);
      if (abort.signal.aborted) return;
      const saved = readSnapshot(cloud.snapshot);
      const decision = decideSnapshot(saved, readSnapshot(local), grid, marked.current);
      if (decision.action === 'ask') {
        setState({ grid, result: null, buildGrid: null, asking: decision.snapshot });
        return;
      }
      if (decision.action === 'use') {
        const { snapshot } = decision;
        setState(shown(grid, snapshot));
        storageSet(key, snapshot);
        const same = saved?.fingerprint === snapshot.fingerprint && saved?.keptFor === snapshot.keptFor;
        if (!cloud.error && !same) saveBuildSnapshot(userId, clientId, snapshot);
        return;
      }
      const { grids, offsets } = toSolverGrids(grid);
      const answer = await checkBuildability(grids, palette, {
        signal: abort.signal,
        preferredSide,
        onInvalid: partial => {
          if (abort.signal.aborted) return;
          setState({ grid, result: toStoredCells(partial, offsets), buildGrid: null, asking: null, searching: true });
        },
      });
      if (abort.signal.aborted) return;
      const result = toStoredCells(answer, offsets);
      setState({ grid, result, buildGrid: null, asking: null });
      const snapshot = snapshotOf(grid, result, preferredSide);
      if (snapshot) {
        storageSet(key, snapshot);
        // not if the cloud copy could not be read: it may hold the build in use
        if (!cloud.error) saveBuildSnapshot(userId, clientId, snapshot);
      }
    })();
    return () => abort.abort();
  }, [userId, clientId, grid, palette, enabled, ready, preferredSide, attempt]);

  const current = state && state.grid === grid ? state : null;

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

  // Carries on with the saved build and its marked rows. Not asked again until
  // the painting changes again.
  function keep() {
    if (!userId || !clientId || !grid || !current?.asking) return;
    const snapshot = { ...current.asking, keptFor: patternFingerprint(grid) };
    setState(shown(grid, snapshot));
    storageSet(STORAGE_KEYS.buildSnapshot(clientId), snapshot);
    saveBuildSnapshot(userId, clientId, snapshot);
  }

  return {
    result: current?.result ?? null,
    buildGrid: current?.buildGrid ?? null,
    changed: !!current?.asking,
    searching: !!current?.searching,
    restart,
    keep,
  };
}
