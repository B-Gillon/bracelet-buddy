// The knot lattice for the none/none boundary and the painted palette.
// Port of prototypes/ortools/lattice.py and checker.py.
import type { Cell, CellRef, Grids, PatternInput } from './types';

export type Node = { r: number; p: number; color: string; inc: number[]; out: number[] };
export type Lattice = {
  rows: string[][];
  edges: { r: number; p: number; q: number }[];
  cuts: number[][];   // edges leaving raw row r, in string order
  knots: Node[];
  passthrough: Node[];
  boundary: Node[];   // both end columns, including the ignored middle diamonds
  colors: string[];
};

export function rawRows(grids: Grids): Cell[][] {
  const rows: Cell[][] = [];
  const length = grids.main[0].length;
  const column = (grid: Cell[][], c: number) => grid.map((row) => row[c] ?? null).reverse();
  for (let col = 0; col <= length; col++) {
    rows.push(column(grids.gap, col));
    if (col < length) rows.push(column(grids.main, col));
  }
  return rows;
}

// The solver's definition of "unpainted": any empty cell in either grid,
// including every half-diamond around the edges.
export function unpaintedCells(grids: Grids): CellRef[] {
  const out: CellRef[] = [];
  for (const grid of ['main', 'gap'] as const) {
    grids[grid].forEach((cells, row) =>
      cells.forEach((color, col) => {
        if (color == null) out.push({ grid, row, col });
      }),
    );
  }
  return out;
}

export function buildLattice(pattern: PatternInput): Lattice {
  const raw = rawRows(pattern);
  if (raw.some((row) => row.some((c) => c == null))) throw new Error('pattern has unpainted cells');
  const rows = raw as string[][];
  const last = rows.length - 1;
  const nodes: Node[][] = rows.map((row, r) => row.map((color, p) => ({ r, p, color, inc: [], out: [] })));
  const edges: Lattice['edges'] = [];
  const cuts: number[][] = [];
  for (let r = 0; r < last; r++) {
    const here = rows[r].length;
    const below = rows[r + 1].length;
    const cut: { e: number; key: number; p: number }[] = [];
    for (let p = 0; p < here; p++) {
      for (const q of here > below ? [p - 1, p] : [p, p + 1]) {
        if (q < 0 || q >= below) continue;
        const e = edges.length;
        edges.push({ r, p, q });
        nodes[r][p].out.push(e);
        nodes[r + 1][q].inc.push(e);
        cut.push({ e, key: p + q, p });
      }
    }
    cuts.push(cut.sort((a, b) => a.key - b.key || a.p - b.p).map((x) => x.e));
  }
  const knots: Node[] = [];
  const passthrough: Node[] = [];
  const boundary: Node[] = [];
  nodes.forEach((row, r) =>
    row.forEach((node, p) => {
      if (r === 0 || r === last) boundary.push(node);
      else if (r % 2 === 0 && (p === 0 || p === row.length - 1)) passthrough.push(node);
      else knots.push(node);
    }),
  );
  // String colors: only colors painted somewhere, in palette order first.
  const painted = new Set(rows.flat());
  const listed = pattern.palette.filter((c): c is string => c != null && painted.has(c));
  const colors = [...new Set([...listed, ...painted])];
  return { rows, edges, cuts, knots, passthrough, boundary, colors };
}

export const isEndMiddle = (lat: Lattice, n: Node) =>
  (n.r === 0 || n.r === lat.rows.length - 1) && n.p > 0 && n.p < lat.rows[n.r].length - 1;

export function cellOf(grids: Grids, node: { r: number; p: number }): CellRef {
  const grid = node.r % 2 ? 'main' : 'gap';
  return { grid, row: grids[grid].length - 1 - node.p, col: Math.floor(node.r / 2) };
}

// Independent check of a "valid" answer: simulate 2N strings, left to right.
export function checkBuild(grids: Grids, start: string[], swaps: Map<string, boolean>): void {
  const rows = rawRows(grids) as string[][];
  const n = grids.main.length;
  const strings = [...start];
  const fail = (what: string) => {
    throw new Error(`solver answer disagrees with the simulation: ${what}`);
  };
  const halfDiamonds = (r: number) => {
    if (rows[r][0] !== strings[0] || rows[r][n] !== strings[2 * n - 1]) fail(`half-diamond in raw row ${r}`);
  };
  if (start.length !== 2 * n) fail('start length');
  halfDiamonds(0);
  for (let r = 1; r < rows.length - 1; r++) {
    const isMain = r % 2 === 1;
    for (let p = isMain ? 0 : 1; p < n; p++) {
      const left = isMain ? 2 * p : 2 * p - 1;
      const a = strings[left];
      const b = strings[left + 1];
      if (rows[r][p] !== a && rows[r][p] !== b) fail(`raw row ${r} knot ${p}`);
      if (swaps.get(`${r},${p}`)) {
        strings[left] = b;
        strings[left + 1] = a;
      }
    }
    if (!isMain) halfDiamonds(r);
  }
  halfDiamonds(rows.length - 1);
}
