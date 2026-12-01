// Verification of utils/solver:  npm run test:verify   (see README.md)
import { load } from './harness.mjs';
import { set1 } from './set1.mjs';
import { set2 } from './set2.mjs';
import { set3 } from './set3.mjs';
import { set4 } from './set4.mjs';

// Options as name=value (or --name value).
const args = { set: 1, count: 20, first: 1, seed: null, random: 5, 'max-rows': 20, timeout: 20, brute: 'yes', near: null, python: process.platform === 'win32' ? 'python' : 'python3' };
const words = process.argv.slice(2);
for (let i = 0; i < words.length; i++) {
  let [name, value] = words[i].replace(/^--/, '').split('=');
  value ??= words[++i];
  if (!(name in args)) throw new Error(`unknown option "${name}". Options: ${Object.keys(args).join(', ')}`);
  if (name === 'brute' || name === 'python') args[name] = value;
  else {
    args[name] = Number(value);
    if (!Number.isFinite(args[name]) || args[name] < 0) throw new Error(`"${name}" needs a number, got "${value}"`);
  }
}
const sets = { 1: set1, 2: set2, 3: set3, 4: set4 };
if (!sets[args.set]) throw new Error('set is 1 (plain diamonds), 2 (stripes), 3 (medium sizes) or 4 (large sizes)');
// Set 4: sizes are fixed classes; a quick run is two patterns of each
if (args.set === 4) {
  if (!words.some((w) => w.includes('count'))) args.count = 18;
  args.near ??= args.count;
}
// Set 3 goes up to 50 rows unless told otherwise
if (args.set === 3 && !words.some((w) => w.includes('max-rows'))) args['max-rows'] = 50;

const run = await load(args);
const started = Date.now();
const single = args.seed !== null;
const { log } = run;
log(`Solver verification, Set ${args.set}, ${new Date().toISOString()}, node ${process.version}, ${process.platform}`);

const { problems, patterns } = await sets[args.set](args, run);

const prefix = args.set === 1 ? '' : `set${args.set}-`;
log();
log(`Result: ${problems ? `${problems} PROBLEM(S)` : 'no problems found'} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
run.save(prefix + (single ? `seed-${args.seed}` : `run-${args.first}-${args.count}`), patterns);
process.exitCode = problems ? 1 : 0;
