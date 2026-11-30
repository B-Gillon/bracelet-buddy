// Stripe positions: cleaning up stored data and keeping it in step with the
// column tools.
import { DualGrid, Stripe } from '../types/pattern';

// Whatever was stored, as valid stripes in tying order. `after` is held within
// 0..cols, since an older app can add or remove columns without moving stripes.
export function normalizeStripes(value: unknown, cols: number): Stripe[] {
  if (!Array.isArray(value)) return [];
  return value
    .filter((s): s is Stripe =>
      !!s && Number.isInteger(s.after) && (s.color === null || typeof s.color === 'string'))
    .map(s => ({ after: Math.min(Math.max(s.after, 0), cols), color: s.color }))
    .sort((a, b) => a.after - b.after); // stable: list order is kept
}

// The `stripes` part of a DualGrid, to spread into it: nothing when there are none.
export function stripesField(stripes: Stripe[]): Pick<DualGrid, 'stripes'> {
  return stripes.length ? { stripes } : {};
}

// A main column was added at the left, or the left one removed.
export function shiftStripes(grid: DualGrid, by: 1 | -1): Stripe[] | undefined {
  return grid.stripes?.map(s => ({ ...s, after: Math.max(s.after + by, 0) }));
}

// The right-hand main column was removed, leaving `cols`.
export function clampStripes(grid: DualGrid, cols: number): Stripe[] | undefined {
  return grid.stripes?.map(s => ({ ...s, after: Math.min(s.after, cols) }));
}
