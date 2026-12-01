// Tests for utils/solver. Run with:  npm run test:solver
// The golden comparison uses real saved patterns, which are never committed; it
// is skipped when prototypes/ortools/data/ has no golden file (the runner reads
// it, see scripts/test-solver.mjs).
import { candidatePositions, buildInstructionRows, buildRawRows } from '../knotInstructions';
import { edgeKey } from '../patternValidity';
import { cadicalBackend } from './backends/cadical';
import { checkBuildability, type WorkerLike } from './checkBuildability';
import { toDiagramData } from './diagram';
import { analyze, HIGHLIGHT_LIMIT_MS } from './engine';
import { rawRows, unpaintedCells } from './lattice';
import { cloudSchemaTests } from '../cloudSchema.test.manual';
import { sizeLimitTests } from '../sizeLimits.test.manual';
import { knotTests, stripedArrowTests } from './knots.test.manual';
import { spareTests } from './spare.test.manual';
import { stripeTests, tied } from './stripes.test.manual';
import type { Grids, PatternInput, SolveResult, StripedInput } from './types';

const backend = cadicalBackend();
const run = (pattern: PatternInput, ms = 20_000) => analyze(pattern, backend, Date.now() + ms);

let passed = 0;
let failed = 0;
function check(name: string, ok: boolean, detail = '') {
  if (ok) passed++;
  else {
    failed++;
    console.log(`FAIL ${name} ${detail}`);
  }
}

// Made-up patterns only. N = knots per full row, L = full rows.
const grids = (main: string[][], gap: string[][]): PatternInput => ({ main, gap, palette: ['R', 'B', 'G'] });
const solid = (N: number, L: number, color: string) =>
  grids(
    Array.from({ length: N }, () => Array(L).fill(color)),
    Array.from({ length: N + 1 }, () => Array(L + 1).fill(color)),
  );

// What the diagram will draw must agree with the painted grid.
function checkDiagram(name: string, pattern: PatternInput, result: SolveResult) {
  const data = toDiagramData(pattern, result);
  const rows = buildInstructionRows(pattern as Grids, []);
  const raw = buildRawRows(pattern as Grids);
  check(`${name}: raw rows agree`, JSON.stringify(raw.map((r) => r.colors)) === JSON.stringify(rawRows(pattern)));
  let wrong = 0;
  rows.forEach((row, i) => {
    const next = rows[i + 1];
    if (!next) return;
    for (const knot of row.knots) {
      for (const q of candidatePositions(knot.displayPos, row.knots.length, next.knots.length)) {
        if (!data.edges[edgeKey(i, knot.displayPos, q)]) wrong++;
      }
    }
  });
  check(`${name}: every drawn line has a color`, wrong === 0, `${wrong} missing`);
  const start = data.start;
  if (!start || start === 'painted') return check(`${name}: has start strings`, false);
  check(`${name}: start string count`, start.colors.length === 2 * pattern.main.length);
  check(`${name}: strip line count`, Object.keys(start.edges).length === 2 * pattern.main.length);
  // each Row 1 knot has its painted color on one of its two incoming strip lines
  const unmatched = rows[0].knots.filter(
    (k) => !Object.entries(start.edges).some(([key, c]) => key.endsWith(`->${k.displayPos}`) && c === k.color),
  );
  check(`${name}: strip matches Row 1`, unmatched.length === 0);
}

async function main() {
  // valid
  const plain = solid(3, 4, 'R');
  const a = await run(plain);
  check('solid is valid', a.verdict === 'valid' && !a.notice.applies && !!a.build);
  checkDiagram('solid', plain, a);

  // invalid: one knot in a color nothing else has, on every row
  const bad = solid(2, 3, 'R');
  bad.main[0][1] = 'B';
  bad.main[1][1] = 'G';
  bad.gap[1][0] = 'R';
  bad.main[0][0] = 'B';
  bad.main[1][0] = 'B';
  bad.main[0][2] = 'G';
  bad.main[1][2] = 'G';
  const b = await run(bad);
  check('crowded colors are invalid', b.verdict === 'invalid', b.verdict);
  check('invalid names its cells', b.conflictCells.length > 0 && b.build === null);
  check('invalid flags knots', toDiagramData(bad, b).invalidKnotKeys.size > 0);
  check('invalid claims no strings', toDiagramData(bad, b).start === null);

  await highlightLimit(bad);

  // with stripe rows nothing is highlighted, so nothing is searched for once
  // "invalid" is proven: one solver, for the verdict
  let solvers = 0;
  const counting = { name: backend.name, create: () => (solvers++, backend.create()) };
  const rows: StripedInput = { strings: 4, palette: ['R', 'B', 'G'], sections: [
    { type: 'stripe', color: 'R' }, { type: 'stripe', color: 'B' }, { type: 'stripe', color: 'G' },
    { type: 'stripe', color: 'R' }, { type: 'stripe', color: 'B' }, { type: 'stripe', color: 'G' },
    { type: 'stripe', color: 'G' }, { type: 'stripe', color: 'B' }, { type: 'stripe', color: 'R' },
  ] };
  let partials = 0;
  const s = await analyze(rows, counting, Date.now() + 20_000, () => partials++);
  check('stripe pattern that cannot be tied', s.verdict === 'invalid', s.verdict);
  check('stripe pattern: answered without a highlight search', solvers === 1 && partials === 0, `${solvers} solvers, ${partials} partial answers`);

  // valid with a notice: only an end middle half-diamond cannot match
  const small = (main: string[], gap: string[]) =>
    grids(main.map((row) => [...row]), gap.map((row) => [...row]));
  const odd = small(['RR', 'BR'], ['BBR', 'RRR', 'RRR']);
  const c = await run(odd);
  check('end half-diamond gives a notice', c.verdict === 'valid' && c.notice.applies, c.verdict);
  check('notice names the cell', JSON.stringify(c.notice.cells) === JSON.stringify([{ grid: 'gap', row: 1, col: 2 }]));
  checkDiagram('notice pattern', odd, c);
  check('a notice the search proved carries no flag', c.notice.unproven === undefined);

  await effortLimit();

  // end middle half-diamonds never change the verdict
  const middle = JSON.parse(JSON.stringify(bad)) as PatternInput;
  middle.gap[1][0] = 'G';
  check('end middle cell leaves verdict alone', (await run(middle)).verdict === 'invalid');
  // an edge half-diamond between the ends does
  check('edge half-diamond: invalid with R', (await run(small(['BR', 'BR'], ['RRR', 'RRR', 'RRR']))).verdict === 'invalid');
  check('edge half-diamond: valid with B', (await run(small(['BR', 'BR'], ['RBR', 'RRR', 'RRR']))).verdict === 'valid');

  // deterministic
  const d1 = await run(odd);
  const d2 = await cadicalBackendRun(odd);
  check('same pattern, same build', JSON.stringify(d1.build) === JSON.stringify(c.build));
  check('same build from a freshly loaded solver', JSON.stringify(d2.build) === JSON.stringify(c.build));

  // time limit: unresolved, never invalid
  const late = await analyze(bad, backend, Date.now() - 1);
  check('expired limit is unresolved', late.verdict === 'unresolved' && late.build === null);

  // unpainted
  const holes = solid(3, 4, 'R') as { main: (string | null)[][]; gap: (string | null)[][]; palette: string[] };
  holes.main[0][0] = null;
  holes.gap[2][0] = null; // an end middle half-diamond counts too
  check('unpainted cells counted', unpaintedCells(holes).length === 2);
  check('unpainted never solved', (await checkBuildability(holes, holes.palette)).verdict === 'unresolved');

  // the entry point: failures and timeouts are 'unresolved'
  const none = await checkBuildability(plain, plain.palette); // no Worker in node
  check('no worker support is a load failure', none.verdict === 'unresolved' && none.reason === 'load');
  const fake = (reply?: (w: WorkerLike) => void) => () => {
    const w: WorkerLike = { postMessage() {}, terminate() {}, onmessage: null, onerror: null };
    if (reply) setTimeout(() => reply(w), 1);
    return w;
  };
  const silent = await checkBuildability(plain, plain.palette, { createWorker: fake(), loadLimitMs: 30 });
  check('load limit is a load failure', silent.verdict === 'unresolved' && silent.reason === 'load');
  const stuck = await checkBuildability(plain, plain.palette, {
    createWorker: fake((w) => w.onmessage?.({ data: { type: 'ready' } })),
    timeLimitMs: 30,
  });
  check('solve limit is a timeout', stuck.verdict === 'unresolved' && stuck.reason === 'timeout');
  const broken = await checkBuildability(plain, plain.palette, {
    createWorker: fake((w) => w.onerror?.({ message: 'expected by the test' })),
  });
  check('worker error before ready is a load failure', broken.verdict === 'unresolved' && broken.reason === 'load');
  const ready = (then: (w: WorkerLike) => void) =>
    fake((w) => {
      w.onmessage?.({ data: { type: 'ready' } });
      then(w);
    });
  const crashed = await checkBuildability(plain, plain.palette, {
    createWorker: ready((w) => w.onerror?.({ message: 'expected by the test' })),
  });
  check('worker crash after ready is an error', crashed.verdict === 'unresolved' && crashed.reason === 'error');
  const threw = await checkBuildability(plain, plain.palette, {
    createWorker: ready((w) => w.onmessage?.({ data: { type: 'error', message: 'expected by the test' } })),
  });
  check('solver error after ready is an error', threw.verdict === 'unresolved' && threw.reason === 'error');
  const gaveUp = await checkBuildability(plain, plain.palette, {
    createWorker: ready((w) => w.onmessage?.({ data: { type: 'done', result: late } })),
  });
  check('solver giving up is a timeout', gaveUp.verdict === 'unresolved' && gaveUp.reason === 'timeout');
  const proven = await checkBuildability(plain, plain.palette, {
    createWorker: ready((w) => {
      w.onmessage?.({ data: { type: 'invalid', result: b } });
      w.onerror?.({ message: 'expected by the test' });
    }),
  });
  check('proven invalid survives a crash', proven.verdict === 'invalid' && proven.reason === undefined);
  const heard: string[] = [];
  const early = { ...b, conflictCells: [] };
  const final = await checkBuildability(plain, plain.palette, {
    onInvalid: (p) => heard.push(`first ${p.verdict} ${p.conflictCells.length}`),
    createWorker: ready((w) => {
      w.onmessage?.({ data: { type: 'invalid', result: early } });
      w.onmessage?.({ data: { type: 'done', result: b } });
    }),
  });
  heard.push(`then ${final.verdict} ${final.conflictCells.length > 0}`);
  check('"invalid" is passed on before the highlights', heard.join(', ') === 'first invalid 0, then invalid true', heard.join(', '));

  await golden();
  await stripeTests(check, (pattern) => analyze(pattern, backend, Date.now() + 20_000));
  const generated = [1, 2, 3, 4, 5, 6, 7, 8, 9, 10, 11, 12].map((seed) => ({
    name: `generated ${seed}`,
    pattern: { ...tied(1 + (seed % 6), 2 + (seed % 5), seed), palette: ['R', 'B', 'G'] },
  }));
  const saved = ((globalThis as any).SOLVER_GOLDEN?.patterns ?? []).map((p: any) => ({ name: `golden #${p.display_number}`, pattern: p }));
  await knotTests(check, run, [...generated, ...saved]);
  await stripedArrowTests(check, (input) => analyze(input, backend, Date.now() + 20_000));
  await spareTests(check, (input) => analyze(input, backend, Date.now() + 20_000));
  await cloudSchemaTests(check);
  sizeLimitTests(check);
  console.log(`${passed} passed, ${failed} failed`);
  if (failed) (globalThis as any).process.exitCode = 1;
}

// "invalid" is announced as soon as it is proven; the cells to highlight follow
// within their own limit, or not at all.
async function highlightLimit(bad: PatternInput) {
  const partial: SolveResult[] = [];
  const none = await analyze(bad, backend, Date.now() + 20_000, (p) => partial.push(p), { highlightMs: 0 });
  check('highlight limit: "invalid" is announced first', partial.length === 1 && partial[0].verdict === 'invalid' && !partial[0].conflictCells.length);
  check('highlight limit: reached means no highlights', none.verdict === 'invalid' && none.conflictCells.length === 0);

  // the second solver made is the one that narrows down the cells
  const watched = (stopAfter: number, deadlines: number[]) => {
    let made = 0;
    return {
      name: backend.name,
      create: async () => {
        const sat = await backend.create();
        if (++made !== 2) return sat;
        let solves = 0;
        return {
          ...sat,
          solve: (assumptions: number[], deadline: number) => {
            deadlines.push(deadline - Date.now());
            return ++solves > stopAfter ? ('unknown' as const) : sat.solve(assumptions, deadline);
          },
        };
      },
    };
  };
  const cut = await analyze(bad, watched(2, []), Date.now() + 20_000);
  check('highlight limit: cut part way shows none, not a larger set', cut.verdict === 'invalid' && cut.conflictCells.length === 0, `${cut.conflictCells.length} cells`);
  const left: number[] = [];
  const full = await analyze(bad, watched(1_000, left), Date.now() + 20_000);
  check('highlight limit: the search has 3 seconds of the 20',
    HIGHLIGHT_LIMIT_MS === 3_000 && full.conflictCells.length > 0 && left.length > 0 && Math.max(...left) <= 3_000, `${Math.max(...left)} ms`);
}

// A buildable pattern (made up) on which showing whether one end half-diamond
// can also match takes far more work than finding the build.
async function effortLimit() {
  const rows = (text: string) => text.split(' ').map((row) => [...row]);
  const hard = grids(
    rows('RRRRRRRRRRRBRRRRRRGGGRRGR RRRGGRRRRRRRRRGGBGRBRBGGG BBGBRBRGGRRGGGRRGBBRRGBBR ' +
      'GRGRRRGGGGGGGGGRRRRRRRGRB RRGGGRGGGRRGRRRGRGGGGRRRR GBRRRGRRRGRRGRGRRRBBBRBGG ' +
      'BGRRBRRRRGGGRGGRGBRRRBRRG GRGGRRBBGRRRRRRGGRGRRRBRR GRRBRBBGBRBBBBBRRBRBRBBRB ' +
      'RGGRBGRRBBBBGBGBBBGGRGRBG RBBGGBBGGBGBBBBBBGRRBGGGG'),
    rows('RRRRRRRRRRRRRBBBRRRRRGGGRR BRRRRRRRRBBRBRRRBRGGGRRRGB GRRGBRBBBRRRRRGGRGGBGBGGGG ' +
      'GGGBRRRGGGGGGGGRGRRRRRRRRG BRRGGRGGRGRGGGRRRRRRGGGRRG BRGRRGRRGGGRGRRRGRGRGRRBGR ' +
      'RGGRRRRRRRRGGGGGRGBBRRRRRR GGRBBBGRRGRGRGGRRBRGRGBGRB RBBBRBBBBGGRRRRBBGRBBRRRBR ' +
      'BGRRRRGGGBRBBBGBRRGGBBBBRR GGRGBGBRBBBGBBBGBBRGRBRGBR RRBGGGGBGGBBBBBBBBBRGGGGGB'),
  );
  const started = Date.now();
  const first = await run(hard);
  const seconds = (Date.now() - started) / 1000;
  check('effort limit: a hard half-diamond does not hold up "valid"', first.verdict === 'valid' && seconds < 10, `${first.verdict} ${seconds}s`);
  if (first.verdict !== 'valid') return;
  checkDiagram('effort limit', hard, first);
  check(
    'effort limit: the half-diamond given up on is listed, as not proven',
    first.notice.applies && first.notice.cells.length === 1 && first.notice.unproven === true,
    JSON.stringify(first.notice),
  );
  const second = await cadicalBackendRun(hard);
  check('effort limit: same pattern, same build and notice',
    JSON.stringify([first.build, first.notice]) === JSON.stringify([second.build, second.notice]));
  // with almost no effort allowed it is still valid, and the notice is what the build leaves out
  const tight = await analyze(hard, backend, Date.now() + 20_000, undefined, { halfDiamondConflicts: 1 });
  check('effort limit: a tiny limit is still valid', tight.verdict === 'valid' && !!tight.build);
  check('effort limit: a notice only when something is left out', tight.notice.applies === tight.notice.cells.length > 0);
}

// a second solver module, loaded separately from the first
const cadicalBackendRun = (pattern: PatternInput) => analyze(pattern, cadicalBackend(), Date.now() + 20_000);

async function golden() {
  const data = (globalThis as any).SOLVER_GOLDEN;
  if (!data) return console.log('SKIP golden comparison: no golden file');
  const { expected, patterns } = data;
  let slowest = 0;
  for (const p of patterns) {
    const id = `#${p.display_number}`;
    const result = await run(p);
    slowest = Math.max(slowest, result.seconds);
    check(`golden ${id} verdict`, result.verdict === expected.verdicts[p.display_number], result.verdict);
    if (result.verdict === 'valid') {
      check(`golden ${id} notice`, result.notice.applies === expected.notices[p.display_number]);
      checkDiagram(`golden ${id}`, p, result);
      const again = await run(p);
      check(`golden ${id} same build twice`, JSON.stringify(again.build) === JSON.stringify(result.build));
    } else {
      check(`golden ${id} conflict cells`, result.conflictCells.length > 0);
    }
  }
  console.log(`golden: compared ${patterns.length} patterns, slowest ${slowest}s`);
}

main();
