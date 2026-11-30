// Starting strings whose color cannot show in the solved build, so any color
// may be used for them. A string counts only if, tied as the diagram says, it
// never does the knotting, never leads a stripe, and is never the string at a
// painted edge or end half-diamond. Anything less certain is not counted.
import { knotTypes } from './knots';
import { rawRows } from './lattice';
import type { Grids, SolveResult, SolverInput } from './types';

type Pattern = Pick<Grids, 'main' | 'gap'> | { strings: number; sections: Extract<SolverInput, { sections: unknown }>['sections'] };

// Positions of the free strings at the start, from 0 at the left. Empty without
// a build.
export function spareStrings(pattern: Pattern, result: SolveResult): number[] {
  const build = result.build;
  if (!build) return [];
  const sections = 'sections' in pattern ? pattern.sections : [{ type: 'diamonds' as const, ...pattern }];
  const strings = build.start.length;
  let order = Array.from({ length: strings }, (_, i) => i); // starting position of the string in each place
  const shows = new Set<number>();

  for (let s = 0; s < sections.length; s++) {
    const section = sections[s];
    const part = build.sections?.[s];
    if (section.type === 'stripe') {
      if (part?.type !== 'stripe') return [];
      const right = part.side === 'right';
      const leader = (right ? order.pop() : order.shift()) as number;
      shows.add(leader);
      if (right) order.unshift(leader);
      else order.push(leader);
      continue;
    }
    const edges = part ? (part.type === 'diamonds' ? part.edges : null) : build.edges;
    if (!edges) return [];
    const types = knotTypes(section, edges);
    const raw = rawRows(section);
    const last = raw.length - 1;
    const half = strings / 2;
    for (let r = 0; r <= last; r++) {
      const isMain = r % 2 === 1;
      if (!isMain) {
        // the outer strings, at the edge half-diamonds
        shows.add(order[0]);
        shows.add(order[strings - 1]);
      }
      if (r === 0 || r === last) {
        // a middle half-diamond of an end column: whichever string has the paint
        for (let p = 1; p < half; p++) {
          for (const place of [2 * p - 1, 2 * p]) {
            if (build.start[order[place]] === raw[r][p]) shows.add(order[place]);
          }
        }
        continue;
      }
      for (let p = isMain ? 0 : 1; p < half; p++) {
        const left = isMain ? 2 * p : 2 * p - 1;
        const type = types.get(`${r}:${p}`);
        if (!type) return [];
        shows.add(order[type.startsWith('forward') ? left : left + 1]);
        if (type === 'forward' || type === 'backward') {
          order = [...order];
          [order[left], order[left + 1]] = [order[left + 1], order[left]];
        }
      }
    }
  }
  return Array.from({ length: strings }, (_, i) => i).filter((i) => !shows.has(i));
}
