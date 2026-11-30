// The knot lattice for the none/none boundary and the painted palette, plus
// stripe rows between diamond sections. The diamond part is a port of
// prototypes/ortools/lattice.py and checker.py.
import type { Cell, CellRef, Grids, SolverInput } from './types';

// end: in an end column of its section. soft: never decides the verdict; its
// paint only counts toward the notice. That is every end node except the top and
// bottom half-diamonds of the two ends of the whole bracelet (where a section
// meets a stripe, those are soft too).
export type Node = { s: number; r: number; p: number; color: string; end: boolean; soft: boolean; inc: number[]; out: number[] };

export type DiamondPart = {
  type: 'diamonds';
  section: number;
  grids: Grids;
  rows: string[][];
  edges: { r: number; p: number; q: number }[];
  offset: number; // of this section's edges among all string segments
  cuts: number[][]; // segments leaving raw row r, in string order
};
// in and out are the segments before and after the stripe, in string order
export type StripePart = { type: 'stripe'; section: number; color: string; in: number[]; out: number[] };

export type Lattice = {
  sectioned: boolean; // false for a plain diamond pattern
  segments: number; // string segments, each with one color
  start: number[]; // the segments at the very start, in string order
  parts: (DiamondPart | StripePart)[];
  stripes: StripePart[];
  links: [number, number][]; // pairs that are the same string, across sections
  knots: Node[];
  passthrough: Node[];
  boundary: Node[]; // the end columns, including the soft nodes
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

export function isUnfinished(input: SolverInput | Grids | { sections: SectionList }): boolean {
  if (!('sections' in input)) return unpaintedCells(input).length > 0;
  return input.sections.some((x) => (x.type === 'stripe' ? x.color == null : unpaintedCells(x).length > 0));
}
type SectionList = Extract<SolverInput, { sections: unknown }>['sections'];

// seamBefore, seamAfter: a stripe is next to the first or last end
function diamondSection(grids: Grids, section: number, offset: number, seamBefore = false, seamAfter = false) {
  const raw = rawRows(grids);
  if (raw.some((row) => row.some((c) => c == null))) throw new Error('pattern has unpainted cells');
  const rows = raw as string[][];
  const last = rows.length - 1;
  const nodes: Node[][] = rows.map((row, r) =>
    row.map((color, p) => {
      const end = r === 0 || r === last;
      const seam = r === 0 ? seamBefore : seamAfter;
      return { s: section, r, p, color, end, soft: end && (seam || (p > 0 && p < row.length - 1)), inc: [], out: [] };
    }),
  );
  const edges: DiamondPart['edges'] = [];
  const cuts: number[][] = [];
  for (let r = 0; r < last; r++) {
    const here = rows[r].length;
    const below = rows[r + 1].length;
    const cut: { e: number; key: number; p: number }[] = [];
    for (let p = 0; p < here; p++) {
      for (const q of here > below ? [p - 1, p] : [p, p + 1]) {
        if (q < 0 || q >= below) continue;
        const e = offset + edges.length;
        edges.push({ r, p, q });
        nodes[r][p].out.push(e);
        nodes[r + 1][q].inc.push(e);
        cut.push({ e, key: p + q, p });
      }
    }
    cuts.push(cut.sort((a, b) => a.key - b.key || a.p - b.p).map((x) => x.e));
  }
  const part: DiamondPart = { type: 'diamonds', section, grids, rows, edges, offset, cuts };
  return { part, nodes };
}

export function buildLattice(input: SolverInput): Lattice {
  const sectioned = 'sections' in input;
  const sections = 'sections' in input ? input.sections : [{ type: 'diamonds' as const, main: input.main, gap: input.gap }];
  let strings = 'sections' in input ? input.strings : 2 * input.main.length;
  if (sectioned && !(Number.isInteger(strings) && strings >= 2 && strings % 2 === 0))
    throw new Error('strings must be an even number');
  if (!sections.length) throw new Error('pattern has no sections');

  const lat: Lattice = {
    sectioned, segments: 0, start: [], parts: [], stripes: [], links: [],
    knots: [], passthrough: [], boundary: [], colors: [],
  };
  const fresh = () => Array.from({ length: strings }, () => lat.segments++);
  const used: string[] = [];
  let state: number[] | null = null; // the segments at the current cut

  sections.forEach((section, s) => {
    if (section.type === 'stripe') {
      if (section.color == null) throw new Error('pattern has unpainted cells');
      if (!state) lat.start = state = fresh();
      const stripe: StripePart = { type: 'stripe', section: s, color: section.color, in: state, out: fresh() };
      lat.parts.push(stripe);
      lat.stripes.push(stripe);
      used.push(section.color);
      state = stripe.out;
      return;
    }
    if (sections[s - 1]?.type === 'diamonds') throw new Error('two diamond sections are next to each other');
    const { main, gap } = section;
    const length = main[0]?.length ?? 0;
    if (sectioned) {
      const fits =
        main.length * 2 === strings && gap.length === main.length + 1 && length > 0 &&
        main.every((row) => row.length === length) && gap.every((row) => row.length === length + 1);
      if (!fits) throw new Error(`section ${s} does not fit ${strings} strings`);
    }
    const seamBefore = sections[s - 1]?.type === 'stripe';
    const seamAfter = sections[s + 1]?.type === 'stripe';
    const { part, nodes } = diamondSection(section, s, lat.segments, seamBefore, seamAfter);
    lat.segments += part.edges.length;
    const entry = part.cuts[0];
    if (!state) lat.start = entry;
    else state.forEach((segment, i) => lat.links.push([segment, entry[i]]));
    state = part.cuts[part.cuts.length - 1];
    lat.parts.push(part);
    used.push(...part.rows.flat());
    nodes.forEach((row, r) =>
      row.forEach((node, p) => {
        if (node.end) lat.boundary.push(node);
        else if (r % 2 === 0 && (p === 0 || p === row.length - 1)) lat.passthrough.push(node);
        else lat.knots.push(node);
      }),
    );
  });

  // String colors: only colors painted somewhere, in palette order first.
  const painted = new Set(used);
  const listed = input.palette.filter((c): c is string => c != null && painted.has(c));
  lat.colors = [...new Set([...listed, ...painted])];
  return lat;
}

export function cellOf(grids: Grids, node: { r: number; p: number }): CellRef {
  const grid = node.r % 2 ? 'main' : 'gap';
  return { grid, row: grids[grid].length - 1 - node.p, col: Math.floor(node.r / 2) };
}

// The painted cell a node stands for, with its section number where the pattern
// is given as sections.
export function nodeCell(lat: Lattice, node: Node): CellRef {
  const part = lat.parts.find((x) => x.section === node.s) as DiamondPart;
  const cell = cellOf(part.grids, node);
  return lat.sectioned ? { ...cell, section: node.s } : cell;
}

export const knotKey = (n: { s: number; r: number; p: number }) => `${n.s},${n.r},${n.p}`;

// Independent check of a "valid" answer: simulate the strings from start to
// finish. swaps is keyed by knotKey, fromRight by section number.
export function checkBuild(
  lat: Lattice,
  start: string[],
  swaps: Map<string, boolean>,
  fromRight: Map<number, boolean>,
): void {
  const fail = (what: string) => {
    throw new Error(`solver answer disagrees with the simulation: ${what}`);
  };
  const strings = [...start];
  if (start.length !== lat.start.length) fail('start length');
  for (const part of lat.parts) {
    if (part.type === 'stripe') {
      const right = fromRight.get(part.section) === true;
      const leader = (right ? strings.pop() : strings.shift()) as string;
      if (leader !== part.color) fail(`stripe in section ${part.section}`);
      if (right) strings.unshift(leader);
      else strings.push(leader);
      continue;
    }
    const { rows, section: s } = part;
    const n = (strings.length / 2) | 0;
    const halfDiamonds = (r: number) => {
      if (rows[r][0] !== strings[0] || rows[r][n] !== strings[2 * n - 1]) fail(`half-diamond in raw row ${r}`);
    };
    const i = lat.parts.indexOf(part);
    if (lat.parts[i - 1]?.type !== 'stripe') halfDiamonds(0);
    for (let r = 1; r < rows.length - 1; r++) {
      const isMain = r % 2 === 1;
      for (let p = isMain ? 0 : 1; p < n; p++) {
        const left = isMain ? 2 * p : 2 * p - 1;
        const a = strings[left];
        const b = strings[left + 1];
        if (rows[r][p] !== a && rows[r][p] !== b) fail(`raw row ${r} knot ${p}`);
        if (swaps.get(knotKey({ s, r, p }))) {
          strings[left] = b;
          strings[left + 1] = a;
        }
      }
      if (!isMain) halfDiamonds(r);
    }
    if (lat.parts[i + 1]?.type !== 'stripe') halfDiamonds(rows.length - 1);
  }
}
