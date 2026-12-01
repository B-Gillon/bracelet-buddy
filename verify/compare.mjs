// Runs the ortools-solver prototype on plain patterns and lists disagreements.
// Imports no solver code.
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const script = fileURLToPath(new URL('./ortools_check.py', import.meta.url));

// items: [{ id, painting: { main, gap } }] -> Map id -> { verdict, seconds },
// or a string saying why it could not run.
export function ortools(items, python) {
  if (!items.length) return new Map();
  const run = spawnSync(python, [script], {
    input: JSON.stringify(items.map(({ id, painting }) => ({ id, main: painting.main, gap: painting.gap }))),
    encoding: 'utf8',
    maxBuffer: 1 << 26,
  });
  if (run.error) return `could not start "${python}" (${run.error.code})`;
  if (run.status !== 0) return run.stderr.trim().split('\n').pop() || `"${python}" exited ${run.status}`;
  return new Map(run.stdout.trim().split('\n').map(JSON.parse).map((x) => [x.id, x]));
}

// answers: [{ id, verdict, label }] from the solver under test
export const disagreements = (answers, theirs) =>
  answers.filter((a) => theirs.get(a.id)?.verdict !== a.verdict)
    .map((a) => `${a.label}: solver ${a.verdict}, ortools-solver ${theirs.get(a.id)?.verdict ?? 'no answer'}`);
