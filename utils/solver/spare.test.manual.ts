// Free starting strings: recoloring them must leave everything painted as it was.
import type { DualGrid } from '../../types/pattern';
import { toSolverGrids } from '../stripeSections';
import { knotTypes } from './knots';
import { rawRows } from './lattice';
import { spareStrings } from './spare';
import type { SolveResult } from './types';
import { tied } from './stripes.test.manual';

type Check = (name: string, ok: boolean, detail?: string) => void;
type Run = (input: any) => Promise<SolveResult>;

// Ties the build as the diagram says, from the given starting colors, and lists
// what each painted knot, stripe and edge or end half-diamond then shows.
function shown(grid: DualGrid, result: SolveResult, start: string[]): string[] {
  const { grids } = toSolverGrids(grid);
  const build = result.build!;
  const sections: any[] = 'sections' in grids ? grids.sections : [grids];
  let strings = [...start];
  const out: string[] = [];
  sections.forEach((section, s) => {
    const part: any = build.sections?.[s];
    if (section.type === 'stripe') {
      const leader = (part.side === 'right' ? strings.pop() : strings.shift()) as string;
      out.push(`stripe ${leader === section.color}`);
      if (part.side === 'right') strings.unshift(leader);
      else strings.push(leader);
      return;
    }
    const types = knotTypes(section, part?.edges ?? build.edges);
    const raw = rawRows(section);
    const half = strings.length / 2;
    raw.forEach((row, r) => {
      const isMain = r % 2 === 1;
      if (!isMain) out.push(`edges ${strings[0] === row[0]} ${strings[strings.length - 1] === row[half]}`);
      if (r === 0 || r === raw.length - 1) {
        for (let p = 1; p < half; p++) out.push(`end ${strings[2 * p - 1] === row[p] || strings[2 * p] === row[p]}`);
        return;
      }
      for (let p = isMain ? 0 : 1; p < half; p++) {
        const left = isMain ? 2 * p : 2 * p - 1;
        const type = types.get(`${r}:${p}`)!;
        out.push(`knot ${strings[type.startsWith('forward') ? left : left + 1] === row[p]}`);
        if (type === 'forward' || type === 'backward') [strings[left], strings[left + 1]] = [strings[left + 1], strings[left]];
      }
    });
  });
  return out;
}

export async function spareTests(check: Check, run: Run) {
  const palette = ['R', 'B', 'G'];
  const free = async (name: string, grid: DualGrid) => {
    const { grids } = toSolverGrids(grid);
    const result = await run({ ...grids, palette });
    const spare = spareStrings(grids, result);
    if (result.build) {
      // all free strings recolored at once to a color nothing is painted
      const start = result.build.start.map((c, i) => (spare.includes(i) ? '*' : c));
      check(`spare ${name}: recoloring changes nothing painted`,
        JSON.stringify(shown(grid, result, start)) === JSON.stringify(shown(grid, result, result.build.start)));
    }
    return { spare, result };
  };

  const stripes = (colors: string, width: number): DualGrid => ({
    main: Array.from({ length: width }, () => []),
    gap: Array.from({ length: width + 1 }, () => [null as unknown as string]),
    stripes: [...colors].map((color) => ({ after: 0, color })),
  });
  // each stripe from the preferred side uses the next string: the rest never lead
  const eight = await free('8 stripes on 12 strings', stripes('RRGBBGRR', 6));
  check('spare: 4 of 12 strings never lead', eight.spare.join() === '8,9,10,11', eight.spare.join());
  const full = await free('4 stripes on 4 strings', stripes('RBGR', 2));
  check('spare: none when every string leads', full.spare.length === 0, full.spare.join());
  const solid = await free('one color', {
    main: [['R', 'R'], ['R', 'R']], gap: [['R', 'R', 'R'], ['R', 'R', 'R'], ['R', 'R', 'R']],
  });
  check('spare: at most the strings there are', solid.spare.length < 4);

  let found = 0;
  for (let seed = 1; seed <= 60; seed++) {
    const grid = tied(2 + (seed % 3), 1 + (seed % 3), seed);
    if (seed % 2) grid.stripes = [{ after: grid.main[0].length, color: grid.gap[0][grid.main[0].length] }];
    found += (await free(`tied ${seed}`, grid)).spare.length;
  }
  check('spare: found in some random patterns', found > 0, `${found}`);
  check('spare: nothing without a build', spareStrings(stripes('R', 2), { build: null } as SolveResult).length === 0);
}
