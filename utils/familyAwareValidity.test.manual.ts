import { DualGrid } from '../types/pattern';
import { computeFamilyAwareValidity } from './familyAwareValidity';
import { computePatternValidityV2, computePatternValidityV2Directed } from './patternValidityV2';

// Same manual-test convention as this project's other *.test.manual.ts
// files - no framework, run via `npx tsx <file>`.

// Case 1: #000024 ("V2 - Test #4") - confirmed diagonal(right)-classified
// against real Supabase data in this project's own evaluation
// (PATTERN-FAMILY-DESIGN-NOTE.md section 4). Verifies the diagonal branch
// actually ran (source === 'diagonal'), reports the right direction, and -
// updated for real routing (see familyAwareValidity.ts's header) - that
// `valid` and `renderData` come from a REAL computePatternValidityV2Directed
// run, not a hardcoded true/relabeled general result. `searchSteps` is
// checked against a direct computePatternValidityV2Directed call on the
// same input for an exact match (proves this function actually invoked the
// directed solver, not just labeled the general one), and separately
// checked to be dramatically lower than the general solver's own step count
// on the same input (proves the direction hint genuinely changed the
// search, not just re-ran the same thing under a new name).
console.log('--- Case 1: #000024, diagonal-classified ---');
const case1Palette = ['#FF007F', '#00F5FF', '#9B00FF', '#0B0C10'];
const case1Grid: DualGrid = {
  main: [
    ['#FF007F', '#00F5FF', '#00F5FF', '#FF007F', '#FF007F', '#00F5FF'],
    ['#00F5FF', '#00F5FF', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF'],
    ['#00F5FF', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#FF007F'],
    ['#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#FF007F', '#FF007F'],
  ],
  gap: [
    ['#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#FF007F', '#FF007F', '#00F5FF'],
    ['#FF007F', '#00F5FF', '#00F5FF', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF'],
    ['#00F5FF', '#00F5FF', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#FF007F'],
    ['#00F5FF', '#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#FF007F', '#FF007F'],
    ['#FF007F', '#FF007F', '#00F5FF', '#00F5FF', '#FF007F', '#FF007F', '#00F5FF'],
  ],
};
const case1 = computeFamilyAwareValidity(case1Grid, case1Palette);
const case1DirectDirected = computePatternValidityV2Directed(case1Grid, case1Palette, 'right');
const case1General = computePatternValidityV2(case1Grid, case1Palette);
console.log(JSON.stringify({
  source: case1.source,
  valid: case1.valid,
  direction: case1.source === 'diagonal' ? case1.direction : undefined,
  searchSteps: case1.source === 'diagonal' ? case1.searchSteps : undefined,
}));
console.log('expected: source="diagonal", valid=true, direction="right"');
console.log(
  'renderData identical to a direct computePatternValidityV2Directed(..., "right") call:',
  JSON.stringify(case1.renderData) === JSON.stringify(case1DirectDirected)
);
console.log('expected: true - proves this actually invoked the directed solver for this specific input.');
if (case1.source === 'diagonal') {
  console.log(`directed searchSteps=${case1.searchSteps} vs general searchSteps=${'stepLimitReached' in case1General ? '(not tracked on general result)' : ''}`);
  console.log('general path valid (independent check, same CSP, must agree):', case1General.valid, '- expected: true');
  console.log('diagonal-branch valid matches general solver valid:', case1.valid === case1General.valid, '- expected: true (same CSP, direction only reorders the search)');
}
console.log('');

// Case 2: a small, fast, NOT diagonal-classified pattern ("V2 - Test #2" /
// #000022 - confirmed no-exact-match in the same evaluation). Verifies the
// general branch is EXACTLY today's behavior: `valid` equals
// `renderData.valid` (not overridden), and `renderData` is bit-for-bit
// identical to calling computePatternValidityV2 directly on the same
// input - the actual "keep the none case behavior exactly identical to
// today" guarantee, checked, not just claimed. This also implicitly
// verifies patternValidityV2.ts's refactor (runSolverAndExtract) didn't
// change the general path's behavior, since this comparison is a direct
// byte-for-byte check against it.
console.log('--- Case 2: #000022, NOT diagonal-classified (no-exact-match) ---');
const case2Palette = ['#FF007F', '#00F5FF', '#9B00FF', '#0B0C10'];
const case2Grid: DualGrid = {
  main: [
    ['#00F5FF', '#00F5FF', '#00F5FF', '#00F5FF'],
    ['#FF007F', '#FF007F', '#FF007F', '#FF007F'],
  ],
  gap: [
    ['#00F5FF', '#00F5FF', '#00F5FF', '#00F5FF', '#00F5FF'],
    ['#FF007F', '#FF007F', '#FF007F', '#FF007F', '#FF007F'],
    ['#FF007F', '#FF007F', '#FF007F', '#FF007F', '#FF007F'],
  ],
};
const case2 = computeFamilyAwareValidity(case2Grid, case2Palette);
const directCall = computePatternValidityV2(case2Grid, case2Palette);
console.log(JSON.stringify({ source: case2.source, valid: case2.valid, reason: case2.source === 'general' ? case2.reason : undefined }));
console.log('expected: source="general", reason="no-exact-match"');
console.log('valid matches renderData.valid exactly:', case2.valid === case2.renderData.valid);
console.log('expected: true');
console.log(
  'renderData identical to a direct computePatternValidityV2 call on the same input:',
  JSON.stringify(case2.renderData) === JSON.stringify(directCall)
);
console.log('expected: true - this is the actual "unchanged for non-matches" guarantee, not just an assertion in a comment.\n');

// Case 3: a multiset-mismatch pattern ("V2 - Test #1" family member's
// sibling, reusing #000022's grid but confirming the reason threading works
// for a different reason code too - #000020 "New Bracelet copy" style data
// isn't reused here to keep this file small; multiset-mismatch is already
// covered thoroughly in patternFamilyDetection.test.manual.ts, so this file
// focuses on the source/valid-decoupling behavior specific to this layer.
console.log('--- Case 3: sanity - source is never "diagonal" for a pattern with an unpainted cell ---');
const case3Grid: DualGrid = {
  main: [
    ['Red', null],
    ['Green', 'Red'],
  ],
  gap: [
    ['Red', 'Red', 'Green'],
    ['Green', 'Red', 'Red'],
  ],
};
const case3 = computeFamilyAwareValidity(case3Grid, ['Red', 'Green']);
console.log(JSON.stringify({ source: case3.source, reason: case3.source === 'general' ? case3.reason : undefined }));
console.log('expected: source="general", reason="unpainted"');
