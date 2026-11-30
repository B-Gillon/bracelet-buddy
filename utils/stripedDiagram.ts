// What the diagram of a pattern with stripe rows draws, in units that do not
// depend on the screen. x is counted in knot spacings: a gap knot p is at p, a
// main knot p at p + 0.5, and string slot k at (k + 0.5) / 2. y is a row number
// from 0 (-1 is the starting strip) and where in that row.
import type { DualGrid } from '../types/pattern';
import { instructionRowIndexForCell } from './knotInstructions';
import { knotTypes, type KnotType } from './solver/knots';
import { rawRows } from './solver/lattice';
import { spareStrings } from './solver/spare';
import type { BuildEdge, Grids, Side, SolveResult } from './solver/types';
import { stripeMessages, toSolverGrids } from './stripeSections';

export type Point = { x: number; row: number; at: 'top' | 'mid' | 'bottom' };
export type Line = { from: Point; to: Point; color: string };
export type StripedKnot = { pos: number; x: number; color: string; type: KnotType };
export type StripedRow =
  | { kind: 'knots'; pass: 'main' | 'gap'; knots: StripedKnot[] }
  | { kind: 'stripe'; color: string; side: Side; message?: string };

export type StripedDiagram = {
  strings: number;
  rows: StripedRow[];
  lines: Line[];
  dots: { x: number; color: string }[]; // the starting strip
  start: string[];
  spare: number; // how many of the start strings can be any color
};

const slotX = (k: number) => (k + 0.5) / 2;
const knotX = (pass: 'main' | 'gap', p: number) => (pass === 'gap' ? p : p + 0.5);
// string order of the edges crossing one cut
const inOrder = (a: BuildEdge, b: BuildEdge) => a.p + a.q - (b.p + b.q) || a.p - b.p;

// null unless the answer has a build for this striped pattern.
export function stripedDiagram(grid: DualGrid, result: SolveResult): StripedDiagram | null {
  const { grids } = toSolverGrids(grid);
  const build = result.build;
  if (!('sections' in grids) || !build?.sections) return null;
  const messages = new Map(stripeMessages(grid, result).map(m => [m.row, m.text]));
  const rows: StripedRow[] = [];
  const lines: Line[] = [];
  const dots: StripedDiagram['dots'] = [];
  const line = (from: Point, to: Point, color: string) => lines.push({ from, to, color });

  grids.sections.forEach((section, i) => {
    const part = build.sections![i];
    if (section.type === 'stripe') {
      if (part.type !== 'stripe') return;
      const row = rows.length;
      const last = part.before.length - 1;
      if (i === 0) {
        part.before.forEach((color, k) => {
          dots.push({ x: slotX(k), color });
          line({ x: slotX(k), row: -1, at: 'mid' }, { x: slotX(k), row, at: 'top' }, color);
        });
      } else if (grids.sections[i - 1].type === 'stripe') {
        // straight down from the stripe above, across any gap between the rows
        part.before.forEach((color, k) =>
          line({ x: slotX(k), row: row - 1, at: 'bottom' }, { x: slotX(k), row, at: 'top' }, color));
      }
      part.before.forEach((color, k) => {
        const leads = part.side === 'left' ? k === 0 : k === last;
        const to = leads ? last - k : part.side === 'left' ? k - 1 : k + 1;
        line({ x: slotX(k), row, at: 'top' }, { x: slotX(to), row, at: 'bottom' }, color);
      });
      rows.push({ kind: 'stripe', color: part.color, side: part.side, message: messages.get(row + 1) });
      return;
    }
    if (part.type !== 'diamonds') return;
    const raw = rawRows(section as Grids) as string[][];
    const lastRaw = raw.length - 1;
    const types = knotTypes(section as Grids, part.edges);
    const first = rows.length; // row number of raw row 1
    const passOf = (r: number): 'main' | 'gap' => (r % 2 ? 'main' : 'gap');
    for (let r = 1; r < lastRaw; r++) {
      const knots: StripedKnot[] = [];
      raw[r].forEach((color, pos) => {
        const type = types.get(`${r}:${pos}`);
        if (type) knots.push({ pos, x: knotX(passOf(r), pos), color, type });
      });
      rows.push({ kind: 'knots', pass: passOf(r), knots });
    }
    const at = (r: number, pos: number): Point => ({ x: knotX(passOf(r), pos), row: first + r - 1, at: 'mid' });
    // into the first knot row: from the starting strip, or from the stripe above
    const entry = part.edges.filter(e => e.r === 0).sort(inOrder);
    entry.forEach((e, k) => {
      const from: Point = i === 0 ? { x: e.p, row: -1, at: 'mid' } : { x: slotX(k), row: first - 1, at: 'bottom' };
      line(from, at(1, e.q), e.color);
    });
    if (i === 0) raw[0].forEach((color, p) => dots.push({ x: p, color }));
    for (const e of part.edges) {
      if (e.r > 0 && e.r < lastRaw - 1) line(at(e.r, e.p), at(e.r + 1, e.q), e.color);
    }
    // out of the last knot row, to a stripe below
    if (i < grids.sections.length - 1) {
      part.edges.filter(e => e.r === lastRaw - 1).sort(inOrder).forEach((e, k) =>
        line(at(e.r, e.p), { x: slotX(k), row: rows.length, at: 'top' }, e.color));
    }
  });
  return { strings: grids.strings, rows, lines, dots, start: build.start, spare: spareStrings(grids, result).length };
}

// Rows are numbered from 1 in tying order. This gives the number for a cell of
// the stored grid, and for each stripe.
export function stripedRowNumbers(grid: DualGrid) {
  const columns = grid.main[0]?.length ?? 0;
  const sections: { from: number; to: number; before: number }[] = [];
  const stripes: number[] = [];
  let done = 0;
  let rows = 0;
  const diamondsUpTo = (end: number) => {
    if (end <= done) return;
    sections.push({ from: done, to: end, before: rows });
    rows += 2 * (end - done) - 1;
    done = end;
  };
  for (const stripe of grid.stripes ?? []) {
    diamondsUpTo(stripe.after);
    stripes.push(++rows);
  }
  diamondsUpTo(columns);
  return {
    stripes,
    cell(section: number, pass: 'main' | 'gap', column: number): number {
      const s = sections[section];
      return s ? s.before + instructionRowIndexForCell(pass, column - s.from, s.to - s.from) : 0;
    },
  };
}
