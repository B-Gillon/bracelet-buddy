// Set 2: stripe rows, mixed patterns, turn-backs and seam half-diamonds.
import { checkChoice } from './brute.mjs';
import { changes, checkBuild, classify } from './check.mjs';
import { generateStriped, random, randomStriped, STRIPE_WIDTHS, tiedShape } from './generator.mjs';
import { KIND } from './harness.mjs';
import { paintedColors } from './simulator.mjs';
import { stripeSelfTest } from './stripes.selftest.mjs';

const size = (p) => `${p.strings} strings, ${p.knotRows} rows, ${p.kind}, ${p.stripes} stripe(s)`;

// Against the generator's own build, which is one valid build: the solver may
// not need more side changes, and with as many it may not do worse for the
// preferred side.
function choiceBound(sides, generated, preferred) {
  if (changes(sides) > changes(generated)) return `${changes(sides)} side changes; a build with ${changes(generated)} exists`;
  if (changes(sides) < changes(generated)) return '';
  const rank = (list) => list.map((s) => (s === preferred ? 0 : 1)).join('');
  return rank(sides) > rank(generated) ? `sides ${sides.join()}; ${generated.join()} is preferred and also works` : '';
}
const sidesOf = (result) => result.build?.sections?.filter((x) => x.type === 'stripe').map((x) => x.side) ?? [];

export async function set2(args, { log, solve, direct }) {
  const options = { widths: STRIPE_WIDTHS, maxRows: args['max-rows'] };
  const single = args.seed !== null;
  let problems = 0;

  if (!single) {
    log();
    log('1. Checker self-test (does the checker catch mistakes?)');
    problems += await stripeSelfTest(log, direct);
  }

  const seeds = single ? [args.seed] : Array.from({ length: args.count }, (_, i) => args.first + i);
  const patterns = [];
  const failures = [];
  let passed = 0;
  const count = { 'stripes only': 0, mixed: 0, turnBack: 0, needsTurn: 0, seams: 0, scrambled: 0, notices: 0 };
  const side = { checked: 0, same: 0, differ: 0, wrong: [] };
  for (const seed of seeds) {
    const pattern = generateStriped(seed, options);
    patterns.push(pattern);
    count[pattern.kind]++;
    if (pattern.turnBacks) count.turnBack++;
    if (pattern.seams) count.seams++;
    if (pattern.scrambled) count.scrambled++;

    const result = await solve(pattern.painting, 'left');
    let { outcome, detail } = classify(pattern.painting, result, 'left');
    if (outcome === 'ok') {
      const bound = choiceBound(sidesOf(result), pattern.sides, 'left');
      if (bound) [outcome, detail] = ['wrong claim', bound];
    }
    if (outcome === 'ok') passed++;
    else failures.push({ seed, outcome, detail, pattern });
    if (result.sideChanges) count.needsTurn++;
    if (result.notice?.applies) count.notices++;

    // the same pattern with the preferred side set to right
    const other = await solve(pattern.painting, 'right');
    let wrong = classify(pattern.painting, other, 'right');
    let problem = wrong.outcome === 'ok' ? choiceBound(sidesOf(other), pattern.sides, 'right') : `${KIND[wrong.outcome]}. ${wrong.detail}`;
    if (!problem && result.verdict === 'valid' && other.sideChanges !== result.sideChanges) {
      problem = `${result.sideChanges} side changes preferring left, ${other.sideChanges} preferring right`;
    }
    side.checked++;
    if (problem) side.wrong.push(`seed ${seed} (${size(pattern)}): ${problem}`);
    else if (sidesOf(other).join() === sidesOf(result).join()) side.same++;
    else side.differ++;

    if (single) {
      log();
      log(`Seed ${seed}: ${size(pattern)}${pattern.scrambled ? ', seams and ends repainted' : ''}`);
      log(`  solver: ${result.verdict}${result.reason ? ` (${result.reason})` : ''}`);
      log(`  painting: ${JSON.stringify(pattern.painting)}`);
      log(`  generator's build: ${JSON.stringify(pattern.build)}`);
      log(`  solver's sides, preferring left: ${sidesOf(result).join(' ')}; preferring right: ${sidesOf(other).join(' ')}`);
    }
  }
  problems += failures.length + side.wrong.length;

  log();
  log('2. Generated patterns (buildable by definition), preferred side left');
  log(`  seeds: ${single ? args.seed : `${args.first} to ${args.first + args.count - 1}`}`);
  log(`  total: ${patterns.length} (stripes only ${count['stripes only']}, mixed ${count.mixed})`);
  log(`  strings: ${[...new Set(patterns.map((p) => p.strings))].sort((a, b) => a - b).join(', ')}`);
  log(`  rows: ${Math.min(...patterns.map((p) => p.knotRows))} to ${Math.max(...patterns.map((p) => p.knotRows))}`);
  log(`  with seams: ${count.seams}; seams and ends repainted at random: ${count.scrambled}`);
  log(`  generator's build turns back: ${count.turnBack}; solver's build turns back: ${count.needsTurn}; solver raised a notice: ${count.notices}`);
  log(`  passed (valid, the simulator tied the build, sides and notice consistent): ${passed}`);
  log(`  failed: ${failures.length}`);
  for (const [kind, name] of Object.entries(KIND)) log(`    ${name}: ${failures.filter((f) => f.outcome === kind).length}`);
  for (const f of failures) log(`    FAILED seed ${f.seed} (${size(f.pattern)}): ${KIND[f.outcome]}. ${f.detail}`);

  log();
  log('3. Preferred side setting, checked separately (same patterns, preferring right)');
  log(`  checked: ${side.checked}`);
  log(`  same sides as preferring left: ${side.same}; different sides: ${side.differ}`);
  log(`  failed: ${side.wrong.length}`);
  for (const line of side.wrong) log(`    FAILED ${line}`);

  if (!single && args.brute === 'yes') problems += await bruteSet2(log, direct);

  if (!single && args.random > 0) {
    log();
    log('5. Random paintings: NOT INDEPENDENTLY VERIFIED (not known to be buildable)');
    const counts = {};
    const notes = [];
    for (let i = 0; i < args.random; i++) {
      const seed = args.first + i;
      const pattern = randomStriped(seed, options);
      const { outcome, detail } = classify(pattern.painting, await solve(pattern.painting, 'left'));
      const fine = outcome === 'ok' || outcome === 'rejected';
      const label = outcome === 'ok' ? 'valid (simulator tied the build)' : outcome === 'rejected' ? 'invalid (unconfirmed)' : KIND[outcome];
      counts[label] = (counts[label] ?? 0) + 1;
      if (!fine) problems++;
      notes.push(`    random seed ${seed} (${size(pattern)}): ${label}${fine ? '' : `. ${detail}`}`);
      patterns.push({ ...pattern, randomPainting: true });
    }
    log(`  total: ${args.random}`);
    for (const [label, n] of Object.entries(counts)) log(`  ${label}: ${n}`);
    for (const line of notes.slice(0, 20)) log(line);
    if (notes.length > 20) log(`    ... ${notes.length - 20} more in the saved patterns file`);
  }

  return { problems, patterns };
}

// Shapes are written as a list: 0 is a stripe row, a number is a diamond
// section with that many columns.
const name = (strings, shape) => `${strings} strings, ${shape.map((L) => (L ? `diamonds(${L})` : 'stripe')).join(' + ')}`;

function paint(strings, shape, next) {
  const N = strings / 2;
  const grid = (rows, cols) => Array.from({ length: rows }, () => Array.from({ length: cols }, next));
  return {
    strings,
    sections: shape.map((L) => (L ? { type: 'diamonds', main: grid(N, L), gap: grid(N + 1, L + 1) } : { type: 'stripe', color: next() })),
  };
}
const cellsIn = (strings, shape) =>
  shape.reduce((n, L) => n + (L ? (strings / 2) * L + (strings / 2 + 1) * (L + 1) : 1), 0);

async function bruteSet2(log, direct) {
  log();
  log('4. Brute force on small patterns (verdict, build, side changes, sides, reasons, notice)');
  log('   every pattern is checked preferring left and preferring right');
  const tally = { checked: 0, invalid: 0, valid: 0, turns: 0, notices: 0, wrong: [] };
  const compare = async (label, painting) => {
    for (const preferred of ['left', 'right']) {
      const result = await direct(painting, preferred);
      tally.checked++;
      if (result.verdict === 'invalid') tally.invalid++;
      if (result.verdict === 'valid') tally.valid++;
      if (result.sideChanges) tally.turns++;
      if (result.notice?.applies) tally.notices++;
      const problem =
        (result.verdict === 'valid' && checkBuild(painting, result.build)) || checkChoice(painting, result, preferred);
      if (problem) tally.wrong.push(`${label}, preferring ${preferred}: ${problem} ${JSON.stringify(painting)}`);
    }
  };
  const group = async (title, run) => {
    const before = { ...tally };
    const wrong = tally.wrong.length;
    await run();
    log(`  ${title}`);
    log(
      `    ${tally.checked - before.checked} answers: ${tally.invalid - before.invalid} "invalid", ${tally.valid - before.valid} "valid", ` +
        `${tally.turns - before.turns} with turn-backs, ${tally.notices - before.notices} with notice, ${tally.wrong.length - wrong} disagreements`,
    );
  };
  const every = async (strings, shape, k) => {
    const cells = cellsIn(strings, shape);
    await group(`all paintings: ${name(strings, shape)}, ${k} colors`, async () => {
      for (let n = 0; n < k ** cells; n++) {
        let rest = n;
        await compare(`painting ${n}`, paint(strings, shape, () => {
          const c = `c${(rest % k) + 1}`;
          rest = Math.floor(rest / k);
          return c;
        }));
      }
    });
  };
  const stripes = (n) => Array(n).fill(0);
  await every(4, stripes(7), 3);
  await every(6, stripes(6), 3);
  await every(4, [1, 0], 2);
  await every(4, [0, 1], 2);
  await every(4, [0, 1, 0], 2);

  // Larger shapes: random paintings, and tieable ones with one cell changed.
  const shapes = [
    [4, [1, 0]], [4, [0, 1, 0]], [4, [1, 0, 1]], [4, [2, 0, 0, 1]],
    [6, [1, 0, 1]], [6, [0, 2, 0]], [6, [2, 0, 0, 2]],
  ];
  for (const [strings, shape] of shapes) {
    await group(`600 samples: ${name(strings, shape)}`, async () => {
      const rng = random(strings * 1000 + shape.length * 17 + shape[0]);
      for (let done = 0; done < 600; done++) {
        const next = () => rng.pick(['c1', 'c2', 'c3']);
        let painting = paint(strings, shape, next);
        if (done % 3 !== 0) painting = tiedSample(strings, shape, rng, done % 3 === 2);
        await compare(`sample ${done}`, painting);
      }
    });
  }
  log(`  total: ${tally.checked} answers, ${tally.invalid} "invalid" verdicts, ${tally.wrong.length} disagreements`);
  for (const line of tally.wrong.slice(0, 10)) log(`    FAILED ${line}`);
  return tally.wrong.length;
}

// A tieable pattern of a given shape in three colors, optionally with one cell
// or stripe then changed.
function tiedSample(strings, shape, rng, change) {
  const painting = tiedShape(strings, shape, rng);
  if (change) {
    const colors = [...paintedColors(painting)];
    const section = rng.pick(painting.sections);
    if (section.type === 'stripe') section.color = rng.pick(colors);
    else {
      const line = rng.pick(rng.pick([section.main, section.gap]));
      line[rng.int(0, line.length - 1)] = rng.pick(colors);
    }
  }
  return painting;
}
