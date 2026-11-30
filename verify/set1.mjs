// Set 1: plain diamond patterns.
import { checkChoice } from './brute.mjs';
import { checkBuild, classify } from './check.mjs';
import { selfTest } from './checker.selftest.mjs';
import { generate, PLAIN_WIDTHS, random, randomPainting } from './generator.mjs';
import { KIND } from './harness.mjs';
import { paintedColors } from './simulator.mjs';

const size = (p) => `${p.strings} strings, ${p.knotRows} knot rows`;

export async function set1(args, { log, solve, direct }) {
  const options = { widths: PLAIN_WIDTHS, maxRows: args['max-rows'] };
  const single = args.seed !== null;
  let problems = 0;

  if (!single) {
    log();
    log('1. Checker self-test (does the checker catch mistakes?)');
    problems += selfTest(options, log);
  }

  // Generated patterns: buildable by definition.
  const seeds = single ? [args.seed] : Array.from({ length: args.count }, (_, i) => args.first + i);
  const patterns = [];
  const failures = [];
  let passed = 0;
  const widths = {};
  for (const seed of seeds) {
    const pattern = generate(seed, options);
    patterns.push(pattern);
    widths[pattern.strings / 2] = (widths[pattern.strings / 2] ?? 0) + 1;
    const result = await solve(pattern.painting);
    let { outcome, detail } = classify(pattern.painting, result);
    // the generator's own build matches every end half-diamond
    if (outcome === 'ok' && result.notice.applies) [outcome, detail] = ['wrong claim', 'notice raised, but a build matches every end'];
    if (outcome === 'ok') passed++;
    else failures.push({ seed, outcome, detail, pattern });
    if (single) {
      log();
      log(`Seed ${seed}: ${size(pattern)}`);
      log(`  solver: ${result.verdict}${result.reason ? ` (${result.reason})` : ''}`);
      log(`  painting: ${JSON.stringify(pattern.painting)}`);
      log(`  generator's build: ${JSON.stringify(pattern.build)}`);
      if (result.build) log(`  solver's start strings: ${result.build.start.join(' ')}`);
    }
  }
  problems += failures.length;

  log();
  log('2. Generated patterns (buildable by definition)');
  log(`  seeds: ${single ? args.seed : `${args.first} to ${args.first + args.count - 1}`}`);
  log(`  total: ${patterns.length}`);
  log(`  by width (strings = 2 x width): ${Object.entries(widths).map(([w, n]) => `width ${w}: ${n}`).join(', ')}`);
  log(`  knot rows: ${Math.min(...patterns.map((p) => p.knotRows))} to ${Math.max(...patterns.map((p) => p.knotRows))}`);
  log(`  passed (valid, the simulator tied the build, no false notice): ${passed}`);
  log(`  failed: ${failures.length}`);
  for (const [kind, name] of Object.entries(KIND)) log(`    ${name}: ${failures.filter((f) => f.outcome === kind).length}`);
  for (const f of failures) log(`    FAILED seed ${f.seed} (${size(f.pattern)}): ${KIND[f.outcome]}. ${f.detail}`);

  if (!single && args.brute === 'yes') {
    log();
    log('3. Brute force on the smallest patterns (verdict, build and end notice)');
    const grid = (rows, cols, next) => Array.from({ length: rows }, () => Array.from({ length: cols }, next));
    const tally = { checked: 0, invalid: 0, valid: 0, notices: 0, wrong: [] };
    const compare = async (label, painting) => {
      const result = await direct(painting);
      tally.checked++;
      if (result.verdict === 'invalid') tally.invalid++;
      if (result.verdict === 'valid') tally.valid++;
      if (result.notice?.applies) tally.notices++;
      const problem = (result.verdict === 'valid' && checkBuild(painting, result.build)) || checkChoice(painting, result);
      if (problem) tally.wrong.push(`${label}: ${problem} ${JSON.stringify(painting)}`);
    };
    const group = async (name, run) => {
      const before = { ...tally };
      const wrong = tally.wrong.length;
      await run();
      log(
        `  ${name}: ${tally.checked - before.checked} checked, ${tally.invalid - before.invalid} "invalid", ` +
          `${tally.valid - before.valid} "valid", ${tally.notices - before.notices} with notice, ${tally.wrong.length - wrong} disagreements`,
      );
    };
    // every possible painting
    for (const [N, L, k] of [[2, 1, 3], [2, 2, 2], [3, 1, 2]]) {
      const cells = N * L + (N + 1) * (L + 1);
      await group(`all paintings, width ${N}, ${2 * L - 1} knot row(s), ${k} colors`, async () => {
        for (let n = 0; n < k ** cells; n++) {
          let rest = n;
          const next = () => {
            const c = `c${(rest % k) + 1}`;
            rest = Math.floor(rest / k);
            return c;
          };
          await compare(`painting ${n}`, { main: grid(N, L, next), gap: grid(N + 1, L + 1, next) });
        }
      });
    }
    // samples one size up: random paintings, and tieable ones with one cell changed
    for (const [N, L] of [[2, 3], [3, 2], [3, 3]]) {
      await group(`2000 samples, width ${N}, ${2 * L - 1} knot rows`, async () => {
        const sample = { widths: [N], maxRows: 2 * L - 1 };
        for (let seed = 1, done = 0; done < 2000; seed++) {
          const rng = random(seed * 31 + N * 7 + L);
          let painting;
          if (done % 2 === 0) {
            const next = () => rng.pick(['c1', 'c2', 'c3']);
            painting = { main: grid(N, L, next), gap: grid(N + 1, L + 1, next) };
          } else {
            const g = generate(seed, sample);
            if (g.columns !== L || paintedColors(g.painting).size > 3) continue;
            painting = g.painting;
            const name = rng.pick(['main', 'gap']);
            const line = rng.pick(painting[name]);
            line[rng.int(0, line.length - 1)] = rng.pick([...paintedColors(painting)]);
          }
          done++;
          await compare(`sample seed ${seed}`, painting);
        }
      });
    }
    log(`  total: ${tally.checked} checked, ${tally.invalid} "invalid" verdicts, ${tally.wrong.length} disagreements`);
    for (const line of tally.wrong.slice(0, 10)) log(`    FAILED ${line}`);
    problems += tally.wrong.length;
  }

  if (!single && args.random > 0) {
    log();
    log('4. Random paintings: NOT INDEPENDENTLY VERIFIED (not known to be buildable)');
    const counts = {};
    const notes = [];
    for (let i = 0; i < args.random; i++) {
      const seed = args.first + i;
      const pattern = randomPainting(seed, options);
      const { outcome, detail } = classify(pattern.painting, await solve(pattern.painting));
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
