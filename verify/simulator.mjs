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

export const paintedColors = (painting) =>
  new Set([...painting.main, ...painting.gap].flat().filter((c) => c !== null));
