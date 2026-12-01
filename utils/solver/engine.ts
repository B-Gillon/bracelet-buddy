// The none/none, painted-palette model as clauses, with stripe rows. Hidden
// string colors, edge colors and stripe sides are variables of one constraint
// problem; nothing is assigned afterwards. The SAT solver is passed in.
//
// Determinism: a fresh solver, a fixed variable and clause order and a pinned
// solver version give the same build for the same pattern. If a time limit
// stops any step of choosing the build, the answer is 'unresolved' rather than
// a different build.
import type { Backend, Sat } from './backends/types';
import { buildLattice, checkBuild, knotKey, nodeCell, type Lattice, type Node, type StripePart } from './lattice';
import {
  unresolvedResult,
  type BuildSection,
  type ChosenBuild,
  type OtherSideReason,
  type Side,
  type SolveResult,
  type SolverInput,
} from './types';

// side: per stripe, true when the leading string starts from the right
type Model = { sat: Sat; x: number[][]; swap: Map<string, number>; side: number[] };

// Strings only: one color per segment, one swap/hold choice per knot, one side
// per stripe. No paint.
async function stringModel(lat: Lattice, backend: Backend): Promise<Model> {
  const sat = await backend.create();
  const k = lat.colors.length;
  const x = Array.from({ length: lat.segments }, () => Array.from({ length: k }, () => sat.newVar()));
  for (const vars of x) {
    sat.add([...vars]);
    for (let i = 0; i < k; i++) for (let j = i + 1; j < k; j++) sat.add([-vars[i], -vars[j]]);
  }
  const same = (a: number, b: number, unless: number[]) => {
    for (let c = 0; c < k; c++) {
      sat.add([...unless, -x[a][c], x[b][c]]);
      sat.add([...unless, x[a][c], -x[b][c]]);
    }
  };
  const swap = new Map<string, number>();
  for (const n of lat.knots) {
    const s = sat.newVar();
    swap.set(knotKey(n), s);
    same(n.inc[0], n.out[0], [s]);
    same(n.inc[1], n.out[1], [s]);
    same(n.inc[1], n.out[0], [-s]);
    same(n.inc[0], n.out[1], [-s]);
  }
  for (const n of lat.passthrough) same(n.inc[0], n.out[0], []);
  for (const [a, b] of lat.links) same(a, b, []);
  // The leader crosses to the other side; every other string moves one place
  // toward the side it left.
  const side = lat.stripes.map((stripe) => {
    const right = sat.newVar();
    const w = stripe.in.length;
    for (let p = 0; p < w; p++) {
      same(stripe.in[(p + 1) % w], stripe.out[p], [right]);
      same(stripe.in[(p + w - 1) % w], stripe.out[p], [-right]);
    }
    return right;
  });
  return { sat, x, swap, side };
}

// The segments on which a node's painted color may appear.
const paintEdges = (n: Node) => (n.end ? [...n.inc, ...n.out] : n.inc);

const paintClause = (lat: Lattice, m: Model, n: Node) => {
  const c = lat.colors.indexOf(n.color);
  return paintEdges(n).map((e) => m.x[e][c]);
};

// A stripe's leading string, whichever side it starts from, has its color.
const stripeClauses = (lat: Lattice, m: Model, stripe: StripePart, i: number) => {
  const c = lat.colors.indexOf(stripe.color);
  return [
    [m.side[i], m.x[stripe.in[0]][c]],
    [-m.side[i], m.x[stripe.in[stripe.in.length - 1]][c]],
  ];
};

const inOrder = (nodes: Node[]) => nodes.sort((a, b) => a.s - b.s || a.r - b.r || a.p - b.p);
const allNodes = (lat: Lattice) => inOrder([...lat.knots, ...lat.passthrough, ...lat.boundary]);
// The nodes that decide the verdict: all but the soft ones (see lattice.ts).
const verdictNodes = (lat: Lattice) => allNodes(lat).filter((n) => !n.soft);

// Paint as switchable assumptions: keep[i] true enforces node i's color.
async function switchable(lat: Lattice, backend: Backend, nodes: Node[]) {
  const m = await stringModel(lat, backend);
  const keep = nodes.map((n) => {
    const lit = m.sat.newVar();
    m.sat.add([-lit, ...paintClause(lat, m, n)]);
    return lit;
  });
  return { m, keep };
}

async function verdictOf(lat: Lattice, backend: Backend, deadline: number) {
  const m = await stringModel(lat, backend);
  try {
    for (const n of verdictNodes(lat)) m.sat.add(paintClause(lat, m, n));
    lat.stripes.forEach((stripe, i) => stripeClauses(lat, m, stripe, i).forEach((c) => m.sat.add(c)));
    return m.sat.solve([], deadline);
  } finally {
    m.sat.dispose();
  }
}

// SETTING: how long to look for the cells to highlight once "invalid" is proven.
// If it is reached, nothing is highlighted.
export const HIGHLIGHT_LIMIT_MS = 3_000;

// An irreducible set of painted cells and stripes that cannot all be kept (not
// unique). Empty if the deadline cut the search short: a set that is still being
// narrowed depends on the device's speed.
async function conflictOf(lat: Lattice, backend: Backend, deadline: number) {
  const none = { cells: [], stripes: [] as number[] };
  const nodes = verdictNodes(lat);
  const { m, keep: keepNodes } = await switchable(lat, backend, nodes);
  const keepStripes = lat.stripes.map((stripe, i) => {
    const lit = m.sat.newVar();
    stripeClauses(lat, m, stripe, i).forEach((c) => m.sat.add([-lit, ...c]));
    return lit;
  });
  const keep = [...keepNodes, ...keepStripes];
  try {
    const coreOf = (fallback: number[]) => (m.sat.core ? m.sat.core() : fallback);
    if (m.sat.solve(keep, deadline) !== 'unsat') return none;
    let chosen = coreOf(keep);
    const needed = new Set<number>();
    // Without cores, drop blocks first and halve them; with cores, one at a time.
    let block = m.sat.core ? 1 : Math.max(1, chosen.length >> 1);
    for (;;) {
      const open = chosen.filter((lit) => !needed.has(lit));
      if (!open.length) break;
      const drop = new Set(open.slice(0, block));
      const rest = chosen.filter((lit) => !drop.has(lit));
      const status = m.sat.solve(rest, deadline);
      if (status === 'unknown') return none;
      if (status === 'unsat') {
        const smaller = new Set([...coreOf(rest), ...needed]);
        chosen = rest.filter((lit) => smaller.has(lit));
      } else if (drop.size > 1) {
        block = Math.max(1, block >> 1);
      } else {
        const [lit] = drop;
        needed.add(lit);
      }
    }
    const cells = inOrder(chosen.filter((lit) => keepNodes.includes(lit)).map((lit) => nodes[keepNodes.indexOf(lit)]));
    const stripes = lat.stripes.filter((_, i) => chosen.includes(keepStripes[i])).map((s) => s.section);
    return { cells: cells.map((n) => nodeCell(lat, n)), stripes };
  } finally {
    m.sat.dispose();
  }
}

// SETTING: the most work spent on one attempt to match painted end or seam
// half-diamonds, counted in conflicts (dead ends in the search), not time, so
// that every device gives the same build.
export const HALF_DIAMOND_CONFLICT_LIMIT = 10_000;

// A totalizer: out[j] is true whenever at least j+1 of the inputs are true.
function totalizer(sat: Sat, inputs: number[]): number[] {
  if (inputs.length <= 1) return inputs;
  const half = inputs.length >> 1;
  const a = totalizer(sat, inputs.slice(0, half));
  const b = totalizer(sat, inputs.slice(half));
  const out = inputs.map(() => sat.newVar());
  for (let i = 0; i <= a.length; i++) {
    for (let j = 0; j <= b.length; j++) {
      if (i + j === 0) continue;
      sat.add([...(i ? [-a[i - 1]] : []), ...(j ? [-b[j - 1]] : []), out[i + j - 1]]);
    }
  }
  return out;
}

// Among the builds allowed by `assumed` (which the last solve satisfied): the
// fewest side changes between one stripe and the next, then the preferred side
// at the earliest stripe that allows it. Returns the assumptions that fix every side,
// with the model solved for them, or null if the time limit cut it short.
function chooseSides(m: Model, assumed: number[], preferred: Side, deadline: number) {
  const { sat, side } = m;
  const read = () => side.map((v) => sat.value(v));
  let sides = read();
  const changesIn = (s: boolean[]) => s.filter((right, i) => i > 0 && right !== s[i - 1]).length;
  const change = side.slice(1).map((next, i) => {
    const c = sat.newVar();
    sat.add([-side[i], next, c]);
    sat.add([side[i], -next, c]);
    return c;
  });
  const atLeast = totalizer(sat, change);
  const limit = (k: number) => (k < atLeast.length ? [-atLeast[k]] : []);
  let low = 0;
  let high = changesIn(sides);
  while (low < high) {
    const k = (low + high) >> 1;
    const status = sat.solve([...assumed, ...limit(k)], deadline);
    if (status === 'unknown') return null;
    if (status === 'sat') {
      sides = read();
      high = changesIn(sides);
    } else low = k + 1;
  }
  let fixed = [...assumed, ...limit(low)];
  for (let i = 0; i < side.length; i++) {
    const right = preferred === 'right';
    if (sides[i] !== right) {
      const status = sat.solve([...fixed, right ? side[i] : -side[i]], deadline);
      if (status === 'unknown') return null;
      if (status === 'sat') sides = read();
    }
    fixed = [...fixed, sides[i] ? side[i] : -side[i]];
  }
  return { assumed: fixed, changes: low };
}

// Why each of these stripes is not on the preferred side, with the stripes
// before it kept on the sides in `sides` (true for right). `hard` keeps the
// verdict's paint only. null if the time limit cut it short.
function otherSideReasons(m: Model, others: number[], sides: boolean[], hard: number[], preferred: Side, deadline: number) {
  const reasons = new Map<number, OtherSideReason>();
  for (const i of others) {
    const wanted = preferred === 'right' ? m.side[i] : -m.side[i];
    const earlier = sides.slice(0, i).map((right, j) => (right ? m.side[j] : -m.side[j]));
    const status = m.sat.solve([...hard, ...earlier, wanted], deadline);
    if (status === 'unknown') return null;
    reasons.set(i, status === 'unsat' ? 'required' : 'changes');
  }
  return reasons;
}

// One build. Every verdict cell and stripe is matched. Then the sides are chosen,
// and then, with the sides fixed, as many soft half-diamonds as can be added one
// by one in a fixed order (all of them when some such build matches all). Each
// of these attempts is given up past `conflictLimit`, and the half-diamond is
// then left out. null if the time limit cut the choice short.
async function chooseBuild(lat: Lattice, backend: Backend, preferred: Side, deadline: number, conflictLimit: number) {
  const nodes = allNodes(lat);
  const { m, keep } = await switchable(lat, backend, nodes);
  try {
    lat.stripes.forEach((stripe, i) => stripeClauses(lat, m, stripe, i).forEach((c) => m.sat.add(c)));
    const ends = nodes.map((_, i) => i).filter((i) => nodes[i].soft);
    const base = keep.filter((_, i) => !nodes[i].soft);
    let fixed = base; // what every build below keeps
    let everything = keep;
    let sideChanges = 0;
    if (lat.stripes.length) {
      const first = m.sat.solve(base, deadline);
      if (first === 'unsat') throw new Error('no build for a valid pattern');
      if (first !== 'sat') return null;
      const sides = chooseSides(m, base, preferred, deadline);
      if (!sides) return null;
      sideChanges = sides.changes;
      fixed = sides.assumed;
      everything = [...fixed, ...ends.map((i) => keep[i])];
    }
    // 'unknown' before the deadline means the conflict limit was reached
    const limit = ends.length ? conflictLimit : undefined;
    const timedOut = () => Date.now() >= deadline;
    let proven = false; // that no build with these sides matches every half-diamond
    let assumed = everything;
    let status = m.sat.solve(assumed, deadline, limit);
    if (status === 'unknown' && timedOut()) return null;
    if (status !== 'sat' && ends.length) {
      proven = status === 'unsat';
      assumed = fixed;
      for (const i of ends) {
        status = m.sat.solve([...assumed, keep[i]], deadline, limit);
        if (status === 'unknown' && timedOut()) return null;
        if (status === 'unsat') proven = true;
        if (status === 'sat') assumed = [...assumed, keep[i]];
      }
      status = m.sat.solve(assumed, deadline);
    }
    // the verdict found a build, so 'unsat' here is a fault, not a time limit
    if (status === 'unsat') throw new Error('no build for a valid pattern');
    if (status !== 'sat') return null;
    const colorOf = (e: number) => lat.colors[m.x[e].findIndex((v) => m.sat.value(v))];
    const swaps = new Map<string, boolean>();
    for (const [key, v] of m.swap) swaps.set(key, m.sat.value(v));
    const fromRight = new Map(lat.stripes.map((s, i) => [s.section, m.sat.value(m.side[i])]));
    const start = lat.start.map(colorOf);
    checkBuild(lat, start, swaps, fromRight);
    const build: ChosenBuild = { start, edges: [] };
    const sections: BuildSection[] = lat.parts.map((part) => {
      if (part.type === 'stripe') {
        return {
          type: 'stripe',
          section: part.section,
          side: fromRight.get(part.section) ? 'right' : 'left',
          color: part.color,
          before: part.in.map(colorOf),
          after: part.out.map(colorOf),
        };
      }
      const edges = part.edges.map((edge, e) => ({ ...edge, color: colorOf(part.offset + e) }));
      return { type: 'diamonds', section: part.section, edges };
    });
    if (lat.sectioned) build.sections = sections;
    else build.edges = (sections[0] as Extract<BuildSection, { type: 'diamonds' }>).edges;
    const unmatched = ends
      .map((i) => nodes[i])
      .filter((n) => !paintEdges(n).some((e) => colorOf(e) === n.color))
      .map((n) => nodeCell(lat, n));
    // asked last: these solves replace the model that was read above
    const sides = lat.stripes.map((s) => fromRight.get(s.section) === true);
    const others = sides.map((_, i) => i).filter((i) => sides[i] !== (preferred === 'right'));
    const reasons = otherSideReasons(m, others, sides, base, preferred, deadline);
    if (!reasons) return null;
    for (const [i, reason] of reasons) {
      const part = sections.find((x) => x.section === lat.stripes[i].section);
      if (part?.type === 'stripe') part.otherSide = reason;
    }
    const applies = unmatched.length > 0;
    const notice: SolveResult['notice'] = { applies, cells: unmatched, ...(applies && !proven && { unproven: true }) };
    return { build, notice, ...(lat.stripes.length && { sideChanges }) };
  } finally {
    m.sat.dispose();
  }
}

// onInvalid fires as soon as a pattern is proven invalid, if a slower search
// for the conflict cells follows.
export async function analyze(
  pattern: SolverInput,
  backend: Backend,
  deadline: number,
  onInvalid?: (partial: SolveResult) => void,
  limits: { halfDiamondConflicts?: number; highlightMs?: number } = {}, // tests only; the app uses the settings
): Promise<SolveResult> {
  const started = Date.now();
  const out = unresolvedResult();
  const finish = () => ({ ...out, seconds: (Date.now() - started) / 1000 });
  const lat = buildLattice(pattern);
  const status = await verdictOf(lat, backend, deadline);
  if (status === 'unsat') {
    out.verdict = 'invalid';
    // The app highlights nothing in a pattern with stripe rows, so such a
    // pattern is answered at once.
    if (!lat.stripes.length) {
      onInvalid?.(finish());
      const until = Math.min(deadline, Date.now() + (limits.highlightMs ?? HIGHLIGHT_LIMIT_MS));
      const conflict = await conflictOf(lat, backend, until);
      out.conflictCells = conflict.cells;
      if (lat.sectioned) out.conflictStripes = conflict.stripes;
    }
  } else if (status === 'sat') {
    const preferred = ('sections' in pattern && pattern.preferredSide) || 'left';
    const conflictLimit = limits.halfDiamondConflicts ?? HALF_DIAMOND_CONFLICT_LIMIT;
    const chosen = await chooseBuild(lat, backend, preferred, deadline, conflictLimit);
    if (chosen) Object.assign(out, { verdict: 'valid', ...chosen });
  }
  return finish();
}
