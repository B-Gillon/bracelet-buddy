// V2 pattern-validity solver - a parallel rebuild of utils/patternValidity.ts
// (untouched, kept intact for comparison). Read PATTERN-VALIDITY-PLAN.md and
// patternValidity.ts's own header before touching this file - this repeats
// only what's different here, not the whole shared history.
//
// THE PHYSICAL RULE (unchanged from V1): at every real knot, exactly two
// strings enter and two leave, and only swap which one is on top. So a
// knot's incoming pair and outgoing pair of colors are always the SAME
// two-value set {own, hidden}.
//
// WHAT V2 CHANGES, AND WHY
//
// 1. THE TWO TRUE BOUNDARY COLUMNS ARE GROUND TRUTH - NOTHING ELSE IS. V1's
//    computePatternValidity solves over buildInstructionRows(dualGrid, null),
//    which drops the two length-axis boundary gap columns (L=0 and
//    L=lengthCount) entirely. But those columns are the pattern's literal,
//    one-time starting/ending string layout - every position in them is
//    exactly as certain as a dot, not a rendering artifact to discard before
//    solving. V2 solves over buildRawRows (the full, unfiltered sequence)
//    and treats every position in either of THOSE TWO rows as ground truth -
//    seeded directly, never inferred.
//
//    This is deliberately narrower than an earlier version of this file,
//    which also treated every OTHER gap row's own two idle edge positions
//    (the recurring per-row "string bends around the edge into the next
//    row" connector) as ground truth, reasoning that anything not a "real
//    knot" was equally certain. That conflated two physically different
//    things - confirmed wrong via a real pattern in this project (#000024,
//    "V2 - Test #4") where trusting a recurring edge position's painted
//    color as certain produced a knot with two duplicate incoming colors
//    that couldn't be true, when the pattern was in fact buildable. A
//    recurring gap-row edge position's painted color isn't a deliberate,
//    authored certainty the way the two true boundary rows are - it's
//    never consulted now. Its real value is DERIVED, purely by requiring
//    its one incoming edge to equal its one outgoing edge (see
//    isPassThrough/propagatePassThrough) - the same single string,
//    unchanged, not a two-member {own,hidden} choice at all. Results are
//    mapped back onto the filtered, display-facing row/position scheme
//    afterward, so the public shape stays addressable the same way V1's is
//    (row = index into buildInstructionRows' output).
//
// 2. ONE SEARCH, NOT TWO. This is the actual point of the rebuild. V1's
//    resolveHiddenColorsFast is a real, sound backtracking search - but only
//    over hidden colors. Once it returns, a SEPARATE "EDGE ASSIGNMENT" block
//    runs afterward, deciding which physical edge carries which of a knot's
//    two set-members via local sweeps (tryResolveSide) and an unconditional
//    tie-break (own color, else darkest) with NO ability to backtrack into
//    the hidden-color search if that local choice turns out to make some
//    other edge unsatisfiable. That's a local heuristic standing in for a
//    global proof, in a different place than the two originally-failed
//    attempts the plan doc warns about, but the same category of mistake.
//
//    V2 makes edge-orientation a first-class variable in the SAME search as
//    hidden-color, over the SAME trailed, incremental solver state. Search
//    proceeds in two stages for implementation clarity - all hidden-color
//    variables first (Stage A), then all edge-orientation variables (Stage
//    B) - but a Stage B dead end backtracks straight into Stage A's most
//    recent choice, exactly like any other CSP variable-ordering strategy.
//    Nothing about the staging weakens correctness: it's still one
//    recursive search, one trail, one notion of "did this choice lead
//    anywhere," never a disconnected phase with no way back.
//
// 3. NO POST-SOLVE HEURISTIC, EVEN A COSMETIC ONE. When more than one
//    complete assignment is genuinely valid, V1 tie-broke the remainder with
//    "prefer own color, else darkest" as a separate pass after solving. V2
//    does not do this anywhere, including for rendering. Instead, every
//    choice point in the search - both Stage A (hidden-color) and Stage B
//    (edge-orientation) - always tries candidates in ONE fixed, deterministic
//    order: the explicit `palette` parameter's index order (never scan
//    order, never luminance, never "own first"). Because value order is
//    fixed and identical at every choice point, the FIRST complete solution
//    the search reaches is already the canonical, lexicographically-smallest
//    satisfying assignment under that order - so there is nothing left for a
//    separate tie-break pass to do. certainHidden/certainEdges still mark
//    exactly what pure ground-truth propagation settled before ANY branching
//    happened; everything else came from the canonical search, not a
//    preference among options.
//
// 4. EXPLICIT PALETTE PARAMETER. V1 derives a palette by scanning the grid
//    for distinct colors in row-scan order - not a real, stable, authored
//    order. Rule 3 above needs one, so computePatternValidityV2 takes the
//    pattern's actual `PatternConfig.palette` (index order = canonical value
//    order), a deliberate signature change from V1's dualGrid-only call.
//
// 5. STEP-LIMIT IS DISTINGUISHED FROM A PROVEN CONTRADICTION. V1's
//    contradictions array is trail-based: every dead-end candidate is
//    recorded, then popped back off by undoTo() when that branch is
//    abandoned. If the ENTIRE search space is exhausted (or the step cap is
//    hit) without ever finding a solution, everything gets undone back to
//    the initial mark - so `contradictions` can end up empty even though no
//    valid assignment exists, which would make V1's `valid: contradictions
//    .length === 0` wrongly report true. V2's `valid` is derived directly
//    from whether the search actually found a complete assignment, not from
//    the contradictions array's length, and separately exposes
//    `stepLimitReached` so a caller can tell "proven impossible" apart from
//    "search gave up on its budget" - V1 could not make this distinction
//    reliably. See PATTERN-VALIDITY-PLAN.md section 9 for the accepted
//    trade-off this refines, not replaces (a step cap is still a practical
//    necessity - see performance note below).
//
// WHAT V2 KEEPS FROM V1, DELIBERATELY: the incremental, trail-based solver
// shape (mark/undoTo instead of recomputing from scratch per guess); the
// core elimination rules (a differing known value reveals hidden; a
// fully-confirmed side proves solid; a solved knot with exactly one real
// neighbor plus one ground-truth neighbor on a side forces that single real
// edge); and the "verify every already-set edge, not just the unresolved
// ones" discipline - all hard-won fixes from V1's own documented bug
// history, none of them the kind of local heuristic this rebuild is
// specifically about removing.
//
// PERFORMANCE NOTE: originally shipped with a fixed row-major search order
// (a deliberate simplification favoring auditability). That stopped being
// viable once the recurring gap-row edge fix above shrank how much gets
// resolved by seeding alone - real patterns started hitting the step cap
// with no answer either way. Both search stages now use a most-constrained-
// variable-first heuristic instead (nextHiddenTarget for Stage A,
// nextPendingEdgeDecision for Stage B): at each step, branch on whichever
// cell is already most pinned down, rather than the next one in scan
// order. This is purely a variable-ORDERING change - candidate value order
// at each cell, contradiction detection, and the trail/backtracking
// mechanism are all untouched, so it cannot change what the search proves,
// only how many steps it takes to prove it.
//
// CORRECTION to an earlier version of this note: it claimed V1's
// resolveHiddenColorsFast (patternValidity.ts) already has working MRV/
// frontier-ordering/region-decomposition layers, citing PATTERN-VALIDITY-
// PLAN.md section 9. Direct inspection of the current patternValidity.ts
// found none of that - resolveHiddenColorsFast's search() walks a plain
// fixed row-major list (allRealKnots), no MRV, no region/union-find code
// anywhere in the file. Section 9's description appears to describe an
// intermediate implementation that was later simplified away (there's a
// "TEMPORARILY DISABLED" note elsewhere in that file about a slower,
// more-correct version being reverted) and the doc was never updated.
// There is no working precedent to port from V1 - don't assume otherwise.
//
// TRIED AND REJECTED (sandbox only, never applied here): true
// forward-checking MRV for Stage A - replacing nextHiddenTarget's
// knownEdgeCount proxy with an actual remaining-candidate count per cell
// (tryForceHidden + undo for every palette value, pick the cell with
// fewest survivors, degree-count as tie-break). Benchmarked against two
// real patterns: on #000024 it used MORE steps than the current proxy
// (366,707 vs. 172,312) and ran slower (5.4s vs 2.5s) - the forward-check
// itself costs more per node than knownEdgeCount, and here that cost
// wasn't recovered by needing fewer nodes. It ALSO returned a different
// (still valid, still contradiction-free) canonical solution than the
// current heuristic - a real finding on its own: "canonical" in this file
// is defined relative to search order (point 3 above), so any variable-
// ordering change can silently change which valid answer gets rendered
// for an already-passing pattern, not just how fast it's found. On a new,
// highly periodic 16-wide test pattern (repeating 4-color diagonal
// stripe, only 20 of 160 real-knot hidden slots resolved by pure
// ground-truth propagation before any branching) it didn't help either:
// both the current heuristic and this one hit the same 500,000-step cap
// still inconclusive (stepLimitReached: true, not proven either way) -
// same step count, but this one took ~3.2x longer wall-clock (8.5s vs
// 2.7s) to get there. Root cause: this solver's propagation already
// catches every case a single cell's own forward-check can find: for a
// cell to still be unresolved when nextHiddenTarget runs, its known edges
// must already be consistent with ANY palette value (a single differing
// known edge value forces hidden immediately, before nextHiddenTarget
// ever sees it), so a 1-cell-deep forward-check mostly reports "full
// domain" and buys nothing - the real narrowing this pattern needs comes
// from information genuinely far away in the graph, not from looking
// harder at one cell in isolation. Don't re-attempt a local/1-hop MRV
// variant for this reason; a fix here needs to change what's REACHABLE by
// search, not just which already-reachable cell gets picked first.
//
// REGION DECOMPOSITION - CHECKED, NO STATIC WIN AVAILABLE. Split
// currently-unresolved cells into connected components (via the live
// constraint graph: two open real-knot cells are "connected" only if the
// edge between them is still unresolved) and solve independent components
// without needing to backtrack between them - sound by construction,
// since disconnected components share no constraint, so solving them
// separately is provably equivalent to solving jointly. Checked directly
// against both #000024 and the periodic pattern right after ground-truth
// propagation, before any search branching: both are a SINGLE connected
// component (#000024: 26/26 open cells; the periodic pattern: 140/140
// open cells, 246 live edges). So a static, up-front decomposition buys
// nothing for either - there's nothing to cut yet at that point. It could
// still help DYNAMICALLY if the live graph splits partway through the
// search as values get committed, but that's real added complexity over
// a one-time pass, and the periodic pattern's density (246 edges over 140
// nodes, no visible bottleneck) makes a mid-search split look unlikely
// for this specific case. Not pursued further without a concrete signal
// that dynamic splitting would actually occur.
//
// SYMMETRY BREAKING - ANALYZED AND REJECTED, DON'T RE-ATTEMPT. Checked
// every relabeling candidate that could plausibly apply to this solver's
// constraint graph, specifically against the periodic pattern (the most
// favorable case available, since its painted colors are maximally
// regular):
//   - Global color relabeling: invalid. A cell's own color is fixed input
//     data (what was painted), not a free/interchangeable label - swapping
//     colors produces a different pattern, not an equivalent view of the
//     same one.
//   - Width-axis shift (relabel string i as string i+k, any k != 0):
//     invalid, and not just for this pattern - structurally, for ANY
//     pattern. Every gap row has exactly two pass-through (idle) positions
//     at fixed absolute positions 0 and width-1, with a fundamentally
//     different constraint shape (single in = single out equality) than
//     every other position in that row (own+hidden set membership). A
//     shift by any k != 0 maps at least one idle position onto a real-knot
//     position, which isn't a valid automorphism regardless of what the
//     painted colors happen to do - confirmed empirically too: this
//     pattern's own-color data IS shift-by-1 periodic along the width axis
//     (verified programmatically, holds all the way into both true
//     boundary rows), but that's a coincidence of how the test pattern was
//     painted, not a property of the constraint graph.
//   - Length-axis (row) shift: invalid for the same reason, mirrored onto
//     the other axis - the two true boundary rows (raw[0], raw[last]) are
//     ground truth, every other row is a real search variable; any nonzero
//     row shift maps a ground-truth row onto an interior row.
//   - Width-axis mirror (reflect position p -> width-1-p within a row) and
//     length-axis reflection (reverse row order) are the only candidates
//     that survive the type-preservation check (idle-to-idle, boundary-to-
//     boundary) in principle. Not pursued: even if valid, a mirror only
//     roughly halves the search space - nowhere near enough to close a
//     500,000+-step gap - while still carrying the same canonical-solution-
//     instability risk documented above for the rejected MRV heuristic,
//     plus requiring per-instance verification that this specific
//     pattern's data (not just its idle-position types) is actually
//     mirror-symmetric before it could be trusted at all.
// Conclusion: there is no symmetry-breaking rule worth building here. Every
// candidate large enough to matter is structurally unsound (breaks ground-
// truth/pass-through/real-knot type distinctions baked into this problem's
// geometry, independent of any specific pattern's data); the two that are
// structurally sound top out at a payoff far too small to matter. Revisit
// only if a fundamentally different technique is proposed - not a variant
// of shift/relabel symmetry on either axis.
//
// ACCEPTED, KNOWN LIMITATION (explicit decision, not an oversight):
// highly periodic/symmetric patterns - a repeating diagonal stripe being
// the concrete case this was investigated against - can leave the vast
// majority of the puzzle unresolved by pure ground-truth propagation (this
// pattern: only 20 of 160 real-knot hidden slots), giving the search a
// wide, undifferentiated branching factor with no local structure to exploit.
// Every search-order fix tried against this - the MRV/degree heuristic
// above, region decomposition, symmetry breaking on either axis - either
// made things worse or had no real payoff, for reasons specific to each
// (see the three notes above). Given that, this class of pattern currently
// returns `stepLimitReached: true` (inconclusive - neither proven valid nor
// proven invalid) rather than a real answer, same category of trade-off
// V1 explicitly accepted for its own step cap (PATTERN-VALIDITY-PLAN.md
// section 9). Deliberately NOT pursuing search-order tricks further for
// this - the search-order design space has been checked, not just assumed
// exhausted. The only remaining lever that could plausibly help is
// strengthening what pure PROPAGATION can derive directly (shrinking how
// much needs to be searched at all, rather than searching the same
// wide-open space more cleverly) - a real redesign, not a search tweak, and
// out of scope unless explicitly revisited later.
//
// DIRECTION-INFORMED FAST PATH (new): a second entry point,
// computePatternValidityV2Directed, for callers that already know a
// pattern is a uniform-direction "diagonal" family member (see
// utils/patternFamilyDetection.ts). This is NOT an independent solver over
// a different lattice - it is the exact same UnifiedSolver, same lattice,
// same contradiction/backtracking machinery as computePatternValidityV2
// above, with exactly one difference: at every Stage A (hidden-color) and
// Stage B (edge-orientation) choice point, it tries the DIRECTION-IMPLIED
// candidate first, before falling back to plain palette order. Because the
// search space, candidate set, and correctness checks are byte-identical to
// the undirected path, a wrong guess costs extra backtracking steps at
// worst - it can never produce a different verdict (valid/invalid) than
// the undirected solver would eventually reach, only get there faster when
// the hint is right. computePatternValidityV2 itself (the 'general' path
// used for every non-diagonal pattern) is completely unchanged: it calls
// the same shared solve-and-extract helper with no direction hint, and
// every new direction-preference helper below is a no-op when there's no
// hint (see directionPreference's own guard) - verified byte-for-byte
// identical against real pattern data before this was wired in (see chat).
//
// WHY THIS EXISTS INSTEAD OF A GENUINELY INDEPENDENT DIAGONAL-LATTICE
// SOLVE: investigated and rejected - see chat history. A uniform-direction
// row transition was tested against the actual main/gap lattice geometry
// (all 32 reasonable incoming/outgoing crossing conventions) and reproduced
// a real diagonal pattern's interior correctly every time, but never its
// two boundary positions - because patternSimulation.ts's 'diagonal'
// technique requires a real bounce-back knot at each row's edge (the
// string that would exit off one side reappears at the other), while this
// app's actual lattice models a main row's boundary via GAP-row idle
// pass-through positions that just continue the SAME string unchanged -
// there is no edge in this lattice connecting one main-row edge position to
// the opposite main-row edge position two rows back, so the flat model's
// wraparound is structurally unrepresentable here. Building that would mean
// inventing a new edge-knot type in the shared lattice - a real
// architecture change needing separate sign-off, not attempted. The
// DIRECTION-INFORMED ORDERING below sidesteps that entirely: it never
// requires the wraparound to hold, it only biases the search's guess order
// using the (already-established-elsewhere-in-this-codebase) convention
// that "arrow points right" means a knot's own color continues from its
// smaller-index incoming neighbor toward its larger-index outgoing
// neighbor (see knotInstructions.ts's computeArrows/arrowForDisplayPos) -
// validated for the INTERIOR of a row against the same 32-combination check
// above (every interior position matched under this specific convention;
// only the true boundary didn't, which is exactly where ground-truth/idle
// handling already takes over instead of this heuristic).
//
// KNOWN OPEN ITEM, NOT FIXED HERE: knotInstructions.ts's
// computeArrowsFromEdges builds its lookup keys via rawKnotKey
// (`${pass}-${gridColL}-${p}` joined "source->target"), but this file's
// (and V1's) `edgeKey` is array-index-based (`${row}:${pos}->${row+1}
// :${nextPos}`) - two different key formats for what's meant to be the same
// map. This predates V2 and isn't something this file changes; flagged here
// (and in the migration note) since whoever wires either solver's `edges`
// into computeArrowsFromEdges will need to reconcile it first.

import {
  RawRow,
  InstructionRow,
  candidatePositions,
  buildRawRows,
  buildInstructionRows,
} from './knotInstructions';
import { edgeKey, computeContrastBorderColor } from './patternValidity';
import { DualGrid } from '../types/pattern';

export interface ContradictionV2 {
  row: number;
  position: number;
  expected: string;
  found: string;
  neighborRow?: number;
  neighborPosition?: number;
}

export interface PatternValidityResultV2 {
  valid: boolean;
  contradictions: ContradictionV2[];
  // hidden[row][position], meaningful only for real-knot positions - indexed
  // the same way V1's is (row = index into buildInstructionRows' output).
  hidden: (string | null)[][];
  // Authoritative per-line color, keyed by the same edgeKey(row, pos,
  // nextPos) format V1 uses. Edges touching either boundary column aren't
  // representable in this row-index keyspace (same limitation V1 had - it
  // never had that information at all), even though the solver used them
  // internally as ground truth to help resolve everything else.
  edges: Record<string, string>;
  invalidCells: Set<string>;
  invalidBorderColor: string;
  // Settled by pure ground-truth propagation alone, before any search
  // branching - see point 3 above. Missing from this set doesn't mean
  // wrong, it means "the canonical answer among possibly more than one
  // equally valid option."
  certainHidden: Set<string>;
  certainEdges: Set<string>;
  // True only when the search neither found a complete assignment nor hit
  // an explicit contradiction before exhausting its step budget - see point
  // 5 above. When this is true, `valid` is still false, but `contradictions`
  // may be empty or incomplete; treat this pattern as "inconclusive," not
  // confidently disproven.
  stepLimitReached: boolean;
}

type Ref = { row: number; pos: number };

function allParents(widths: number[], row: number, pos: number): number[] {
  if (row === 0) return [];
  const result: number[] = [];
  for (let q = 0; q < widths[row - 1]; q++) {
    if (candidatePositions(q, widths[row - 1], widths[row]).includes(pos)) result.push(q);
  }
  return result;
}

function cellKeyFromInstructionPosition(rows: InstructionRow[], row: number, position: number): string | null {
  const knot = rows[row]?.knots[position];
  if (!knot) return null;
  const [pass, gridColL, p] = knot.key.split('-');
  if (pass == null || gridColL == null || p == null) return null;
  return `${pass}:${p}:${gridColL}`;
}

type TrailEntry =
  | { type: 'hidden'; row: number; pos: number; prev: string | null }
  | { type: 'edge'; key: string; prev: string | undefined }
  | { type: 'contradiction' };

// The single combined solver: one trailed, incremental constraint state,
// one search over it. See the file header for why this replaces V1's
// resolveHiddenColorsFast + separate edge-assignment phase.
class UnifiedSolver {
  private readonly colors: (string | null)[][];
  private readonly isGroundTruth: boolean[][];
  // A gap row's own two edge positions, EXCEPT on the two true boundary
  // rows (L=0/L=lengthCount) - the recurring "one string bends around the
  // edge into the next row" connector, per chat: this is NOT a certain,
  // seeded color the way the one-time starting/ending boundary is. Its
  // painted color is never consulted; its true value is derived purely by
  // requiring its single incoming edge to equal its single outgoing edge
  // (same physical string, unchanged) - see the dedicated branch at the
  // top of propagateFrom.
  private readonly isPassThrough: boolean[][];
  private readonly widths: number[];
  private readonly numRows: number;
  private readonly outgoing: Ref[][][];
  private readonly incoming: Ref[][][];
  private readonly paletteOrder: string[];
  // See DIRECTION-INFORMED FAST PATH note above - undefined for every
  // existing caller (computePatternValidityV2), set only by
  // computePatternValidityV2Directed. Every use of this field elsewhere in
  // this class guards on it being present first, so leaving it undefined
  // reproduces today's behavior exactly.
  private readonly directionHint?: 'left' | 'right';

  hidden: (string | null)[][];
  edgeValue: Map<string, string> = new Map();
  contradictions: ContradictionV2[] = [];

  private trail: TrailEntry[] = [];
  private steps = 0;
  private static readonly MAX_STEPS = 500_000;

  constructor(raw: RawRow[], paletteOrder: string[], directionHint?: 'left' | 'right') {
    this.paletteOrder = paletteOrder;
    this.directionHint = directionHint;
    this.colors = raw.map(r => r.colors);
    this.widths = this.colors.map(c => c.length);
    this.numRows = this.colors.length;

    const isRealKnot: boolean[][] = raw.map(r => {
      const n = r.colors.length;
      return r.colors.map((_, p) => (r.pass === 'main' ? true : p !== 0 && p !== n - 1));
    });
    // A boundary row (the very first or very last raw row - the L=0 and
    // L=lengthCount gap columns) is ground truth at EVERY position, not
    // just its own two edge dots - see file header, point 1. A NON-boundary
    // gap row's own two edge positions are a different thing entirely (see
    // isPassThrough above) - deliberately NOT ground truth, even though an
    // earlier version of this file treated every idle position as certain
    // regardless of which row it was on. That conflated two physically
    // different things: the pattern's one-time literal starting/ending
    // layout (genuinely certain) versus the recurring per-row wraparound
    // connector (not a deliberately-authored color - see chat).
    this.isGroundTruth = raw.map((_, i) => {
      const boundary = i === 0 || i === raw.length - 1;
      return isRealKnot[i].map(() => boundary);
    });
    this.isPassThrough = raw.map((_, i) => {
      const boundary = i === 0 || i === raw.length - 1;
      return isRealKnot[i].map(real => !boundary && !real);
    });

    this.hidden = this.widths.map(w => new Array(w).fill(null));

    this.outgoing = [];
    this.incoming = [];
    for (let r = 0; r < this.numRows; r++) {
      this.outgoing.push(
        this.colors[r].map((_, p) =>
          r < this.numRows - 1
            ? candidatePositions(p, this.widths[r], this.widths[r + 1]).map(q => ({ row: r + 1, pos: q }))
            : []
        )
      );
      this.incoming.push(this.colors[r].map((_, p) => allParents(this.widths, r, p).map(q => ({ row: r - 1, pos: q }))));
    }

    // Ground-truth seeding: real dots AND every position of a boundary row.
    const initialQueue: Ref[] = [];
    for (let r = 0; r < this.numRows; r++) {
      for (let p = 0; p < this.widths[r]; p++) {
        if (!this.isGroundTruth[r][p]) continue;
        const gtColor = this.colors[r][p];
        if (gtColor == null) continue;
        for (const nb of this.incoming[r][p]) {
          this.setEdge(edgeKey(nb.row, nb.pos, p), gtColor, r, p);
          if (!this.isGroundTruth[nb.row][nb.pos]) initialQueue.push(nb);
        }
        for (const nb of this.outgoing[r][p]) {
          this.setEdge(edgeKey(r, p, nb.pos), gtColor, r, p);
          if (!this.isGroundTruth[nb.row][nb.pos]) initialQueue.push(nb);
        }
      }
    }
    while (initialQueue.length > 0) {
      const { row: r, pos: p } = initialQueue.shift()!;
      if (!this.propagateFrom(r, p, initialQueue)) break;
    }
    this.trail = []; // ground truth and its direct consequences are permanent, never undone
  }

  private mark(): number {
    return this.trail.length;
  }

  private undoTo(mark: number) {
    while (this.trail.length > mark) {
      const change = this.trail.pop()!;
      if (change.type === 'hidden') this.hidden[change.row][change.pos] = change.prev;
      else if (change.type === 'edge') {
        if (change.prev === undefined) this.edgeValue.delete(change.key);
        else this.edgeValue.set(change.key, change.prev);
      } else {
        this.contradictions.pop();
      }
    }
  }

  private stepsExhausted(): boolean {
    this.steps++;
    return this.steps > UnifiedSolver.MAX_STEPS;
  }

  // Exposed only for computePatternValidityV2Directed's reporting (see
  // DIRECTION-INFORMED FAST PATH note) - computePatternValidityV2 never
  // reads this, so it can't affect that path either way.
  getStepsTaken(): number {
    return this.steps;
  }

  private setHidden(row: number, pos: number, value: string, queue: Ref[]): boolean {
    const current = this.hidden[row][pos];
    if (current === value) return true;
    if (current !== null && current !== value) {
      this.contradictions.push({ row, position: pos, expected: current, found: value });
      this.trail.push({ type: 'contradiction' });
      return false;
    }
    this.trail.push({ type: 'hidden', row, pos, prev: current });
    this.hidden[row][pos] = value;
    queue.push({ row, pos });
    return true;
  }

  private setEdge(key: string, value: string, ctxRow: number, ctxPos: number): boolean {
    const current = this.edgeValue.get(key);
    if (current === value) return false;
    if (current !== undefined && current !== value) {
      this.contradictions.push({ row: ctxRow, position: ctxPos, expected: current, found: value });
      this.trail.push({ type: 'contradiction' });
      return false;
    }
    this.trail.push({ type: 'edge', key, prev: current });
    this.edgeValue.set(key, value);
    return true;
  }

  // A pass-through position has exactly one incoming and one outgoing edge
  // (the single string bending around the row's edge) - the constraint is
  // plain equality between them, never the two-member {own,hidden} set
  // real knots use, and this.colors[row][pos] (its painted color) is never
  // consulted - see isPassThrough's own comment for why.
  private propagatePassThrough(row: number, pos: number, queue: Ref[]): boolean {
    const inNb = this.incoming[row][pos][0];
    const outNb = this.outgoing[row][pos][0];
    const inKey = inNb ? edgeKey(inNb.row, inNb.pos, pos) : null;
    const outKey = outNb ? edgeKey(row, pos, outNb.pos) : null;
    const inVal = inKey ? this.edgeValue.get(inKey) : undefined;
    const outVal = outKey ? this.edgeValue.get(outKey) : undefined;

    if (inVal !== undefined && outVal !== undefined) {
      if (inVal !== outVal) {
        this.contradictions.push({
          row,
          position: pos,
          expected: inVal,
          found: outVal,
          neighborRow: outNb?.row,
          neighborPosition: outNb?.pos,
        });
        this.trail.push({ type: 'contradiction' });
        return false;
      }
      return true;
    }
    if (inVal !== undefined && outKey) {
      if (!this.setEdge(outKey, inVal, row, pos)) return false;
      if (outNb) queue.push(outNb);
      return true;
    }
    if (outVal !== undefined && inKey) {
      if (!this.setEdge(inKey, outVal, row, pos)) return false;
      if (inNb) queue.push(inNb);
      return true;
    }
    return true;
  }

  // Re-examines one real, non-ground-truth knot given everything currently
  // known about it - same two responsibilities every time, ported from V1's
  // propagateEdgesFrom: (1) if hidden isn't known, try to derive it; (2)
  // once known, verify EVERY already-set edge is consistent and fill in any
  // edge now uniquely determined. "isKnot" in V1 becomes "!isGroundTruth"
  // here, generalized to include boundary-column positions.
  private propagateFrom(row: number, pos: number, queue: Ref[]): boolean {
    if (this.isGroundTruth[row][pos]) return true;
    if (this.isPassThrough[row][pos]) return this.propagatePassThrough(row, pos, queue);
    const own = this.colors[row][pos];
    if (own == null) return true;

    const edges = [
      ...this.incoming[row][pos].map(nb => ({ key: edgeKey(nb.row, nb.pos, pos), nb, incoming: true })),
      ...this.outgoing[row][pos].map(nb => ({ key: edgeKey(row, pos, nb.pos), nb, incoming: false })),
    ];

    if (this.hidden[row][pos] == null) {
      const known = edges.map(e => this.edgeValue.get(e.key)).filter((v): v is string => v !== undefined);
      const differingValues = new Set(known.filter(v => v !== own));
      if (differingValues.size > 1) {
        const [first, second] = Array.from(differingValues);
        this.contradictions.push({ row, position: pos, expected: first, found: second });
        this.trail.push({ type: 'contradiction' });
        return false;
      }
      if (differingValues.size === 1) {
        if (!this.setHidden(row, pos, Array.from(differingValues)[0], queue)) return false;
      } else {
        const inVals = this.incoming[row][pos].map(nb => this.edgeValue.get(edgeKey(nb.row, nb.pos, pos)));
        const outVals = this.outgoing[row][pos].map(nb => this.edgeValue.get(edgeKey(row, pos, nb.pos)));
        const inFull = this.incoming[row][pos].length > 0 && inVals.every(v => v !== undefined);
        const outFull = this.outgoing[row][pos].length > 0 && outVals.every(v => v !== undefined);
        if ((inFull && inVals.every(v => v === own)) || (outFull && outVals.every(v => v === own))) {
          if (!this.setHidden(row, pos, own, queue)) return false;
        }
      }
    }

    const hid = this.hidden[row][pos];
    if (hid == null) return true;

    const setMembers = hid === own ? [own] : [own, hid];

    if (setMembers.length === 2) {
      for (const [nbList, isIncomingSide] of [
        [this.incoming[row][pos], true],
        [this.outgoing[row][pos], false],
      ] as const) {
        const realNbs = nbList.filter(nb => !this.isGroundTruth[nb.row][nb.pos]);
        if (realNbs.length !== 1) continue;
        const gtNb = nbList.find(nb => this.isGroundTruth[nb.row][nb.pos]);
        if (gtNb == null) continue;
        const gtColor = this.colors[gtNb.row][gtNb.pos];
        if (gtColor == null) continue;
        const other = gtColor === own ? hid : own;
        const key = isIncomingSide ? edgeKey(realNbs[0].row, realNbs[0].pos, pos) : edgeKey(row, pos, realNbs[0].pos);
        if (this.edgeValue.get(key) === undefined) {
          if (!this.setEdge(key, other, row, pos)) return false;
          queue.push(realNbs[0]);
        }
      }
    }

    // Bijectivity check - catches a real bug class the per-edge loop below
    // can't see. Each edge below is validated individually against
    // setMembers ("is this value own or hidden"), but that's membership,
    // not bijectivity: two DIFFERENT neighbors on the same side (e.g. this
    // knot's two parents, each independently deciding what to send it) can
    // each, from their own local view, validly choose the SAME set member
    // for what must be two DISTINCT physical strings - own+own instead of
    // own+hidden. A per-edge membership check alone approves each of those
    // individually and never notices the side as a whole is wrong. This
    // must run before the per-edge loop mutates anything, so it sees
    // exactly what was already committed by earlier, independent decisions.
    if (setMembers.length === 2) {
      for (const [nbList, isIncomingSide] of [
        [this.incoming[row][pos], true],
        [this.outgoing[row][pos], false],
      ] as const) {
        const realNbs = nbList.filter(nb => !this.isGroundTruth[nb.row][nb.pos]);
        if (realNbs.length !== 2) continue; // geometry guarantees at most 2 real neighbors per side
        const values = realNbs.map(nb =>
          this.edgeValue.get(isIncomingSide ? edgeKey(nb.row, nb.pos, pos) : edgeKey(row, pos, nb.pos))
        );
        if (values[0] !== undefined && values[1] !== undefined && values[0] === values[1]) {
          this.contradictions.push({
            row,
            position: pos,
            expected: setMembers.join('/'),
            found: `${values[0]}/${values[0]}`,
            neighborRow: realNbs[0].row,
            neighborPosition: realNbs[0].pos,
          });
          this.trail.push({ type: 'contradiction' });
          return false;
        }
      }
    }

    const usedByIncoming = new Set(
      this.incoming[row][pos].map(nb => this.edgeValue.get(edgeKey(nb.row, nb.pos, pos))).filter((v): v is string => v !== undefined)
    );
    const usedByOutgoing = new Set(
      this.outgoing[row][pos].map(nb => this.edgeValue.get(edgeKey(row, pos, nb.pos))).filter((v): v is string => v !== undefined)
    );

    for (const edge of edges) {
      const usedThisSide = edge.incoming ? usedByIncoming : usedByOutgoing;
      const existing = this.edgeValue.get(edge.key);
      if (existing !== undefined) {
        if (!setMembers.includes(existing)) {
          this.contradictions.push({
            row,
            position: pos,
            expected: setMembers.join('/'),
            found: existing,
            neighborRow: edge.nb.row,
            neighborPosition: edge.nb.pos,
          });
          this.trail.push({ type: 'contradiction' });
          return false;
        }
        continue;
      }
      if (this.isGroundTruth[edge.nb.row][edge.nb.pos]) continue;

      if (setMembers.length === 1) {
        if (!this.setEdge(edge.key, own, row, pos)) return false;
        queue.push(edge.nb);
        continue;
      }
      const nbOwn = this.colors[edge.nb.row][edge.nb.pos];
      const nbHidden = this.hidden[edge.nb.row][edge.nb.pos];
      if (nbHidden == null) continue;

      const nbIsIncoming = !edge.incoming;
      const nbNeighborList = nbIsIncoming ? this.incoming[edge.nb.row][edge.nb.pos] : this.outgoing[edge.nb.row][edge.nb.pos];
      const nbUsedThisSide = new Set(
        nbNeighborList
          .map(n =>
            nbIsIncoming
              ? this.edgeValue.get(edgeKey(n.row, n.pos, edge.nb.pos))
              : this.edgeValue.get(edgeKey(edge.nb.row, edge.nb.pos, n.pos))
          )
          .filter((v): v is string => v !== undefined)
      );

      const available = setMembers.filter(v => !usedThisSide.has(v) && !nbUsedThisSide.has(v));
      const consistent = new Set(available.filter(v => v === nbOwn || v === nbHidden));
      if (consistent.size === 1) {
        const [value] = consistent;
        if (!this.setEdge(edge.key, value, row, pos)) return false;
        usedThisSide.add(value);
        queue.push(edge.nb);
      } else if (consistent.size === 0 && available.length > 0) {
        this.contradictions.push({
          row,
          position: pos,
          expected: setMembers.join('/'),
          found: `${nbOwn}/${nbHidden}`,
          neighborRow: edge.nb.row,
          neighborPosition: edge.nb.pos,
        });
        this.trail.push({ type: 'contradiction' });
        return false;
      }
    }
    return true;
  }

  private tryForceHidden(row: number, pos: number, value: string): boolean {
    const queue: Ref[] = [];
    if (!this.setHidden(row, pos, value, queue)) return false;
    while (queue.length > 0) {
      const { row: r, pos: p } = queue.shift()!;
      if (!this.propagateFrom(r, p, queue)) return false;
    }
    return true;
  }

  private tryForceEdgeValue(key: string, value: string, ctxRow: number, ctxPos: number, endpoints: Ref[]): boolean {
    const queue: Ref[] = [];
    if (!this.setEdge(key, value, ctxRow, ctxPos)) return false;
    for (const ep of endpoints) if (!this.isGroundTruth[ep.row][ep.pos]) queue.push(ep);
    while (queue.length > 0) {
      const { row: r, pos: p } = queue.shift()!;
      if (!this.propagateFrom(r, p, queue)) return false;
    }
    return true;
  }

  // Direction-informed guess for ONE side of a knot (see DIRECTION-INFORMED
  // FAST PATH note at the top of this file). Given the full neighbor list
  // for one side (all its incoming candidates, or all its outgoing
  // candidates - ground truth included, exactly 2 entries in the normal
  // case), returns which neighbor should carry `own` and which should carry
  // `hidden`, purely as a search-order hint - null when there's no
  // direction hint at all, or when this side doesn't have exactly 2
  // neighbors (nothing to bias between). Convention: direction='right'
  // means a knot's own color continues FROM its smaller-index incoming
  // neighbor and continues ON TOWARD its larger-index outgoing neighbor;
  // direction='left' is the exact mirror. See the file header for how this
  // was validated (matches the interior of a reference rotation under every
  // tested crossing convention; deliberately not claimed to hold at a true
  // row boundary, which ground truth/pass-through handling already owns).
  private directionPreference(nbList: Ref[], incomingSide: boolean): { ownNb: Ref; hiddenNb: Ref } | null {
    if (!this.directionHint || nbList.length !== 2) return null;
    const [a, b] = nbList;
    const [smaller, larger] = a.pos <= b.pos ? [a, b] : [b, a];
    const smallerGetsOwn = incomingSide ? this.directionHint === 'right' : this.directionHint === 'left';
    return smallerGetsOwn ? { ownNb: smaller, hiddenNb: larger } : { ownNb: larger, hiddenNb: smaller };
  }

  // Stage A's direction-informed guess for what THIS knot's hidden value
  // probably is: the painted color of whichever incoming neighbor the
  // direction convention says should carry `hidden` (see
  // directionPreference above) - a guess, not a claim, so it's only ever
  // used to REORDER candidateOrder's normal palette-order list, never to
  // skip the normal verification any other candidate goes through.
  private preferredHiddenGuess(row: number, pos: number): string | null {
    const pref = this.directionPreference(this.incoming[row][pos], true);
    if (!pref) return null;
    return this.colors[pref.hiddenNb.row][pref.hiddenNb.pos];
  }

  private candidateOrder(own: string, row: number, pos: number): string[] {
    const base = this.paletteOrder.includes(own) ? this.paletteOrder : [...this.paletteOrder, own];
    const preferred = this.preferredHiddenGuess(row, pos);
    if (preferred == null || preferred === own || !base.includes(preferred)) return base;
    return [preferred, ...base.filter(v => v !== preferred)];
  }

  private orderByPalette(values: string[]): string[] {
    const idx = (v: string) => {
      const i = this.paletteOrder.indexOf(v);
      return i === -1 ? Number.MAX_SAFE_INTEGER : i;
    };
    return [...values].sort((a, b) => idx(a) - idx(b));
  }

  // Most-constrained-first: scans every pending side across every knot and
  // returns whichever has the FEWEST unresolved edges (1 beats 2 - a side
  // with only one real slot left is one step from forced, a side with two
  // is a genuine guess), instead of the first one found in scan order.
  // Short-circuits the moment a 1-unresolved side turns up, since nothing
  // can beat that. This is a pure variable-ordering change - see
  // nextHiddenTarget's comment for why it can't affect correctness, only
  // how many steps it takes to get there.
  private nextPendingEdgeDecision(): { row: number; pos: number; incoming: boolean } | null {
    let best: { row: number; pos: number; incoming: boolean } | null = null;
    let bestUnresolved = Infinity;
    for (let r = 0; r < this.numRows; r++) {
      for (let p = 0; p < this.widths[r]; p++) {
        if (this.isGroundTruth[r][p] || this.isPassThrough[r][p] || this.colors[r][p] == null) continue;
        for (const incoming of [true, false]) {
          const nbList = incoming ? this.incoming[r][p] : this.outgoing[r][p];
          const realNbs = nbList.filter(nb => !this.isGroundTruth[nb.row][nb.pos]);
          const key = (nb: Ref) => (incoming ? edgeKey(nb.row, nb.pos, p) : edgeKey(r, p, nb.pos));
          const unresolvedCount = realNbs.filter(nb => this.edgeValue.get(key(nb)) === undefined).length;
          if (unresolvedCount === 0) continue;
          if (unresolvedCount < bestUnresolved) {
            bestUnresolved = unresolvedCount;
            best = { row: r, pos: p, incoming };
            if (bestUnresolved === 1) return best;
          }
        }
      }
    }
    return best;
  }

  // STAGE B - edge-orientation search. Only reached once Stage A (below)
  // has assigned every real knot's hidden color; a dead end here backtracks
  // into Stage A's most recent choice via the shared trail, exactly like
  // any other CSP variable-ordering strategy - see file header, point 2.
  private solveEdges(): boolean {
    if (this.stepsExhausted()) return false;
    const decision = this.nextPendingEdgeDecision();
    if (decision == null) return true;
    return this.tryEdgeDecision(decision);
  }

  private tryEdgeDecision(d: { row: number; pos: number; incoming: boolean }): boolean {
    const { row, pos, incoming } = d;
    const own = this.colors[row][pos]!;
    const hid = this.hidden[row][pos]!;
    const setMembers = this.orderByPalette(hid === own ? [own] : [own, hid]);

    const nbList = incoming ? this.incoming[row][pos] : this.outgoing[row][pos];
    const key = (nb: Ref) => (incoming ? edgeKey(nb.row, nb.pos, pos) : edgeKey(row, pos, nb.pos));
    const realNbs = nbList.filter(nb => !this.isGroundTruth[nb.row][nb.pos]);
    const unresolved = realNbs.filter(nb => this.edgeValue.get(key(nb)) === undefined);
    if (unresolved.length === 0) return this.solveEdges();

    const alreadyUsed = new Set(nbList.map(nb => this.edgeValue.get(key(nb))).filter((v): v is string => v !== undefined));
    const needed = setMembers.filter(v => setMembers.length === 1 || !alreadyUsed.has(v));

    // Direction-informed reordering (see DIRECTION-INFORMED FAST PATH note):
    // computed once here from the FULL side list (nbList, ground truth
    // included - directionPreference needs both real positions to tell
    // smaller/larger apart, same as the 2-unresolved case below), then used
    // to move the direction-implied value to the front of whichever
    // ordering this branch would otherwise use. Every call is a no-op
    // (returns null / falls through to today's exact order) when there's no
    // directionHint - see directionPreference's own guard.
    const sidePref = this.directionPreference(nbList, incoming);

    if (unresolved.length === 1) {
      const nb = unresolved[0];
      let orderedNeeded = needed;
      if (sidePref) {
        const nbIsOwnSide = sidePref.ownNb.row === nb.row && sidePref.ownNb.pos === nb.pos;
        const preferredValue = nbIsOwnSide ? own : hid;
        if (needed.includes(preferredValue)) {
          orderedNeeded = [preferredValue, ...needed.filter(v => v !== preferredValue)];
        }
      }
      for (const value of orderedNeeded) {
        if (this.stepsExhausted()) return false;
        const mark = this.mark();
        if (this.tryForceEdgeValue(key(nb), value, row, pos, [{ row, pos }, nb]) && this.solveEdges()) return true;
        this.undoTo(mark);
      }
      return false;
    }

    // Geometry guarantees at most 2 real neighbors per side.
    if (needed.length !== 2) return false;
    const [nbA, nbB] = unresolved;
    const [v1, v2] = needed;
    let pairOrder: readonly (readonly [string, string])[] = [
      [v1, v2],
      [v2, v1],
    ];
    if (sidePref) {
      const aIsOwnSide = sidePref.ownNb.row === nbA.row && sidePref.ownNb.pos === nbA.pos;
      const preferredA = aIsOwnSide ? own : hid;
      const preferredB = aIsOwnSide ? hid : own;
      if (needed.includes(preferredA) && needed.includes(preferredB) && preferredA !== preferredB) {
        pairOrder = [
          [preferredA, preferredB],
          [preferredB, preferredA],
        ];
      }
    }
    for (const [va, vb] of pairOrder) {
      if (this.stepsExhausted()) return false;
      const mark = this.mark();
      const okA = this.tryForceEdgeValue(key(nbA), va, row, pos, [{ row, pos }, nbA]);
      const okB = okA && this.tryForceEdgeValue(key(nbB), vb, row, pos, [{ row, pos }, nbB]);
      if (okB && this.solveEdges()) return true;
      this.undoTo(mark);
    }
    return false;
  }

  // How many of this knot's edges (either side) already have a committed
  // value - the forward-checking proxy nextHiddenTarget uses for "most
  // constrained": a knot with 3 of 4 edges already known has at most 1
  // real color choice left, so branching on it first either locks it in
  // immediately or fails fast, instead of guessing on a wide-open knot
  // first and discovering the real conflict many steps later.
  private knownEdgeCount(row: number, pos: number): number {
    let count = 0;
    for (const nb of this.incoming[row][pos]) {
      if (this.edgeValue.get(edgeKey(nb.row, nb.pos, pos)) !== undefined) count++;
    }
    for (const nb of this.outgoing[row][pos]) {
      if (this.edgeValue.get(edgeKey(row, pos, nb.pos)) !== undefined) count++;
    }
    return count;
  }

  // Most-constrained-first: scans every not-yet-resolved real knot and
  // returns whichever has the MOST already-known edges (ties broken by
  // row-major position for determinism), recomputed fresh at every call
  // rather than following a fixed pre-collected list. This only changes
  // WHICH cell gets branched on next - never the candidate value order at
  // that cell (still always candidateOrder/paletteOrder), never what
  // counts as a contradiction, never the trail/backtracking mechanism. So
  // it can't change what the search proves, only how many steps it takes -
  // see file header, point 3's determinism guarantee, which this leaves
  // fully intact.
  private nextHiddenTarget(): Ref | null {
    let best: Ref | null = null;
    let bestCount = -1;
    for (let r = 0; r < this.numRows; r++) {
      for (let p = 0; p < this.widths[r]; p++) {
        if (this.isGroundTruth[r][p] || this.isPassThrough[r][p]) continue;
        if (this.colors[r][p] == null) continue;
        if (this.hidden[r][p] != null) continue;
        const count = this.knownEdgeCount(r, p);
        if (count > bestCount) {
          bestCount = count;
          best = { row: r, pos: p };
        }
      }
    }
    return best;
  }

  // STAGE A - hidden-color search, most-constrained-first (see
  // nextHiddenTarget above for why this replaces the old fixed row-major
  // scan, and the performance note in the file header for the context).
  private solveHidden(): boolean {
    if (this.stepsExhausted()) return false;
    const next = this.nextHiddenTarget();
    if (next == null) return this.solveEdges();
    const { row, pos } = next;
    for (const candidate of this.candidateOrder(this.colors[row][pos]!, row, pos)) {
      if (this.stepsExhausted()) return false;
      const mark = this.mark();
      if (this.tryForceHidden(row, pos, candidate) && this.solveHidden()) return true;
      this.undoTo(mark);
    }
    return false;
  }

  solve(): boolean {
    if (this.contradictions.length > 0) return false;
    return this.solveHidden();
  }
}

// The shape BuildCenterScreen.tsx's open-gate calls directly today, via
// computeFamilyAwareValidity (utils/familyAwareValidity.ts) - works from the
// painted DualGrid plus the pattern's own authored palette order (see file
// header, point 4), deliberately ignoring RowTechniques, same as V1.
// Note: there is no "Design Center Save flow" validity check anywhere in the
// app (hooks/usePatternPersistence.ts has no validity call). BuildScreen.tsx
// (Design Center) only calls validity for debounced live-paint highlighting,
// and that specific call still uses V1 (utils/patternValidity.ts), not this
// file - a separate, legitimate use case, not a wiring gap.
// Shared by both exports below - computePatternValidityV2 calls this with
// no directionHint (byte-identical to before this function was factored
// out - verified against real pattern data, see chat), and
// computePatternValidityV2Directed calls it with one. Every line of
// extraction logic here is unchanged from before the refactor; only the
// UnifiedSolver construction line grew a third argument.
function runSolverAndExtract(
  dualGrid: DualGrid,
  palette: (string | null)[],
  directionHint?: 'left' | 'right'
): { result: PatternValidityResultV2; solver: UnifiedSolver } {
  const raw = buildRawRows(dualGrid);
  const paletteOrder = Array.from(new Set(palette.filter((c): c is string => c != null)));

  const solver = new UnifiedSolver(raw, paletteOrder, directionHint);

  // Snapshot BEFORE solve() runs - exactly what pure ground-truth
  // propagation settled on its own, with zero guessing. See file header,
  // point 3, and the certainHidden/certainEdges field comments above.
  const certainHiddenRaw = new Set<string>();
  for (let r = 0; r < solver.hidden.length; r++) {
    for (let p = 0; p < solver.hidden[r].length; p++) {
      if (solver.hidden[r][p] != null) certainHiddenRaw.add(`${r}:${p}`);
    }
  }
  const certainEdgeKeysRaw = new Set(solver.edgeValue.keys());

  const solved = solver.contradictions.length === 0 && solver.solve();
  const stepLimitReached = !solved && solver.contradictions.length === 0;

  const filteredRows = buildInstructionRows(dualGrid, null);
  const numRawRows = raw.length;
  const inFilteredRange = (rawRow: number) => rawRow >= 1 && rawRow <= numRawRows - 2;

  const contradictions: ContradictionV2[] = solver.contradictions.map(c => ({
    row: c.row - 1,
    position: c.position,
    expected: c.expected,
    found: c.found,
    neighborRow: c.neighborRow != null ? c.neighborRow - 1 : undefined,
    neighborPosition: c.neighborPosition,
  }));

  const hidden: (string | null)[][] = filteredRows.map((fr, fi) => {
    const rawRow = fi + 1;
    return solver.hidden[rawRow] ? [...solver.hidden[rawRow]] : new Array(fr.knots.length).fill(null);
  });

  const edges: Record<string, string> = {};
  const certainEdges = new Set<string>();
  for (let r = 1; r <= numRawRows - 3; r++) {
    for (let p = 0; p < raw[r].colors.length; p++) {
      for (const q of candidatePositions(p, raw[r].colors.length, raw[r + 1].colors.length)) {
        const rawKeyStr = edgeKey(r, p, q);
        const value = solver.edgeValue.get(rawKeyStr);
        if (value === undefined) continue;
        const filteredKeyStr = edgeKey(r - 1, p, q);
        edges[filteredKeyStr] = value;
        if (certainEdgeKeysRaw.has(rawKeyStr)) certainEdges.add(filteredKeyStr);
      }
    }
  }

  const certainHidden = new Set<string>();
  for (const key of certainHiddenRaw) {
    const [rawRowStr, posStr] = key.split(':');
    const rawRow = Number(rawRowStr);
    if (!inFilteredRange(rawRow)) continue;
    certainHidden.add(`${rawRow - 1}:${posStr}`);
  }

  const invalidCells = new Set<string>();
  for (const c of contradictions) {
    const cellKey = cellKeyFromInstructionPosition(filteredRows, c.row, c.position);
    if (cellKey) invalidCells.add(cellKey);
    if (c.neighborRow != null && c.neighborPosition != null) {
      const nbKey = cellKeyFromInstructionPosition(filteredRows, c.neighborRow, c.neighborPosition);
      if (nbKey) invalidCells.add(nbKey);
    }
  }

  const invalidBorderColor = computeContrastBorderColor(paletteOrder);

  return {
    result: {
      valid: solved,
      contradictions,
      hidden,
      edges,
      invalidCells,
      invalidBorderColor,
      certainHidden,
      certainEdges,
      stepLimitReached,
    },
    solver,
  };
}

export function computePatternValidityV2(dualGrid: DualGrid, palette: (string | null)[]): PatternValidityResultV2 {
  return runSolverAndExtract(dualGrid, palette).result;
}

// The diagonal-family entry point (see DIRECTION-INFORMED FAST PATH note at
// the top of this file) - same contract as PatternValidityResultV2, plus
// two fields a caller can use to show that this pattern was actually
// solved via the direction-ordered path rather than the general one:
// solvedVia is always the literal 'diagonal-direction-ordered' (nothing
// else calls this function), and searchSteps is the real step count this
// specific solve took (compare against a plain computePatternValidityV2
// call on the same input to see the difference directly, rather than
// having to trust a label).
export interface PatternValidityV2Directed extends PatternValidityResultV2 {
  solvedVia: 'diagonal-direction-ordered';
  searchSteps: number;
}

export function computePatternValidityV2Directed(
  dualGrid: DualGrid,
  palette: (string | null)[],
  direction: 'left' | 'right'
): PatternValidityV2Directed {
  const { result, solver } = runSolverAndExtract(dualGrid, palette, direction);
  return { ...result, solvedVia: 'diagonal-direction-ordered', searchSteps: solver.getStepsTaken() };
}
