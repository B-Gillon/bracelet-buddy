// Random patterns that can be tied by construction: a random build is tied in
// the simulator and the result is painted. Everything follows from the seed.
import { KNOTS, pairStarts, paintedColors, simulate } from './simulator.mjs';

const COLORS = ['c1', 'c2', 'c3', 'c4', 'c5'];
const TYPES = Object.keys(KNOTS);

export function random(seed) {
  let a = seed >>> 0; // mulberry32
  const next = () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = a;
    t = Math.imul(t ^ (t >>> 15), t | 1);
    t ^= t + Math.imul(t ^ (t >>> 7), t | 61);
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
  const int = (lo, hi) => lo + Math.floor(next() * (hi - lo + 1));
  return { int, pick: (list) => list[int(0, list.length - 1)] };
}

// maxRows counts knot rows (2 x columns - 1), as Build Center numbers them.
function size(rng, { minStrings, maxStrings, maxRows }) {
  const N = rng.int(minStrings / 2, maxStrings / 2);
  const L = rng.int(1, Math.floor((maxRows + 1) / 2));
  return { N, L };
}

export function generate(seed, options) {
  const rng = random(seed);
  const { N, L } = size(rng, options);
  const colors = COLORS.slice(0, rng.int(2, COLORS.length));
  for (let attempt = 0; attempt < 1000; attempt++) {
    const build = {
      start: Array.from({ length: 2 * N }, () => rng.pick(colors)),
      rows: Array.from({ length: 2 * L - 1 }, (_, t) => pairStarts(2 * N, t).map(() => rng.pick(TYPES))),
    };
    const { main, gap, end } = simulate(build);
    // End middle half-diamonds: the color of one of the two strings there.
    for (let p = 1; p < N; p++) {
      gap[N - p][0] = rng.pick([build.start[2 * p - 1], build.start[2 * p]]);
      gap[N - p][L] = rng.pick([end[2 * p - 1], end[2 * p]]);
    }
    const painting = { main, gap };
    // Rule: a string may only be a color painted somewhere.
    const painted = paintedColors(painting);
    if (build.start.every((c) => painted.has(c))) {
      return { seed, strings: 2 * N, columns: L, knotRows: 2 * L - 1, painting, build };
    }
  }
  throw new Error(`seed ${seed}: no usable build in 1000 attempts`);
}

// Every cell random: may or may not be tieable.
export function randomPainting(seed, options) {
  const rng = random(seed ^ 0x5eed5eed);
  const { N, L } = size(rng, options);
  const colors = COLORS.slice(0, rng.int(2, 3));
  const grid = (rows, cols) => Array.from({ length: rows }, () => Array.from({ length: cols }, () => rng.pick(colors)));
  return { seed, strings: 2 * N, columns: L, knotRows: 2 * L - 1, painting: { main: grid(N, L), gap: grid(N + 1, L + 1) } };
}
