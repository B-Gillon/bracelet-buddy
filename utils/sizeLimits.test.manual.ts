// How large a pattern may be made, and what can still grow.
import { createDualGrid } from './gridEditing';
import { toSolverGrids } from './stripeSections';
import { useGridDimensions } from '../hooks/useGridDimensions';
import {
  APP_MAX_SIZE, PUBLIC_CEILING_SIZE, PUBLIC_HOSTNAME, PUBLIC_MAX_SIZE,
  allowedGrowth, canAddStripe, knotRowCount, newPatternSize, sizeLimit,
} from './sizeLimits';
import type { DualGrid, PatternConfig, Stripe } from '../types/pattern';

type Check = (name: string, ok: boolean, detail?: string) => void;

const grid = (width: number, length: number, after: number[] = []): DualGrid => ({
  ...createDualGrid(width, length),
  ...(after.length && { stripes: after.map((a) => ({ after: a, color: 'R' })) }),
});

// knot rows as the solver is given them
const solverRows = (g: DualGrid) => {
  const { grids } = toSolverGrids(g);
  if (!('sections' in grids)) return 2 * g.main[0].length - 1;
  return grids.sections.reduce((n, s) => n + (s.type === 'stripe' ? 1 : 2 * s.main[0].length - 1), 0);
};

// The editor's row and column tools on a grid: which of them are allowed, and
// what one does when used.
function tools(start: DualGrid, host?: string) {
  let now = start;
  let history = 0;
  const config = { cols: start.main[0].length, rows: start.main.length } as PatternConfig;
  let saved = config;
  const use = useGridDimensions(config, (c) => (saved = c), (next) => {
    now = typeof next === 'function' ? next(now) : next;
  }, () => history++, allowedGrowth(start, sizeLimit(host)));
  return { use, result: () => ({ width: now.main.length, length: now.main[0].length, config: saved, history }) };
}

export function sizeLimitTests(check: Check) {
  const is = (size: { width: number; length: number }, width: number, length: number) =>
    size.width === width && size.length === length;
  check('size: app maximum', is(APP_MAX_SIZE, 15, 50));
  check('size: public limit', is(PUBLIC_MAX_SIZE, 11, 25));
  check('size: public ceiling', is(PUBLIC_CEILING_SIZE, 13, 38));
  check('size: public limit within the ceiling, ceiling within the app maximum',
    PUBLIC_MAX_SIZE.width <= PUBLIC_CEILING_SIZE.width && PUBLIC_MAX_SIZE.length <= PUBLIC_CEILING_SIZE.length &&
    PUBLIC_CEILING_SIZE.width <= APP_MAX_SIZE.width && PUBLIC_CEILING_SIZE.length <= APP_MAX_SIZE.length);

  check('size: the public site', PUBLIC_HOSTNAME === 'bracelet-buddy.vercel.app' && sizeLimit(PUBLIC_HOSTNAME) === PUBLIC_MAX_SIZE);
  for (const host of ['localhost', 'bracelet-buddy-git-integrate-solver-b-gillons-projects.vercel.app', '', undefined]) {
    check(`size: app maximum on ${host || 'no address'}`, sizeLimit(host) === APP_MAX_SIZE);
  }

  check('size: new pattern in the app', is(newPatternSize(APP_MAX_SIZE), 6, 40));
  check('size: new pattern on the public site', is(newPatternSize(PUBLIC_MAX_SIZE), 6, 25));

  // every place for up to two stripes, in lengths 1 to 5
  let same = true;
  let removalNeverGrows = true;
  for (let length = 1; length <= 5; length++) {
    const places = Array.from({ length: length + 1 }, (_, i) => i);
    const sets = [[], ...places.map((a) => [a]), ...places.flatMap((a) => places.filter((b) => b >= a).map((b) => [a, b]))];
    for (const after of sets) {
      const g = grid(2, length, after);
      const count = knotRowCount(length, g.stripes);
      same &&= count === solverRows(g);
      const without = after.map((_, i) => after.filter((_, j) => j !== i));
      removalNeverGrows &&= without.every((rest) => knotRowCount(length, grid(2, length, rest).stripes) <= count);
      if (length > 1) {
        const shift = (by: number): Stripe[] => (g.stripes ?? []).map((s) => ({ ...s, after: Math.min(Math.max(s.after + by, 0), length - 1) }));
        removalNeverGrows &&= knotRowCount(length - 1, shift(0)) <= count && knotRowCount(length - 1, shift(-1)) <= count;
      }
    }
  }
  check('size: knot rows counted as the solver is given them', same);
  check('size: removing a stripe or a column never adds knot rows', removalNeverGrows);
  check('size: knot rows of stripes alone', knotRowCount(0, grid(2, 0, [0, 0, 0]).stripes) === 3);

  const may = (g: DualGrid, host?: string) => allowedGrowth(g, sizeLimit(host));
  const all = (g: DualGrid, host?: string) => {
    const a = may(g, host);
    return [a.width, a.lengthLeft, a.lengthRight].map(Number).join('');
  };
  check('size: below the maximum everything grows', all(grid(14, 49)) === '111');
  check('size: at Width 15 only the length grows', all(grid(15, 49)) === '011');
  check('size: at Length 50 only the width grows', all(grid(14, 50)) === '100');
  check('size: public limit applies on the public site', all(grid(11, 25), PUBLIC_HOSTNAME) === '000' && all(grid(11, 25)) === '111');
  check('size: a wider pattern cannot grow at all', all(grid(20, 10)) === '000');
  check('size: a longer pattern cannot grow at all', all(grid(6, 80)) === '000');

  // Length 50 is 99 knot rows. A stripe between columns adds none; one at an end
  // or beside another stripe adds one.
  const full = grid(6, 50);
  check('size: at 99 rows, a stripe between columns', canAddStripe(full, 20, APP_MAX_SIZE));
  check('size: at 99 rows, no stripe at an end', !canAddStripe(full, 0, APP_MAX_SIZE) && !canAddStripe(full, 50, APP_MAX_SIZE));
  check('size: at 99 rows, no second stripe in one place', !canAddStripe(grid(6, 50, [20]), 20, APP_MAX_SIZE));
  check('size: a stripe below the cap', canAddStripe(grid(6, 49), 0, APP_MAX_SIZE) && knotRowCount(49, grid(6, 49, [0]).stripes) === 98);
  check('size: stripes count against the length', all(grid(6, 49, [0, 0])) === '100');
  // the new column goes before the stripe, which then adds no row
  check('size: 98 rows with a stripe at the start: only a column at the left', all(grid(6, 49, [0])) === '110');
  check('size: a pattern over the row cap cannot grow', all(grid(6, 50, [0])) === '000' && !canAddStripe(grid(6, 50, [0]), 0, APP_MAX_SIZE));
  check('size: stripes alone stop at the cap',
    canAddStripe(grid(6, 0, Array(98).fill(0)), 0, APP_MAX_SIZE) && !canAddStripe(grid(6, 0, Array(99).fill(0)), 0, APP_MAX_SIZE));

  // the editor's tools themselves
  for (const [name, start, run] of [
    ['row on top', grid(15, 10), 'addRowTop'],
    ['row at the bottom', grid(15, 10), 'addRowBottom'],
    ['column at the left', grid(6, 50), 'addColumnLeft'],
    ['column at the right', grid(6, 50), 'increaseLength'],
  ] as const) {
    const t = tools(start);
    t.use[run]();
    const r = t.result();
    check(`size: no ${name} past the maximum, and no undo step`,
      r.width === start.main.length && r.length === start.main[0].length && r.history === 0);
  }
  const grows = tools(grid(14, 10));
  grows.use.addRowTop();
  check('size: a row below the maximum is added', grows.result().width === 15 && grows.result().config.rows === 15);
  for (const [name, run, width, length] of [
    ['row from the top', 'removeRowTop', 19, 60], ['row from the bottom', 'removeRowBottom', 19, 60],
    ['column from the left', 'removeColumnLeft', 20, 59], ['column from the right', 'decreaseLength', 20, 59],
  ] as const) {
    const t = tools(grid(20, 60));
    t.use[run]();
    check(`size: a larger pattern can lose a ${name}`, t.result().width === width && t.result().length === length);
  }
}
