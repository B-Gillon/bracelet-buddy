// Plain data shapes shared by the app and the solver worker.
export type Cell = string | null;
export type Grids = { main: Cell[][]; gap: Cell[][] }; // DualGrid stored layout
export type PatternInput = Grids & { palette: Cell[] };

// A pattern with stripe rows: sections in the order they are tied. A diamond
// section is a whole diamond grid with its own two flat ends. A stripe is one
// row, in which one string knots across all the others. Two diamond sections
// may not be next to each other.
export type Section = ({ type: 'diamonds' } & Grids) | { type: 'stripe'; color: Cell };
export type StripedGrids = { strings: number; sections: Section[] };
export type StripedInput = StripedGrids & {
  palette: Cell[];
  preferredSide?: Side; // for ties between builds; 'left' if not given
};
export type SolverInput = PatternInput | StripedInput;

// The side a stripe's leading string starts from (position 0 is 'left').
export type Side = 'left' | 'right';

// Why a stripe starts on the side that is not preferred, judged with the stripes
// before it kept on their chosen sides.
// 'required': no build then has this row on the preferred side.
// 'changes': one does, but it would take more side changes.
export type OtherSideReason = 'required' | 'changes';

// 'unresolved' means unknown (a time limit, or the solver could not start).
// It never means invalid.
export type Verdict = 'valid' | 'invalid' | 'unresolved';

// section is set only for a pattern given as sections.
export type CellRef = { grid: 'main' | 'gap'; row: number; col: number; section?: number };

// One string segment from raw row r, position p, to raw row r+1, position q.
// Raw rows run gap, main, ..., gap; positions are display (left to right).
export type BuildEdge = { r: number; p: number; q: number; color: string };

// Patterns given as sections only: what happens in each section, in order.
export type BuildSection =
  | { type: 'diamonds'; section: number; edges: BuildEdge[] }
  // before and after are the string colors, left to right
  | {
      type: 'stripe';
      section: number;
      side: Side;
      color: string;
      before: string[];
      after: string[];
      otherSide?: OtherSideReason; // set only when side is not the preferred one
    };

export type ChosenBuild = {
  start: string[];
  edges: BuildEdge[]; // empty for a pattern given as sections
  sections?: BuildSection[];
};

// Why an answer is unresolved: the solver did not load, it ran out of time, or
// it stopped with an error.
export type UnresolvedReason = 'load' | 'timeout' | 'error';

export type SolveResult = {
  verdict: Verdict;
  reason?: UnresolvedReason; // unresolved only
  // invalid only: painted cells that cannot all be matched. Empty if they were
  // not found within their time limit, and for patterns with stripe rows, where
  // they are not searched for.
  conflictCells: CellRef[];
  // invalid only: section numbers of the stripes among the conflicts (none is
  // searched for yet)
  conflictStripes?: number[];
  // valid only: applies when the build leaves a painted end half-diamond
  // unmatched; cells lists them. unproven is set when the search reached its
  // work limit, so another build might match them all. Without it, none does.
  notice: { applies: boolean; cells: CellRef[]; unproven?: boolean };
  build: ChosenBuild | null; // valid only
  // valid only, patterns with stripes: how often the side differs from the
  // previous stripe's. No build has fewer.
  sideChanges?: number;
  seconds: number;
};

export function unresolvedResult(seconds = 0): SolveResult {
  return { verdict: 'unresolved', conflictCells: [], notice: { applies: false, cells: [] }, build: null, seconds };
}
