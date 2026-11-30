// Proves the checker catches mistakes, using a small build worked out by hand.
import { checkBuild, classify } from './check.mjs';
import { bruteForce } from './brute.mjs';
import { generate } from './generator.mjs';
import { differences, simulate } from './simulator.mjs';

export function selfTest(options, log) {
  let failed = 0;
  const expect = (name, ok, detail = '') => {
    if (!ok) failed++;
    log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  };

  // 4 strings, A B C D, knot rows: [F, B], [FB], [BF, F]. Worked by hand:
  // row 1: A shows, becomes B A; D shows, becomes D C      -> B A D C
  // row 2: A shows (A+D stay)                              -> B A D C
  // row 3: A shows (B+A stay); D shows, becomes C D        -> B A C D
  const build = { start: ['A', 'B', 'C', 'D'], rows: [['F', 'B'], ['FB'], ['BF', 'F']] };
  const good = simulate(build);
  const byHand = {
    main: [['D', 'D'], ['A', 'A']],
    gap: [['D', 'C', 'D'], [null, 'A', null], ['A', 'B', 'B']],
  };
  expect('simulator matches a build worked out by hand', JSON.stringify([good.main, good.gap]) === JSON.stringify([byHand.main, byHand.gap]) && good.end.join('') === 'BACD');

  const painting = { main: good.main, gap: good.gap };
  const broken = { start: build.start, rows: build.rows.map((r) => r.slice()) };
  broken.rows[0][0] = 'B'; // one knot tied the wrong way: the other string shows
  const wrong = differences(painting, simulate(broken));
  expect(
    'breaking one knot (row 1, knot 1: F tied as B) is caught',
    wrong.length > 0,
    wrong.map((w) => `${w.grid}[${w.row}][${w.col}] painted ${w.painted}, tied ${w.tied}`).join('; '),
  );

  // Every knot of 200 generated builds, broken one at a time: show the other string.
  const flip = { F: 'B', B: 'F', FB: 'BF', BF: 'FB' };
  let tried = 0;
  let caught = 0;
  for (let seed = 1; seed <= 200; seed++) {
    const g = generate(seed, options);
    const order = g.build.start.slice();
    g.build.rows.forEach((types, t) => {
      types.forEach((type, k) => {
        const s = (t % 2) + 2 * k;
        if (order[s] !== order[s + 1]) {
          const rows = g.build.rows.map((r) => r.slice());
          rows[t][k] = flip[type];
          tried++;
          if (differences(g.painting, simulate({ start: g.build.start, rows })).length) caught++;
        }
        if (type === 'F' || type === 'B') [order[s], order[s + 1]] = [order[s + 1], order[s]];
      });
    });
  }
  expect('every single wrong-color knot in 200 generated builds is caught', tried > 0 && caught === tried, `${caught} of ${tried}`);

  // The same for an answer in the solver's format.
  const N = painting.main.length;
  const solved = { start: build.start, edges: [] };
  const orders = [build.start, ['B', 'A', 'D', 'C'], ['B', 'A', 'D', 'C'], ['B', 'A', 'C', 'D']];
  orders.forEach((order, r) => {
    order.forEach((color, s) => {
      // raw row r has N+1 positions when r is even, N when odd
      const from = r % 2 === 0 ? Math.floor((s + 1) / 2) : Math.floor(s / 2);
      const to = r % 2 === 0 ? Math.floor(s / 2) : Math.floor((s + 1) / 2);
      solved.edges.push({ r, p: from, q: to, color });
    });
  });
  expect('a correct answer in the solver format passes', N === 2 && checkBuild(painting, solved) === '', checkBuild(painting, solved));
  let rejected = 0;
  solved.edges.forEach((_, i) => {
    const edges = solved.edges.map((e, j) => (i === j ? { ...e, color: e.color === 'A' ? 'B' : 'A' } : e));
    if (checkBuild(painting, { start: solved.start, edges })) rejected++;
  });
  expect('changing any one string segment is rejected', rejected === solved.edges.length, `${rejected} of ${solved.edges.length}`);

  const kinds = [
    classify(painting, { verdict: 'invalid' }).outcome,
    classify(painting, { verdict: 'valid', build: null }).outcome,
    classify(painting, { verdict: 'unresolved', reason: 'error' }).outcome,
    classify(painting, { verdict: 'unresolved', reason: 'timeout' }).outcome,
    classify(painting, { verdict: 'valid', build: solved, notice: { applies: true, cells: [] } }).outcome,
  ];
  expect('failures are sorted by kind', kinds.join() === 'rejected,bad build,crash,timeout,wrong claim', kinds.join(', '));

  expect('brute force accepts the hand-worked pattern', bruteForce(painting) === true);
  const impossible = { main: painting.main.map((r) => r.slice()), gap: painting.gap.map((r) => r.slice()) };
  impossible.gap[2][0] = 'D'; // the left edge string starts D, then must be C after knot row 1: impossible
  impossible.gap[2][1] = 'C';
  expect('brute force rejects an altered, untieable copy', bruteForce(impossible) === false);

  return failed;
}
