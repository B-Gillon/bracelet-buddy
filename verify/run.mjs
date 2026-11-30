// Verification of utils/solver:  npm run test:verify   (see README.md)
import { load } from './harness.mjs';
import { set1 } from './set1.mjs';
import { set2 } from './set2.mjs';

// Options as name=value (or --name value).
const args = { set: 1, count: 20, first: 1, seed: null, random: 5, 'max-rows': 20, timeout: 20, brute: 'yes' };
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
if (args.set !== 1 && args.set !== 2) throw new Error('set is 1 (plain diamonds) or 2 (stripes)');

const run = await load(args);
const started = Date.now();
const single = args.seed !== null;
const { log } = run;
log(`Solver verification, Set ${args.set}, ${new Date().toISOString()}, node ${process.version}, ${process.platform}`);

const { problems, patterns } = await (args.set === 1 ? set1 : set2)(args, run);

const prefix = args.set === 1 ? '' : 'set2-';
log();
log(`Result: ${problems ? `${problems} PROBLEM(S)` : 'no problems found'} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
run.save(prefix + (single ? `seed-${args.seed}` : `run-${args.first}-${args.count}`), patterns);
process.exitCode = problems ? 1 : 0;
