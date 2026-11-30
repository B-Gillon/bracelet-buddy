// The build a person is tying, saved when Build Center first finds one, so that
// marked rows keep their meaning if the solver changes. Colors are stored as
// numbers into `colors`, and each edge as four numbers: r, p, q, color.
import type { DualGrid } from '../types/pattern';
import type { BuildEdge, BuildSection, CellRef, OtherSideReason, Side, SolveResult } from './solver/types';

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

export type BuildSnapshot = {
  v: 1;
  fingerprint: string; // of the painted pattern the build is for
  preferredSide: Side;
  colors: string[];
  start: number[];
  edges: number[];
  sections?: SnapshotSection[];
  notice: { applies: boolean; cells: CellRef[] };
  sideChanges?: number;
};

// Changes whenever a painted cell or a stripe does.
export function patternFingerprint(grid: DualGrid): string {
  const text = JSON.stringify([grid.main, grid.gap, (grid.stripes ?? []).map(s => [s.after, s.color])]);
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) hash = Math.imul(hash ^ text.charCodeAt(i), 0x01000193) >>> 0;
  return `${text.length}-${hash.toString(16)}`;
}

// null unless the answer has a build.
export function snapshotOf(grid: DualGrid, result: SolveResult, preferredSide: Side): BuildSnapshot | null {
  const build = result.build;
  if (result.verdict !== 'valid' || !build) return null;
  const colors: string[] = [];
  const id = (color: string) => {
    const found = colors.indexOf(color);
    return found >= 0 ? found : colors.push(color) - 1;
  };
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
    notice: result.notice,
    ...(result.sideChanges !== undefined && { sideChanges: result.sideChanges }),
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

// Stored data of any other shape counts as no snapshot.
export function readSnapshot(value: unknown): BuildSnapshot | null {
  const s = value as BuildSnapshot | null | undefined;
  const ok = !!s && s.v === 1 && typeof s.fingerprint === 'string' && Array.isArray(s.colors)
    && Array.isArray(s.start) && Array.isArray(s.edges) && !!s.notice;
  return ok ? s : null;
}

// What to do when Build Center opens a pattern. The cloud copy wins over the
// local one. A saved build for an older painting is replaced silently only when
// no row is marked.
export function decideSnapshot(
  cloud: BuildSnapshot | null,
  local: BuildSnapshot | null,
  fingerprint: string,
  markedRows: number,
): { action: 'use'; snapshot: BuildSnapshot } | { action: 'ask' } | { action: 'solve' } {
  const match = [cloud, local].find(s => s?.fingerprint === fingerprint);
  if (match) return { action: 'use', snapshot: match };
  if ((cloud || local) && markedRows > 0) return { action: 'ask' };
  return { action: 'solve' };
}
