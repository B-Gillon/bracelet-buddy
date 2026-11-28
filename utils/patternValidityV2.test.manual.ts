import { DualGrid } from '../types/pattern';
import { computePatternValidityV2, PatternValidityResultV2 } from './patternValidityV2';

// Same manual-test convention as patternValidity.test.manual.ts (no
// framework, console.log next to hand-verified "expected:" comments) -
// V2's input shape is DualGrid + palette instead of InstructionRow[], so
// fixtures are built directly as dualGrid literals instead of via
// mainRow/gapRow helpers.

// A reusable invariant checker, not just a one-off assertion for the case
// below: at every real knot, the SET of colors on its two incoming edges
// must equal the SET on its two outgoing edges (see file header physical
// rule). Independently re-verifies computePatternValidityV2's OWN `edges`
// output against that rule, rather than trusting `valid`/`contradictions`
// blindly - this is exactly the check that caught the first bug this
// file's case regresses against (see below), so it stays here as a
// standing check for any future case added to this file.
function checkBijectivity(edges: Record<string, string>): string[] {
  const outgoing: Record<string, { to: string; color: string }[]> = {};
  const incoming: Record<string, { from: string; color: string }[]> = {};
  for (const [key, color] of Object.entries(edges)) {
    const [src, dst] = key.split('->');
    (outgoing[src] ??= []).push({ to: dst, color });
    (incoming[dst] ??= []).push({ from: src, color });
  }
  const problems: string[] = [];
  const nodes = new Set([...Object.keys(outgoing), ...Object.keys(incoming)]);
  for (const node of nodes) {
    const out = outgoing[node] ?? [];
    const inc = incoming[node] ?? [];
    if (out.length === 2 && inc.length === 2) {
      const oc = out.map(e => e.color).sort();
      const ic = inc.map(e => e.color).sort();
      if (JSON.stringify(oc) !== JSON.stringify(ic)) {
        problems.push(`${node}: incoming={${ic}} outgoing={${oc}}`);
      }
    }
  }
  return problems;
}

function runBijectivityCheck(label: string, result: PatternValidityResultV2) {
  const problems = checkBijectivity(result.edges);
  console.log(`${label} bijectivity check:`, problems.length === 0 ? 'PASS' : `FAIL (${problems.length})`);
  problems.forEach(p => console.log('  ', p));
}

// Case 1: regression for this project's own test pattern #000024
// ("V2 - Test #4", 4x6 main / 5x7 gap, palette pink/cyan). This one
// fixture caught two separate, real bugs in sequence - both parts stay
// here since either could regress independently:
//
// Bug A (fixed in propagateFrom's bijectivity check): two different
// parent knots could each independently, validly from their own local
// view, decide to send the SAME set-member color to a shared child, since
// the per-edge validation only checked "is this value own-or-hidden",
// never "do this side's two edges actually cover BOTH members without
// repeating one". Before the fix, this pattern came back valid:true with
// a knot silently holding incoming={cyan,cyan} instead of {pink,cyan}.
//
// Bug B (fixed in isGroundTruth/isPassThrough, see file header point 1):
// fixing Bug A initially flipped this pattern to a PROVEN valid:false -
// but that proof itself turned out to rest on a wrong premise. The
// solver was treating every gap row's own recurring edge/idle position as
// certain ground truth (using its painted color as-is), when only the
// pattern's true one-time starting/ending boundary rows are actually
// certain - a recurring gap-row edge position's color is a derived
// pass-through, never an authored certainty. Once that was corrected,
// this pattern is genuinely valid:true - confirmed both by the solver and
// by hand-tracing the specific two ground-truth-forced deductions that
// had produced the false contradiction.
//
// Fixing Bug B also made Stage A/B need real search instead of getting
// most of the pattern resolved for free by (wrongly) trusting recurring
// edge positions - naive fixed-order search needed a 10x larger step cap
// and ~10s to resolve this same 11-row pattern. The most-constrained-
// variable-first reordering (nextHiddenTarget/nextPendingEdgeDecision)
// brought that back under the original 500,000-step cap in ~1s. If this
// case's timing regresses badly again, that's the first place to look.
console.log('--- Case 1: pattern #000024 regression (bijectivity + ground-truth scope + search-order) ---');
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
const t0 = performance.now();
const result1 = computePatternValidityV2(case1Grid, case1Palette);
const elapsedMs = performance.now() - t0;
console.log(JSON.stringify({ valid: result1.valid, stepLimitReached: result1.stepLimitReached, contradictions: result1.contradictions }));
console.log('expected: valid=true, stepLimitReached=false, contradictions=[]');
console.log(`solve time: ${elapsedMs.toFixed(0)}ms - expected: comfortably under the 500,000-step cap, roughly ~1s including JIT warmup (was ~10s before the search-order fix)`);
runBijectivityCheck('Case 1', result1);
console.log('expected: PASS (0 problems) - the returned edges map must never be internally inconsistent, valid or not');
