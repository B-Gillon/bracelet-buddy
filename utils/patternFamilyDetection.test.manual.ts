import { DualGrid, PatternGrid } from '../types/pattern';
import { simulatePattern } from './patternSimulation';
import { detectDiagonalFamily } from './patternFamilyDetection';

// Same manual-test convention as this project's other *.test.manual.ts
// files - no framework, console.log next to hand-verified "expected:"
// comments, run via `npx tsx <file>`.

// Builds a DualGrid.main from a desired row sequence (rows[L][p] = the
// color of string p at length position L) - the exact inverse of
// knotInstructions.ts's readColumnColors, which reverses the outer array
// index (gridRowIndex = knotCount - 1 - p). Getting this backwards would
// silently flip which direction 'left'/'right' means - see
// patternFamilyDetection.ts's own header note on this.
function buildMainGrid(rows: string[][]): PatternGrid {
  const lengthCount = rows.length;
  const width = rows[0].length;
  const main: PatternGrid = Array.from({ length: width }, () => new Array(lengthCount).fill(null));
  for (let L = 0; L < lengthCount; L++) {
    for (let p = 0; p < width; p++) {
      const i = width - 1 - p;
      main[i][L] = rows[L][p];
    }
  }
  return main;
}

// A minimal, geometrically-valid (if visually meaningless) gap grid - the
// detector never reads gap colors, but buildRawRows still needs a
// correctly-shaped array to iterate without crashing.
function fillerGapGrid(width: number, lengthCount: number): PatternGrid {
  const gapWidth = width + 1;
  return Array.from({ length: gapWidth }, () => new Array(lengthCount + 1).fill(null));
}

function gridFromRows(rows: string[][]): DualGrid {
  const width = rows[0].length;
  const lengthCount = rows.length;
  return { main: buildMainGrid(rows), gap: fillerGapGrid(width, lengthCount) };
}

// Case 1: TRUE POSITIVE - genuinely built by simulating 'diagonal', direction
// 'right', from a 5-string starting layout. The detector should find this
// exact direction and report it, using the same simulatePattern function
// the pattern was generated with (independent re-derivation, not a
// tautology - the detector doesn't know which direction was used).
console.log('--- Case 1: true positive (diagonal, right) ---');
const startingColors1 = ['Red', 'Green', 'Blue', 'Yellow', 'Purple'];
const techniques1 = Array(7).fill({ type: 'diagonal' as const, direction: 'right' as const });
const rows1 = simulatePattern(startingColors1, techniques1);
const result1 = detectDiagonalFamily(gridFromRows(rows1));
console.log(JSON.stringify(result1));
console.log('expected: family="diagonal", direction="right"\n');

// Case 2: TRUE POSITIVE - direction 'left'.
console.log('--- Case 2: true positive (diagonal, left) ---');
const techniques2 = Array(5).fill({ type: 'diagonal' as const, direction: 'left' as const });
const rows2 = simulatePattern(startingColors1, techniques2);
const result2 = detectDiagonalFamily(gridFromRows(rows2));
console.log(JSON.stringify(result2));
console.log('expected: family="diagonal", direction="left"\n');

// Case 3: NEGATIVE - multiset mismatch. This project's own periodic 6-string
// test pattern (from the step-cap investigation) - looks like a diagonal
// stripe, confirmed shift-by-1 periodic along the width axis, but is NOT a
// permutation row-to-row (row 0 has one pink diamond, row 1 has none). The
// detector must reject this outright via the free pre-check, not attempt
// (and coincidentally pass) a simulation match.
console.log('--- Case 3: negative, multiset mismatch (real periodic test pattern) ---');
const periodicMain: PatternGrid = [
  ['#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10'],
  ['#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F'],
  ['#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F'],
  ['#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF'],
  ['#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF'],
  ['#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF'],
];
const periodicGap: PatternGrid = [
  ['#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10'],
  ['#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F'],
  ['#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F'],
  ['#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF'],
  ['#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF'],
  ['#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF'],
  ['#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF', '#0B0C10', '#0B0C10', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#9B00FF', '#9B00FF'],
];
const result3 = detectDiagonalFamily({ main: periodicMain, gap: periodicGap });
console.log(JSON.stringify(result3));
console.log('expected: family="none", reason="multiset-mismatch"\n');

// Case 4: NEGATIVE - passes the multiset pre-check (every row IS a genuine
// permutation of row 0) but was built with 'chevron', not 'diagonal' - must
// not false-positive just because permutation-preservation holds.
console.log('--- Case 4: negative, real permutation but wrong technique (chevron) ---');
const startingColors4 = ['Red', 'Green', 'Blue', 'Yellow', 'Purple', 'Orange'];
const chevronTechniques4 = Array(6).fill({ type: 'chevron' as const, splitCol: 2 });
const rows4 = simulatePattern(startingColors4, chevronTechniques4);
const result4 = detectDiagonalFamily(gridFromRows(rows4));
console.log(JSON.stringify(result4));
console.log('expected: family="none", reason="no-exact-match" (every row IS a permutation, so it clears the pre-check, but no diagonal direction reproduces a chevron result)\n');

// Case 5: edge case - unpainted cell in the starting row.
console.log('--- Case 5: edge case, unpainted starting cell ---');
const partialMain: PatternGrid = [
  ['Red', null],
  ['Green', 'Red'],
];
const result5 = detectDiagonalFamily({ main: partialMain, gap: fillerGapGrid(2, 2) });
console.log(JSON.stringify(result5));
console.log('expected: family="none", reason="unpainted"\n');

// Case 6: edge case - only one main row (nothing to compare against).
console.log('--- Case 6: edge case, too few rows ---');
const singleRowMain: PatternGrid = [['Red'], ['Green']];
const result6 = detectDiagonalFamily({ main: singleRowMain, gap: fillerGapGrid(2, 1) });
console.log(JSON.stringify(result6));
console.log('expected: family="none", reason="too-few-rows"\n');
