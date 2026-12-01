// Memory measurement. Imports no solver code.
//
// watchMemory() must be called before the solver is loaded: it notes the
// WebAssembly memory the solver creates. That memory only grows, so its size at
// the end is the peak.
//
// Run as a program (node memory.mjs <bundle> <pattern.json> <ms>) it solves one
// pattern alone in a fresh process and prints the process's peak memory.
import { readFileSync } from 'node:fs';
import { argv } from 'node:process';
import { pathToFileURL } from 'node:url';
import { isMainThread } from 'node:worker_threads';

export function watchMemory() {
  const found = new Set();
  for (const name of ['instantiate', 'instantiateStreaming']) {
    const real = WebAssembly[name];
    WebAssembly[name] = async (...args) => {
      const made = await real(...args);
      for (const value of Object.values((made.instance ?? made).exports)) {
        if (value instanceof WebAssembly.Memory) found.add(value);
      }
      return made;
    };
  }
  return () => ({
    wasm: [...found].reduce((sum, m) => sum + m.buffer.byteLength, 0),
    heap: process.memoryUsage().heapUsed,
  });
}

if (isMainThread && argv[1] && import.meta.url === pathToFileURL(argv[1]).href) {
  const [bundle, file, ms] = argv.slice(2);
  const read = watchMemory();
  const solver = await import(pathToFileURL(bundle).href);
  const pattern = JSON.parse(readFileSync(file, 'utf8'));
  const result = await solver.analyze(pattern, solver.cadicalBackend(), Date.now() + Number(ms));
  // maxRSS is in kilobytes
  console.log(JSON.stringify({ verdict: result.verdict, peak: process.resourceUsage().maxRSS * 1024, ...read() }));
}
