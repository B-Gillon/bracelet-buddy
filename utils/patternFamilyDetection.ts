// PATTERN-FAMILY DETECTION - smallest safe prototype, per
// PATTERN-FAMILY-DESIGN-NOTE.md. Detects whether a freely-painted pattern's
// main-row colors could have been produced by a known CONSTRUCTIVE technique
// from utils/patternSimulation.ts, checked by exact simulation match - never
// by visual resemblance. This is a fast-path CLASSIFIER only: it never
// replaces patternValidity(V2).ts, never mutates its input, and a "none"
// result means nothing more than "not detected as this family" - it is NOT
// a claim that the pattern is invalid or unbuildable. The general solver
// remains the source of truth for that question.
//
// WHY EXACT MATCH, NOT PERIODICITY: a pattern that merely LOOKS like a
// diagonal stripe is not the same as one actually built by sweeping a
// string across each row. Confirmed directly against a real test pattern
// from this project (a 6-string, 15-row diagonal-striped test image): its
// colors satisfy a clean shift-by-1 relationship along the width axis, and
// still fail this detector's multiset pre-check outright (row 0 has one
// pink diamond, row 1 has none - impossible for any permutation of row 0
// to produce). It was very likely painted via a per-cell color-index
// formula, not constructed by physically sweeping a string. A detector
// based on periodicity alone would have wrongly accepted it; exact
// simulation match correctly rejects it. See the design note for the full
// reasoning.
//
// SCOPE OF THIS FIRST VERSION: 'diagonal' only (matches the candy-stripe
// tutorial method this was prompted by - leftmost string sweeps right
// across the row, repeat with the new leftmost string). 'chevron' and
// 'wrap' are real techniques already in patternSimulation.ts but are a
// deliberate follow-up, not attempted here - see the design note's
// recommendation to measure how often 'diagonal' alone fires before
// investing further.
//
// SAFE BY CONSTRUCTION: patternSimulation.ts's own guarantee is that every
// technique is a pure permutation of real strings, so a reproduced result
// was always physically tieable - a match here is a proof, not a heuristic
// guess. A non-match costs a little wasted computation and changes nothing
// else. Callers should treat this purely as an optional fast-path in front
// of the existing general solver, never a replacement for it.

import { DualGrid } from '../types/pattern';
import { buildRawRows } from './knotInstructions';
import { simulatePattern, isPermutationOf } from './patternSimulation';

export type FamilyDetectionResult =
  | { family: 'diagonal'; direction: 'left' | 'right'; startingColors: string[] }
  | {
      family: 'none';
      reason: 'too-few-rows' | 'unpainted' | 'multiset-mismatch' | 'no-exact-match';
      detail?: string;
    };

// Extracts the main-row color sequence in the SAME display-order geometry
// buildRawRows/readColumnColors already use elsewhere in this project -
// deliberately not re-deriving this from dualGrid.main directly. Getting
// this wrong would make 'left'/'right' direction detection silently
// backwards (readColumnColors reverses the outer array index; a naive
// `dualGrid.main.map(s => s[L])` does not).
function mainRowSequence(dualGrid: DualGrid): (string | null)[][] {
  return buildRawRows(dualGrid)
    .filter(r => r.pass === 'main')
    .map(r => r.colors);
}

export function detectDiagonalFamily(dualGrid: DualGrid): FamilyDetectionResult {
  const rows = mainRowSequence(dualGrid);
  if (rows.length < 2) {
    return { family: 'none', reason: 'too-few-rows' };
  }

  const startingRow = rows[0];
  if (startingRow.length === 0 || startingRow.some(c => c == null)) {
    return { family: 'none', reason: 'unpainted', detail: 'starting row has an unpainted cell' };
  }
  const startingColors = startingRow as string[];

  // FREE PRE-CHECK: every technique in patternSimulation.ts is a pure
  // permutation, so no technique in the current repertoire can explain a
  // row whose color multiset differs from the starting row's - rule every
  // row out up front, before simulating anything.
  for (let i = 1; i < rows.length; i++) {
    const row = rows[i];
    if (row.length === 0 || row.some(c => c == null)) {
      return { family: 'none', reason: 'unpainted', detail: `row ${i} has an unpainted cell` };
    }
    if (row.length !== startingColors.length || !isPermutationOf(row as string[], startingColors)) {
      return { family: 'none', reason: 'multiset-mismatch', detail: `row ${i} is not a permutation of the starting row` };
    }
  }

  // Multiset check passed for every row - now try both directions. A match
  // must be EXACT across every row, not partial - see file header on why
  // this is the only safe standard.
  for (const direction of ['left', 'right'] as const) {
    const techniques = Array(rows.length - 1).fill({ type: 'diagonal' as const, direction });
    const simulated = simulatePattern(startingColors, techniques);
    const allMatch = rows.every((row, i) => row.every((c, p) => c === simulated[i][p]));
    if (allMatch) {
      return { family: 'diagonal', direction, startingColors };
    }
  }

  return { family: 'none', reason: 'no-exact-match' };
}
