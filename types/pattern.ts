export interface PatternConfig {
  id: string;
  name: string;
  type: 'bracelet';
  colorCount: number;
  palette: (string | null)[];
  cols: number;
  rows: number;
  createdAt: number;
  updatedAt: number;
}

export type CellState = string | null;

export type PatternGrid = CellState[][];

export function createEmptyGrid(cols: number, rows: number): PatternGrid {
  return Array.from({ length: rows }, () => Array.from({ length: cols }, () => null));
}

// The placeholder name every new pattern starts with. The first successful
// save replaces it with the real Bracelet #NNNNNN name, using the
// database-assigned display_number - never guessed client-side, since the
// DB's numbering (max+1 per user, no gap-filling) is the only source of
// truth for what that number actually is.
export const DEFAULT_PATTERN_NAME = 'New Bracelet';

// One stripe row, tied after the first `after` main columns (0 to cols).
// Stripes with the same `after` are tied in list order. color null = unpainted.
export interface Stripe {
  after: number;
  color: CellState;
}

export interface DualGrid {
  main: PatternGrid;
  gap:  PatternGrid;
  stripes?: Stripe[]; // left out when the pattern has none
}

// Build Center instructions - see utils/knotInstructions.ts for how these
// get turned into actual per-knot arrows, and BUILD-CENTER-INSTRUCTIONS-
// PLAN.md for why direction is stored explicitly rather than inferred from
// color (color data alone can't always distinguish which direction a knot
// was tied - e.g. a Pink/Blue/Pink/Blue row shifted either way lands on the
// same result).
//
// One entry per instructional row (one main grid row + its adjoining gap
// row). A `null` entry means "use the computed centered-chevron default"
// rather than storing the default explicitly for every row - keeps a
// pattern's very first Build Center visit working with no backfill needed.
//
// KNOWN COARSE LABELING (audited, not a bug - see KNOT-MODEL-AUDIT.md):
// `type` is a ROW-LEVEL macro label for an overall visual technique, not a
// per-knot classification of the two physically distinct knot effects
// (swap vs. hold - see the audit for where that distinction comes from). A
// 'chevron' row isn't "every knot in this row holds" - only its own
// `splitCol` pivot position genuinely holds; every other knot in that same
// row still swaps, just rotating toward the pivot from one side or the
// other (see utils/patternSimulation.ts's applyChevron). Harmless today:
// nothing reads `RowTechnique.type` as a claim about any individual knot's
// physical effect, and every real saved pattern currently has an empty
// `row_techniques` column anyway (this type is exercised only by the
// computed-default/fallback-arrow path, never a stored per-knot override).
// Revisit only if a feature starts treating this type as a per-knot fact
// rather than a row-level rendering/fallback selector.
export type RowTechnique =
  | { type: 'diagonal'; direction: 'left' | 'right' }
  | { type: 'chevron'; splitCol: number };

export type RowTechniques = (RowTechnique | null)[];

// Which instructional rows have been marked as tied - a SET of indices
// (plain array, order doesn't matter), not a single "furthest row reached"
// counter, so any specific row can be marked or undone independently of
// whether it was the most recently marked one.
export type BuildProgress = number[];
