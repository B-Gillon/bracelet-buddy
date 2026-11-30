// Proves the stripe checks catch mistakes, using a build worked out by hand.
import { checkChoice, expected } from './brute.mjs';
import { checkBuild, checkClaims } from './check.mjs';
import { generateStriped } from './generator.mjs';
import { paintedColors, simulatePattern, tieStripe } from './simulator.mjs';

const copy = (x) => JSON.parse(JSON.stringify(x));

export async function stripeSelfTest(log, direct) {
  let failed = 0;
  const expect = (name, ok, detail = '') => {
    if (!ok) failed++;
    log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  };

  const left = tieStripe(['A', 'B', 'C', 'D'], 'left');
  const right = tieStripe(['A', 'B', 'C', 'D'], 'right');
  expect(
    'a stripe moves the edge string across, as worked out by hand',
    left.color === 'A' && left.out.join('') === 'BCDA' && right.color === 'D' && right.out.join('') === 'DABC',
  );

  // A B C D: A from the left, A back from the right, then A from the left again.
  const turn = { strings: 4, sections: [0, 1, 2].map(() => ({ type: 'stripe', color: 'A' })) };
  const tied = simulatePattern(turn, { start: ['A', 'B', 'C', 'D'], sections: [{ side: 'left' }, { side: 'right' }, { side: 'left' }] });
  expect(
    'turn-backs send the same string back, as worked out by hand',
    tied.shown.map((x) => x.color).join('') === 'AAA' && tied.end.join('') === 'BCDA',
  );

  // Real solver answers, then damaged one way at a time.
  let tried = 0;
  let caught = 0;
  let sideTried = 0;
  let sideCaught = 0;
  let seamTried = 0;
  let seamHeld = 0;
  for (let seed = 1; seed <= 100; seed++) {
    const g = generateStriped(seed);
    const result = await direct(g.painting);
    if (result.verdict !== 'valid' || checkBuild(g.painting, result.build)) continue;
    result.build.sections.forEach((part, i) => {
      if (part.type !== 'stripe') return;
      // with the same colors either way (e.g. all strings alike) nothing changes
      const other = part.side === 'left' ? 'right' : 'left';
      if (tieStripe(part.before, other).out.join() === part.after.join() && part.before[0] === part.before.at(-1)) return;
      const wrong = copy(result.build);
      wrong.sections[i].side = part.side === 'left' ? 'right' : 'left';
      tried++;
      if (checkBuild(g.painting, wrong)) caught++;
    });
    if (result.sideChanges !== undefined) {
      sideTried++;
      if (checkClaims(g.painting, { ...result, sideChanges: result.sideChanges + 1 })) sideCaught++;
    }
    // repainting a seam half-diamond must not make the build wrong
    g.painting.sections.forEach((section, i) => {
      if (section.type !== 'diamonds' || g.painting.sections[i + 1]?.type !== 'stripe') return;
      const painting = copy(g.painting);
      const line = painting.sections[i].gap[0];
      const corner = { section: i, row: 0, col: line.length - 1 };
      // only corners the build matched, whose color is also painted elsewhere
      if (result.notice.cells.some((c) => c.section === i && c.row === 0 && c.col === corner.col)) return;
      const was = line[corner.col];
      line[corner.col] = 'unused';
      if (!paintedColors(painting).has(was)) return;
      seamTried++;
      if (!checkBuild(painting, result.build) && checkClaims(painting, result)) seamHeld++;
    });
  }
  expect('flipping any one stripe to the other side is caught', tried > 0 && caught === tried, `${caught} of ${tried}`);
  expect('a wrong side-change count is caught', sideTried > 0 && sideCaught === sideTried, `${sideCaught} of ${sideTried}`);
  expect(
    'a repainted seam corner leaves the build right but needs a notice',
    seamTried > 0 && seamHeld === seamTried,
    `${seamHeld} of ${seamTried}`,
  );

  // Brute force against an answer worked out by hand. Two strings: A, A, B, B
  // can be tied with the strings A B by going L R R L or, mirrored, R L L R.
  const back = { strings: 2, sections: [{ type: 'stripe', color: 'A' }, { type: 'stripe', color: 'A' }, { type: 'stripe', color: 'B' }, { type: 'stripe', color: 'B' }] };
  const truth = expected(back);
  expect(
    'brute force finds the forced turn-backs',
    truth.sides === 'LRRL' && truth.sideChanges === 2,
    `sides ${truth.sides}, ${truth.sideChanges} changes`,
  );
  const good = await direct(back);
  const wrongSides = copy(good);
  wrongSides.sideChanges += 1;
  expect('brute force rejects a wrong side-change count', checkChoice(back, good) === '' && checkChoice(back, wrongSides) !== '');

  return failed;
}
