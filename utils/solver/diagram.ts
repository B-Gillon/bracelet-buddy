// Turns a SolveResult into what BuildInstructionViewV2 draws.
import { edgeKey } from '../patternValidity';
import { cellOf, rawRows } from './lattice';
import type { Grids, SolveResult } from './types';

export type DiagramData = {
  // knot-to-knot lines, keyed by edgeKey(row, position, nextPosition)
  edges: Record<string, string>;
  // knots to flash, keyed `${row}:${position}`
  invalidKnotKeys: Set<string>;
  // The strip above Row 1 and the "strings to start" tally:
  // 'painted' = from the painted cells (old checker only);
  // null      = no build, so nothing is claimed.
  start: 'painted' | { edges: Record<string, string>; colors: string[] } | null;
};

export const NO_BUILD: DiagramData = { edges: {}, invalidKnotKeys: new Set(), start: null };

// Diagram row i is raw row i+1: both end columns are not instruction rows.
export function toDiagramData(grids: Grids, result: SolveResult): DiagramData {
  const rowCount = rawRows(grids).length - 2;
  const edges: Record<string, string> = {};
  const startEdges: Record<string, string> = {};
  for (const { r, p, q, color } of result.build?.edges ?? []) {
    if (r === 0) startEdges[`${p}->${q}`] = color;
    else if (r < rowCount) edges[edgeKey(r - 1, p, q)] = color;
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
    invalidKnotKeys,
    start: result.build ? { edges: startEdges, colors: result.build.start } : null,
  };
}
