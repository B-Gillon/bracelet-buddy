// Ties exactly what the diagram draws, from the build's start strings, and
// compares every knot and every row with the painting and the solver.
import type { DualGrid } from '../../types/pattern';
import { buildInstructionRows } from '../knotInstructions';
import { buildCells } from '../diamondGrid';
import { stripedLayout, turnedLayout } from '../stripedCells';
import { stripedDiagram, stripedRowNumbers } from '../stripedDiagram';
import { toSolverGrids, toStoredCells } from '../stripeSections';
import { NO_BUILD, toDiagramData } from './diagram';
import { KNOT_TYPES, type KnotType } from './knots';
import type { PatternInput, SolveResult } from './types';

type Check = (name: string, ok: boolean, detail?: string) => void;
type Run = (pattern: PatternInput) => Promise<SolveResult>;

// '' if every arrow agrees with the solver, otherwise the first disagreement.
export function tieArrows(pattern: PatternInput, result: SolveResult, seen: Map<KnotType, number>): string {
  const diagram = toDiagramData(pattern, result);
  const rows = buildInstructionRows(pattern, []);
  const build = result.build!;
  const strings = [...build.start];
  let drawn = 0;
  for (let i = 0; i < rows.length; i++) {
    const row = rows[i];
    const n = strings.length / 2;
    for (const knot of row.knots) {
      if (!knot.isKnot) continue;
      const type = diagram.knots![`${i}:${knot.displayPos}`];
      if (!type) return `row ${i + 1} knot ${knot.displayPos} has no arrow`;
      drawn++;
      seen.set(type, (seen.get(type) ?? 0) + 1);
      const left = row.pass === 'main' ? 2 * knot.displayPos : 2 * knot.displayPos - 1;
      if (left < 0 || left + 1 >= 2 * n) return `row ${i + 1} knot ${knot.displayPos} off the strings`;
      const working = strings[type.startsWith('forward') ? left : left + 1];
      if (working !== knot.color) return `row ${i + 1} knot ${knot.displayPos}: ${type} ties ${working}, painted ${knot.color}`;
      if (type === 'forward' || type === 'backward') [strings[left], strings[left + 1]] = [strings[left + 1], strings[left]];
    }
    // the strings below this row are the solver's
    const below = build.edges.filter((e) => e.r === i + 1).sort((a, b) => a.p + a.q - (b.p + b.q) || a.p - b.p).map((e) => e.color);
    if (below.join() !== strings.join()) return `row ${i + 1}: strings ${strings.join()}, solver ${below.join()}`;
  }
  return drawn === Object.keys(diagram.knots!).length ? '' : 'more arrows than knots';
}

export async function knotTests(check: Check, run: Run, patterns: { name: string; pattern: PatternInput }[]) {
  const seen = new Map<KnotType, number>();
  let compared = 0;
  const wrong: string[] = [];
  for (const { name, pattern } of patterns) {
    const result = await run(pattern);
    if (result.verdict !== 'valid') continue;
    compared++;
    const problem = tieArrows(pattern, result, seen);
    if (problem) wrong.push(`${name} ${problem}`);
  }
  check('arrows: tying every drawn arrow gives the painting and the solver strings', compared > 0 && !wrong.length, wrong.slice(0, 3).join('; '));
  check('arrows: all four knot types occur', KNOT_TYPES.every((t) => (seen.get(t) ?? 0) > 0), JSON.stringify([...seen]));
  check('arrows: none without a build', Object.keys(NO_BUILD.knots!).length === 0);
  console.log(`arrows: ${compared} patterns, ${KNOT_TYPES.map((t) => `${seen.get(t) ?? 0} ${t}`).join(', ')}`);
}

// Ties exactly what the striped diagram draws: every knot and every bar.
export function tieStriped(grid: DualGrid, result: SolveResult): string {
  const diagram = stripedDiagram(grid, result);
  if (!diagram) return 'no diagram';
  const strings = [...diagram.start];
  for (const [i, row] of diagram.rows.entries()) {
    if (row.kind === 'stripe') {
      const leader = (row.side === 'left' ? strings.shift() : strings.pop()) as string;
      if (leader !== row.color) return `row ${i + 1}: bar ${row.color}, leader ${leader}`;
      if (row.side === 'left') strings.push(leader);
      else strings.unshift(leader);
    } else {
      for (const knot of row.knots) {
        const left = row.pass === 'main' ? 2 * knot.pos : 2 * knot.pos - 1;
        const working = strings[knot.type.startsWith('forward') ? left : left + 1];
        if (working !== knot.color) return `row ${i + 1} knot ${knot.pos}: ${knot.type} ties ${working}, painted ${knot.color}`;
        if (knot.type === 'forward' || knot.type === 'backward') [strings[left], strings[left + 1]] = [strings[left + 1], strings[left]];
      }
    }
    // lines leaving the bottom of a bar are the strings, left to right
    if (row.kind === 'stripe') {
      const out = diagram.lines.filter((l) => l.from.row === i && l.from.at === 'top' && l.to.at === 'bottom')
        .sort((a, b) => a.to.x - b.to.x).map((l) => l.color);
      if (out.join() !== strings.join()) return `row ${i + 1}: lines ${out.join()}, strings ${strings.join()}`;
    }
  }
  const numbers = stripedRowNumbers(grid);
  const bars = diagram.rows.flatMap((row, i) => (row.kind === 'stripe' ? [i + 1] : []));
  return bars.join() === numbers.stripes.join() ? '' : `row numbers ${numbers.stripes.join()}, bars ${bars.join()}`;
}

// A pattern with stripes painted by tying random knots and stripes.
function tiedStriped(width: number, plan: number[], seed: number): DualGrid {
  let state = seed;
  const rand = (n: number) => (state = (Math.imul(state, 48271) >>> 0) % 2147483647 || 1) % n;
  const strings = Array.from({ length: 2 * width }, () => 'RBG'[rand(3)]);
  const length = plan.reduce((a, b) => a + b, 0);
  const main = Array.from({ length: width }, () => new Array<string>(length).fill('R'));
  const gap = Array.from({ length: width + 1 }, () => new Array<string>(length + 1).fill('R'));
  const stripes: { after: number; color: string }[] = [];
  let done = 0;
  plan.forEach((columns, section) => {
    // 0 columns in the plan is one stripe
    if (!columns) {
      const right = rand(2) === 1;
      const leader = (right ? strings.pop() : strings.shift()) as string;
      stripes.push({ after: done, color: leader });
      if (right) strings.unshift(leader);
      else strings.push(leader);
      return;
    }
    for (let r = 0; r <= 2 * columns; r++) {
      const col = done + (r >> 1);
      const isMain = r % 2 === 1;
      for (let p = isMain ? 0 : 1; p < width; p++) {
        const left = isMain ? 2 * p : 2 * p - 1;
        (isMain ? main : gap)[(isMain ? width - 1 : width) - p][col] = strings[left + rand(2)];
        if (r > 0 && r < 2 * columns && rand(2)) [strings[left], strings[left + 1]] = [strings[left + 1], strings[left]];
      }
      if (!isMain) {
        gap[width][col] = strings[0];
        gap[0][col] = strings[2 * width - 1];
      }
    }
    done += columns;
  });
  return { main, gap, stripes };
}

export async function stripedArrowTests(check: Check, run: (input: any) => Promise<SolveResult>) {
  const plans = [[2, 0, 2], [0, 3], [3, 0], [2, 0, 0, 1, 0, 2], [0, 0, 0], [1, 0, 1]];
  const wrong: string[] = [];
  let compared = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const grid = tiedStriped(2 + (seed % 4), plans[seed % plans.length], seed);
    const { grids, offsets } = toSolverGrids(grid);
    const answer = await run({ ...grids, palette: ['R', 'B', 'G'] });
    if (answer.verdict !== 'valid') continue; // painted seams can conflict
    compared++;
    const problem = tieStriped(grid, toStoredCells(answer, offsets));
    if (problem) wrong.push(`seed ${seed} ${problem}`);
  }
  check('striped diagram: tying every knot and bar agrees', compared > 40 && !wrong.length, `${compared}; ${wrong.slice(0, 3).join('; ')}`);

  // halves at a cut, bands and add markers of the editor drawing
  const layout = stripedLayout(2, 3, 10, [1, 1, 3]);
  check('stripe layout: a band per stripe', layout.bands.length === 3 && layout.width === 30 + 3 * layout.side);
  check('stripe layout: one add marker per boundary', layout.boundaries.map((b) => b.after).join() === '0,1,2,3');
  check('stripe layout: cut diamonds are halves', layout.cells.filter((c) => c.half).length === 9);

  // vertical view: without stripes the turned diamonds sit where the editor's
  // vertical grid has the same stored cell (see PatternGridView's resolveCell)
  const [rows, cols, D] = [2, 3, 10];
  const upright = new Map(buildCells(cols, rows, D).map((c) => {
    const r = (c.pass === 'main' ? rows - 1 : rows) - c.gc;
    return [`${c.pass}:${r}:${c.gr}`, `${c.cx},${c.cy}`];
  }));
  const turned = turnedLayout(rows, cols, D, []);
  check('stripe layout: turned cells match the vertical grid',
    turned.cells.length === upright.size && turned.cells.every((c) => upright.get(`${c.pass}:${c.gr}:${c.gc}`) === `${c.cx},${c.cy}`));
  const cut = turnedLayout(rows, cols, D, [1]).cells.filter((c) => c.half);
  check('stripe layout: turned halves lie on their side of the cut',
    cut.length > 0 && cut.every((c) => c.points.split(' ').every((p) => {
      const y = Number(p.split(',')[1]);
      return c.half === 'left' ? y <= c.cy : y >= c.cy;
    })));
}
