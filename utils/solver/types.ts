// Plain data shapes shared by the app and the solver worker.
export type Cell = string | null;
export type Grids = { main: Cell[][]; gap: Cell[][] }; // DualGrid stored layout
export type PatternInput = Grids & { palette: Cell[] };

// 'unresolved' means unknown (a time limit, or the solver could not start).
// It never means invalid.
export type Verdict = 'valid' | 'invalid' | 'unresolved';

export type CellRef = { grid: 'main' | 'gap'; row: number; col: number };

// One string segment from raw row r, position p, to raw row r+1, position q.
// Raw rows run gap, main, ..., gap; positions are display (left to right).
export type BuildEdge = { r: number; p: number; q: number; color: string };
export type ChosenBuild = { start: string[]; edges: BuildEdge[] };

// Why an answer is unresolved: the solver did not load, it ran out of time, or
// it stopped with an error.
export type UnresolvedReason = 'load' | 'timeout' | 'error';

export type SolveResult = {
  verdict: Verdict;
  reason?: UnresolvedReason; // unresolved only
  // invalid only: painted cells that cannot all be matched. Empty if they were
  // not found within the time limit.
  conflictCells: CellRef[];
  // valid only: applies when no build matches every painted end half-diamond.
  notice: { applies: boolean; cells: CellRef[] };
  build: ChosenBuild | null; // valid only
  seconds: number;
};

export function unresolvedResult(seconds = 0): SolveResult {
  return { verdict: 'unresolved', conflictCells: [], notice: { applies: false, cells: [] }, build: null, seconds };
}
