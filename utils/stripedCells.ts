// Where each diamond goes when stripe bands are drawn between diamond columns
// (length running left to right). A stripe cuts the grid at a gap column, so
// that column's diamonds are drawn as two halves, one at each side of the band.
import { buildCells, CellInfo } from './diamondGrid';

export type StripedCell = CellInfo & {
  id: string; // unique even where `key` is drawn twice
  half?: 'left' | 'right'; // which half of the diamond is here
  section: number; // which run of diamond columns, from 0
};
export type Band = { index: number; x: number; width: number }; // index into stripes
export type Boundary = { after: number; x: number }; // where a stripe can be added

export function stripedLayout(mainRows: number, mainCols: number, D: number, after: number[]) {
  const height = mainRows * D;
  // one square for each string a stripe's leader knots around
  const side = height / Math.max(1, 2 * mainRows - 1);
  const cuts = [...new Set([0, ...after, mainCols])].sort((a, b) => a - b);
  const countAt = (col: number) => after.filter(a => a === col).length;

  const sections: { from: number; to: number; x: number }[] = [];
  const bands: Band[] = [];
  const boundaries: Boundary[] = [];
  let x = 0;
  let index = 0;
  cuts.forEach((col, i) => {
    const prev = cuts[i - 1];
    if (prev !== undefined) {
      sections.push({ from: prev, to: col, x });
      for (let c = prev + 1; c < col; c++) boundaries.push({ after: c, x: x + (c - prev) * D });
      x += (col - prev) * D;
    }
    // a new stripe goes after any already at this boundary
    for (let n = countAt(col); n > 0; n--) {
      bands.push({ index: index++, x, width: side });
      x += side;
    }
    boundaries.push({ after: col, x: x - (countAt(col) ? side / 2 : 0) });
  });

  const base = mainCols > 0 ? buildCells(mainRows, mainCols, D) : [];
  const move = (points: string, dx: number) =>
    points.split(' ').map(p => { const [px, py] = p.split(',').map(Number); return `${px + dx},${py}`; }).join(' ');
  const cells: StripedCell[] = [];
  sections.forEach((s, n) => {
    const dx = s.x - s.from * D;
    for (const cell of base) {
      const last = cell.pass === 'gap' ? s.to : s.to - 1;
      if (cell.gc < s.from || cell.gc > last) continue;
      const moved = { ...cell, id: `${n}-${cell.key}`, section: n, cx: cell.cx + dx, points: move(cell.points, dx) };
      // an end column shows only the half inside the section, at a stripe
      const cutLeft = cell.pass === 'gap' && cell.gc === s.from && countAt(s.from) > 0;
      const cutRight = cell.pass === 'gap' && cell.gc === s.to && countAt(s.to) > 0;
      if (!cutLeft && !cutRight) {
        cells.push(moved);
        continue;
      }
      const H = D / 2;
      const tip = cutLeft ? H : -H;
      cells.push({
        ...moved,
        half: cutLeft ? 'right' : 'left',
        points: `${moved.cx},${moved.cy - H} ${moved.cx + tip},${moved.cy} ${moved.cx},${moved.cy + H}`,
      });
    }
  });
  return { cells, bands, boundaries, width: x, height, squares: 2 * mainRows - 1, side };
}

// The same drawing turned a quarter turn clockwise, so length runs from top to
// bottom (the editor's vertical view). `bands`, `boundaries`, `width` and a
// cell's `half` still measure along the length, which is now down the screen.
export function turnedLayout(mainRows: number, mainCols: number, D: number, after: number[]) {
  const flat = stripedLayout(mainRows, mainCols, D, after);
  const turn = (points: string) =>
    points.split(' ').map(p => { const [x, y] = p.split(',').map(Number); return `${flat.height - y},${x}`; }).join(' ');
  const cells = flat.cells.map(c => ({ ...c, cx: flat.height - c.cy, cy: c.cx, points: turn(c.points) }));
  return { ...flat, cells };
}
