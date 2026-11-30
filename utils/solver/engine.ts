// The none/none, painted-palette model as clauses. Hidden string colors and
// edge colors are variables of one constraint problem; nothing is assigned
// afterwards. The SAT solver is passed in.
//
// Determinism: a fresh solver, a fixed variable and clause order and a pinned
// solver version give the same build for the same pattern. If a time limit
// stops any step of choosing the build, the answer is 'unresolved' rather than
// a different build.
import type { Backend, Sat } from './backends/types';
import { buildLattice, cellOf, checkBuild, isEndMiddle, type Lattice, type Node } from './lattice';
import { unresolvedResult, type CellRef, type ChosenBuild, type PatternInput, type SolveResult } from './types';

type Model = { sat: Sat; x: number[][]; swap: Map<string, number> };

// Strings only: one color per edge, one swap/hold choice per knot. No paint.
async function stringModel(lat: Lattice, backend: Backend): Promise<Model> {
  const sat = await backend.create();
  const k = lat.colors.length;
  const x = lat.edges.map(() => Array.from({ length: k }, () => sat.newVar()));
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
    swap.set(`${n.r},${n.p}`, s);
    same(n.inc[0], n.out[0], [s]);
    same(n.inc[1], n.out[1], [s]);
    same(n.inc[1], n.out[0], [-s]);
    same(n.inc[0], n.out[1], [-s]);
  }
  for (const n of lat.passthrough) same(n.inc[0], n.out[0], []);
  return { sat, x, swap };
}

// The edges on which a node's painted color may appear.
const paintEdges = (lat: Lattice, n: Node) =>
  n.r === 0 || n.r === lat.rows.length - 1 ? [...n.inc, ...n.out] : n.inc;

const paintClause = (lat: Lattice, m: Model, n: Node) => {
  const c = lat.colors.indexOf(n.color);
  return paintEdges(lat, n).map((e) => m.x[e][c]);
};

const inOrder = (nodes: Node[]) => nodes.sort((a, b) => a.r - b.r || a.p - b.p);
const allNodes = (lat: Lattice) => inOrder([...lat.knots, ...lat.passthrough, ...lat.boundary]);
// The nodes that decide the verdict: all but the end middle half-diamonds.
const verdictNodes = (lat: Lattice) => allNodes(lat).filter((n) => !isEndMiddle(lat, n));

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
    return m.sat.solve([], deadline);
  } finally {
    m.sat.dispose();
  }
}

// An irreducible set of painted cells that cannot all be kept (not unique).
async function conflictOf(pattern: PatternInput, lat: Lattice, backend: Backend, deadline: number): Promise<CellRef[]> {
  const nodes = verdictNodes(lat);
  const { m, keep } = await switchable(lat, backend, nodes);
  try {
    const coreOf = (fallback: number[]) => (m.sat.core ? m.sat.core() : fallback);
    if (m.sat.solve(keep, deadline) !== 'unsat') return [];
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
    return inOrder(chosen.map((lit) => nodes[keep.indexOf(lit)])).map((n) => cellOf(pattern, n));
  } finally {
    m.sat.dispose();
  }
}

// One build. Every verdict cell is matched, and as many end middle
// half-diamonds as can be added one by one in a fixed order (all of them when
// some build matches all). null if the time limit cut the choice short.
async function chooseBuild(pattern: PatternInput, lat: Lattice, backend: Backend, deadline: number) {
  const nodes = allNodes(lat);
  const { m, keep } = await switchable(lat, backend, nodes);
  try {
    const ends = nodes.map((_, i) => i).filter((i) => isEndMiddle(lat, nodes[i]));
    const base = keep.filter((_, i) => !isEndMiddle(lat, nodes[i]));
    let assumed = keep;
    let status = m.sat.solve(assumed, deadline);
    const allMatch = status === 'sat';
    if (status === 'unsat') {
      assumed = base;
      for (const i of ends) {
        status = m.sat.solve([...assumed, keep[i]], deadline);
        if (status === 'unknown') return null;
        if (status === 'sat') assumed = [...assumed, keep[i]];
      }
      status = m.sat.solve(assumed, deadline);
    }
    // the verdict found a build, so 'unsat' here is a fault, not a time limit
    if (status === 'unsat') throw new Error('no build for a valid pattern');
    if (status !== 'sat') return null;
    const colorOf = (e: number) => lat.colors[m.x[e].findIndex((v) => m.sat.value(v))];
    const build: ChosenBuild = {
      start: lat.cuts[0].map(colorOf),
      edges: lat.edges.map((edge, e) => ({ ...edge, color: colorOf(e) })),
    };
    const swaps = new Map<string, boolean>();
    for (const [key, v] of m.swap) swaps.set(key, m.sat.value(v));
    checkBuild(pattern, build.start, swaps);
    const unmatched = allMatch
      ? []
      : ends
          .map((i) => nodes[i])
          .filter((n) => !paintEdges(lat, n).some((e) => colorOf(e) === n.color))
          .map((n) => cellOf(pattern, n));
    return { build, notice: { applies: !allMatch, cells: unmatched } };
  } finally {
    m.sat.dispose();
  }
}

// onInvalid fires as soon as a pattern is proven invalid, before the slower
// search for the conflict cells.
export async function analyze(
  pattern: PatternInput,
  backend: Backend,
  deadline: number,
  onInvalid?: (partial: SolveResult) => void,
): Promise<SolveResult> {
  const started = Date.now();
  const out = unresolvedResult();
  const finish = () => ({ ...out, seconds: (Date.now() - started) / 1000 });
  const lat = buildLattice(pattern);
  const status = await verdictOf(lat, backend, deadline);
  if (status === 'unsat') {
    out.verdict = 'invalid';
    onInvalid?.(finish());
    out.conflictCells = await conflictOf(pattern, lat, backend, deadline);
  } else if (status === 'sat') {
    const chosen = await chooseBuild(pattern, lat, backend, deadline);
    if (chosen) Object.assign(out, { verdict: 'valid', ...chosen });
  }
  return finish();
}
