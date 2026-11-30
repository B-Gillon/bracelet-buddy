// Independent bracelet simulator. Imports nothing: no solver or app code.
// Written from the bracelet rules, to check what the solver says.
//
// A knot takes two neighboring strings. One of them wraps the other, so its
// color shows, and the two either trade places or stay where they were:
//   F  (forward)           left shows,  strings trade places
//   B  (backward)          right shows, strings trade places
//   FB (forward-backward)  left shows,  strings stay
//   BF (backward-forward)  right shows, strings stay
//
// Knot rows alternate: N knots (strings 1+2, 3+4, ...), then N-1 knots
// (strings 2+3, 4+5, ...) with the two edge strings passing straight through.
// L full rows give 2L-1 knot rows.
//
// Pictures use the app's stored layout: main is N x L, gap is (N+1) x (L+1),
// and the leftmost position in a knot row is the LAST stored grid row.

export const KNOTS = {
  F: { shows: 0, trades: true },
  B: { shows: 1, trades: true },
  FB: { shows: 0, trades: false },
  BF: { shows: 1, trades: false },
};

export function tie(left, right, type) {
  const knot = KNOTS[type];
  if (!knot) throw new Error(`unknown knot type ${type}`);
  return {
    shows: knot.shows === 0 ? left : right,
    out: knot.trades ? [right, left] : [left, right],
  };
}

// The string positions (left one of each pair) tied in knot row t.
export function pairStarts(strings, t) {
  const starts = [];
  for (let s = t % 2; s + 1 < strings; s += 2) starts.push(s);
  return starts;
}

const blank = (rows, cols) => Array.from({ length: rows }, () => Array(cols).fill(null));

// build = { start: [colors, left to right], rows: [[knot type, ...], ...] }
// Returns the colors that show, and the string order at the finish.
// The middle half-diamonds at both ends are not knots, so they stay null.
export function simulate(build) {
  const strings = build.start.length;
  const N = strings / 2;
  const L = (build.rows.length + 1) / 2;
  if (!Number.isInteger(N) || !Number.isInteger(L) || N < 1 || L < 1) throw new Error('build has an impossible size');
  const main = blank(N, L);
  const gap = blank(N + 1, L + 1);
  const order = build.start.slice();
  const corners = (col) => {
    gap[N][col] = order[0]; // left corner
    gap[0][col] = order[strings - 1]; // right corner
  };

  corners(0);
  build.rows.forEach((types, t) => {
    const offset = t % 2 === 1;
    const col = offset ? (t + 1) / 2 : t / 2;
    const starts = pairStarts(strings, t);
    if (types.length !== starts.length) throw new Error(`knot row ${t + 1} needs ${starts.length} knots`);
    if (offset) corners(col); // the edge strings show in the half-diamonds
    starts.forEach((s, k) => {
      const { shows, out } = tie(order[s], order[s + 1], types[k]);
      [order[s], order[s + 1]] = out;
      if (offset) gap[N - (k + 1)][col] = shows;
      else main[N - 1 - k][col] = shows;
    });
  });
  corners(L);
  return { main, gap, end: order };
}

// Every cell where the simulated bracelet differs from the painting. Cells the
// simulation leaves null (end middle half-diamonds) are not compared.
export function differences(painting, shown) {
  const out = [];
  for (const grid of ['main', 'gap']) {
    shown[grid].forEach((line, row) => {
      line.forEach((color, col) => {
        if (color !== null && painting[grid][row][col] !== color) {
          out.push({ grid, row, col, painted: painting[grid][row][col], tied: color });
        }
      });
    });
  }
  return out;
}

// A stripe row: the string at one edge knots across all the others, showing at
// every knot, and finishes at the other edge.
export function tieStripe(order, side) {
  const out = order.slice();
  const shows = [];
  for (let i = 0; i < out.length - 1; i++) {
    const s = side === 'left' ? i : out.length - 2 - i;
    const knot = tie(out[s], out[s + 1], side === 'left' ? 'F' : 'B');
    [out[s], out[s + 1]] = knot.out;
    shows.push(knot.shows);
  }
  return { color: shows[0], shows, out };
}

export const cellKey = (c) => `${c.section}:${c.grid}:${c.row}:${c.col}`;

// A pattern is { strings, sections }, a section being { type: 'diamonds', main,
// gap } or { type: 'stripe', color }. A plain pattern is one diamond section.
export const asSections = (painting) =>
  painting.sections ? painting : { strings: 2 * painting.main.length, sections: [{ type: 'diamonds', ...painting }] };

// The half-diamonds of one diamond section that never decide valid or invalid:
// the middle ones at both ends, and next to a stripe (a seam) the corners too.
// from: which of the strings at that end count as a match (either of the two).
export function softCells(pattern, section) {
  const { main } = pattern.sections[section];
  const N = main.length;
  const L = main[0].length;
  const cells = [];
  for (const [col, neighbor] of [[0, section - 1], [L, section + 1]]) {
    const seam = pattern.sections[neighbor]?.type === 'stripe';
    for (let p = 0; p <= N; p++) {
      const corner = p === 0 || p === N;
      if (corner && !seam) continue;
      const from = p === 0 ? [0] : p === N ? [2 * N - 1] : [2 * p - 1, 2 * p];
      cells.push({ section, grid: 'gap', row: N - p, col, atStart: col === 0, corner, seam, from });
    }
  }
  return cells;
}

// build = { start, sections: [{ rows }, { side }, ...] }, matching the pattern.
// shown[i] is what section i shows, null where a half-diamond does not decide.
// soft lists those half-diamonds with the colors of the strings that are there.
export function simulatePattern(pattern, build) {
  let order = build.start.slice();
  const shown = [];
  const soft = [];
  pattern.sections.forEach((section, i) => {
    const part = build.sections[i];
    if (section.type === 'stripe') {
      const tied = tieStripe(order, part.side);
      order = tied.out;
      shown.push({ color: tied.color });
      return;
    }
    const result = simulate({ start: order, rows: part.rows });
    for (const cell of softCells(pattern, i)) {
      const here = cell.atStart ? order : result.end;
      soft.push({ ...cell, strings: cell.from.map((s) => here[s]) });
      result.gap[cell.row][cell.col] = null;
    }
    order = result.end;
    shown.push({ main: result.main, gap: result.gap });
  });
  return { shown, soft, end: order };
}

export function paintedColors(painting) {
  const cells = asSections(painting).sections.flatMap((x) =>
    x.type === 'stripe' ? [x.color] : [...x.main, ...x.gap].flat(),
  );
  return new Set(cells.filter((c) => c !== null));
}
