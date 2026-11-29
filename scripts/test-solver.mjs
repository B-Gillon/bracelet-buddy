// Bundles and runs utils/solver/solver.test.manual.ts:  npm run test:solver
// Make the golden file first (needs the saved-pattern export, never committed):
//   cd prototypes/ortools && python golden.py
import { build } from 'esbuild';
import { existsSync, readFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';

const data = join('prototypes', 'ortools', 'data');
const read = (name) => JSON.parse(readFileSync(join(data, name), 'utf8'));
if (existsSync(join(data, 'golden.json'))) {
  globalThis.SOLVER_GOLDEN = { expected: read('golden.json'), patterns: read('golden-patterns.json') };
}

const outfile = join('node_modules', '.cache', 'solver-test.mjs');
await build({
  entryPoints: [join('utils', 'solver', 'solver.test.manual.ts')],
  bundle: true,
  format: 'esm',
  platform: 'node',
  external: ['cadical-wasm', 'logic-solver'],
  outfile,
  logLevel: 'warning',
});
await import(pathToFileURL(resolve(outfile)).href);
