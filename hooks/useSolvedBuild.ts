import { useEffect, useState } from 'react';
import type { DualGrid } from '../types/pattern';
import { checkBuildability } from '../utils/solver/checkBuildability';
import type { Side, SolveResult } from '../utils/solver/types';
import { toSolverGrids, toStoredCells } from '../utils/stripeSections';

// The solver's answer for a grid being edited. null while it is being worked
// out, and while `grid` is null. Nothing is saved.
export function useSolvedBuild(grid: DualGrid | null, palette: (string | null)[], preferredSide: Side) {
  const [answer, setAnswer] = useState<{ grid: DualGrid; result: SolveResult } | null>(null);
  useEffect(() => {
    if (!grid) return;
    const abort = new AbortController();
    const { grids, offsets } = toSolverGrids(grid);
    checkBuildability(grids, palette, { signal: abort.signal, preferredSide }).then(result => {
      if (!abort.signal.aborted) setAnswer({ grid, result: toStoredCells(result, offsets) });
    });
    return () => abort.abort();
  }, [grid, palette, preferredSide]);
  return answer && answer.grid === grid ? answer.result : null;
}
