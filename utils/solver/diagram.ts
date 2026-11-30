// Turns a SolveResult into what BuildInstructionViewV2 draws.
import { edgeKey } from '../patternValidity';
import { knotTypes, type KnotType } from './knots';
import { cellOf, rawRows } from './lattice';
import { spareStrings } from './spare';
import type { Grids, SolveResult } from './types';

export type DiagramData = {
  // knot-to-knot lines, keyed by edgeKey(row, position, nextPosition)
  edges: Record<string, string>;
  // what is tied at each knot, keyed `${row}:${position}`. Empty: no build, no
  // arrows. Left out only by the old checker, whose arrows come from the paint.
  knots?: Record<string, KnotType>;
  // knots to flash, keyed `${row}:${position}`
  invalidKnotKeys: Set<string>;
  // The strip above Row 1 and the "strings to start" tally:
  // 'painted' = from the painted cells (old checker only);
  // null      = no build, so nothing is claimed.
  start: 'painted' | { edges: Record<string, string>; colors: string[] } | null;
  // how many of the start strings can be any color (see spare.ts)
  spare?: number;
};

export const NO_BUILD: DiagramData = { edges: {}, knots: {}, invalidKnotKeys: new Set(), start: null };

// Diagram row i is raw row i+1: both end columns are not instruction rows.
export function toDiagramData(grids: Grids, result: SolveResult): DiagramData {
  const rowCount = rawRows(grids).length - 2;
  const edges: Record<string, string> = {};
  const startEdges: Record<string, string> = {};
  for (const { r, p, q, color } of result.build?.edges ?? []) {
    if (r === 0) startEdges[`${p}->${q}`] = color;
    else if (r < rowCount) edges[edgeKey(r - 1, p, q)] = color;
  }
  const knots: Record<string, KnotType> = {};
  if (result.build) {
    for (const [key, type] of knotTypes(grids, result.build.edges)) {
      const [r, p] = key.split(':').map(Number);
      knots[`${r - 1}:${p}`] = type;
    }
  }
  // position p of a raw row is stored row (length - 1 - p), see cellOf
  const flagged = new Set(result.conflictCells.map((c) => `${c.grid}:${c.row}:${c.col}`));
  const invalidKnotKeys = new Set<string>();
  rawRows(grids).forEach((row, r) => {
    if (r === 0 || r > rowCount) return;
    row.forEach((_, p) => {
      const cell = cellOf(grids, { r, p });
      if (flagged.has(`${cell.grid}:${cell.row}:${cell.col}`)) invalidKnotKeys.add(`${r - 1}:${p}`);
    });
  });
  return {
    edges,
    knots,
    invalidKnotKeys,
    start: result.build ? { edges: startEdges, colors: result.build.start } : null,
    spare: spareStrings(grids, result).length,
  };
}
