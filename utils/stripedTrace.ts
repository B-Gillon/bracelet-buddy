// What Practice Tracing draws for a pattern with stripe rows. It comes from the
// painting alone: nothing here depends on how the solver would tie it. Units are
// those of utils/stripedDiagram.ts.
import type { DualGrid } from '../types/pattern';
import { rawRows } from './solver/lattice';
import type { Grids } from './solver/types';
import type { Point } from './stripedDiagram';
import { toSolverGrids } from './stripeSections';

export type TraceRow =
  | { kind: 'knots'; knots: { pos: number; x: number; color: string }[] }
  | { kind: 'stripe'; color: string };
// one guess colors every segment with its key
export type TraceSegment = { from: Point; to: Point; key: string };
export type TraceMarker = { at: Point; key: string };

export type StripedTrace = {
  strings: number;
  rows: TraceRow[];
  segments: TraceSegment[]; // all but the crossings inside stripe rows
  markers: TraceMarker[];
};

// where string k (from the left) crosses between rows
export const slotX = (k: number) => (k + 0.5) / 2;
// the key for string k just above row `row`
export const slotKey = (row: number, k: number) => `s:${row}:${k}`;

type Edge = { p: number; q: number };
const inOrder = (a: Edge, b: Edge) => a.p + a.q - (b.p + b.q) || a.p - b.p;

export function stripedTrace(grid: DualGrid): StripedTrace | null {
  const { grids } = toSolverGrids(grid);
  if (!('sections' in grids)) return null;
  const strings = grids.strings;
  const half = strings / 2;
  const rows: TraceRow[] = [];
  const segments: TraceSegment[] = [];
  const markers = new Map<string, TraceMarker>();
  const add = (from: Point, to: Point, key: string, at: Point) => {
    segments.push({ from, to, key });
    markers.set(key, { key, at });
  };
  const each = Array.from({ length: strings }, (_, k) => k);

  grids.sections.forEach((section, i) => {
    if (section.type === 'stripe') {
      const row = rows.length;
      if (i === 0) {
        for (const k of each) {
          const top: Point = { x: slotX(k), row: -1, at: 'mid' };
          add(top, { x: slotX(k), row, at: 'top' }, slotKey(row, k), top);
        }
      } else if (grids.sections[i - 1].type === 'stripe') {
        for (const k of each) {
          const top: Point = { x: slotX(k), row, at: 'top' };
          add({ x: slotX(k), row: row - 1, at: 'bottom' }, top, slotKey(row, k), top);
        }
      }
      rows.push({ kind: 'stripe', color: section.color as string });
      return;
    }
    const raw = rawRows(section as Grids) as string[][];
    const last = raw.length - 1;
    const first = rows.length;
    const xOf = (r: number, pos: number) => (r % 2 ? pos + 0.5 : pos);
    const isKnot = (r: number, pos: number) => r % 2 === 1 || (pos > 0 && pos < half);
    const at = (r: number, pos: number): Point => ({ x: xOf(r, pos), row: first + r - 1, at: 'mid' });
    const edgesFrom = (r: number) =>
      raw[r].flatMap((_, p) =>
        (raw[r].length > raw[r + 1].length ? [p - 1, p] : [p, p + 1])
          .filter(q => q >= 0 && q < raw[r + 1].length)
          .map(q => ({ p, q })));

    for (let r = 1; r < last; r++) {
      rows.push({
        kind: 'knots',
        knots: raw[r].flatMap((color, pos) => (isKnot(r, pos) ? [{ pos, x: xOf(r, pos), color }] : [])),
      });
    }
    // down from the stripe above
    if (i > 0) {
      edgesFrom(0).sort(inOrder).forEach((e, k) => {
        const top: Point = { x: slotX(k), row: first - 1, at: 'bottom' };
        add(top, at(1, e.q), slotKey(first, k), top);
      });
    }
    for (let r = 1; r < last - 1; r++) {
      for (const { p, q } of edgesFrom(r)) {
        const from = at(r, p);
        const to = at(r + 1, q);
        // a string passing an edge position is one guess, marked there
        if (!isKnot(r, p)) add(from, to, `idle:${from.row}:${p}`, from);
        else if (!isKnot(r + 1, q)) add(from, to, `idle:${to.row}:${q}`, to);
        else {
          add(from, to, `k:${from.row}:${p}:${q}`,
            { x: (from.x + to.x) / 2, row: from.row, at: 'bottom' });
        }
      }
    }
    // down to the stripe below
    if (i < grids.sections.length - 1) {
      edgesFrom(last - 1).sort(inOrder).forEach((e, k) => {
        const bottom: Point = { x: slotX(k), row: rows.length, at: 'top' };
        add(at(last - 1, e.p), bottom, slotKey(rows.length, k), bottom);
      });
    }
  });
  return { strings, rows, segments, markers: [...markers.values()] };
}

// The place string k ends a stripe row in, when the row starts from `side`.
export function stripeMove(strings: number, side: 'left' | 'right', k: number): number {
  const last = strings - 1;
  if (side === 'left') return k === 0 ? last : k - 1;
  return k === last ? 0 : k + 1;
}
