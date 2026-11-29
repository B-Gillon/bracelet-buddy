// Builds the solver worker into public/solver/. The output is committed, so
// Vercel (which only runs `expo export`) ships it as it is.
//   npm run build:solver              rebuild after changing utils/solver/
//   npm run build:solver -- --check   fail if the committed files are stale
import { build } from 'esbuild';
import { copyFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'solver');
const check = process.argv.includes('--check');
const backend = process.argv.includes('--backend=logic-solver') ? 'minisat' : 'cadical';

const result = await build({
  entryPoints: [join(root, 'utils', 'solver', 'workers', `${backend}.worker.ts`)],
  bundle: true,
  format: 'esm',
  platform: 'browser',
  minify: true,
  legalComments: 'inline',
  external: ['node:module', 'fs', 'path', 'crypto'],
  write: false,
  logLevel: 'warning',
});

const require = createRequire(import.meta.url);
const packageDir = (name) => join(root, 'node_modules', name);
const license = ['cadical-wasm', 'logic-solver']
  .map((name) => {
    const { version, license } = require(join(packageDir(name), 'package.json'));
    return { name, version, license };
  })
  .filter(({ name }) => name === (backend === 'cadical' ? 'cadical-wasm' : 'logic-solver'))[0];

const outputs = [['solver-worker.js', Buffer.from(result.outputFiles[0].contents)]];
if (backend === 'cadical') {
  outputs.push(['cadical.wasm', readFileSync(join(packageDir('cadical-wasm'), 'dist', 'cadical.wasm'))]);
  outputs.push(['LICENSE-cadical-wasm.txt', readFileSync(join(packageDir('cadical-wasm'), 'LICENSE'))]);
}

if (check) {
  const same = (name, data) => {
    try {
      const have = readFileSync(join(out, name));
      if (name.endsWith('.wasm')) return have.equals(data);
      const text = (b) => b.toString('utf8').replace(/\r\n/g, '\n');
      return text(have) === text(data);
    } catch {
      return false;
    }
  };
  const stale = outputs.filter(([name, data]) => !same(name, data)).map(([name]) => name);
  if (stale.length) {
    console.error(`public/solver is out of date (${stale.join(', ')}). Run: npm run build:solver`);
    process.exit(1);
  }
  console.log('public/solver matches the sources');
} else {
  mkdirSync(out, { recursive: true });
  for (const [name, data] of outputs) writeFileSync(join(out, name), data);
  console.log(`built public/solver with ${license.name} ${license.version} (${license.license})`);
}
