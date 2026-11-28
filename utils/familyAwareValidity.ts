// FAMILY-AWARE VALIDITY - orchestration layer between the pattern-family
// classifier (patternFamilyDetection.ts) and the solver (patternValidityV2.ts).
// Deliberately a SEPARATE file from the detector itself, per "don't broaden
// the detector to more families yet" - this adds routing/decision logic on
// top, it doesn't extend what counts as a family.
//
// REAL ROUTING (updated - see chat): a 'diagonal' classification now routes
// to computePatternValidityV2Directed(dualGrid, palette, family.direction)
// instead of the plain general solve. This IS the same lattice, same
// UnifiedSolver, same contradiction/backtracking machinery as the general
// path - not a separate diagonal-native solver over different geometry. An
// earlier attempt at a genuinely independent diagonal-lattice derivation
// (own/hidden crossing rules applied directly to the main/gap knot graph)
// was tried and rejected: tested against all 32 reasonable incoming/
// outgoing conventions, none reproduced patternSimulation.ts's technique
// semantics, because that technique requires a real bounce-back knot at
// each row's edge that this app's actual lattice has no way to represent
// (its edge positions are plain pass-throughs) - see patternValidityV2.ts's
// own DIRECTION-INFORMED FAST PATH note for the full account.
//
// What IS genuinely diagonal-specific here is the SEARCH ORDER:
// computePatternValidityV2Directed tries the direction-implied candidate
// first at every choice point, which can turn a search that needed real
// backtracking into one that needs very little. Measured directly against
// real pattern #000024 ("V2 - Test #4", confirmed diagonal/right): the
// correctly-directed run reached the answer in 13,026 steps versus the
// general path's 172,312 - a roughly 13x reduction. A wrong-direction hint
// costs nothing beyond wasted first guesses (tested with the opposite
// direction on the same pattern: fell back to 172,312 steps, i.e. no worse
// than the general path). Both agree with the general solver's `valid`
// verdict, since it's the identical CSP - a bad hint can only cost steps,
// never change the answer.
//
// `valid` for the 'diagonal' branch is therefore the REAL solved result
// from that directed run (not a hardcoded `true` as an earlier version of
// this file used) - more honest than the previous "a permutation is always
// physically tieable" argument, since that was a claim about
// patternSimulation's flat model, not this app's actual knot lattice.
// `searchSteps` is exposed so a caller can show the diagonal path genuinely
// ran differently, not just relabeled the general result.
//
// The 'general' branch is untouched by design: `valid` there IS exactly
// `renderData.valid`, and `renderData` itself is the exact same object
// `computePatternValidityV2(dualGrid, palette)` would return if called
// directly - verified in the test file via a byte-for-byte comparison, not
// just asserted in this comment.

import { DualGrid } from '../types/pattern';
import { computePatternValidityV2, computePatternValidityV2Directed, PatternValidityResultV2 } from './patternValidityV2';
import { detectDiagonalFamily } from './patternFamilyDetection';

export type FamilyAwareValidityResult =
  | {
      source: 'diagonal';
      direction: 'left' | 'right';
      startingColors: string[];
      valid: boolean;
      renderData: PatternValidityResultV2;
      searchSteps: number;
    }
  | {
      source: 'general';
      reason: 'too-few-rows' | 'unpainted' | 'multiset-mismatch' | 'no-exact-match';
      detail?: string;
      valid: boolean;
      renderData: PatternValidityResultV2;
    };

export function computeFamilyAwareValidity(
  dualGrid: DualGrid,
  palette: (string | null)[]
): FamilyAwareValidityResult {
  const family = detectDiagonalFamily(dualGrid);

  if (family.family === 'diagonal') {
    const directed = computePatternValidityV2Directed(dualGrid, palette, family.direction);
    return {
      source: 'diagonal',
      direction: family.direction,
      startingColors: family.startingColors,
      valid: directed.valid,
      renderData: directed,
      searchSteps: directed.searchSteps,
    };
  }

  const renderData = computePatternValidityV2(dualGrid, palette);
  return {
    source: 'general',
    reason: family.reason,
    detail: family.detail,
    valid: renderData.valid,
    renderData,
  };
}
