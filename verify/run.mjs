// Verification of utils/solver:  npm run test:verify   (see README.md)
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { bruteForce } from './brute.mjs';
import { checkBuild, classify } from './check.mjs';
import { selfTest } from './checker.selftest.mjs';
import { generate, random, randomPainting } from './generator.mjs';
import { paintedColors } from './simulator.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');

// Options as name=value (or --name value).
const args = { count: 20, first: 1, seed: null, random: 5, 'max-rows': 20, timeout: 20, brute: 'yes' };
const words = process.argv.slice(2);
for (let i = 0; i < words.length; i++) {
  let [name, value] = words[i].replace(/^--/, '').split('=');
  value ??= words[++i];
  if (!(name in args)) throw new Error(`unknown option "${name}". Options: ${Object.keys(args).join(', ')}`);
  if (name === 'brute') args[name] = value;
  else {
    args[name] = Number(value);
    if (!Number.isFinite(args[name]) || args[name] < 0) throw new Error(`"${name}" needs a number, got "${value}"`);
  }
}
const options = { minStrings: 4, maxStrings: 10, maxRows: args['max-rows'] };
const single = args.seed !== null;

const bundle = join(root, 'node_modules', '.cache', 'verify-solver.mjs');
await build({
  entryPoints: [join(here, 'solver-entry.mjs')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  external: ['cadical-wasm', 'logic-solver'],
  outfile: bundle,
  logLevel: 'warning',
});
const bundleUrl = pathToFileURL(resolve(bundle)).href;
const solver = await import(bundleUrl);

const report = [];
const log = (line = '') => {
  report.push(line);
  console.log(line);
};

// A fresh thread per pattern, through the app's own entry point.
const createWorker = () => {
  const thread = new Worker(new URL('./solver-thread.mjs', import.meta.url), { workerData: { bundle: bundleUrl } });
  let stopped = false;
  const port = {
    onmessage: null,
    onerror: null,
    postMessage: (message) => thread.postMessage(message),
    terminate: () => {
      stopped = true;
      thread.terminate();
    },
  };
  thread.on('message', (data) => port.onmessage?.({ data }));
  thread.on('error', (error) => port.onerror?.(error));
  thread.on('exit', (code) => stopped || port.onerror?.({ message: `solver thread exited (${code})` }));
  return port;
};
const solve = async (painting) => {
  try {
    return await solver.checkBuildability(painting, [...paintedColors(painting)], {
      createWorker,
      timeLimitMs: args.timeout * 1000,
    });
  } catch (error) {
    return { verdict: 'unresolved', reason: `threw ${error.message}` };
  }
};

const size = (p) => `${p.strings} strings, ${p.knotRows} knot rows`;
const KIND = { rejected: 'wrongly rejected', 'bad build': 'bad build', crash: 'crash', timeout: 'timeout' };
const started = Date.now();
let problems = 0;

log(`Solver verification, ${new Date().toISOString()}, node ${process.version}, ${process.platform}`);

if (!single) {
  log();
  log('1. Checker self-test (does the checker catch mistakes?)');
  const failed = selfTest(options, log);
  problems += failed;
}

// Generated patterns: buildable by definition.
const seeds = single ? [args.seed] : Array.from({ length: args.count }, (_, i) => args.first + i);
const patterns = [];
const failures = [];
let passed = 0;
let notices = 0;
const sizes = {};
for (const seed of seeds) {
  const pattern = generate(seed, options);
  patterns.push(pattern);
  sizes[pattern.strings] = (sizes[pattern.strings] ?? 0) + 1;
  const result = await solve(pattern.painting);
  if (result.notice?.applies) notices++;
  const { outcome, detail } = classify(pattern.painting, result);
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
log(`  sizes: ${Object.entries(sizes).map(([s, n]) => `${n} with ${s} strings`).join(', ')}`);
log(`  knot rows: ${Math.min(...patterns.map((p) => p.knotRows))} to ${Math.max(...patterns.map((p) => p.knotRows))}`);
log(`  passed (solver said valid and the simulator tied its build): ${passed}`);
log(`  failed: ${failures.length}`);
for (const kind of Object.keys(KIND)) log(`    ${KIND[kind]}: ${failures.filter((f) => f.outcome === kind).length}`);
for (const f of failures) log(`    FAILED seed ${f.seed} (${size(f.pattern)}): ${KIND[f.outcome]}. ${f.detail}`);
log(`  end half-diamond notices raised (not a failure, not checked): ${notices}`);

if (!single && args.brute === 'yes') {
  log();
  log('3. Brute force on the smallest patterns (is each answer right?)');
  const backend = solver.cadicalBackend();
  const grid = (rows, cols, next) => Array.from({ length: rows }, () => Array.from({ length: cols }, next));
  const tally = { checked: 0, invalid: 0, valid: 0, wrong: [] };
  const compare = async (label, painting) => {
    let verdict;
    let problem = '';
    try {
      const result = await solver.analyze(
        { ...painting, palette: [...paintedColors(painting)] },
        backend,
        Date.now() + args.timeout * 1000,
      );
      verdict = result.verdict;
      if (verdict === 'valid') problem = checkBuild(painting, result.build);
    } catch (error) {
      verdict = 'crash';
      problem = error.message;
    }
    const truth = bruteForce(painting) ? 'valid' : 'invalid';
    tally.checked++;
    if (verdict === 'invalid') tally.invalid++;
    if (verdict === 'valid') tally.valid++;
    if (verdict !== truth || problem) {
      tally.wrong.push(`${label}: solver ${verdict}, brute force ${truth}. ${problem} ${JSON.stringify(painting)}`);
    }
  };
  const group = async (name, run) => {
    const before = { ...tally };
    const wrong = tally.wrong.length;
    await run();
    log(
      `  ${name}: ${tally.checked - before.checked} checked, ${tally.invalid - before.invalid} "invalid", ` +
        `${tally.valid - before.valid} "valid", ${tally.wrong.length - wrong} disagreements`,
    );
  };
  // every possible painting
  for (const [N, L, k] of [[2, 1, 3], [2, 2, 2], [3, 1, 2]]) {
    const cells = N * L + (N + 1) * (L + 1);
    await group(`all paintings, ${2 * N} strings, ${2 * L - 1} knot row(s), ${k} colors`, async () => {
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
    await group(`2000 samples, ${2 * N} strings, ${2 * L - 1} knot rows`, async () => {
      const sample = { minStrings: 2 * N, maxStrings: 2 * N, maxRows: 2 * L - 1 };
      for (let seed = 1, done = 0; done < 2000; seed++) {
        const rng = random(seed * 31 + N * 7 + L);
        let painting;
        if (done % 2 === 0) {
          painting = { main: grid(N, L, () => rng.pick(['c1', 'c2', 'c3'])), gap: grid(N + 1, L + 1, () => rng.pick(['c1', 'c2', 'c3'])) };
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
    const result = await solve(pattern.painting);
    const { outcome, detail } = classify(pattern.painting, result);
    const label =
      outcome === 'ok' ? 'valid (simulator tied the build)' : outcome === 'rejected' ? 'invalid (unconfirmed)' : KIND[outcome];
    counts[label] = (counts[label] ?? 0) + 1;
    if (outcome !== 'ok' && outcome !== 'rejected') problems++;
    notes.push(`    random seed ${seed} (${size(pattern)}): ${label}${outcome === 'ok' || outcome === 'rejected' ? '' : `. ${detail}`}`);
    patterns.push({ ...pattern, randomPainting: true });
  }
  log(`  total: ${args.random}`);
  for (const [label, n] of Object.entries(counts)) log(`  ${label}: ${n}`);
  for (const line of notes.slice(0, 20)) log(line);
  if (notes.length > 20) log(`    ... ${notes.length - 20} more in the saved patterns file`);
}

const out = join(here, 'output');
mkdirSync(out, { recursive: true });
const name = single ? `seed-${args.seed}` : `run-${args.first}-${args.count}`;
log();
log(`Result: ${problems ? `${problems} PROBLEM(S)` : 'no problems found'} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
log(`Saved: verify/output/${name}-patterns.json and ${name}-report.txt`);
writeFileSync(join(out, `${name}-patterns.json`), JSON.stringify(patterns));
writeFileSync(join(out, `${name}-report.txt`), report.join('\n') + '\n');
process.exitCode = problems ? 1 : 0;
