export type Status = 'sat' | 'unsat' | 'unknown';

// The smallest SAT interface the model needs. Literals are DIMACS style.
export interface Sat {
  newVar(): number;
  add(clause: number[]): void;
  // deadline is a Date.now() value; past it the answer is 'unknown'. conflicts,
  // if given, is a limit on the work: past it the answer is 'unknown' too. A
  // backend that cannot count it may ignore it.
  solve(assumptions: number[], deadline: number, conflicts?: number): Status;
  value(v: number): boolean;
  // after 'unsat': assumptions used in the proof, if the solver can say
  core?(): number[];
  dispose(): void;
}
export type Backend = { name: string; create(): Sat | Promise<Sat> };
