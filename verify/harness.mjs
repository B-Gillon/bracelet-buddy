// Shared by both sets: loads the solver under test, runs one pattern on its own
// thread through the app's entry point, and collects the report.
import { build } from 'esbuild';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { Worker } from 'node:worker_threads';
import { paintedColors } from './simulator.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const root = join(here, '..');

export const KIND = {
  rejected: 'wrongly rejected',
  'bad build': 'bad build',
  'wrong claim': 'wrong sides or notice',
  crash: 'crash',
  timeout: 'timeout',
};

export async function load(args) {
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
  const makeWorker = (measure) => () => {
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
    thread.on('message', (data) => {
      if (data.type === 'memory') return void Object.assign(measure, { wasm: data.wasm, heap: data.heap });
      // when "invalid" was proven, before any search for what to highlight
      if (data.type === 'invalid') measure.provenAt = data.result.seconds;
      port.onmessage?.({ data });
    });
    thread.on('error', (error) => port.onerror?.(error));
    thread.on('exit', (code) => stopped || port.onerror?.({ message: `solver thread exited (${code})` }));
    return port;
  };
  // measure, if given, is filled with the solver's memory and time to "invalid"
  const solve = async (painting, preferredSide, measure = {}) => {
    try {
      const grids = painting.sections ? { strings: painting.strings, sections: painting.sections } : painting;
      return await solver.checkBuildability(grids, [...paintedColors(painting)], {
        createWorker: makeWorker(measure),
        timeLimitMs: args.timeout * 1000,
        preferredSide,
      });
    } catch (error) {
      return { verdict: 'unresolved', reason: `threw ${error.message}` };
    }
  };

  // In-process, for the many small brute-force comparisons.
  const backend = solver.cadicalBackend();
  const asInput = (painting, preferredSide) => ({ ...painting, palette: [...paintedColors(painting)], preferredSide });
  const direct = async (painting, preferredSide, ms = args.timeout * 1000) => {
    try {
      return await solver.analyze(
        asInput(painting, preferredSide),
        backend,
        Date.now() + ms,
      );
    } catch (error) {
      return { verdict: `crash (${error.message})` };
    }
  };

  const save = (name, patterns) => {
    const out = join(here, 'output');
    mkdirSync(out, { recursive: true });
    log(`Saved: verify/output/${name}-patterns.json and ${name}-report.txt`);
    writeFileSync(join(out, `${name}-patterns.json`), JSON.stringify(patterns));
    writeFileSync(join(out, `${name}-report.txt`), report.join('\n') + '\n');
  };

  return { log, solve, direct, save, asInput, bundle };
}
