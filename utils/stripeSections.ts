// What the solver needs from an edited pattern with stripe rows, and what Build
// Center says about its rows. A pattern without stripes goes to the solver as it
// is.
import type { DualGrid } from '../types/pattern';
import { unpaintedCells } from './solver/lattice';
import type { CellRef, Grids, Section, SolveResult, StripedGrids } from './solver/types';

export const hasStripes = (grid: DualGrid) => !!grid.stripes?.length;

const columns = (grid: DualGrid) => grid.main[0]?.length ?? 0;

// A pattern's size as shown under its name: length x width. A pattern that is
// all stripes has no length in diamonds, and its width in knots is nothing the
// user can see, so it shows its stripe rows and strings.
export function sizeLabel(cols: number, rows: number, stripes?: DualGrid['stripes']): string {
  if (cols > 0) return `${cols} x ${rows}`;
  const count = stripes?.length ?? 0;
  return `${count} stripe${count === 1 ? '' : 's'}, ${2 * rows} strings`;
}

// Empty cells plus unpainted stripes. With stripes and no main columns, the
// stored grids are not part of the pattern.
export function unpaintedCount(grid: DualGrid): number {
  if (!hasStripes(grid)) return unpaintedCells(grid).length;
  const cells = columns(grid) > 0 ? unpaintedCells(grid).length : 0;
  return cells + grid.stripes!.filter(s => s.color == null).length;
}

// Cuts the grid at each stripe. The sections on both sides of a cut use the same
// stored gap column. `offsets[i]` is the first column of section i.
export function toSolverGrids(grid: DualGrid): { grids: Grids | StripedGrids; offsets: number[] } {
  if (!hasStripes(grid)) return { grids: { main: grid.main, gap: grid.gap }, offsets: [] };
  const sections: Section[] = [];
  const offsets: number[] = [];
  let done = 0;
  const diamondsUpTo = (end: number) => {
    if (end <= done) return;
    sections.push({
      type: 'diamonds',
      main: grid.main.map(row => row.slice(done, end)),
      gap: grid.gap.map(row => row.slice(done, end + 1)),
    });
    offsets.push(done);
    done = end;
  };
  for (const stripe of grid.stripes!) {
    diamondsUpTo(stripe.after);
    sections.push({ type: 'stripe', color: stripe.color });
    offsets.push(done);
  }
  diamondsUpTo(columns(grid));
  return { grids: { strings: 2 * grid.main.length, sections }, offsets };
}

// Cells of a sectioned answer, as cells of the stored grid, each once.
export function toStoredCells(result: SolveResult, offsets: number[]): SolveResult {
  const stored = (cells: CellRef[]) => {
    const found = new Map<string, CellRef>();
    for (const { grid, row, col, section } of cells) {
      const cell = { grid, row, col: col + (section === undefined ? 0 : offsets[section]) };
      found.set(`${cell.grid}:${cell.row}:${cell.col}`, cell);
    }
    return [...found.values()];
  };
  return {
    ...result,
    conflictCells: stored(result.conflictCells),
    notice: { ...result.notice, cells: stored(result.notice.cells) },
  };
}

// One line for each stripe row that starts on the side that is not preferred.
// Rows are numbered in tying order: a diamond section of L columns has 2L - 1
// rows (its two end columns are not rows), and a stripe is one row.
export function stripeMessages(grid: DualGrid, result: SolveResult): { row: number; text: string }[] {
  const { grids } = toSolverGrids(grid);
  if (!('sections' in grids) || !result.build?.sections) return [];
  const messages: { row: number; text: string }[] = [];
  let row = 0;
  grids.sections.forEach((section, i) => {
    if (section.type === 'diamonds') {
      row += 2 * section.main[0].length - 1;
      return;
    }
    row += 1;
    const part = result.build!.sections![i];
    if (part?.type !== 'stripe' || !part.otherSide) return;
    const why = part.otherSide === 'required' ? ': the pattern requires it.' : ' to avoid extra side changes.';
    messages.push({ row, text: `Row ${row} starts on the ${part.side}${why}` });
  });
  return messages;
}
