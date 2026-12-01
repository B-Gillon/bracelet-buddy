// Proves the witness check fires, on builds worked out by hand.
import { againstWitnesses, facts, tally } from './witness.mjs';

export function witnessSelfTest(log) {
  let failed = 0;
  const expect = (name, ok, detail = '') => {
    if (!ok) failed++;
    log(`  ${ok ? 'ok  ' : 'FAIL'} ${name}${detail ? `: ${detail}` : ''}`);
  };
  // Four strings, all A, two stripes: any sides tie it, so the right answer
  // preferring left is left, left with no changes.
  const painting = { strings: 4, sections: [{ type: 'stripe', color: 'A' }, { type: 'stripe', color: 'A' }] };
  const build = (a, b) => facts(painting, { start: ['A', 'A', 'A', 'A'], sections: [{ side: a }, { side: b }] });
  const answer = (a, b, reasons) => ({ ...build(a, b), reasons });
  const witness = [{ name: 'a witness', ...build('left', 'left') }];
  const kinds = (given) => {
    const count = tally();
    againstWitnesses(given, witness, 'left', count);
    return ['moreChanges', 'sideNotHonored', 'falseRequired', 'missedHalfDiamond'].filter((k) => count[k]).join();
  };
  expect('a right answer passes', kinds(answer('left', 'left', [])) === '');
  expect('too many side changes are caught', kinds(answer('left', 'right', [undefined, 'changes'])) === 'moreChanges');
  expect('an ignored preferred side is caught', kinds(answer('right', 'right', ['changes', 'changes'])) === 'sideNotHonored');
  expect(
    'a false "the pattern requires it" is caught',
    kinds(answer('right', 'right', ['required', 'changes'])) === 'sideNotHonored,falseRequired',
  );

  // One diamond column, every cell A: both end half-diamonds can be matched.
  const plain = { main: [['A'], ['A']], gap: [['A', 'A'], ['A', 'A'], ['A', 'A']] };
  const all = facts(plain, { start: ['A', 'A', 'A', 'A'], sections: [{ rows: [['F', 'F']] }] });
  const missed = { ...all, matched: new Set(all.soft.slice(1)), reasons: [] };
  const count = tally();
  againstWitnesses(missed, [{ name: 'a witness', ...all }], 'left', count);
  expect('a half-diamond that could have been matched is caught', count.missedHalfDiamond === 1);
  return failed;
}
