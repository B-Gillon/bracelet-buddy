// TEMPORARY - DELETE AFTER TESTING IS APPROVED (see utils/solver/README.md).
// Web only: opening the app with ?solver=old makes Build Center use the old
// validity checks, so both can be compared on the same pattern. By default
// Build Center uses only utils/solver/.
import type { DualGrid } from '../types/pattern';
import { computeFamilyAwareValidity } from './familyAwareValidity';
import { computePatternValidityV2 } from './patternValidityV2';
import type { DiagramData } from './solver/diagram';

// Read once, at load: the app keeps other query params when it rewrites the URL.
export const USE_OLD_SOLVER =
  typeof window !== 'undefined' && new URLSearchParams(window.location?.search ?? '').get('solver') === 'old';

// The same two calls Build Center and its diagram used to make.
export function runOldCheck(dualGrid: DualGrid, palette: (string | null)[]) {
  const familyAware = computeFamilyAwareValidity(dualGrid, palette);
  const validity = computePatternValidityV2(dualGrid, palette);
  const invalidKnotKeys = new Set<string>();
  for (const c of validity.contradictions) {
    invalidKnotKeys.add(`${c.row}:${c.position}`);
    if (c.neighborRow != null && c.neighborPosition != null) {
      invalidKnotKeys.add(`${c.neighborRow}:${c.neighborPosition}`);
    }
  }
  const diagram: DiagramData = { edges: validity.edges, invalidKnotKeys, start: 'painted' };
  return { familyAware, diagram };
}
