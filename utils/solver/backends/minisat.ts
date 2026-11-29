// FALLBACK, not shipped by default (see ../README.md).
// logic-solver: MiniSat compiled to plain JavaScript. It cannot be interrupted,
// so its time limit is enforced by terminating the worker (see ../runWorker.ts).
// @ts-ignore: no type declarations
import Logic from 'logic-solver';
import type { Backend, Sat } from './types';

export const minisatBackend: Backend = {
  name: 'logic-solver',
  create(): Sat {
    const solver = new Logic.Solver();
    let vars = 0;
    let model: any = null;
    const term = (lit: number) => (lit > 0 ? `v${lit}` : `-v${-lit}`);
    return {
      newVar: () => ++vars,
      add: (clause) => solver.require(Logic.or(clause.map(term))),
      solve(assumptions, deadline) {
        if (Date.now() >= deadline) return 'unknown';
        const solution = assumptions.length ? solver.solveAssuming(Logic.and(assumptions.map(term))) : solver.solve();
        model = solution;
        return solution ? 'sat' : 'unsat';
      },
      value: (v) => model.evaluate(`v${v}`),
      dispose: () => {},
    };
  },
};
