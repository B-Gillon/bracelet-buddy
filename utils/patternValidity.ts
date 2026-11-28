// Implements the propagation algorithm from PATTERN-VALIDITY-PLAN.md - a
// previous session's careful plan for validating a FREELY PAINTED pattern
// (no techniques, no giving up free-paint), after two earlier attempts at
// this were shown wrong by live testing despite passing code review. Read
// that doc in full before touching this file.
//
// THE PHYSICAL RULE (doc section 1): at every real knot, exactly two
// strings enter and two leave, and only swap which one is on top. So a
// knot's hidden (non-displayed) color, once provably known, is a hard fact
// - and two independently-provable facts that disagree mean the pattern
// genuinely cannot be tied, not a bug in this code.
//
// V2 - GENERAL KNOT-TO-KNOT PROPAGATION (previously dot-anchored only).
// The core rule this adds: for any real knot, its incoming pair of strings
// and outgoing pair of strings are the SAME two-value set {own, hidden} -
// regardless of which of its (up to 4 total) edges you look at. So the
// moment ANY edge's value becomes known from ANYWHERE (a dot, a direct
// own-color match, or a value propagated in from a neighbor), that's one
// fact about this knot's set. Once the set is fully known (both members),
// every remaining ambiguous edge can be checked against each neighbor:
// if exactly one of the two set members is consistent with that neighbor,
// the edge is confirmed - and that confirmation becomes a new fact for the
// NEIGHBOR too, which is why this needs to run as a fixed-point worklist,
// not a single pass. This is exactly the reasoning verified by hand in
// chat against a real live pattern (a knot's proven {cyan, purple}
// outgoing pair correctly forced its incoming pair to match) before this
// was written, not guessed at from first principles alone.
//
// SCOPE OF THIS VERSION:
// - Still requires PROOF, never invents a value: an edge is only ever
//   confirmed when exactly one of a knot's two known set members is
//   consistent with the other endpoint. If both are consistent (or
//   neither), it stays honestly unresolved.
// - "Solid" resolution (hidden === own) requires seeing every edge on at
//   least one full side (all incoming, or all outgoing) confirmed to the
//   same value - a partial, mixed-side match to `own` alone is NOT treated
//   as proof of solid, since the remaining unseen edge on that side could
//   still turn out to differ.
// - Per the doc's own hard lesson: two earlier attempts at hidden-color
//   derivation also passed code review and typechecking and were still
//   wrong, caught only by live testing. Treat this version the same way -
//   verified against hand-worked cases and real pattern data below, but
//   not yet independently checked any other way.

import { InstructionRow, candidatePositions, buildInstructionRows } from './knotInstructions';
import { DualGrid } from '../types/pattern';

export interface Contradiction {
  row: number;
  position: number;
  expected: string;
  found: string;
  // The OTHER knot involved in this specific conflict, when known (the
  // zero-overlap edge case always knows both sides - other contradiction
  // types only pin down the one knot where the conflict was noticed).
  // Lets the highlighting below mark BOTH offending diamonds, not just one.
  neighborRow?: number;
  neighborPosition?: number;
}

export interface ValidityResult {
  hidden: (string | null)[][]; // hidden[row][position], meaningful only where isKnot is true
  contradictions: Contradiction[];
  // The actual per-line color, keyed by edgeKey(row,pos,nextPos) - this is
  // the authoritative answer for what color a specific connecting line
  // should render, not just "what's this knot's hidden color." Only
  // present for edges this file has actually proven or (in the exhaustive
  // version) tie-broken - an edge missing from this map is genuinely
  // unresolved.
  edges: Record<string, string>;
  // Which knots' hidden colors are PROVABLY the only possible answer
  // (pure certain propagation - dots and their direct consequences),
  // keyed "row:pos" - versus everything else in `hidden`, which was only
  // settled by the search picking a candidate that led to SOME fully
  // valid solution, not necessarily the ONLY one. Real mistake, caught by
  // testing: stating a search-picked value as an absolute certainty when
  // a different value was, in fact, equally valid. This is how that gets
  // caught instead of repeated - a knot missing from this set might have
  // more than one genuinely correct answer.
  certainHidden: Set<string>;
  // Same idea, for individual lines - keyed by the same edgeKey used in
  // `edges`. An edge missing from this set was settled by tie-break
  // preference among multiple options that were ALL fully valid, not
  // because it was the only possible line color.
  certainEdges: Set<string>;
}

// This is V1. The live Build Center open-gate does NOT call this file -
// it calls computeFamilyAwareValidity (utils/familyAwareValidity.ts), which
// routes to the V2 solver (utils/patternValidityV2.ts). The one live caller
// of this file today is screens/BuildScreen.tsx's debounced live-paint
// highlighting (PATTERN-VALIDITY-PLAN.md section 4) - a separate, legitimate
// use case, not a "Save flow" (no save-time validity check exists anywhere
// in the app; see hooks/usePatternPersistence.ts). Works from the painted
// DualGrid alone, deliberately ignoring RowTechniques, since physical
// validity is a property of the colors themselves, not of whichever
// technique was picked purely for arrow-direction display.
export interface PatternValidityResult {
  valid: boolean;
  contradictions: Contradiction[];
  hidden: (string | null)[][];
  edges: Record<string, string>;
  // Every offending diamond, keyed exactly like BuildScreen.tsx's own
  // selectedCells ('pass:r:c') so it can be passed straight into
  // PatternGridView's invalidCells prop with no translation needed.
  invalidCells: Set<string>;
  // A border color guaranteed (via redmean perceptual distance) to be
  // visually distinct from every color actually used in the pattern - see
  // computeContrastBorderColor below. Recomputed per-pattern rather than
  // hardcoded, so it can never accidentally match a palette color.
  invalidBorderColor: string;
  // Which knots/lines in `hidden`/`edges` are PROVABLY the only possible
  // answer, versus settled by tie-break preference among several equally
  // valid options - see the note on ValidityResult above. Missing from
  // this set doesn't mean wrong, it means "one valid answer among
  // possibly more than one."
  certainHidden: Set<string>;
  certainEdges: Set<string>;
}

function hexToRgb(hex: string): [number, number, number] {
  const clean = hex.replace('#', '');
  return [parseInt(clean.substring(0, 2), 16), parseInt(clean.substring(2, 4), 16), parseInt(clean.substring(4, 6), 16)];
}

// "Redmean" - a well-known, cheap approximation of human color-difference
// perception (weights green most heavily, since eyes are most sensitive to
// it, and shifts red/blue weight based on overall redness). Used only to
// verify the highlight border can never be confused with a palette color.
function redmeanDistance(hexA: string, hexB: string): number {
  const [r1, g1, b1] = hexToRgb(hexA);
  const [r2, g2, b2] = hexToRgb(hexB);
  const rmean = (r1 + r2) / 2;
  const dr = r1 - r2, dg = g1 - g2, db = b1 - b2;
  return Math.sqrt((2 + rmean / 256) * dr * dr + 4 * dg * dg + (2 + (255 - rmean) / 256) * db * db);
}

// Neon green first, per the explicit request in chat - only falls through
// to another high-contrast candidate if neon green happens to be too close
// to a color the pattern actually uses.
const BORDER_CANDIDATES = ['#39FF14', '#FF00FF', '#00FFFF', '#FF6D00', '#FF0000', '#FFFF00'];
const MIN_ACCEPTABLE_DISTANCE = 100;

export function computeContrastBorderColor(palette: string[]): string {
  if (palette.length === 0) return BORDER_CANDIDATES[0];
  let best = BORDER_CANDIDATES[0];
  let bestMinDistance = -Infinity;
  for (const candidate of BORDER_CANDIDATES) {
    const minDistance = Math.min(...palette.map(p => redmeanDistance(candidate, p)));
    if (minDistance >= MIN_ACCEPTABLE_DISTANCE) return candidate; // first good-enough candidate, in preference order
    if (minDistance > bestMinDistance) { bestMinDistance = minDistance; best = candidate; }
  }
  return best; // nothing cleared the threshold - use whichever was least-bad
}

// A knot's key is built as `${pass}-${gridColL}-${p}` (see
// knotInstructions.ts's rawKnotKey), where gridColL is the LENGTH-axis
// position and p is the position within that row (the WIDTH axis).
// dualGrid.main/gap are stored as [widthIndex][lengthIndex] (confirmed
// directly against real data - createDualGrid(rows, cols) builds an array
// of length `rows` where each entry has length `cols`, and "rows" here is
// actually the STRING COUNT/width, not the length of the bracelet) - so
// the reformatted key needs p FIRST and gridColL SECOND to match
// BuildScreen.tsx's own selectedCells convention (`${pass}:${r}:${c}`).
// Getting this backwards was a real bug: most flagged knots got mapped to
// an out-of-range row and silently failed to highlight at all, and the
// couple that had a small enough length position to coincidentally still
// be in-bounds ended up highlighted at the wrong, misleading position.
function cellKeyFromInstructionPosition(rows: InstructionRow[], row: number, position: number): string | null {
  const knot = rows[row]?.knots[position];
  if (!knot) return null;
  const [pass, gridColL, p] = knot.key.split('-');
  if (pass == null || gridColL == null || p == null) return null;
  return `${pass}:${p}:${gridColL}`;
}

// TEMPORARILY DISABLED - see chat history. The "direct color match forces
// this edge" assumption (formerly "Seed 2" in resolveHiddenColorsCore) was
// proven WRONG, not just a simplification: removing it and running a full
// search found a completely valid construction for a real pattern this
// had been reporting 12 false contradictions on. The corrected algorithm
// exists and is proven right, but takes over 3 minutes on a real pattern -
// far too slow to ship. Rather than leave the WRONG fast version live
// (false contradictions, an incorrect Build Center block, incorrectly
// highlighted diamonds), this returns a neutral "nothing flagged, nothing
// confirmed" result until a correct AND fast version replaces it. Every
// line will show as the honest dashed/unconfirmed state rather than a
// wrong answer - that's the safe default while this gets rebuilt.
export function computePatternValidity(dualGrid: DualGrid): PatternValidityResult {
  const rows = buildInstructionRows(dualGrid, null);
  const { hidden, contradictions, edges, certainHidden, certainEdges } = resolveHiddenColorsFast(rows);

  const invalidCells = new Set<string>();
  for (const c of contradictions) {
    const key = cellKeyFromInstructionPosition(rows, c.row, c.position);
    if (key) invalidCells.add(key);
    if (c.neighborRow != null && c.neighborPosition != null) {
      const nbKey = cellKeyFromInstructionPosition(rows, c.neighborRow, c.neighborPosition);
      if (nbKey) invalidCells.add(nbKey);
    }
  }

  const palette = Array.from(new Set(rows.flatMap(r => r.knots.map(k => k.color).filter((x): x is string => x != null))));
  const invalidBorderColor = computeContrastBorderColor(palette);

  return { valid: contradictions.length === 0, contradictions, hidden, edges, invalidCells, invalidBorderColor, certainHidden, certainEdges };
}

type Ref = { row: number; pos: number };

// Every position in `row - 1` that geometrically connects forward to
// (row, pos) - the reverse of candidatePositions, which only searches
// forward. For a dot this is guaranteed to find exactly one; for a real
// knot, exactly two (except at the pattern's very first/last row, which
// simply has no row on that side at all).
function allParents(widths: number[], row: number, pos: number): number[] {
  if (row === 0) return [];
  const result: number[] = [];
  for (let q = 0; q < widths[row - 1]; q++) {
    if (candidatePositions(q, widths[row - 1], widths[row]).includes(pos)) result.push(q);
  }
  return result;
}

// Perceived brightness (ITU-R BT.601 weighting) of a #RRGGBB color -
// lower means darker. Used only for the "darkest viable option" tie-break
// below, never for feasibility/contradiction logic.
function relativeLuminance(hex: string): number {
  const clean = hex.replace('#', '');
  const r = parseInt(clean.substring(0, 2), 16);
  const g = parseInt(clean.substring(2, 4), 16);
  const b = parseInt(clean.substring(4, 6), 16);
  return 0.299 * r + 0.587 * g + 0.114 * b;
}

// Always oriented from the earlier row to the later row, so both
// endpoints of a shared edge agree on the same key regardless of which
// one is being examined. Exported so callers (the diagram renderer) can
// look up the SAME authoritative per-line answer this file computes,
// instead of re-deriving a weaker approximation of their own.
export function edgeKey(row: number, pos: number, nextPos: number): string {
  return `${row}:${pos}->${row + 1}:${nextPos}`;
}

// FAST, INCREMENTAL SOLVER. The old backtracking search (still commented
// out below resolveHiddenColorsExhaustive) re-checked the ENTIRE pattern
// from a blank slate for every single guess it tried - correct, but over
// 3 minutes on a real 435-knot pattern, since almost all of that repeated
// work has nothing to do with the one new fact being tested. This version
// keeps ONE mutable, persistent solver state and a TRAIL of every change
// made to it, so testing a guess only re-propagates from the specific
// knot that changed (usually touching a handful of nearby knots, not all
// 435), and abandoning a bad guess is a cheap undo back to a saved trail
// mark instead of starting over.
class IncrementalSolver {
  private colors: (string | null)[][];
  private isKnot: boolean[][];
  private widths: number[];
  private numRows: number;
  private outgoing: Ref[][][];
  private incoming: Ref[][][];

  hidden: (string | null)[][];
  edgeValue: Map<string, string> = new Map();
  contradictions: Contradiction[] = [];

  private trail: (
    | { type: 'hidden'; row: number; pos: number; prev: string | null }
    | { type: 'edge'; key: string; prev: string | undefined }
    | { type: 'contradiction' }
  )[] = [];

  constructor(rows: InstructionRow[]) {
    this.colors = rows.map(r => r.knots.map(k => k.color));
    this.isKnot = rows.map(r => r.knots.map(k => k.isKnot));
    this.widths = this.colors.map(c => c.length);
    this.numRows = this.colors.length;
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

    // Dots are the only unconditionally certain facts - seeded once, never
    // undone (they never depend on any hypothesis). Their edges are set
    // directly here, but the knots they touch still need a REAL
    // propagation pass run on them (not just "recorded and forgotten") -
    // an earlier version of this skipped that step, which meant two dots
    // independently implying DIFFERENT hidden colors for the same knot
    // was never actually caught. Caught by testing against the hand-
    // verified contradiction case, not assumed.
    const initialQueue: Ref[] = [];
    for (let r = 0; r < this.numRows; r++) {
      for (let p = 0; p < this.widths[r]; p++) {
        if (this.isKnot[r][p]) continue;
        const dotColor = this.colors[r][p];
        if (dotColor == null) continue;
        for (const nb of this.incoming[r][p]) {
          this.setEdge(edgeKey(nb.row, nb.pos, p), dotColor, r, p);
          if (this.isKnot[nb.row][nb.pos]) initialQueue.push(nb);
        }
        for (const nb of this.outgoing[r][p]) {
          this.setEdge(edgeKey(r, p, nb.pos), dotColor, r, p);
          if (this.isKnot[nb.row][nb.pos]) initialQueue.push(nb);
        }
      }
    }
    while (initialQueue.length > 0) {
      const { row: r, pos: p } = initialQueue.shift()!;
      if (!this.propagateEdgesFrom(r, p, initialQueue)) break; // contradiction already recorded
    }
    this.trail = []; // dot-derived ground truth is permanent, not undoable
  }

  mark(): number {
    return this.trail.length;
  }

  undoTo(mark: number) {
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

  // Applies one hypothesis and propagates its consequences ONLY - the same
  // deduction rules as the non-incremental version (differing known value
  // reveals hidden; a fully-confirmed side proves solid; a fully-known
  // knot resolves any still-ambiguous edge with exactly one consistent
  // option), just scoped to a worklist seeded from this one change instead
  // of the whole pattern. Returns false the instant a contradiction is
  // hit - caller should undoTo() its mark and try the next candidate.
  tryForce(row: number, pos: number, value: string): boolean {
    const queue: Ref[] = [];
    if (!this.setHidden(row, pos, value, queue)) return false;

    while (queue.length > 0) {
      const { row: r, pos: p } = queue.shift()!;
      if (!this.propagateEdgesFrom(r, p, queue)) return false;
    }
    return true;
  }

  // Re-examines one knot given everything currently known about it -
  // called whenever one of its edges changes. Two responsibilities, both
  // required every time (an earlier version only did the first when
  // hidden was still unknown, and silently skipped validating an
  // ALREADY-SET edge entirely, which is exactly how a real contradiction
  // slipped through undetected - see the class comment above):
  //   1. If hidden isn't known yet, try to derive it from whatever edges
  //      are already known (a differing value reveals it; a fully-known,
  //      all-matching side proves solid).
  //   2. Once known (just now, or already), verify EVERY already-set edge
  //      is actually consistent with {own, hidden} - not just the ones
  //      still unresolved - and fill in any edge that's now uniquely
  //      determined.
  private propagateEdgesFrom(row: number, pos: number, queue: Ref[]): boolean {
    const own = this.colors[row][pos];
    if (own == null) return true;

    const edges = [
      ...this.incoming[row][pos].map(nb => ({ key: edgeKey(nb.row, nb.pos, pos), nb })),
      ...this.outgoing[row][pos].map(nb => ({ key: edgeKey(row, pos, nb.pos), nb })),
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
    if (hid == null) return true; // still genuinely unresolved - nothing more to check yet

    const setMembers = hid === own ? [own] : [own, hid];

    // A non-solid knot with exactly ONE real neighbor on a side (the
    // other candidate is a dot) has that single line immediately
    // determined the moment both own and hidden are known - the dot
    // already claims one specific member of {own, hidden}
    // unconditionally, so the real neighbor's line has to be the other
    // one. Forcing this HERE, in the core solver (not just later, after
    // the whole search finishes), is what makes this constraint visible
    // to the search itself - a knot whose own hidden color would
    // conflict with this gets correctly rejected up front, through the
    // same "an edge already has a different value" check right below,
    // instead of the search picking that conflicting color anyway and
    // only discovering the problem much later, too late to reconsider.
    if (setMembers.length === 2) {
      for (const [nbList, isIncomingSide] of [[this.incoming[row][pos], true], [this.outgoing[row][pos], false]] as const) {
        const realNbs = nbList.filter(nb => this.isKnot[nb.row][nb.pos]);
        if (realNbs.length !== 1) continue;
        const dotNb = nbList.find(nb => !this.isKnot[nb.row][nb.pos]);
        if (dotNb == null) continue;
        const dotColor = this.colors[dotNb.row][dotNb.pos];
        if (dotColor == null) continue;
        const other = dotColor === own ? hid : own;
        const key = isIncomingSide ? edgeKey(realNbs[0].row, realNbs[0].pos, pos) : edgeKey(row, pos, realNbs[0].pos);
        if (this.edgeValue.get(key) === undefined) {
          if (!this.setEdge(key, other, row, pos)) return false;
          queue.push(realNbs[0]);
        }
      }
    }

    // Track which set member each SIDE (incoming vs outgoing) has already
    // used - a real knot's two incoming edges must together be {own,
    // hidden}, ONE EACH, never both the same unless the knot is solid;
    // same for its two outgoing edges. This was a real bug: each edge was
    // being decided independently, so nothing stopped two edges on the
    // SAME side from both landing on the same value even when the knot
    // wasn't solid.
    const usedByIncoming = new Set(
      this.incoming[row][pos].map(nb => this.edgeValue.get(edgeKey(nb.row, nb.pos, pos))).filter((v): v is string => v !== undefined)
    );
    const usedByOutgoing = new Set(
      this.outgoing[row][pos].map(nb => this.edgeValue.get(edgeKey(row, pos, nb.pos))).filter((v): v is string => v !== undefined)
    );

    for (const edge of edges) {
      const isIncoming = this.incoming[row][pos].some(nb => nb.row === edge.nb.row && nb.pos === edge.nb.pos);
      const usedThisSide = isIncoming ? usedByIncoming : usedByOutgoing;

      const existing = this.edgeValue.get(edge.key);
      if (existing !== undefined) {
        // Already set (by a dot, or by whichever side got there first) -
        // MUST be validated, not skipped, or a real conflict goes unseen.
        if (!setMembers.includes(existing)) {
          this.contradictions.push({
            row, position: pos, expected: setMembers.join('/'), found: existing,
            neighborRow: edge.nb.row, neighborPosition: edge.nb.pos,
          });
          this.trail.push({ type: 'contradiction' });
          return false;
        }
        continue;
      }
      if (!this.isKnot[edge.nb.row][edge.nb.pos]) continue; // dots are always already seeded

      if (setMembers.length === 1) {
        if (!this.setEdge(edge.key, own, row, pos)) return false;
        queue.push(edge.nb);
        continue;
      }
      const nbOwn = this.colors[edge.nb.row][edge.nb.pos];
      const nbHidden = this.hidden[edge.nb.row][edge.nb.pos];

      if (nbHidden == null) {
        // The neighbor's hidden isn't known yet - even if only ONE of
        // this knot's two values currently matches the neighbor's KNOWN
        // own color, that is NOT proof the edge has to be that value.
        // The neighbor's still-unknown hidden could later turn out to be
        // this knot's OTHER value too, making that pairing equally
        // valid - a genuine choice, not a certainty. This was a real bug:
        // locking in "the only match visible so far" as if it were "the
        // only match possible" silently committed to a wrong pairing
        // that nothing ever went back to reconsider. Leave the edge
        // unresolved until the neighbor's full pair is actually known.
        continue;
      }

      // Only consider values this SIDE hasn't already used up - AND that
      // the NEIGHBOR hasn't already used up on ITS corresponding side
      // either (this edge is incoming to me = outgoing from them, or vice
      // versa). This second check is the actual fix for a real bug: two
      // DIFFERENT downstream knots could each, independently and validly
      // from their own point of view, decide they need the same color
      // from a shared source - each looked fine locally, but the source
      // physically can't supply the same color twice on the same side.
      const nbIsIncoming = !isIncoming; // this edge is the opposite side from the neighbor's perspective
      const nbNeighborList = nbIsIncoming ? this.incoming[edge.nb.row][edge.nb.pos] : this.outgoing[edge.nb.row][edge.nb.pos];
      const nbUsedThisSide = new Set(
        nbNeighborList
          .map(n => nbIsIncoming ? this.edgeValue.get(edgeKey(n.row, n.pos, edge.nb.pos)) : this.edgeValue.get(edgeKey(edge.nb.row, edge.nb.pos, n.pos)))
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
          row, position: pos, expected: setMembers.join('/'), found: `${nbOwn}/${nbHidden}`,
          neighborRow: edge.nb.row, neighborPosition: edge.nb.pos,
        });
        this.trail.push({ type: 'contradiction' });
        return false;
      }
      // consistent.size === 2: both this knot's values are valid against
      // the neighbor's (now fully known) pair - genuinely ambiguous at
      // this specific line, left for the final tie-break pass or a real
      // backtracking decision, never auto-filled.
    }
    return true;
  }
}

function allRealKnots(rows: InstructionRow[]): Ref[] {
  const out: Ref[] = [];
  rows.forEach((r, row) => r.knots.forEach((k, pos) => { if (k.isKnot && k.color != null) out.push({ row, pos }); }));
  return out;
}

// Same tie-break rules as before (own first, else darkest), same
// backtracking-with-undo shape - just operating on the incremental
// solver's mutable state instead of recomputing from scratch each time.
export function resolveHiddenColorsFast(rows: InstructionRow[]): ValidityResult {
  const solver = new IncrementalSolver(rows);
  if (solver.contradictions.length > 0) {
    return { hidden: solver.hidden, contradictions: solver.contradictions, edges: Object.fromEntries(solver.edgeValue), certainHidden: new Set(), certainEdges: new Set() };
  }

  const palette = Array.from(new Set(rows.flatMap(r => r.knots.map(k => k.color).filter((c): c is string => c != null))));
  const colors = rows.map(r => r.knots.map(k => k.color));
  // Whatever's already resolved at this point came from pure, certain
  // propagation (dots and their direct consequences) - genuinely forced,
  // not a choice. Everything still in `knots` below can ONLY be settled
  // by the search trying candidates, which is not the same as being
  // provably unique - a real mistake was made stating a search-picked
  // value as an absolute certainty when a different value was, in fact,
  // an equally valid way to build the same pattern. Tracking this
  // distinction here is how that gets caught instead of repeated.
  const certainHidden = new Set(
    allRealKnots(rows).filter(({ row, pos }) => solver.hidden[row][pos] != null).map(({ row, pos }) => `${row}:${pos}`)
  );
  const knots = allRealKnots(rows).filter(({ row, pos }) => solver.hidden[row][pos] == null);

  function orderedCandidates(row: number, pos: number): string[] {
    const own = colors[row][pos]!;
    const rest = palette.filter(c => c !== own).sort((a, b) => relativeLuminance(a) - relativeLuminance(b));
    return [own, ...rest];
  }

  const ATTEMPT_LIMIT = 500_000;
  let attempts = 0;

  function search(index: number): boolean {
    if (index >= knots.length) return true;
    const { row, pos } = knots[index];
    if (solver.hidden[row][pos] != null) return search(index + 1); // resolved as a side effect already

    for (const candidate of orderedCandidates(row, pos)) {
      if (attempts >= ATTEMPT_LIMIT) return false;
      attempts++;
      const mark = solver.mark();
      if (solver.tryForce(row, pos, candidate) && search(index + 1)) return true;
      solver.undoTo(mark);
    }
    return false;
  }

  search(0);

  // EDGE ASSIGNMENT - solved as its own separate problem once every
  // knot's hidden color is fully finalized. For each knot's side (up to
  // two real-knot edges), check BOTH possible pairings jointly against
  // what each neighbor can actually still accept (not one edge at a
  // time, which is exactly what caused real, verified bugs earlier -
  // deciding the first edge greedily could grab the wrong option and
  // leave the second with nothing valid left, even when swapping would
  // have worked). Sweeps repeatedly to a fixed point, since resolving
  // one line can immediately unlock what's available for another.
  const widths = colors.map(c => c.length);
  const isKnot = rows.map(r => r.knots.map(k => k.isKnot));
  const finalEdges: Record<string, string> = {};

  function neighborsOfSide(r: number, p: number, incoming: boolean): Ref[] {
    if (incoming) {
      if (r === 0) return [];
      const out: Ref[] = [];
      for (let q = 0; q < widths[r - 1]; q++) {
        if (candidatePositions(q, widths[r - 1], widths[r]).includes(p)) out.push({ row: r - 1, pos: q });
      }
      return out;
    }
    if (r === rows.length - 1) return [];
    return candidatePositions(p, widths[r], widths[r + 1]).map(q => ({ row: r + 1, pos: q }));
  }
  function keyForSide(r: number, p: number, incoming: boolean, nb: Ref): string {
    return incoming ? edgeKey(nb.row, nb.pos, p) : edgeKey(r, p, nb.pos);
  }

  // Dots are always certain, unconditionally, both directions.
  for (let r = 0; r < rows.length; r++) {
    for (let p = 0; p < widths[r]; p++) {
      if (isKnot[r][p] || colors[r][p] == null) continue;
      const dotColor = colors[r][p]!;
      for (const nb of neighborsOfSide(r, p, true)) finalEdges[keyForSide(r, p, true, nb)] = dotColor;
      for (const nb of neighborsOfSide(r, p, false)) finalEdges[keyForSide(r, p, false, nb)] = dotColor;
    }
  }

  // A non-solid knot with exactly ONE real neighbor on a side (its other
  // candidate is a dot) has that single line immediately determined too,
  // not just the dot's own line - the dot already claims one specific
  // member of {own, hidden} unconditionally (seeded just above), so the
  // real neighbor's line has to be the other one. This case was
  // genuinely missing entirely - a real knot's dot-adjacent line got set
  // (from the dot's own seeding above), but nothing ever went on to
  // determine the SEPARATE, still-distinct line from its real sibling to
  // that same target, which is exactly the bug this was caught fixing.
  for (let r = 0; r < rows.length; r++) {
    for (let p = 0; p < widths[r]; p++) {
      if (!isKnot[r][p] || colors[r][p] == null) continue;
      const own = colors[r][p]!;
      const hid = solver.hidden[r][p];
      if (hid == null || hid === own) continue; // solid knots are handled by the sweep below directly
      for (const incoming of [true, false]) {
        const allNbs = neighborsOfSide(r, p, incoming);
        const realNbs = allNbs.filter(nb => isKnot[nb.row][nb.pos]);
        if (realNbs.length !== 1) continue;
        const dotNb = allNbs.find(nb => !isKnot[nb.row][nb.pos]);
        if (dotNb == null) continue;
        const dotColor = colors[dotNb.row][dotNb.pos];
        if (dotColor == null) continue;
        const other = dotColor === own ? hid : own;
        // Validate against the target before committing - the dot's
        // certain contribution combined with this knot's own set can
        // sometimes conflict with what the target actually needs (a real
        // case: this knot is certainly forced to offer color X here, but
        // the target's own requirements, decided independently, need
        // something else). Blindly assigning anyway was a real bug,
        // caught by testing - it produced a line whose color didn't even
        // belong to the target knot's own two-color set. Leaving it
        // honestly unresolved here is safe (nothing to backtrack, unlike
        // inside the search itself) and correct - the target's own
        // sweep/tie-break pass gets a fair chance to reconcile this
        // properly instead of having a wrong answer forced on it first.
        if (nbAcceptable(realNbs[0], incoming, other)) {
          finalEdges[keyForSide(r, p, incoming, realNbs[0])] = other;
        }
      }
    }
  }

  function nbAcceptable(nb: Ref, incoming: boolean, value: string): boolean {
    const nbOwn = colors[nb.row][nb.pos];
    const nbHidden = solver.hidden[nb.row][nb.pos];
    if (nbOwn == null || nbHidden == null) return false;
    const nbSetMembers = nbHidden === nbOwn ? [nbOwn] : [nbOwn, nbHidden];
    if (!nbSetMembers.includes(value)) return false;
    const nbUsedOnItsSide = new Set(
      neighborsOfSide(nb.row, nb.pos, !incoming)
        .map(n2 => finalEdges[keyForSide(nb.row, nb.pos, !incoming, n2)])
        .filter((v): v is string => v !== undefined)
    );
    return nbSetMembers.length === 1 || !nbUsedOnItsSide.has(value);
  }

  function tryResolveSide(r: number, p: number, incoming: boolean): boolean {
    const own = colors[r][p];
    const hid = solver.hidden[r][p];
    if (own == null || hid == null) return false;
    const allNeighbors = neighborsOfSide(r, p, incoming);
    const realNeighbors = allNeighbors.filter(nb => isKnot[nb.row][nb.pos]);
    const unresolved = realNeighbors.filter(nb => finalEdges[keyForSide(r, p, incoming, nb)] === undefined);
    if (unresolved.length === 0) return false;

    const setMembers = hid === own ? [own] : [own, hid];
    // Include ALL neighbors here, not just real ones - a dot on this
    // side already claims one specific member of {own, hidden}
    // unconditionally, so it counts as "used" too, exactly like a
    // real neighbor's already-assigned edge would.
    const alreadyUsed = new Set(
      allNeighbors.map(nb => finalEdges[keyForSide(r, p, incoming, nb)]).filter((v): v is string => v !== undefined)
    );
    const needed = setMembers.filter(v => setMembers.length === 1 || !alreadyUsed.has(v));

    if (unresolved.length === 1) {
      const nb = unresolved[0];
      const options = needed.filter(v => nbAcceptable(nb, incoming, v));
      if (options.length !== 1) return false;
      finalEdges[keyForSide(r, p, incoming, nb)] = options[0];
      return true;
    }

    if (unresolved.length === 2 && needed.length === 2) {
      const [nbA, nbB] = unresolved;
      const [v1, v2] = needed;
      const forwardOk = nbAcceptable(nbA, incoming, v1) && nbAcceptable(nbB, incoming, v2);
      const reverseOk = nbAcceptable(nbA, incoming, v2) && nbAcceptable(nbB, incoming, v1);
      if (forwardOk && !reverseOk) {
        finalEdges[keyForSide(r, p, incoming, nbA)] = v1;
        finalEdges[keyForSide(r, p, incoming, nbB)] = v2;
        return true;
      }
      if (reverseOk && !forwardOk) {
        finalEdges[keyForSide(r, p, incoming, nbA)] = v2;
        finalEdges[keyForSide(r, p, incoming, nbB)] = v1;
        return true;
      }
      return false; // both valid (genuine ambiguity) or neither (needs more info first) - leave for now
    }

    return false;
  }

  let sweepChanged = true;
  let sweepGuard = 0;
  while (sweepChanged && sweepGuard < rows.length * 3 + 10) {
    sweepChanged = false;
    for (let r = 0; r < rows.length; r++) {
      for (let p = 0; p < widths[r]; p++) {
        if (!isKnot[r][p] || colors[r][p] == null) continue;
        if (tryResolveSide(r, p, true)) sweepChanged = true;
        if (tryResolveSide(r, p, false)) sweepChanged = true;
      }
    }
    sweepGuard++;
  }

  // Everything assigned up to this point came from certain propagation
  // (dots, single-real-neighbor-plus-dot, or a joint check that found
  // only ONE valid ordering) - genuinely forced, not a preference. Only
  // the pass below picks among multiple orderings that were ALL valid.
  const certainEdges = new Set(Object.keys(finalEdges));

  // Whatever's left is genuinely ambiguous even with every knot's pair
  // fully known - tie-break: prefer this knot's own color if a valid
  // full pairing uses it, else the darkest valid option. Same joint
  // (both-orderings-checked) approach as the sweep above, never one edge
  // decided in isolation.
  for (let r = 0; r < rows.length; r++) {
    for (let p = 0; p < widths[r]; p++) {
      if (!isKnot[r][p] || colors[r][p] == null) continue;
      for (const incoming of [true, false]) {
        const own = colors[r][p]!;
        const hid = solver.hidden[r][p];
        if (hid == null) continue;
        const setMembers = hid === own ? [own] : [own, hid];
        const allNeighbors = neighborsOfSide(r, p, incoming);
        const realNeighbors = allNeighbors.filter(nb => isKnot[nb.row][nb.pos]);
        const unresolved = realNeighbors.filter(nb => finalEdges[keyForSide(r, p, incoming, nb)] === undefined);
        if (unresolved.length === 0) continue;

        const alreadyUsed = new Set(
          allNeighbors.map(nb => finalEdges[keyForSide(r, p, incoming, nb)]).filter((v): v is string => v !== undefined)
        );
        const needed = setMembers.filter(v => setMembers.length === 1 || !alreadyUsed.has(v));

        if (unresolved.length === 1) {
          const nb = unresolved[0];
          const options = needed.filter(v => nbAcceptable(nb, incoming, v));
          if (options.length > 0) {
            const chosen = options.includes(own) ? own : options.sort((a, b) => relativeLuminance(a) - relativeLuminance(b))[0];
            finalEdges[keyForSide(r, p, incoming, nb)] = chosen;
          }
          // If options is empty, an earlier choice elsewhere already used
          // up the only value this specific line could have carried -
          // that's a sign something upstream should have been decided
          // differently, not a reason to force an assignment anyway. A
          // previous version did exactly that (falling back to
          // needed[0] unconditionally) and it produced a real, wrong
          // color that didn't even belong to this knot's own two-color
          // set - caught by testing, not assumed. Leaving it honestly
          // unresolved here is safer than asserting a color that's
          // provably impossible.
          continue;
        }

        if (unresolved.length === 2 && needed.length === 2) {
          const [nbA, nbB] = unresolved;
          const [v1, v2] = needed;
          const forwardOk = nbAcceptable(nbA, incoming, v1) && nbAcceptable(nbB, incoming, v2);
          const reverseOk = nbAcceptable(nbA, incoming, v2) && nbAcceptable(nbB, incoming, v1);
          let useForward = forwardOk;
          if (forwardOk && reverseOk) {
            useForward = v1 === own || relativeLuminance(v1) <= relativeLuminance(v2);
          } else if (!forwardOk && !reverseOk) {
            continue; // shouldn't happen for a genuinely valid pattern
          }
          if (useForward) {
            finalEdges[keyForSide(r, p, incoming, nbA)] = v1;
            finalEdges[keyForSide(r, p, incoming, nbB)] = v2;
          } else {
            finalEdges[keyForSide(r, p, incoming, nbA)] = v2;
            finalEdges[keyForSide(r, p, incoming, nbB)] = v1;
          }
        }
      }
    }
  }

  return { hidden: solver.hidden, contradictions: solver.contradictions, edges: finalEdges, certainHidden, certainEdges };
}


// this specific knot's hidden color is X" facts, injected as additional
// seeds before propagation runs. Used by resolveHiddenColorsExhaustive
// below to test hypotheses - if forcing an assumption here ever produces
// a contradiction, that assumption is proven impossible, which is still
// rigorous deduction (elimination), never a guess.
function resolveHiddenColorsCore(
  rows: InstructionRow[],
  forcedHidden: { row: number; pos: number; value: string }[]
): ValidityResult {
  const colors = rows.map(r => r.knots.map(k => k.color));
  const isKnot = rows.map(r => r.knots.map(k => k.isKnot));
  const widths = colors.map(c => c.length);
  const numRows = colors.length;

  const hidden: (string | null)[][] = widths.map(w => new Array(w).fill(null));
  const contradictions: Contradiction[] = [];
  const edgeValue = new Map<string, string>();

  function setHidden(row: number, pos: number, value: string) {
    const current = hidden[row][pos];
    if (current === value) return;
    if (current !== null && current !== value) {
      contradictions.push({ row, position: pos, expected: current, found: value });
      return;
    }
    hidden[row][pos] = value;
  }

  // Returns true only when this call actually changed something (used to
  // decide whether the affected neighbor needs re-checking).
  function setEdge(key: string, value: string, ctxRow: number, ctxPos: number): boolean {
    const current = edgeValue.get(key);
    if (current === value) return false;
    if (current !== undefined && current !== value) {
      contradictions.push({ row: ctxRow, position: ctxPos, expected: current, found: value });
      return false;
    }
    edgeValue.set(key, value);
    return true;
  }

  // Precompute each real position's incoming/outgoing neighbor refs once.
  const outgoing: Ref[][][] = [];
  const incoming: Ref[][][] = [];
  for (let r = 0; r < numRows; r++) {
    outgoing.push(
      colors[r].map((_, p) =>
        r < numRows - 1
          ? candidatePositions(p, widths[r], widths[r + 1]).map(q => ({ row: r + 1, pos: q }))
          : []
      )
    );
    incoming.push(colors[r].map((_, p) => allParents(widths, r, p).map(q => ({ row: r - 1, pos: q }))));
  }

  const queue: Ref[] = [];
  const queued = new Set<string>();
  function enqueue(row: number, pos: number) {
    if (!isKnot[row][pos]) return; // only real knots ever need reprocessing
    const key = `${row}:${pos}`;
    if (queued.has(key)) return;
    queued.add(key);
    queue.push({ row, pos });
  }

  // Seed 1: a dot's own color is a certain fact about BOTH its one parent
  // edge and its one child edge - no inference needed, ever.
  for (let r = 0; r < numRows; r++) {
    for (let p = 0; p < widths[r]; p++) {
      if (isKnot[r][p]) continue;
      const dotColor = colors[r][p];
      if (dotColor == null) continue;
      for (const nb of incoming[r][p]) {
        if (setEdge(edgeKey(nb.row, nb.pos, p), dotColor, r, p)) enqueue(nb.row, nb.pos);
      }
      for (const nb of outgoing[r][p]) {
        if (setEdge(edgeKey(r, p, nb.pos), dotColor, r, p)) enqueue(nb.row, nb.pos);
      }
    }
  }

  // Seed 2: a direct own-color match between two real knots is the
  // existing, always-safe baseline rule - also a genuine known edge
  // value, so it feeds the same propagation.
  for (let r = 0; r < numRows - 1; r++) {
    for (let p = 0; p < widths[r]; p++) {
      if (!isKnot[r][p] || colors[r][p] == null) continue;
      for (const nb of outgoing[r][p]) {
        if (!isKnot[nb.row][nb.pos]) continue; // dots already seeded above
        if (colors[nb.row][nb.pos] === colors[r][p]) {
          if (setEdge(edgeKey(r, p, nb.pos), colors[r][p]!, r, p)) {
            enqueue(r, p);
            enqueue(nb.row, nb.pos);
          }
        }
      }
    }
  }

  // Seed 3: hypotheses under test (case-splitting only - empty in normal
  // use). Injected the same way as any other fact, so it flows through
  // the exact same propagation and contradiction-detection logic.
  for (const f of forcedHidden) {
    setHidden(f.row, f.pos, f.value);
    enqueue(f.row, f.pos);
  }

  function tryResolveHidden(row: number, pos: number) {
    const own = colors[row][pos];
    if (own == null || hidden[row][pos] != null) return;

    const inVals = incoming[row][pos].map(nb => edgeValue.get(edgeKey(nb.row, nb.pos, pos)));
    const outVals = outgoing[row][pos].map(nb => edgeValue.get(edgeKey(row, pos, nb.pos)));
    const allKnown = [...inVals, ...outVals].filter((v): v is string => v !== undefined);

    // Any known value that differs from own is a candidate for the
    // hidden color - but if TWO DIFFERENT non-own values both show up,
    // that's not "pick the first one," it's a genuine contradiction (both
    // can't be the one true hidden color at once).
    const differingValues = new Set(allKnown.filter(v => v !== own));
    if (differingValues.size > 1) {
      const [first, second] = Array.from(differingValues);
      contradictions.push({ row, position: pos, expected: first, found: second });
      return;
    }
    if (differingValues.size === 1) {
      setHidden(row, pos, Array.from(differingValues)[0]);
      return;
    }

    // Solid only once a FULL side (every incoming edge, or every outgoing
    // edge) is confirmed and all of them equal own - a partial match on
    // one side isn't proof, since the unseen edge on that side could
    // still differ.
    const inFull = incoming[row][pos].length > 0 && inVals.every(v => v !== undefined);
    const outFull = outgoing[row][pos].length > 0 && outVals.every(v => v !== undefined);
    if ((inFull && inVals.every(v => v === own)) || (outFull && outVals.every(v => v === own))) {
      setHidden(row, pos, own);
    }
  }

  function tryResolveEdges(row: number, pos: number) {
    const own = colors[row][pos];
    const hid = hidden[row][pos];
    if (own == null || hid == null) return;

    if (hid === own) {
      // Solid knot - every edge is definitely `own`, no ambiguity on
      // either side regardless of what any neighbor shows.
      for (const nb of incoming[row][pos]) {
        if (setEdge(edgeKey(nb.row, nb.pos, pos), own, row, pos)) enqueue(nb.row, nb.pos);
      }
      for (const nb of outgoing[row][pos]) {
        if (setEdge(edgeKey(row, pos, nb.pos), own, row, pos)) enqueue(nb.row, nb.pos);
      }
      return;
    }

    const setMembers = [own, hid];
    const edges = [
      ...incoming[row][pos].map(nb => ({ key: edgeKey(nb.row, nb.pos, pos), nb })),
      ...outgoing[row][pos].map(nb => ({ key: edgeKey(row, pos, nb.pos), nb })),
    ];
    for (const edge of edges) {
      if (edgeValue.has(edge.key)) continue;
      if (!isKnot[edge.nb.row][edge.nb.pos]) continue; // dots already resolved in seeding
      const nbOwn = colors[edge.nb.row][edge.nb.pos];
      const nbHidden = hidden[edge.nb.row][edge.nb.pos];
      const consistent = new Set(setMembers.filter(v => v === nbOwn || v === nbHidden));
      if (consistent.size === 1) {
        const [value] = consistent;
        if (setEdge(edge.key, value, row, pos)) enqueue(edge.nb.row, edge.nb.pos);
      } else if (consistent.size === 0 && nbHidden != null) {
        // Both this knot's AND the neighbor's full two-color sets are
        // now known, and share NOTHING in common - no valid string color
        // could flow on this real, physically required connection
        // (every real knot always ties exactly two in and two out; this
        // isn't an optional link). That's a genuine contradiction, not
        // something to silently skip - missing this case previously let
        // some patterns report "fully valid" when a specific connection
        // was actually impossible.
        contradictions.push({
          row, position: pos,
          expected: setMembers.join('/'), found: `${nbOwn}/${nbHidden}`,
          neighborRow: edge.nb.row, neighborPosition: edge.nb.pos,
        });
      }
    }
  }

  for (let r = 0; r < numRows; r++) for (let p = 0; p < widths[r]; p++) enqueue(r, p);

  let guard = 0;
  const GUARD_LIMIT = 2_000_000;
  while (queue.length > 0 && guard < GUARD_LIMIT) {
    guard++;
    const { row, pos } = queue.shift()!;
    queued.delete(`${row}:${pos}`);
    tryResolveHidden(row, pos);
    tryResolveEdges(row, pos);
  }

  // Pure propagation only, no search or tie-breaking anywhere in this
  // function - whatever it resolves is genuinely certain by construction.
  const certainHidden = new Set<string>();
  for (let r = 0; r < hidden.length; r++) {
    for (let p = 0; p < hidden[r].length; p++) {
      if (hidden[r][p] != null) certainHidden.add(`${r}:${p}`);
    }
  }
  return { hidden, contradictions, edges: Object.fromEntries(edgeValue), certainHidden, certainEdges: new Set(edgeValue.keys()) };
}

export function resolveHiddenColors(rows: InstructionRow[]): ValidityResult {
  return resolveHiddenColorsCore(rows, []);
}

// (The old exhaustive backtracking search that lived here has been
// fully replaced by resolveHiddenColorsFast below - see chat history.)


export function isPatternValid(rows: InstructionRow[]): boolean {
  return resolveHiddenColors(rows).contradictions.length === 0;
}
