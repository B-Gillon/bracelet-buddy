// Exhaustive search for small patterns: every start order from the painted
// colors, every knot type at every knot. Uses only the simulator's knot.
import { KNOTS, pairStarts, paintedColors, tie } from './simulator.mjs';

export function bruteForce(painting) {
  const N = painting.main.length;
  const L = painting.main[0].length;
  const strings = 2 * N;
  const colors = [...paintedColors(painting)];
  const types = Object.keys(KNOTS);
  const cornersMatch = (order, col) => order[0] === painting.gap[N][col] && order[strings - 1] === painting.gap[0][col];

  // all starting orders
  let states = [[]];
  for (let s = 0; s < strings; s++) states = states.flatMap((order) => colors.map((c) => [...order, c]));
  states = states.filter((order) => cornersMatch(order, 0));

  for (let t = 0; t < 2 * L - 1 && states.length; t++) {
    const offset = t % 2 === 1;
    const col = offset ? (t + 1) / 2 : t / 2;
    const next = new Map();
    for (const state of states) {
      if (offset && !cornersMatch(state, col)) continue;
      let partial = [state];
      pairStarts(strings, t).forEach((s, i) => {
        const painted = offset ? painting.gap[N - (i + 1)][col] : painting.main[N - 1 - i][col];
        partial = partial.flatMap((order) =>
          types
            .map((type) => tie(order[s], order[s + 1], type))
            .filter((knot) => knot.shows === painted)
            .map((knot) => {
              const copy = order.slice();
              [copy[s], copy[s + 1]] = knot.out;
              return copy;
            }),
        );
      });
      for (const order of partial) next.set(order.join(), order);
    }
    states = [...next.values()];
  }
  return states.some((order) => cornersMatch(order, L));
}
