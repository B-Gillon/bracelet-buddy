// Tests for stripe rows. Run with the rest:  npm run test:solver
// The brute force and the checker below share no code with the solver.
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
// among those, 'left' as early as possible. null when nothing works.
function bruteForce(strings: number, rows: string) {
  let best: { changes: number; sides: string } | null = null;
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
    const changes = [...text].filter((s, i) => i > 0 && s !== text[i - 1]).length;
    if (!best || changes < best.changes) best = { changes, sides: text }; // 'l' sorts first
  }
  return best;
}

// Any start, any knot choices, any sides: can the sections be tied on 4 strings?
// End middle half-diamonds are not looked at, nor anything in an end at a seam.
function bruteMixed(sections: Section[]): boolean {
  const go = (i: number, strings: string[]): boolean => {
    if (i === sections.length) return true;
    const section = sections[i];
    if (section.type === 'stripe') {
      return (
        (strings[0] === section.color && go(i + 1, [...strings.slice(1), strings[0]])) ||
        (strings[3] === section.color && go(i + 1, [strings[3], ...strings.slice(0, 3)]))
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
  check('stripes: conflict names the stripes', (long.conflictStripes?.length ?? 0) >= 2 && long.conflictCells.length === 0);

  // same string straight back, where nothing else works
  const back = await valid('turn back', striped(2, stripes('RRBBR')));
  const expect = bruteForce(2, 'RRBBR');
  check('stripes: turns only as often as needed', back.sideChanges === expect?.changes && sidesOf(back) === expect?.sides);

  // against brute force: verdict, fewest changes and which sides
  let seed = 7;
  const random = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
  let wrong = 0;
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
    if (best) {
      counted.valid++;
      if (best.changes) counted.turning++;
      if (result.verdict !== 'valid' || replay(pattern, result) || result.sideChanges !== best.changes || sidesOf(result) !== best.sides) wrong++;
    } else {
      counted.invalid++;
      if (result.verdict !== 'invalid' || !result.conflictStripes?.length) wrong++;
    }
  }
  check('stripes: 400 random patterns agree with brute force', wrong === 0, `${wrong} differ`);
  console.log(`stripes brute force: ${counted.valid} valid (${counted.turning} need turns), ${counted.invalid} invalid`);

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
  check('stripes: conflict names stripes and cells', (crowded.conflictStripes?.length ?? 0) > 0 && crowded.conflictCells.some((c) => c.section === 0));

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
  for (let t = 0; t < 600; t++) {
    const sections: Section[] = [piece(), ...stripes(random(2) ? 'R' : 'RB'.slice(random(2))), ...(random(2) ? [piece()] : [])];
    const pattern = striped(4, sections);
    const result = await run(pattern);
    const possible = bruteMixed(sections);
    if (possible) found++;
    if (result.verdict !== (possible ? 'valid' : 'invalid') || (possible && replay(pattern, result))) differ++;
  }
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

  await goldenStripes(check, valid);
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
