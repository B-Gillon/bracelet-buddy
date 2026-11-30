import React from 'react';
import { View } from 'react-native';
import Svg, { Polygon, Rect } from 'react-native-svg';
import { DualGrid } from '../types/pattern';
import { CellInfo, buildCells } from '../utils/diamondGrid';
import { instructionRowIndexForCell } from '../utils/knotInstructions';
import { stripedLayout, StripedCell } from '../utils/stripedCells';
import { stripedRowNumbers } from '../utils/stripedDiagram';
import { useTheme } from '../context/ThemeContext';

// Same two-pass rendering BuildScreen uses (background diamonds, then
// colored ones on top) at a fixed small internal scale - the viewBox lets
// it shrink to fit any card size without recomputing the geometry.
const CELL_SIZE = 40;

// fitWidth mode (see below) divides a fixed pixel width evenly across
// however many main columns the pattern has, with no cap - fine for a
// normal-width pattern, but a narrow one (e.g. a real saved pattern with
// only 2 main columns) blew this up to 200+px per diamond, and since
// height scales with the SAME effectiveDiamondSize (renderedHeight =
// mainRows * effectiveDiamondSize), the whole image ballooned to 1000+px
// tall - confirmed against real pattern #000026 (cols:2, rows:4), which is
// exactly what made Build Center's detail preview and My Designs' modal
// preview (screens/MyDesignsScreen.tsx, which has no maxHeight/scroll on
// its modal card) unusable - the image alone pushed the modal's buttons
// off-screen with no way to reach them. This cap only ever makes the
// rendered image SMALLER than fitWidth for narrow patterns - both existing
// callers already wrap this component in an `alignItems: 'center'` View,
// so a narrower-than-fitWidth result just centers cleanly, no caller
// changes needed. First set to 80 (matching 480 / 6 main columns, pattern
// #000024's comfortable size) - user feedback on the actual rendered result
// was that 80 still looked too big, about 60% too big, so this is 80 * 0.6.
const MAX_FIT_DIAMOND_SIZE = 48;

export default function PatternThumbnail({
  dualGrid,
  diamondSize = 15,
  maxCols,
  fitWidth,
  dimmedInstructionRows,
}: {
  dualGrid: DualGrid;
  // Every diamond renders at exactly this pixel size, regardless of the
  // pattern's dimensions - callers pick the size that fits their layout
  // (e.g. a small fixed size for a card grid) rather than this component
  // ever stretching to fit a box. Ignored if fitWidth is provided.
  diamondSize?: number;
  // If the pattern is longer than this, only the first maxCols columns
  // are rendered - lets every card in a grid stay an identical width
  // regardless of how long the underlying bracelet actually is. Ignored
  // if fitWidth is set, since the whole point there is showing the
  // complete pattern.
  maxCols?: number;
  // Instead of a fixed diamond size, show the ENTIRE pattern (no
  // cropping) scaled so it's exactly this many pixels wide - used for a
  // full-pattern preview that must never need horizontal scrolling,
  // regardless of how long the bracelet actually is.
  fitWidth?: number;
  // Build Center's mini preview - diamonds belonging to any instructional
  // row index in this set render dimmed, so the preview visibly "fills in
  // as grey" following build progress. Uses the exact same row mapping
  // (instructionRowIndexForCell) the instruction view itself is built
  // from, so the two never disagree about which diamonds a row covers.
  dimmedInstructionRows?: Set<number>;
}) {
  const { theme } = useTheme();
  const EMPTY_FILL = theme.gridEmptyFill;
  const STROKE     = theme.gridStroke;

  const fullMainRows = dualGrid.main.length;
  const fullMainCols = fullMainRows > 0 ? dualGrid.main[0].length : 0;
  const stripes = dualGrid.stripes ?? [];
  if (fullMainRows === 0 || (fullMainCols === 0 && !stripes.length)) return null;

  // With stripe rows the whole pattern is drawn, a band for each stripe.
  const striped = stripes.length
    ? stripedLayout(fullMainRows, fullMainCols, CELL_SIZE, stripes.map(s => s.after))
    : null;
  const rowNumbers = striped ? stripedRowNumbers(dualGrid) : null;

  const effectiveDiamondSize = fitWidth != null
    ? Math.min(fitWidth / (striped ? striped.width / CELL_SIZE : fullMainCols), MAX_FIT_DIAMOND_SIZE)
    : diamondSize;

  const isCropped = !striped && fitWidth == null && maxCols != null && fullMainCols > maxCols;
  const mainCols  = isCropped ? maxCols! : fullMainCols;
  const mainRows  = fullMainRows;

  // The gap grid has one more column than the main grid (it includes both
  // edges), so its crop boundary needs the +1 to line up correctly.
  const mainGrid = isCropped ? dualGrid.main.map(row => row.slice(0, mainCols)) : dualGrid.main;
  const gapGrid  = isCropped ? dualGrid.gap.map(row => row.slice(0, mainCols + 1)) : dualGrid.gap;

  const svgWidth  = striped ? striped.width : mainCols * CELL_SIZE;
  const svgHeight = mainRows * CELL_SIZE;
  const renderedWidth  = (svgWidth / CELL_SIZE) * effectiveDiamondSize;
  const renderedHeight = mainRows * effectiveDiamondSize;

  const cells: (CellInfo & Partial<StripedCell>)[] =
    striped ? striped.cells : buildCells(mainRows, mainCols, CELL_SIZE);

  function getCellColor(cell: CellInfo): string | null {
    const grid = cell.pass === 'main' ? mainGrid : gapGrid;
    if (!grid[cell.gr] || grid[cell.gr][cell.gc] === undefined) return null;
    return grid[cell.gr][cell.gc];
  }

  return (
    <View style={{ width: renderedWidth, height: renderedHeight }}>
      <Svg
        width={renderedWidth}
        height={renderedHeight}
        viewBox={`0 0 ${svgWidth} ${svgHeight}`}
        preserveAspectRatio="xMidYMid meet"
      >
        {cells.map(cell => (
          <Polygon
            key={'bg-' + (cell.id ?? cell.key)}
            points={cell.points}
            fill={EMPTY_FILL}
            stroke={STROKE}
            strokeWidth={0.75}
          />
        ))}
        {cells.map(cell => {
          const color = getCellColor(cell);
          if (!color) return null;
          const isDimmed = !!dimmedInstructionRows?.has(
            rowNumbers
              ? rowNumbers.cell(cell.section!, cell.pass, cell.gc)
              : instructionRowIndexForCell(cell.pass, cell.gc, fullMainCols)
          );
          return (
            <Polygon
              key={'fg-' + (cell.id ?? cell.key)}
              points={cell.points}
              fill={color}
              stroke={STROKE}
              strokeWidth={0.75}
              opacity={isDimmed ? 0.25 : 1}
            />
          );
        })}
        {striped?.bands.map(band => {
          const color = stripes[band.index].color;
          return Array.from({ length: striped.squares }, (_, n) => (
            <Rect
              key={`band-${band.index}-${n}`}
              x={band.x} y={n * striped.side}
              width={band.width} height={striped.side}
              fill={color ?? EMPTY_FILL}
              stroke={STROKE}
              strokeWidth={0.75}
              opacity={dimmedInstructionRows?.has(rowNumbers!.stripes[band.index]) ? 0.25 : 1}
            />
          ));
        })}
      </Svg>
    </View>
  );
}
