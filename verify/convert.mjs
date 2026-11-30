// Reads the solver's answer (a color for every string segment) and turns it
// into a knot-by-knot build for the simulator. Imports only the simulator.
//
// The solver's format: { start, edges: [{ r, p, q, color }] }. An edge runs
// from raw row r, position p, to raw row r+1, position q. Raw rows are gap,
// main, gap, ..., gap; positions are left to right.
import { KNOTS, pairStarts, tie } from './simulator.mjs';

export class BadBuild extends Error {}

export function toKnots(painting, solved) {
  const N = painting.main.length;
  const L = painting.main[0].length;
  const strings = 2 * N;
  if (!solved || !Array.isArray(solved.start) || !Array.isArray(solved.edges)) throw new BadBuild('no build returned');

  const edges = new Map();
  for (const { r, p, q, color } of solved.edges) {
    const key = `${r},${p},${q}`;
    if (edges.has(key)) throw new BadBuild(`string segment ${key} listed twice`);
    edges.set(key, color);
  }
  if (edges.size !== 2 * L * strings) throw new BadBuild(`${edges.size} string segments, expected ${2 * L * strings}`);
  const edge = (r, p, q) => {
    const color = edges.get(`${r},${p},${q}`);
    if (color === undefined) throw new BadBuild(`string segment ${r},${p},${q} is missing`);
    return color;
  };

  const order = [];
  for (let k = 0; k < N; k++) order.push(edge(0, k, k), edge(0, k + 1, k));
  if (order.join() !== solved.start.join()) throw new BadBuild('start strings disagree with the first segments');
  const start = order.slice();

  const rows = [];
  for (let t = 0; t < 2 * L - 1; t++) {
    const offset = t % 2 === 1;
    const r = t + 1; // raw row of knot row t
    const col = offset ? (t + 1) / 2 : t / 2;
    if (offset) {
      // the edge strings pass through: same color in, out, and in the string order
      const idle = [
        [edge(r - 1, 0, 0), edge(r, 0, 0), order[0]],
        [edge(r - 1, N - 1, N), edge(r, N, N - 1), order[strings - 1]],
      ];
      for (const [into, outOf, string] of idle) {
        if (into !== string || outOf !== string) throw new BadBuild(`an edge string changes color in knot row ${t + 1}`);
      }
    }
    rows.push(
      pairStarts(strings, t).map((s, i) => {
        const k = offset ? i + 1 : i; // position within the raw row
        const out = offset ? [edge(r, k, k - 1), edge(r, k, k)] : [edge(r, k, k), edge(r, k, k + 1)];
        const painted = offset ? painting.gap[N - k][col] : painting.main[N - 1 - k][col];
        const fits = Object.keys(KNOTS).filter((type) => tie(order[s], order[s + 1], type).out.join() === out.join());
        if (!fits.length) {
          throw new BadBuild(
            `knot row ${t + 1}, knot ${i + 1}: strings ${order[s]}+${order[s + 1]} come out as ${out.join('+')}`,
          );
        }
        // prefer a knot that shows the paint; if none does, the simulator reports it
        const type = fits.find((f) => tie(order[s], order[s + 1], f).shows === painted) ?? fits[0];
        [order[s], order[s + 1]] = out;
        return type;
      }),
    );
  }
  return { start, rows };
}
