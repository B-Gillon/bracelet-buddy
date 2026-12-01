// How large a pattern may be made. Width is knots across a full row (strings =
// 2 x width); length is columns of diamonds. A length of L is 2L - 1 knot rows,
// and each stripe is one more row, so a pattern is also held to 2L - 1 knot rows
// at the longest length. A larger pattern that already exists still opens, is
// painted, saved, solved and made smaller, but cannot grow.
import type { DualGrid, Stripe } from '../types/pattern';
import { shiftStripes } from './stripes';

export type Size = { width: number; length: number };

// SETTING: the app's maximum. The solver is only tested up to about this size
// (claude/SOLVER-VERIFICATION.md).
export const APP_MAX_SIZE: Size = { width: 15, length: 50 };

// SETTING: the maximum on the public site. It may be raised as far as
// PUBLIC_CEILING_SIZE, which the tests enforce.
export const PUBLIC_MAX_SIZE: Size = { width: 11, length: 25 };
export const PUBLIC_CEILING_SIZE: Size = { width: 13, length: 38 };

// SETTING: the public site's address. A custom domain must be put here.
export const PUBLIC_HOSTNAME = 'bracelet-buddy.vercel.app';

export const sizeLimit = (hostname: string | undefined): Size =>
  hostname === PUBLIC_HOSTNAME ? PUBLIC_MAX_SIZE : APP_MAX_SIZE;

// the limit where the app is running
export const currentSizeLimit = () => sizeLimit((globalThis as any).window?.location?.hostname);

export const newPatternSize = (limit: Size): Size => ({
  width: Math.min(6, limit.width),
  length: Math.min(40, limit.length),
});

// The stripes cut the diamonds into sections, as in toSolverGrids.
export function knotRowCount(length: number, stripes: Stripe[] = []): number {
  let rows = stripes.length;
  let done = 0;
  for (const after of [...stripes.map((s) => s.after).sort((a, b) => a - b), length]) {
    if (after <= done) continue;
    rows += 2 * (after - done) - 1;
    done = after;
  }
  return rows;
}

type Shape = { width: number; length: number; stripes: Stripe[] };

const shapeOf = (grid: DualGrid): Shape => ({
  width: grid.main.length,
  length: grid.main[0]?.length ?? 0,
  stripes: grid.stripes ?? [],
});

// A change is refused if it makes anything larger and the result does not fit.
function allowed(before: Shape, after: Shape, limit: Size): boolean {
  const rows = (s: Shape) => knotRowCount(s.length, s.stripes);
  const grows = after.width > before.width || after.length > before.length || rows(after) > rows(before);
  const fits = after.width <= limit.width && after.length <= limit.length && rows(after) <= 2 * limit.length - 1;
  return !grows || fits;
}

export type Growth = { width: boolean; lengthLeft: boolean; lengthRight: boolean };

// Which of the editor's add buttons may be used.
export function allowedGrowth(grid: DualGrid, limit: Size): Growth {
  const now = shapeOf(grid);
  const longer = { ...now, length: now.length + 1 };
  return {
    width: allowed(now, { ...now, width: now.width + 1 }, limit),
    // a column added at the left moves every stripe along
    lengthLeft: allowed(now, { ...longer, stripes: shiftStripes(grid, 1) ?? [] }, limit),
    lengthRight: allowed(now, longer, limit),
  };
}

export function canAddStripe(grid: DualGrid, after: number, limit: Size): boolean {
  const now = shapeOf(grid);
  return allowed(now, { ...now, stripes: [...now.stripes, { after, color: null }] }, limit);
}
