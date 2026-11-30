// Exhaustive search for small patterns: every start order from the painted
// colors, every knot type at every knot, both sides of every stripe. Uses only
// the simulator's knot and stripe.
import { asSections, cellKey, KNOTS, pairStarts, paintedColors, softCells, tie, tieStripe } from './simulator.mjs';

const TYPES = Object.keys(KNOTS);
const unique = (states) => [...new Map(states.map((s) => [`${s.order.join()}|${s.sides}`, s])).values()];

// Every way through one diamond section that shows the painted colors.
function diamonds(states, section, seamBefore, seamAfter) {
  const { main, gap } = section;
  const N = main.length;
  const L = main[0].length;
  const corners = (col) => (s) => s.order[0] === gap[N][col] && s.order[2 * N - 1] === gap[0][col];
  if (!seamBefore) states = states.filter(corners(0));
  for (let t = 0; t < 2 * L - 1 && states.length; t++) {
    const offset = t % 2 === 1;
    const col = offset ? (t + 1) / 2 : t / 2;
    if (offset) states = states.filter(corners(col));
    pairStarts(2 * N, t).forEach((s, i) => {
      const painted = offset ? gap[N - (i + 1)][col] : main[N - 1 - i][col];
      states = states.flatMap((state) =>
        TYPES.map((type) => tie(state.order[s], state.order[s + 1], type))
          .filter((knot) => knot.shows === painted)
          .map((knot) => {
            const order = state.order.slice();
            [order[s], order[s + 1]] = knot.out;
            return { order, sides: state.sides };
          }),
      );
      states = unique(states); // different knots often give the same strings
    });
  }
  if (!seamAfter) states = states.filter(corners(L));
  return states;
}

// Every list of stripe sides ('LRL...') with which the pattern can be tied while
// also matching the half-diamonds named in `required`. A pattern without
// stripes gives [''] if it can be tied and [] if not.
export function tieableSides(painting, required = new Set()) {
  const pattern = asSections(painting);
  const colors = [...paintedColors(pattern)];
  let orders = [[]];
  for (let s = 0; s < pattern.strings; s++) orders = orders.flatMap((o) => colors.map((c) => [...o, c]));
  let states = orders.map((order) => ({ order, sides: '' }));
  pattern.sections.forEach((section, i) => {
    if (section.type === 'stripe') {
      states = states.flatMap((state) =>
        ['left', 'right']
          .map((side) => ({ side, tied: tieStripe(state.order, side) }))
          .filter(({ tied }) => tied.shows.every((c) => c === section.color))
          .map(({ side, tied }) => ({ order: tied.out, sides: state.sides + side[0].toUpperCase() })),
      );
      states = unique(states);
      return;
    }
    const must = softCells(pattern, i).filter((c) => required.has(cellKey(c)));
    const matching = (atStart) => (state) =>
      must
        .filter((c) => c.atStart === atStart)
        .every((c) => c.from.some((s) => state.order[s] === section.gap[c.row][c.col]));
    states = states.filter(matching(true));
    states = diamonds(states, section, pattern.sections[i - 1]?.type === 'stripe', pattern.sections[i + 1]?.type === 'stripe');
    states = states.filter(matching(false));
  });
  return [...new Set(states.map((s) => s.sides))];
}

export const bruteForce = (painting) => tieableSides(painting).length > 0;

const switches = (sides) => [...sides].filter((s, i) => i > 0 && s !== sides[i - 1]).length;

// What the rules say the answer must be: valid or not; the fewest side changes;
// then the preferred side at the earliest stripe; and why a stripe is not on it.
export function expected(painting, preferred = 'left') {
  const all = tieableSides(painting);
  if (!all.length) return { valid: false };
  const P = preferred[0].toUpperCase();
  const fewest = Math.min(...all.map(switches));
  const rank = (sides) => [...sides].map((s) => (s === P ? '0' : '1')).join('');
  const sides = all.filter((s) => switches(s) === fewest).sort((a, b) => rank(a).localeCompare(rank(b)))[0];
  const reasons = [...sides].map((side, i) =>
    side === P ? undefined : all.some((s) => s.startsWith(sides.slice(0, i) + P)) ? 'changes' : 'required',
  );
  return { valid: true, sideChanges: fewest, sides, reasons };
}

// Compares a whole solver answer with the rules. '' if it is right. The build
// itself is checked separately (check.mjs).
export function checkChoice(painting, result, preferred = 'left') {
  const pattern = asSections(painting);
  const truth = expected(pattern, preferred);
  const verdict = truth.valid ? 'valid' : 'invalid';
  if (result.verdict !== verdict) return `solver ${result.verdict}, brute force ${verdict}`;
  if (!truth.valid) return '';
  const stripes = result.build.sections?.filter((x) => x.type === 'stripe') ?? [];
  const sides = stripes.map((x) => x.side[0].toUpperCase()).join('');
  if (stripes.length) {
    if (result.sideChanges !== truth.sideChanges) return `${result.sideChanges} side changes, fewest is ${truth.sideChanges}`;
    if (sides !== truth.sides) return `sides ${sides}, rules give ${truth.sides}`;
    const reasons = stripes.map((x) => x.otherSide);
    if (reasons.join() !== truth.reasons.join()) return `"other side" reasons [${reasons}], rules give [${truth.reasons}]`;
  }
  // With the sides fixed: no notice if one build matches every such half-diamond;
  // otherwise no further one may be matchable on top of those matched.
  const soft = pattern.sections.flatMap((x, i) => (x.type === 'stripe' ? [] : softCells(pattern, i))).map(cellKey);
  const canMatch = (keys) => tieableSides(pattern, new Set(keys)).includes(sides);
  const listed = result.notice.cells.map((c) => cellKey({ section: 0, ...c }));
  if (canMatch(soft)) return result.notice.applies ? 'notice raised although a build matches every half-diamond' : '';
  if (!result.notice.applies) return 'no notice, but no build matches every half-diamond';
  const matched = soft.filter((k) => !listed.includes(k));
  const more = listed.find((k) => canMatch([...matched, k]));
  return more ? `half-diamond ${more} could also have been matched` : '';
}
