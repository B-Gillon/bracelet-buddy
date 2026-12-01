// Tests for stripe rows. Run with the rest:  npm run test:solver
// The brute force and the checker below share no code with the solver.
import { createDualGrid, snapshotGrid } from '../gridEditing';
import type { DualGrid } from '../../types/pattern';
import {
  carryOver, decideSnapshot, patternFingerprint, readSnapshot, snapshotGrid as paintedAs, snapshotOf, snapshotResult,
} from '../buildSnapshot';
import { sizeLabel, stripeMessages, toSolverGrids, toStoredCells, unpaintedCount } from '../stripeSections';
import { clampStripes, normalizeStripes, shiftStripes, stripesField } from '../stripes';
import { checkBuildability } from './checkBuildability';
import { rawRows } from './lattice';
import type { PatternInput, Section, Side, SolveResult, StripedInput } from './types';

type Check = (name: string, ok: boolean, detail?: string) => void;
type Run = (pattern: StripedInput | PatternInput) => Promise<SolveResult>;

const NAMES = ['R', 'B', 'G', 'Y', 'P'];
const stripes = (rows: string): Section[] => [...rows].map((color) => ({ type: 'stripe', color }));
const striped = (strings: number, sections: Section[]): StripedInput => ({ strings, sections, palette: NAMES });
const block = (N: number, L: number, color: string): Section => ({
  type: 'diamonds',
  main: Array.from({ length: N }, () => Array(L).fill(color)),
  gap: Array.from({ length: N + 1 }, () => Array(L + 1).fill(color)),
});

// String-by-string check of a build, using only the pattern and the answer.
function replay(pattern: StripedInput, result: SolveResult): string {
  const build = result.build;
  if (!build?.sections) return 'no build';
  // every string keeps its own number from start to finish
  let strings = build.start.map((color, id) => ({ color, id }));
  if (strings.length !== pattern.strings) return 'start length';
  const sides: Side[] = [];
  for (let s = 0; s < pattern.sections.length; s++) {
    const section = pattern.sections[s];
    const part = build.sections[s];
    if (section.type === 'stripe') {
      if (part.type !== 'stripe' || part.section !== s) return `section ${s} kind`;
      const before = strings.map((x) => x.color).join();
      if (part.before.join() !== before) return `section ${s} order before`;
      const leader = part.side === 'left' ? strings[0] : strings[strings.length - 1];
      if (leader.color !== section.color || part.color !== section.color) return `section ${s} leader color`;
      strings = part.side === 'left' ? [...strings.slice(1), leader] : [leader, ...strings.slice(0, -1)];
      if (part.after.join() !== strings.map((x) => x.color).join()) return `section ${s} order after`;
      sides.push(part.side);
      continue;
    }
    if (part.type !== 'diamonds') return `section ${s} kind`;
    const rows = rawRows(section) as string[][];
    const n = pattern.strings / 2;
    const color = new Map(part.edges.map((e) => [`${e.r},${e.p},${e.q}`, e.color]));
    // colors on the segments crossing between raw rows r and r+1, left to right
    const cut = (r: number) =>
      part.edges.filter((e) => e.r === r).sort((a, b) => a.p + a.q - (b.p + b.q) || a.p - b.p).map((e) => e.color);
    if (cut(0).join() !== strings.map((x) => x.color).join()) return `section ${s} entry`;
    const half = (r: number, order: { color: string }[]) =>
      rows[r][0] === order[0].color && rows[r][n] === order[2 * n - 1].color;
    // next to a stripe, an end's top and bottom half-diamonds are not binding
    const seamBefore = pattern.sections[s - 1]?.type === 'stripe';
    const seamAfter = pattern.sections[s + 1]?.type === 'stripe';
    if (!seamBefore && !half(0, strings)) return `section ${s} first end`;
    for (let r = 1; r < rows.length - 1; r++) {
      const isMain = r % 2 === 1;
      const next = [...strings];
      for (let p = isMain ? 0 : 1; p < n; p++) {
        const l = isMain ? 2 * p : 2 * p - 1;
        const out = cut(r).slice(l, l + 2);
        const [a, b] = [strings[l], strings[l + 1]];
        if (rows[r][p] !== a.color && rows[r][p] !== b.color) return `section ${s} row ${r} knot ${p}`;
        if (out[0] === a.color && out[1] === b.color) continue;
        if (out[0] !== b.color || out[1] !== a.color) return `section ${s} row ${r} knot ${p} strings`;
        [next[l], next[l + 1]] = [b, a];
      }
      strings = next;
      if (cut(r).join() !== strings.map((x) => x.color).join()) return `section ${s} row ${r} order`;
      if (!isMain && !half(r, strings)) return `section ${s} row ${r} half-diamond`;
    }
    if (!seamAfter && !half(rows.length - 1, strings)) return `section ${s} last end`;
    if (color.size !== part.edges.length) return `section ${s} edges`;
  }
  const changes = sides.filter((side, i) => i > 0 && side !== sides[i - 1]).length;
  return changes === (result.sideChanges ?? 0) ? '' : `side changes ${changes} vs ${result.sideChanges}`;
}

// Every start coloring and every side per row: the fewest side changes and,
// among those, the preferred side as early as possible. `reasons` has a letter
// per row: '-' preferred side, 'R' required with the earlier rows as chosen, 'C'
// to save side changes. null when nothing works.
function bruteForce(strings: number, rows: string, preferred: 'l' | 'r' = 'l') {
  let best: { changes: number; sides: string; reasons: string } | null = null;
  const working: string[] = [];
  const first = (a: string, b: string) => {
    const i = [...a].findIndex((s, j) => s !== b[j]);
    return i >= 0 && a[i] === preferred;
  };
  for (let sides = 0; sides < 1 << rows.length; sides++) {
    const text = Array.from({ length: rows.length }, (_, i) => ((sides >> (rows.length - 1 - i)) & 1 ? 'r' : 'l')).join('');
    let order = Array.from({ length: strings }, (_, i) => i);
    const need: (string | undefined)[] = [];
    let ok = true;
    [...rows].forEach((color, i) => {
      const leader = text[i] === 'l' ? order[0] : order[strings - 1];
      if (need[leader] && need[leader] !== color) ok = false;
      need[leader] = color;
      order = text[i] === 'l' ? [...order.slice(1), leader] : [leader, ...order.slice(0, -1)];
    });
    if (!ok) continue; // unneeded strings can take any painted color
    working.push(text);
    const changes = [...text].filter((s, i) => i > 0 && s !== text[i - 1]).length;
    if (!best || changes < best.changes || (changes === best.changes && first(text, best.sides)))
      best = { changes, sides: text, reasons: '' };
  }
  if (best) {
    const chosen = best.sides;
    best.reasons = [...chosen]
      .map((s, i) => (s === preferred ? '-' : working.some((w) => w.startsWith(chosen.slice(0, i) + preferred)) ? 'C' : 'R'))
      .join('');
  }
  return best;
}

// Any start, any knot choices, any sides: can the sections be tied on 4 strings?
// End middle half-diamonds are not looked at, nor anything in an end at a seam.
// `only` limits stripes (by section number) to one side.
function bruteMixed(sections: Section[], only?: Map<number, Side>): boolean {
  const go = (i: number, strings: string[]): boolean => {
    if (i === sections.length) return true;
    const section = sections[i];
    if (section.type === 'stripe') {
      const may = (side: Side) => (only?.get(i) ?? side) === side;
      return (
        (may('left') && strings[0] === section.color && go(i + 1, [...strings.slice(1), strings[0]])) ||
        (may('right') && strings[3] === section.color && go(i + 1, [strings[3], ...strings.slice(0, 3)]))
      );
    }
    const rows = rawRows(section) as string[][];
    const seam = (r: number) =>
      (r === 0 && sections[i - 1]?.type === 'stripe') || (r === rows.length - 1 && sections[i + 1]?.type === 'stripe');
    const edges = (r: number, s: string[]) => seam(r) || (rows[r][0] === s[0] && rows[r][2] === s[3]);
    const tie = (r: number, p: number, s: string[]): boolean => {
      if (r === rows.length - 1) return edges(r, s) && go(i + 1, s);
      const isMain = r % 2 === 1;
      if (p === 2) return (isMain || edges(r, s)) && tie(r + 1, r % 2 ? 1 : 0, s);
      const l = isMain ? 2 * p : 2 * p - 1;
      if (rows[r][p] !== s[l] && rows[r][p] !== s[l + 1]) return false;
      const swapped = [...s];
      [swapped[l], swapped[l + 1]] = [s[l + 1], s[l]];
      return tie(r, p + 1, s) || tie(r, p + 1, swapped);
    };
    return edges(0, strings) && tie(1, 0, strings);
  };
  return Array.from({ length: 16 }, (_, m) => [0, 1, 2, 3].map((b) => ((m >> b) & 1 ? 'B' : 'R'))).some((s) => go(0, s));
}

const sidesOf = (result: SolveResult) =>
  (result.build?.sections ?? []).map((x) => (x.type === 'stripe' ? x.side[0] : '')).join('');

const reasonsOf = (result: SolveResult) =>
  (result.build?.sections ?? [])
    .map((x) => (x.type !== 'stripe' ? '' : x.otherSide ? { required: 'R', changes: 'C' }[x.otherSide] : '-'))
    .join('');

export async function stripeTests(check: Check, run: Run) {
  const valid = async (name: string, pattern: StripedInput) => {
    const result = await run(pattern);
    const wrong = result.verdict === 'valid' ? replay(pattern, result) : result.verdict;
    check(`stripes ${name}`, wrong === '', wrong);
    return result;
  };

  // two strings of each color, one row each, all from the left
  const bands = await valid('2 blue then 2 white', striped(12, stripes('BBGG')));
  check('stripes: bands need no side change', bands.sideChanges === 0 && sidesOf(bands) === 'llll');
  check('stripes: starting strip has the bands at the left edge', bands.build?.start.slice(0, 4).join('') === 'BBGG');

  // one-row stripes in five colors repeat every 12 rows or not at all
  await valid('5 colors, 12 single rows', striped(12, stripes('RBGYPRBGYPRB')));
  const long = await run(striped(12, stripes('RBGYPRBGYPRBGYP')));
  check('stripes: row 13 cannot differ from row 1', long.verdict === 'invalid', long.verdict);
  check('stripes: no highlights are searched for', !long.conflictStripes?.length && long.conflictCells.length === 0);

  // same string straight back, where nothing else works
  const back = await valid('turn back', striped(2, stripes('RRBBR')));
  const expect = bruteForce(2, 'RRBBR');
  check('stripes: turns only as often as needed', back.sideChanges === expect?.changes && sidesOf(back) === expect?.sides);

  // against brute force: verdict, fewest changes and which sides
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let wrong = 0;
  let wrongRight = 0;
  const reasonCount = { R: 0, C: 0 };
  let counted = { valid: 0, invalid: 0, turning: 0 };
  for (let t = 0; t < 400; t++) {
    const strings = [2, 4, 6][random(3)];
    const colors = NAMES.slice(0, 2 + random(3));
    let rows = '';
    const length = 1 + random(9);
    while (rows.length < length) rows += colors[random(colors.length)].repeat(1 + random(3));
    const pattern = striped(strings, stripes(rows));
    const result = await run(pattern);
    const best = bruteForce(strings, rows);
    const rightBest = bruteForce(strings, rows, 'r');
    const right = await run({ ...pattern, preferredSide: 'right' });
    if (rightBest) {
      if (right.verdict !== 'valid' || replay(pattern, right) || right.sideChanges !== rightBest.changes ||
        sidesOf(right) !== rightBest.sides || reasonsOf(right) !== rightBest.reasons) wrongRight++;
    } else if (right.verdict !== 'invalid') wrongRight++;
    for (const letter of (best?.reasons ?? '') + (rightBest?.reasons ?? '')) {
      if (letter === 'R' || letter === 'C') reasonCount[letter]++;
    }
    if (best && result.verdict === 'valid' && reasonsOf(result) !== best.reasons) wrong++;
    if (best) {
      counted.valid++;
      if (best.changes) counted.turning++;
      if (result.verdict !== 'valid' || replay(pattern, result) || result.sideChanges !== best.changes || sidesOf(result) !== best.sides) wrong++;
    } else {
      counted.invalid++;
      if (result.verdict !== 'invalid' || result.conflictStripes?.length || result.conflictCells.length) wrong++;
    }
  }
  check('stripes: 400 random patterns agree with brute force', wrong === 0, `${wrong} differ`);
  check('stripes: the same with right preferred', wrongRight === 0, `${wrongRight} differ`);
  console.log(`stripes other-side rows: ${reasonCount.R} required, ${reasonCount.C} to save side changes`);
  console.log(`stripes brute force: ${counted.valid} valid (${counted.turning} need turns), ${counted.invalid} invalid`);

  // the preferred side only breaks ties
  const either = striped(12, stripes('BBGG'));
  const fromRight = await valid('right preferred', { ...either, preferredSide: 'right' });
  check('stripes: all rows move to the right', sidesOf(fromRight) === 'rrrr' && reasonsOf(fromRight) === '----');
  const asLeft = await run({ ...either, preferredSide: 'left' });
  check('stripes: left is the default', JSON.stringify(asLeft.build) === JSON.stringify(bands.build));

  // a mixed design: a diagonal section, four white stripe rows, then the same
  // section turned end for end and top to bottom
  const painted = (rows: string) => rows.split(' ').map((row) => [...row]);
  const diagonal = { main: painted('BWPP WPPW PPWB PWBB WBBW BBWP'), gap: painted('BBWPP WWPPW PPPWB PPWBB WWBBW BBBWP BBWPP') };
  const endForEnd = (g: string[][]) => [...g].reverse().map((row) => [...row].reverse());
  const design = striped(12, [
    { type: 'diamonds', ...diagonal },
    ...stripes('WWWW'),
    { type: 'diamonds', main: endForEnd(diagonal.main), gap: endForEnd(diagonal.gap) },
  ]);
  const mixed = await valid('diagonal, 4 white rows, diagonal turned', { ...design, palette: ['B', 'W', 'P'] });
  check(
    'stripes: side changes come before end diamonds',
    sidesOf(mixed) === 'lrrl' && mixed.sideChanges === 2 && mixed.notice.cells.length === 6,
    `${sidesOf(mixed)} ${mixed.sideChanges} ${mixed.notice.cells.length}`,
  );

  // a turn forced by the colors, given the rows before, is 'required'
  const forced = await valid('forced turn', striped(2, stripes('RB')));
  const turned = await valid('forced straight back', striped(2, stripes('RR')));
  check('stripes: RB stays left, RR is left either way', reasonsOf(forced) === '--' && sidesOf(turned) === 'll');
  const mustTurn = await valid('row that has to turn', striped(2, stripes('RBB')));
  check('stripes: a turn the colors force is required', /R/.test(reasonsOf(mustTurn)), `${sidesOf(mustTurn)} ${reasonsOf(mustTurn)}`);

  // diamonds and stripes together
  await valid('between diamond sections', striped(4, [block(2, 2, 'R'), ...stripes('RR'), block(2, 2, 'R')]));
  // seams: the half-diamonds next to a stripe never decide the verdict
  const after = striped(4, [...stripes('B'), block(2, 1, 'R')]);
  const seamed = await valid('stripe color need not be painted at the seam', after);
  check('stripes: unmatched seam corner gives a notice', seamed.notice.applies && seamed.notice.cells.some((c) => c.section === 1));
  const corner = block(2, 1, 'R') as Extract<Section, { type: 'diamonds' }>;
  corner.gap[0][0] = 'B'; // the right-hand half-diamond of the first end
  const matched = await valid('seam corner painted in the stripe color', striped(4, [...stripes('B'), corner]));
  check('stripes: a matching seam corner needs no notice', !matched.notice.applies && sidesOf(matched) === 'l');
  await valid('section end before a stripe', striped(4, [block(2, 2, 'R'), ...stripes('B')]));
  // the same two corners bind at the end of the bracelet but not at a seam:
  // two R knots, a B stripe, a G corner and a Y corner need five of four strings
  const twoCorners = block(2, 1, 'R') as Extract<Section, { type: 'diamonds' }>;
  twoCorners.gap[0][1] = 'G';
  twoCorners.gap[2][1] = 'Y';
  const bound = await run(striped(4, [...stripes('B'), twoCorners]));
  check('stripes: corners at the end of the bracelet bind', bound.verdict === 'invalid', bound.verdict);
  const free = await run(striped(4, [twoCorners, ...stripes('B')]));
  check('stripes: the same corners at a seam do not', free.verdict === 'valid' && free.notice.applies, free.verdict);
  // three colors in a row need three strings that the knots do not
  const crowded = await run(striped(4, [block(2, 1, 'R'), ...stripes('BGY')]));
  check('stripes: not enough spare strings is invalid', crowded.verdict === 'invalid', crowded.verdict);
  check('stripes: a mixed pattern gets no highlights either', !crowded.conflictStripes?.length && crowded.conflictCells.length === 0);

  // diamonds and stripes against brute force (verdict only)
  const cell = () => (random(5) ? 'R' : 'B');
  const piece = (): Section => {
    const L = 1 + random(2);
    return {
      type: 'diamonds',
      main: Array.from({ length: 2 }, () => Array.from({ length: L }, cell)),
      gap: Array.from({ length: 3 }, () => Array.from({ length: L + 1 }, cell)),
    };
  };
  let differ = 0;
  let found = 0;
  let badReason = 0;
  const seen = { required: 0, changes: 0 };
  let wrongSides = 0;
  for (let t = 0; t < 600; t++) {
    const sections: Section[] = [piece(), ...stripes(random(2) ? 'R' : 'RB'.slice(random(2))), ...(random(2) ? [piece()] : [])];
    const pattern = striped(4, sections);
    const result = await run(pattern);
    const possible = bruteMixed(sections);
    if (possible) found++;
    if (result.verdict !== (possible ? 'valid' : 'invalid') || (possible && replay(pattern, result))) differ++;
    // 'required': no build has that row on the preferred side with the rows
    // before it as chosen
    for (const preferredSide of ['left', 'right'] as const) {
      const built = preferredSide === 'left' ? result : await run({ ...pattern, preferredSide });
      // sides: fewest changes, then preferred earliest, whatever the end paint
      if (possible) {
        const at = sections.flatMap((x, i) => (x.type === 'stripe' ? [i] : []));
        const all = Array.from({ length: 1 << at.length }, (_, m) =>
          at.map((_, j): Side => ((m >> (at.length - 1 - j)) & 1 ? 'right' : 'left')),
        ).filter((sides) => bruteMixed(sections, new Map(at.map((s, j) => [s, sides[j]]))));
        const score = (sides: Side[]) =>
          `${sides.filter((s, j) => j > 0 && s !== sides[j - 1]).length}${sides.map((s) => (s === preferredSide ? 0 : 1)).join('')}`;
        const best = all.map((sides) => ({ sides, score: score(sides) })).sort((a, b) => a.score.localeCompare(b.score))[0];
        if (sidesOf(built) !== best.sides.map((s) => s[0]).join('')) wrongSides++;
      }
      const earlier = new Map<number, Side>();
      for (const part of built.build?.sections ?? []) {
        if (part.type !== 'stripe') continue;
        const before = new Map(earlier);
        earlier.set(part.section, part.side);
        if ((part.side === preferredSide) !== (part.otherSide === undefined)) badReason++;
        if (part.side === preferredSide) continue;
        if (part.otherSide) seen[part.otherSide]++;
        const could = bruteMixed(sections, before.set(part.section, preferredSide));
        if ((part.otherSide === 'required') === could) badReason++;
      }
    }
  }
  check('stripes: end paint never decides a side', wrongSides === 0, `${wrongSides} differ`);
  check('stripes: reasons agree with brute force', badReason === 0 && seen.required > 0, `${badReason} wrong, ${seen.required} required`);
  console.log(`stripes mixed other-side rows: ${seen.required} required, ${seen.changes} to save side changes`);
  check('stripes: 600 mixed patterns agree with brute force', differ === 0, `${differ} differ`);
  console.log(`stripes mixed brute force: ${found} valid, ${600 - found} invalid`);

  // a plain pattern given as one section gets the same verdict
  const one = await valid('one diamond section', striped(6, [block(3, 4, 'R')]));
  check('stripes: no side changes without stripes', one.sideChanges === undefined);

  // deterministic
  const again = await run(striped(2, stripes('RRBBR')));
  check('stripes: same pattern, same build', JSON.stringify(again.build) === JSON.stringify(back.build));

  // input that makes no sense is refused, and unfinished is not solved
  const refused = async (pattern: StripedInput) => run(pattern).then(() => false, () => true);
  check('stripes: touching diamond sections refused', await refused(striped(4, [block(2, 1, 'R'), block(2, 1, 'R')])));
  check('stripes: wrong width refused', await refused(striped(6, [block(2, 1, 'R')])));
  check('stripes: odd string count refused', await refused(striped(3, stripes('R'))));
  const unfinished = await checkBuildability({ strings: 4, sections: [{ type: 'stripe', color: null }] }, NAMES);
  check('stripes: unpainted stripe is not solved', unfinished.verdict === 'unresolved' && unfinished.reason === undefined);

  // size
  const big = await valid('100 rows on 16 strings', striped(16, stripes('RRRBBBGGG'.repeat(11) + 'R')));
  console.log(`stripes: 100 rows on 16 strings in ${big.seconds}s with ${big.sideChanges} side changes`);

  // stored stripes: cleaned on load, kept by copies and column changes
  const stored = [{ after: 9, color: 'R' }, { after: 1, color: null }, { after: -2, color: 'B' }, { after: 1, color: 'G' }, { after: 0.5, color: 'R' }, null, 'x'];
  check(
    'stripes: stored data is cleaned and ordered',
    JSON.stringify(normalizeStripes(stored, 3)) ===
      JSON.stringify([{ after: 0, color: 'B' }, { after: 1, color: null }, { after: 1, color: 'G' }, { after: 3, color: 'R' }]),
  );
  check('stripes: anything else loads as none', normalizeStripes(null, 3).length === 0 && !('stripes' in stripesField([])));
  const grid = { ...createDualGrid(2, 3), stripes: [{ after: 0, color: 'R' }, { after: 3, color: 'B' }] };
  const copy = snapshotGrid(grid);
  copy.stripes![0].color = 'G';
  check('stripes: a snapshot is its own copy', grid.stripes[0].color === 'R' && copy.stripes!.length === 2);
  check('stripes: a plain snapshot has no stripes field', !('stripes' in snapshotGrid(createDualGrid(2, 3))));
  const places = (x?: { after: number }[]) => x?.map((y) => y.after).join();
  check('stripes: column added or removed at the left', places(shiftStripes(grid, 1)) === '1,4' && places(shiftStripes(grid, -1)) === '0,2');
  check('stripes: column removed at the right', places(clampStripes(grid, 2)) === '0,2');

  // an edited grid cut at its stripes
  const edited = { ...createDualGrid(2, 4), stripes: [{ after: 0, color: 'R' }, { after: 3, color: 'R' }, { after: 3, color: 'R' }] };
  edited.main = edited.main.map((row) => row.map(() => 'R'));
  edited.gap = edited.gap.map((row) => row.map(() => 'R'));
  const cut = toSolverGrids(edited);
  const parts = 'sections' in cut.grids ? cut.grids.sections : [];
  check('stripes: grid cut into sections', parts.map((x) => (x.type === 'stripe' ? 's' : x.main[0].length)).join() === 's,3,s,s,1');
  check('stripes: both sides of a cut share the gap column', parts.length === 5 &&
    (parts[1] as any).gap[0].length === 4 && (parts[4] as any).gap[0].length === 2 && cut.offsets.join() === '0,0,3,3,3');
  check('stripes: a plain grid is not cut', !('sections' in toSolverGrids(createDualGrid(2, 2)).grids));
  const moved = toStoredCells(
    { verdict: 'invalid', conflictCells: [{ grid: 'gap', row: 0, col: 3, section: 1 }, { grid: 'gap', row: 0, col: 0, section: 4 }], notice: { applies: false, cells: [] }, build: null, seconds: 0 },
    cut.offsets,
  );
  check('stripes: cells map back to the grid, once each', moved.conflictCells.length === 1 && moved.conflictCells[0].col === 3);
  const onlyStripes = { main: [[], []], gap: [[null], [null], [null]], stripes: [{ after: 0, color: 'R' }, { after: 0, color: null }] };
  check('stripes: only stripes count when there are no columns', unpaintedCount(onlyStripes) === 1);

  // row messages
  const colored = (rows: string) => ({ main: [[]], gap: [[null], [null]], stripes: [...rows].map((color) => ({ after: 0, color })) });
  const forcedGrid = colored('RBB');
  const forcedRun = await run({ ...(toSolverGrids(forcedGrid).grids as any), palette: NAMES });
  const said = stripeMessages(forcedGrid, forcedRun);
  check('stripes: a forced turn says the pattern requires it',
    said.length > 0 && said.every((m) => /^Row \d+ starts on the right(: the pattern requires it\.| to avoid extra side changes\.)$/.test(m.text)) &&
    said.some((m) => m.text.endsWith('requires it.')), JSON.stringify(said));
  const numbered = stripeMessages(
    { ...edited, stripes: [{ after: 3, color: 'R' }] },
    { verdict: 'valid', conflictCells: [], notice: { applies: false, cells: [] }, seconds: 0,
      build: { start: [], edges: [], sections: [{ type: 'diamonds', section: 0, edges: [] }, { type: 'stripe', section: 1, side: 'right', color: 'R', before: [], after: [], otherSide: 'changes' }] } },
  );
  check('stripes: rows are numbered through the diamond sections', numbered[0]?.text === 'Row 6 starts on the right to avoid extra side changes.', JSON.stringify(numbered));

  // the saved build
  for (const [label, grid] of [['plain', { main: edited.main, gap: edited.gap }], ['striped', edited]] as const) {
    const answer = await run({ ...(toSolverGrids(grid).grids as any), palette: NAMES });
    const snapshot = snapshotOf(grid, answer, 'left');
    const back = snapshot && snapshotResult(readSnapshot(JSON.parse(JSON.stringify(snapshot)))!);
    check(`snapshot: ${label} build comes back unchanged`, !!back && JSON.stringify(back.build) === JSON.stringify(answer.build) &&
      JSON.stringify(back.notice) === JSON.stringify(answer.notice) && back.sideChanges === answer.sideChanges, answer.verdict);
  }
  const print = patternFingerprint(edited);
  const repainted = snapshotGrid(edited);
  repainted.stripes![0].color = 'B';
  check('snapshot: fingerprint follows the painting', patternFingerprint(snapshotGrid(edited)) === print && patternFingerprint(repainted) !== print);
  await keptBuilds(check, run);

  // a pattern that is all stripes has no length in diamonds to show
  const single = [{ after: 0, color: 'R' }];
  check('size label: diamonds', sizeLabel(40, 6) === '40 x 6' && sizeLabel(40, 6, single) === '40 x 6');
  check('size label: stripes only', sizeLabel(0, 6, [...single, ...single]) === '2 stripes, 12 strings' && sizeLabel(0, 6, single) === '1 stripe, 12 strings');

  await goldenStripes(check, valid);
}

// A grid painted by tying random knots, so it can always be built.
export function tied(width: number, length: number, seed: number): DualGrid {
  let state = seed;
  const rand = (n: number) => (state = (Math.imul(state, 48271) >>> 0) % 2147483647 || 1) % n;
  const strings = Array.from({ length: 2 * width }, () => 'RBG'[rand(3)]);
  const main = Array.from({ length: width }, () => new Array<string>(length));
  const gap = Array.from({ length: width + 1 }, () => new Array<string>(length + 1));
  for (let r = 0; r <= 2 * length; r++) {
    const col = r >> 1;
    const isMain = r % 2 === 1;
    for (let p = isMain ? 0 : 1; p < width; p++) {
      const left = isMain ? 2 * p : 2 * p - 1;
      (isMain ? main : gap)[(isMain ? width - 1 : width) - p][col] = strings[left + rand(2)];
      if (r > 0 && r < 2 * length && rand(2)) [strings[left], strings[left + 1]] = [strings[left + 1], strings[left]];
    }
    if (!isMain) {
      gap[width][col] = strings[0];
      gap[0][col] = strings[2 * width - 1];
    }
  }
  return { main, gap };
}

// What Build Center does with a saved build when the painting has changed.
async function keptBuilds(check: Check, run: (p: any) => Promise<SolveResult>) {
  const solve = (grid: DualGrid) => run({ ...toSolverGrids(grid).grids, palette: NAMES });
  const snap = async (grid: DualGrid) => snapshotOf(grid, await solve(grid), 'left')!;
  const recolor = (grid: DualGrid, to: Record<string, string>): DualGrid => {
    const color = (c: string | null) => (c == null ? c : to[c] ?? c);
    return {
      main: grid.main.map((row) => row.map(color)),
      gap: grid.gap.map((row) => row.map(color)),
      ...(grid.stripes && { stripes: grid.stripes.map((s) => ({ after: s.after, color: color(s.color) })) }),
    };
  };
  const grid = tied(4, 6, 7);
  const saved = await snap(grid);
  check('kept: the saved painting comes back', JSON.stringify(paintedAs(saved)) === JSON.stringify(grid));

  const newColor = carryOver(saved, recolor(grid, { R: 'Y' }));
  check('kept: a recolor is the same build', !!newColor &&
    JSON.stringify(snapshotResult(newColor).build!.start) === JSON.stringify(snapshotResult(saved).build!.start.map((c) => (c === 'R' ? 'Y' : c))) &&
    newColor.fingerprint === patternFingerprint(recolor(grid, { R: 'Y' })));
  check('kept: exchanging two colors is the same build', !!carryOver(saved, recolor(grid, { R: 'B', B: 'R' })));
  check('kept: merging two colors is not', carryOver(saved, recolor(grid, { R: 'B' })) === null);

  const oneKnot = recolor(grid, {});
  oneKnot.main[1][2] = oneKnot.main[1][2] === 'R' ? 'B' : 'R';
  check('kept: repainting one knot is not', carryOver(saved, oneKnot) === null);
  const wider = { main: grid.main.map((r) => [...r, 'R']), gap: grid.gap.map((r) => [...r, 'R']) };
  check('kept: a longer pattern is not', carryOver(saved, wider) === null);

  const end = recolor(grid, {});
  end.gap[2][0] = 'Y'; // an end half-diamond no string has
  const ends = carryOver(saved, end);
  check('kept: repainting an end half-diamond is the same build, with a notice', !!ends && ends.notice.applies &&
    JSON.stringify(ends.notice.cells) === JSON.stringify([{ grid: 'gap', row: 2, col: 0 }]) &&
    JSON.stringify(snapshotResult(ends).build) === JSON.stringify(snapshotResult(saved).build), JSON.stringify(ends?.notice));
  check('kept: painting it back clears the notice', !!ends && carryOver(ends, grid)?.notice.applies === false);
  const doubted = { ...saved, notice: { applies: true, cells: [], unproven: true as const } };
  check('kept: an unproven notice stays unproven', snapshotResult(doubted).notice.unproven === true &&
    carryOver(doubted, end)?.notice.unproven === true);
  check('kept: no unproven flag without a notice', carryOver(doubted, grid)?.notice.unproven === undefined);

  // wherever the old build is carried over, the new painting can be built and the
  // notice is no longer than a new solve needs
  let carriedOver = 0;
  let bad = 0;
  for (let seed = 1; seed <= 150; seed++) {
    const g = tied(3, 3, seed);
    const s = await snap(g);
    const e = recolor(g, {});
    const target = seed % 2 ? e.gap : e.main;
    target[seed % target.length][seed % target[0].length] = 'RBG'[seed % 3];
    const c = carryOver(s, e);
    if (!c) continue;
    carriedOver++;
    const fresh = await solve(e);
    if (fresh.verdict !== 'valid' || fresh.notice.cells.length > c.notice.cells.length) bad++;
  }
  check('kept: carried builds agree with a new solve', bad === 0 && carriedOver > 0, `${bad} of ${carriedOver}`);

  const striped = { ...tied(2, 2, 3), stripes: [{ after: 2, color: 'R' }] };
  const half = await solve(striped);
  if (half.verdict === 'valid') {
    const s = snapshotOf(striped, half, 'left')!;
    check('kept: a striped recolor is the same build', !!carryOver(s, recolor(striped, { R: 'Y' })));
  }
  const rows = { main: [[], []], gap: [[null], [null], [null]], stripes: [...'RRBB'].map((color) => ({ after: 0, color })) };
  const s = await snap(rows);
  check('kept: stripe rows recolored are the same build', !!carryOver(s, recolor(rows, { B: 'G' })));
  check('kept: one stripe changed is not', carryOver(s, { ...rows, stripes: [...'RRBR'].map((color) => ({ after: 0, color })) }) === null);

  const act = (cloud: typeof saved | null, local: typeof saved | null, now: DualGrid, marks: number) =>
    decideSnapshot(cloud, local, now, marks).action;
  const stale = { ...saved, fingerprint: 'old' };
  check('snapshot: a matching copy is used',
    act(saved, stale, grid, 3) === 'use' && act(stale, saved, grid, 3) === 'use' && act(null, saved, grid, 0) === 'use');
  check('snapshot: a different build asks only with marked rows',
    act(saved, null, oneKnot, 1) === 'ask' && act(null, saved, oneKnot, 1) === 'ask' && act(saved, null, oneKnot, 0) === 'solve');
  check('snapshot: a recolor does not ask', act(saved, null, recolor(grid, { R: 'Y' }), 2) === 'use');
  const keptFor = { ...saved, keptFor: patternFingerprint(oneKnot) };
  check('snapshot: a kept build is not asked about again', act(keptFor, null, oneKnot, 2) === 'use' && act(keptFor, null, oneKnot, 0) === 'solve');
  check('snapshot: a further change asks again', act(keptFor, null, wider, 2) === 'ask');
  check('snapshot: a build already in progress gets one', act(null, null, grid, 4) === 'solve');
  check('snapshot: other stored data is ignored', readSnapshot({ v: 2 }) === null && readSnapshot(null) === null);
}

// Stripe versions of saved patterns #2, #17 and #19: each painted instruction
// row entered as one stripe row. Built from the golden file, never committed.
async function goldenStripes(check: Check, valid: (name: string, p: StripedInput) => Promise<SolveResult>) {
  const data = (globalThis as any).SOLVER_GOLDEN;
  if (!data) return console.log('SKIP stripe versions of golden patterns: no golden file');
  const fewest: Record<number, number> = { 2: 46, 17: 5, 19: 8 }; // as found by a separate CP-SAT script
  for (const p of data.patterns) {
    const changes = fewest[p.display_number];
    if (changes === undefined) continue;
    const rows = rawRows(p).slice(1, -1);
    check(`stripes golden #${p.display_number}: every row solid`, rows.every((row) => new Set(row).size === 1));
    const pattern: StripedInput = {
      strings: 2 * p.main.length,
      sections: rows.map((row) => ({ type: 'stripe', color: row[0] })),
      palette: p.palette,
    };
    const result = await valid(`golden #${p.display_number} as stripes`, pattern);
    check(`stripes golden #${p.display_number}: fewest side changes`, result.sideChanges === changes, `${result.sideChanges}`);
    console.log(`stripes golden #${p.display_number}: ${rows.length} rows, ${result.sideChanges} side changes, ${result.seconds}s`);
  }
}
