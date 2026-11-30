// What is tied at each knot of a solved build: which string does the knotting
// (the one whose color shows) and whether the two strings cross.
import { rawRows } from './lattice';
import type { BuildEdge, Grids } from './types';

// forward: the left string knots and ends on the right. backward: the right one
// knots and ends on the left. forward-backward and backward-forward: the left or
// right string knots and goes back to its own side.
export type KnotType = 'forward' | 'backward' | 'forward-backward' | 'backward-forward';
export const KNOT_TYPES: KnotType[] = ['forward', 'backward', 'forward-backward', 'backward-forward'];

// Keyed `${r}:${p}` by raw row and position. Where both strings have the same
// color the build looks the same however it is tied: those knots are shown as
// crossing, in the direction of the nearest decided knot in the row.
export function knotTypes(grids: Grids, edges: BuildEdge[]): Map<string, KnotType> {
  const rows = rawRows(grids);
  const into = new Map<string, BuildEdge[]>();
  const from = new Map<string, BuildEdge[]>();
  const add = (map: Map<string, BuildEdge[]>, key: string, edge: BuildEdge) => {
    const list = map.get(key);
    if (list) list.push(edge);
    else map.set(key, [edge]);
  };
  for (const edge of edges) {
    add(from, `${edge.r}:${edge.p}`, edge);
    add(into, `${edge.r + 1}:${edge.q}`, edge);
  }
  const types = new Map<string, KnotType>();
  for (let r = 1; r < rows.length - 1; r++) {
    const row: (KnotType | null)[] = [];
    const first = r % 2 ? 0 : 1; // a gap row's two edge positions are not knots
    const last = rows[r].length - 1 - first;
    for (let p = first; p <= last; p++) {
      const [inLeft, inRight] = (into.get(`${r}:${p}`) ?? []).sort((a, b) => a.p - b.p);
      const [outLeft, outRight] = (from.get(`${r}:${p}`) ?? []).sort((a, b) => a.q - b.q);
      if (inLeft.color === inRight.color) {
        row.push(null);
        continue;
      }
      const leftKnots = rows[r][p] === inLeft.color;
      const cross = outLeft.color === inRight.color && outRight.color === inLeft.color;
      row.push(leftKnots ? (cross ? 'forward' : 'forward-backward') : cross ? 'backward' : 'backward-forward');
    }
    const side = (t: KnotType): KnotType => (t.startsWith('forward') ? 'forward' : 'backward');
    row.forEach((type, i) => {
      const near = type ?? row.slice(0, i).reverse().find((t) => t) ?? row.slice(i + 1).find((t) => t);
      types.set(`${r}:${first + i}`, type ?? (near ? side(near) : 'forward'));
    });
  }
  return types;
}
