// Random patterns that can be tied by construction: a random build is tied in
// the simulator and the result is painted. Everything follows from the seed.
import { asSections, cellKey, KNOTS, pairStarts, paintedColors, simulate, simulatePattern, softCells } from './simulator.mjs';

// Width = knots across a full row, as in the app. Strings = 2 x width; the app
// and the solver have no odd string counts.
export const PLAIN_WIDTHS = [2, 3, 4, 5, 7, 9];
export const STRIPE_WIDTHS = [2, 3, 4, 5];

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
function size(rng, { widths, maxRows }) {
  const N = rng.pick(widths);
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

const randomKnots = (rng, strings, columns) =>
  Array.from({ length: 2 * columns - 1 }, (_, t) => pairStarts(strings, t).map(() => rng.pick(TYPES)));

// The order of sections: stripes only, or stripes and diamonds in turn. At most
// maxRows rows (a diamond section of L columns has 2L-1, a stripe is one).
function shape(rng, maxRows) {
  if (rng.int(1, 10) <= 3) return Array.from({ length: rng.int(1, Math.min(8, maxRows)) }, () => 0);
  for (;;) {
    const parts = [];
    let diamonds = rng.int(0, 1) === 1;
    const count = rng.int(2, 6);
    for (let i = 0; i < count; i++) {
      if (diamonds) parts.push(rng.int(1, 3)); // columns
      else for (let n = rng.int(1, 3); n > 0; n--) parts.push(0); // stripe rows
      diamonds = !diamonds;
    }
    const rows = parts.reduce((sum, L) => sum + (L ? 2 * L - 1 : 1), 0);
    if (rows <= maxRows && parts.includes(0) && parts.some((L) => L > 0)) return parts;
  }
}

// A stripe or mixed pattern tied from a random build: random knots and a random
// side for every stripe. In about four of ten, every half-diamond that does not
// decide (seams and ends) is then repainted at random: still tieable.
// Ties a random build for a shape: random knots and a random side for every
// stripe. Half-diamonds that do not decide are painted from a string that is
// there, or with scramble from any painted color: still tieable.
function tieShape(strings, parts, rng, colors, scramble, nextSide = () => rng.pick(['left', 'right'])) {
  const N = strings / 2;
  const build = {
    start: Array.from({ length: strings }, () => rng.pick(colors)),
    sections: parts.map((L) => (L ? { rows: randomKnots(rng, strings, L) } : { side: nextSide() })),
  };
  const blank = {
    strings,
    sections: parts.map((L) =>
      L
        ? { type: 'diamonds', main: Array.from({ length: N }, () => Array(L)), gap: Array.from({ length: N + 1 }, () => Array(L + 1)) }
        : { type: 'stripe' },
    ),
  };
  const { shown, soft } = simulatePattern(blank, build);
  const pattern = { strings, sections: parts.map((L, i) => ({ type: L ? 'diamonds' : 'stripe', ...shown[i] })) };
  for (const cell of soft) pattern.sections[cell.section].gap[cell.row][cell.col] = rng.pick(cell.strings);
  const scrambled = Boolean(scramble) && soft.length > 0;
  if (scrambled) {
    const painted = [...paintedColors(pattern)];
    const repaint = (cell, from) => from.length && (pattern.sections[cell.section].gap[cell.row][cell.col] = rng.pick(from));
    if (scramble === 'few') {
      // one to three of them, to a color neither string there has: the build
      // then matches all the others, which makes it a sharp witness
      for (let n = rng.int(1, 3); n > 0; n--) {
        const cell = rng.pick(soft);
        repaint(cell, painted.filter((c) => !cell.strings.includes(c)));
      }
    } else for (const cell of soft) repaint(cell, painted);
  }
  // Rule: a string may only be a color painted somewhere. A string of any
  // other color never decides a cell, so it can be any painted color instead.
  const painted = paintedColors(pattern);
  const spare = [...painted][0];
  build.start = build.start.map((c) => (painted.has(c) ? c : spare));
  return { painting: pattern, build, scrambled, repaint: scrambled ? (scramble === 'few' ? 'few' : 'all') : 'none' };
}

export const tiedShape = (strings, parts, rng) =>
  tieShape(strings, parts, rng, COLORS.slice(0, 3), rng.int(0, 1) === 1).painting;

// A stripe or mixed pattern, buildable by definition. In about four of ten, the
// half-diamonds that do not decide (seams and ends) are repainted at random.
export function generateStriped(seed, { widths = STRIPE_WIDTHS, maxRows = 20 } = {}) {
  const rng = random(seed ^ 0x57121be5);
  const strings = 2 * rng.pick(widths);
  const parts = shape(rng, maxRows);
  const colors = COLORS.slice(0, rng.int(2, COLORS.length));
  const tied = tieShape(strings, parts, rng, colors, rng.int(1, 10) <= 4);
  return { seed, strings, ...tied, ...describe(tied.painting, tied.build) };
}

export function describe(pattern, build) {
  const sides = build ? build.sections.filter((x) => x.side).map((x) => x.side) : [];
  const kinds = pattern.sections.map((x) => x.type);
  return {
    knotRows: pattern.sections.reduce((n, x) => n + (x.type === 'stripe' ? 1 : 2 * x.main[0].length - 1), 0),
    kind: !kinds.includes('diamonds') ? 'stripes only' : 'mixed',
    stripes: kinds.filter((k) => k === 'stripe').length,
    seams: kinds.filter((k, i) => i > 0 && k !== kinds[i - 1]).length,
    sides,
    turnBacks: sides.filter((s, i) => i > 0 && s !== sides[i - 1]).length,
  };
}

// Every cell and stripe random: may or may not be tieable.
export function randomStriped(seed, options = {}) {
  const rng = random(seed ^ 0x0dd5eed5);
  const base = generateStriped(seed, options);
  const colors = COLORS.slice(0, rng.int(2, 3));
  const line = (row) => row.map(() => rng.pick(colors));
  const painting = {
    strings: base.strings,
    sections: base.painting.sections.map((x) =>
      x.type === 'stripe' ? { type: 'stripe', color: rng.pick(colors) } : { type: 'diamonds', main: x.main.map(line), gap: x.gap.map(line) },
    ),
  };
  return { seed, strings: base.strings, painting, ...describe(painting) };
}

// ---- Set 3: medium sizes ----

const MEDIUM_COLORS = [...COLORS, 'c6'];
export const MEDIUM = { widths: [6, 7, 8, 9, 10], minRows: 8, maxRows: 50 };

const rowsOf = (parts) => parts.reduce((sum, L) => sum + (L ? 2 * L - 1 : 1), 0);

// Plain: one diamond section. Stripes only: all stripe rows. Mixed: both, with
// no two diamond sections touching.
function mediumShape(rng, kind, { minRows, maxRows }) {
  if (kind === 'plain') return [rng.int(Math.ceil((minRows + 1) / 2), Math.floor((maxRows + 1) / 2))];
  const target = rng.int(minRows, maxRows);
  if (kind === 'stripes only') return Array.from({ length: target }, () => 0);
  for (;;) {
    const parts = [];
    let diamonds = rng.int(0, 1) === 1;
    while (rowsOf(parts) < target) {
      if (diamonds) parts.push(rng.int(1, 8));
      else for (let n = rng.int(1, 6); n > 0; n--) parts.push(0);
      diamonds = !diamonds;
    }
    if (rowsOf(parts) <= maxRows && parts.includes(0) && parts.some((L) => L > 0)) return parts;
  }
}

// How the generator's build chooses stripe sides: at random (many turn-backs),
// in runs (a few), or all from one side (none).
function sideStyle(rng) {
  const style = rng.pick(['random', 'runs', 'runs', 'steady']);
  let side = rng.pick(['left', 'right']);
  return () => {
    const turn = style === 'random' ? rng.int(0, 1) === 1 : style === 'runs' && rng.int(1, 6) === 1;
    if (turn) side = side === 'left' ? 'right' : 'left';
    return side;
  };
}

// A plain pattern is returned in the plain layout, as the app sends it.
const asPlain = (tied) => ({
  ...tied,
  painting: { main: tied.painting.sections[0].main, gap: tied.painting.sections[0].gap },
});

export function generateMedium(seed, options = MEDIUM) {
  const rng = random(seed ^ 0x3ed10b5);
  const strings = 2 * rng.pick(options.widths);
  const kind = rng.pick(['plain', 'stripes only', 'mixed', 'mixed']);
  const parts = mediumShape(rng, kind, options);
  const colors = MEDIUM_COLORS.slice(0, rng.int(2, MEDIUM_COLORS.length));
  let tied;
  // at least two colors must end up painted
  do tied = tieShape(strings, parts, rng, colors, rng.pick([false, false, false, 'few', true]), sideStyle(rng));
  while (paintedColors(tied.painting).size < 2);
  const result = { seed, strings, ...tied, ...describe(tied.painting, tied.build), kind };
  result.colors = paintedColors(tied.painting).size;
  return kind === 'plain' ? asPlain(result) : result;
}

// Not known to be tieable: a generated pattern with one cell or stripe changed,
// or with every cell random.
export function unknownMedium(seed, how, options = MEDIUM) {
  const rng = random(seed ^ 0x7a11ed);
  const base = generateMedium(seed, options);
  const painting = JSON.parse(JSON.stringify(base.painting));
  const colors = [...paintedColors(painting)];
  const sections = painting.sections ?? [{ type: 'diamonds', ...painting }];
  if (how === 'one change') {
    const section = rng.pick(sections);
    if (section.type === 'stripe') {
      const others = colors.filter((c) => c !== section.color);
      if (others.length) section.color = rng.pick(others);
    } else {
      const line = rng.pick(rng.pick([section.main, section.gap]));
      const at = rng.int(0, line.length - 1);
      const others = colors.filter((c) => c !== line[at]);
      if (others.length) line[at] = rng.pick(others);
    }
  } else {
    for (const section of sections) {
      if (section.type === 'stripe') section.color = rng.pick(colors);
      else for (const grid of [section.main, section.gap]) for (const line of grid) line.forEach((_, i) => (line[i] = rng.pick(colors)));
    }
  }
  return { seed, how, strings: base.strings, kind: base.kind, knotRows: base.knotRows, painting };
}

// ---- Set 4: large sizes ----

// Every pairing of these is one size class.
export const LARGE = { strings: [22, 26, 30], rows: [50, 75, 100] };
export const LARGE_CLASSES = LARGE.strings.flatMap((strings) => LARGE.rows.map((rows) => ({ strings, rows })));
export const LARGE_KINDS = ['plain', 'plain', 'stripes only', 'mixed'];

// Buildable by definition, with the class's strings and at most its rows (a
// plain pattern has an odd number of rows; the others may stop up to 4 short).
export function generateLarge(seed, { strings, rows }, kind) {
  const rng = random(seed ^ 0x1a29e);
  const parts = mediumShape(rng, kind, { minRows: kind === 'plain' ? rows - 1 - (rows % 2) : rows - 4, maxRows: rows });
  const colors = MEDIUM_COLORS.slice(0, rng.int(2, MEDIUM_COLORS.length));
  let tied;
  do tied = tieShape(strings, parts, rng, colors, rng.pick([false, false, false, 'few', true]), sideStyle(rng));
  while (paintedColors(tied.painting).size < 2);
  const result = { seed, strings, ...tied, ...describe(tied.painting, tied.build), kind };
  result.colors = paintedColors(tied.painting).size;
  return kind === 'plain' ? asPlain(result) : result;
}

// Near-miss: a buildable pattern with ONE cell (or stripe) that decides
// buildability changed to another color painted in it. May or may not still be
// buildable. The seams' half-diamonds never decide, so they are not picked.
export function nearMiss(seed, size, kind) {
  const base = generateLarge(seed, size, kind);
  const rng = random(seed ^ 0x2ea12155);
  const painting = JSON.parse(JSON.stringify(base.painting));
  const colors = [...paintedColors(painting)];
  const sections = painting.sections ?? [{ type: 'diamonds', ...painting }];
  const pattern = asSections(painting);
  const deciding = sections.flatMap((section, s) => {
    if (section.type === 'stripe') return [{ s, where: `section ${s + 1}, stripe` }];
    const soft = new Set(softCells(pattern, s).map(cellKey));
    return ['main', 'gap'].flatMap((grid) =>
      section[grid].flatMap((line, row) =>
        line.map((_, col) => ({ s, grid, row, col, where: `section ${s + 1}, ${grid}[${row}][${col}]` }))
          .filter((cell) => !soft.has(cellKey({ section: s, ...cell })))));
  });
  const cell = rng.pick(deciding);
  const target = cell.grid ? sections[cell.s][cell.grid][cell.row] : sections[cell.s];
  const at = cell.grid ? cell.col : 'color';
  const was = target[at];
  target[at] = rng.pick(colors.filter((c) => c !== was));
  return { seed, how: 'one change', changed: `${cell.where}: ${was} to ${target[at]}`, strings: base.strings, kind, knotRows: base.knotRows, painting };
}

export function randomLarge(seed, size, kind) {
  const base = generateLarge(seed, size, kind);
  const rng = random(seed ^ 0x7a11ed);
  const painting = JSON.parse(JSON.stringify(base.painting));
  const colors = [...paintedColors(painting)];
  for (const section of painting.sections ?? [painting]) {
    if (section.type === 'stripe') section.color = rng.pick(colors);
    else for (const grid of [section.main, section.gap]) for (const line of grid) line.forEach((_, i) => (line[i] = rng.pick(colors)));
  }
  return { seed, how: 'all random', strings: base.strings, kind, knotRows: base.knotRows, painting };
}
