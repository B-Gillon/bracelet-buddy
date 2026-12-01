// The build a person is tying, saved when Build Center first finds one, so that
// marked rows keep their meaning if the solver or the painting changes. Colors
// are stored as numbers into `colors`, and each edge as four numbers: r, p, q,
// color.
import type { DualGrid } from '../types/pattern';
import { buildLattice, cellOf, type DiamondPart, type Lattice } from './solver/lattice';
import type { BuildEdge, BuildSection, CellRef, OtherSideReason, Side, SolveResult } from './solver/types';
import { toSolverGrids, toStoredCells } from './stripeSections';

type SnapshotSection =
  | { type: 'diamonds'; section: number; edges: number[] }
  | {
      type: 'stripe';
      section: number;
      side: Side;
      color: number;
      before: number[];
      after: number[];
      otherSide?: OtherSideReason;
    };

// The painting the build was made for. -1 is an empty cell.
type SnapshotPaint = { main: number[][]; gap: number[][]; stripes?: [number, number][] };

export type BuildSnapshot = {
  v: 1;
  fingerprint: string; // of the painting the build is for
  keptFor?: string; // a later painting for which "Keep Current Build" was chosen
  preferredSide: Side;
  colors: string[];
  paint: SnapshotPaint;
  start: number[];
  edges: number[];
  sections?: SnapshotSection[];
  notice: SolveResult['notice'];
  sideChanges?: number;
};

// Changes whenever a painted cell or a stripe does.
export function patternFingerprint(grid: DualGrid): string {
  const text = JSON.stringify([grid.main, grid.gap, (grid.stripes ?? []).map(s => [s.after, s.color])]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}-${hash.toString(16)}`;
}

// Adds colors to `colors` as they are met.
const numberer = (colors: string[]) => (color: string | null) => {
  if (color == null) return -1;
  const found = colors.indexOf(color);
  return found >= 0 ? found : colors.push(color) - 1;
};

const paintOf = (grid: DualGrid, id: (color: string | null) => number): SnapshotPaint => ({
  main: grid.main.map(row => row.map(id)),
  gap: grid.gap.map(row => row.map(id)),
  ...(grid.stripes?.length && { stripes: grid.stripes.map((s): [number, number] => [s.after, id(s.color)]) }),
});

// null unless the answer has a build.
export function snapshotOf(grid: DualGrid, result: SolveResult, preferredSide: Side): BuildSnapshot | null {
  const build = result.build;
  if (result.verdict !== 'valid' || !build) return null;
  const colors: string[] = [];
  const number = numberer(colors);
  const id = (color: string) => number(color);
  const pack = (edges: BuildEdge[]) => edges.flatMap(e => [e.r, e.p, e.q, id(e.color)]);
  const sections = build.sections?.map((s): SnapshotSection =>
    s.type === 'diamonds'
      ? { type: s.type, section: s.section, edges: pack(s.edges) }
      : { ...s, color: id(s.color), before: s.before.map(id), after: s.after.map(id) });
  return {
    v: 1,
    fingerprint: patternFingerprint(grid),
    preferredSide,
    colors,
    start: build.start.map(id),
    edges: pack(build.edges),
    ...(sections && { sections }),
    paint: paintOf(grid, number),
    notice: result.notice,
    ...(result.sideChanges !== undefined && { sideChanges: result.sideChanges }),
  };
}

// The painting the saved build is for.
export function snapshotGrid(snapshot: BuildSnapshot): DualGrid {
  const color = (i: number) => (i < 0 ? null : snapshot.colors[i]);
  const { main, gap, stripes } = snapshot.paint;
  return {
    main: main.map(row => row.map(color)),
    gap: gap.map(row => row.map(color)),
    ...(stripes && { stripes: stripes.map(([after, c]) => ({ after, color: color(c) })) }),
  };
}

// The saved build as a solver answer.
export function snapshotResult(snapshot: BuildSnapshot): SolveResult {
  const color = (i: number) => snapshot.colors[i];
  const unpack = (packed: number[]) => {
    const edges: BuildEdge[] = [];
    for (let i = 0; i < packed.length; i += 4) {
      edges.push({ r: packed[i], p: packed[i + 1], q: packed[i + 2], color: color(packed[i + 3]) });
    }
    return edges;
  };
  const sections = snapshot.sections?.map((s): BuildSection =>
    s.type === 'diamonds'
      ? { type: s.type, section: s.section, edges: unpack(s.edges) }
      : { ...s, color: color(s.color), before: s.before.map(color), after: s.after.map(color) });
  return {
    verdict: 'valid',
    conflictCells: [],
    notice: snapshot.notice,
    build: { start: snapshot.start.map(color), edges: unpack(snapshot.edges), ...(sections && { sections }) },
    ...(snapshot.sideChanges !== undefined && { sideChanges: snapshot.sideChanges }),
    seconds: 0,
  };
}

const latticeOf = (grid: DualGrid) => {
  const { grids, offsets } = toSolverGrids(grid);
  return { lat: buildLattice({ ...grids, palette: [] }), offsets };
};

// The painted cells and stripes that decide how the pattern is tied: all but the
// end half-diamonds that only count toward the notice.
function bindingPaint(grid: DualGrid, lat: Lattice, offsets: number[]): string[] {
  const cells = new Map<string, string>();
  for (const node of [...lat.knots, ...lat.passthrough, ...lat.boundary]) {
    if (node.soft) continue;
    const part = lat.parts.find(x => x.section === node.s) as DiamondPart;
    const at = cellOf(part.grids, node);
    cells.set(`${at.grid}:${at.row}:${at.col + (offsets[node.s] ?? 0)}`, node.color);
  }
  return [...cells.keys()].sort().map(key => `${key}=${cells.get(key)}`)
    .concat((grid.stripes ?? []).map((s, i) => `stripe:${i}=${s.color}`));
}

// The saved build carried over to a changed painting, or null if the build
// itself would differ. It is the same build when the knots are: every binding
// cell and stripe has the same color, or every color was exchanged one for one
// (a recolor). The end half-diamonds in the notice are judged again.
export function carryOver(snapshot: BuildSnapshot, grid: DualGrid): BuildSnapshot | null {
  const before = snapshotGrid(snapshot);
  const shape = (g: DualGrid) => JSON.stringify([
    g.main.map(r => r.length), g.gap.map(r => r.length), (g.stripes ?? []).map(s => s.after),
  ]);
  if (shape(before) !== shape(grid)) return null;
  let now: ReturnType<typeof latticeOf>;
  try {
    now = latticeOf(grid);
  } catch {
    return null; // unpainted
  }
  const old = latticeOf(before);
  const a = bindingPaint(before, old.lat, old.offsets);
  const b = bindingPaint(grid, now.lat, now.offsets);
  const to = new Map<string, string>();
  const from = new Map<string, string>();
  for (let i = 0; i < a.length; i++) {
    const [key, was] = a[i].split('=');
    const [other, is] = b[i].split('=');
    if (key !== other || (to.get(was) ?? is) !== is || (from.get(is) ?? was) !== was) return null;
    to.set(was, is);
    from.set(is, was);
  }
  // a string color no binding cell shows stays as it was
  const colors = snapshot.colors.map(c => to.get(c) ?? c);
  const carried: BuildSnapshot = {
    ...snapshot,
    keptFor: undefined,
    fingerprint: patternFingerprint(grid),
    colors,
    paint: { main: [], gap: [] },
  };
  const result = snapshotResult(carried);
  const unmatched: CellRef[] = [];
  now.lat.parts.forEach((part, i) => {
    if (part.type !== 'diamonds') return;
    const section = result.build!.sections?.[i];
    const edges = section?.type === 'diamonds' ? section.edges : result.build!.edges;
    for (const node of now.lat.boundary) {
      if (node.s !== part.section || !node.soft) continue;
      if ([...node.inc, ...node.out].some(e => edges[e - part.offset].color === node.color)) continue;
      const at = cellOf(part.grids, node);
      unmatched.push(now.lat.sectioned ? { ...at, section: part.section } : at);
    }
  });
  const applies = unmatched.length > 0;
  const judged = { applies, cells: unmatched, ...(applies && snapshot.notice.unproven && { unproven: true }) };
  const notice = toStoredCells({ ...result, notice: judged }, now.offsets).notice;
  const all = [...colors];
  const paint = paintOf(grid, numberer(all));
  return { ...carried, colors: all, paint, notice };
}

// Stored data of any other shape counts as no snapshot.
export function readSnapshot(value: unknown): BuildSnapshot | null {
  const s = value as BuildSnapshot | null | undefined;
  const ok = !!s && s.v === 1 && typeof s.fingerprint === 'string' && Array.isArray(s.colors)
    && Array.isArray(s.start) && Array.isArray(s.edges) && !!s.notice
    && Array.isArray(s.paint?.main) && Array.isArray(s.paint?.gap);
  return ok ? s : null;
}

// What to do when Build Center opens a pattern. The cloud copy wins over the
// local one. With no row marked, a build for an older painting is replaced
// silently. With rows marked it is carried over when the build would be the
// same, and otherwise the person is asked.
export function decideSnapshot(
  cloud: BuildSnapshot | null,
  local: BuildSnapshot | null,
  grid: DualGrid,
  markedRows: number,
):
  | { action: 'use'; snapshot: BuildSnapshot }
  | { action: 'ask'; snapshot: BuildSnapshot }
  | { action: 'solve' } {
  const fingerprint = patternFingerprint(grid);
  const match = [cloud, local].find(
    s => s?.fingerprint === fingerprint || (markedRows > 0 && s?.keptFor === fingerprint));
  if (match) return { action: 'use', snapshot: match };
  const saved = cloud ?? local;
  if (!saved || markedRows === 0) return { action: 'solve' };
  const carried = carryOver(saved, grid);
  return carried ? { action: 'use', snapshot: carried } : { action: 'ask', snapshot: saved };
}
