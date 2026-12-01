// CaDiCaL compiled to WebAssembly (cadical-wasm, pinned in package.json).
import { Cadical, createModule } from 'cadical-wasm';
import type { Backend, Sat } from './types';

// locateWasm lets a bundler-free host say where cadical.wasm is.
export function cadicalBackend(locateWasm?: string): Backend {
  let modulePromise: ReturnType<typeof createModule> | undefined;
  return {
    name: 'cadical-wasm',
    async create(): Promise<Sat> {
      modulePromise ??= createModule(locateWasm ? { locateFile: () => locateWasm } : undefined);
      const solver = new Cadical(await modulePromise, { quiet: true });
      let vars = 0;
      let last: number[] = [];
      return {
        newVar: () => ++vars,
        add: (clause) => solver.addClause(clause),
        solve(assumptions, deadline, conflicts) {
          if (Date.now() >= deadline) return 'unknown';
          last = assumptions;
          solver.setTerminate(() => Date.now() >= deadline);
          const s = solver.solve({ assumptions, ...(conflicts !== undefined && { conflicts }) });
          return s === 'satisfiable' ? 'sat' : s === 'unsatisfiable' ? 'unsat' : 'unknown';
        },
        value: (v) => solver.value(v),
        core: () => last.filter((lit) => solver.failed(lit)),
        dispose: () => solver.dispose(),
      };
    },
  };
}
