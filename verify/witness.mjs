// A check that works at any size. A build the simulator has tied is proof that
// such a build exists (a witness). The solver's choices are held against every
// witness. A witness can show a choice is wrong; no witness proves it right.
import { changes, checkBuild } from './check.mjs';
import { toSectionBuild } from './convert.mjs';
import { asSections, cellKey, simulatePattern } from './simulator.mjs';

// What one build does: its stripe sides, and which of the half-diamonds that do
// not decide it matches. build is knot by knot, as the simulator takes it.
export function facts(painting, build) {
  const pattern = asSections(painting);
  const { shown, soft } = simulatePattern(pattern, build);
  pattern.sections.forEach((section, i) => {
    const same =
      section.type === 'stripe'
        ? shown[i].color === section.color
        : ['main', 'gap'].every((g) => shown[i][g].every((line, r) => line.every((c, k) => c === null || c === section[g][r][k])));
    if (!same) throw new Error(`a witness build does not tie section ${i + 1}`);
  });
  const matched = new Set(
    soft.filter((c) => c.strings.includes(pattern.sections[c.section][c.grid][c.row][c.col])).map(cellKey),
  );
  return {
    sides: build.sections.filter((x) => x.side).map((x) => x.side),
    soft: soft.map(cellKey),
    matched,
  };
}

// The facts of a solver answer, once the simulator has tied its build.
export function answerFacts(painting, result) {
  if (result.verdict !== 'valid' || checkBuild(painting, result.build)) return null;
  const pattern = asSections(painting);
  const solved = painting.sections ? result.build : { start: result.build.start, sections: [{ type: 'diamonds', section: 0, edges: result.build.edges }] };
  const answer = facts(painting, toSectionBuild(pattern, solved));
  answer.reasons = painting.sections ? result.build.sections.filter((x) => x.type === 'stripe').map((x) => x.otherSide) : [];
  return answer;
}

export const tally = () => ({
  moreChanges: 0, sideNotHonored: 0, falseRequired: 0, missedHalfDiamond: 0,
  compared: 0, sameSides: 0, required: 0, requiredRefutable: 0, changesReason: 0, changesConfirmed: 0,
});

// Holds one answer against the witnesses. Returns what they prove wrong.
export function againstWitnesses(answer, witnesses, preferred, count = tally()) {
  const problems = new Map();
  const found = (kind, text) => problems.has(kind) || problems.set(kind, text);
  const rank = (sides) => sides.map((s) => (s === preferred ? 0 : 1)).join('');
  let sameSides = false;
  for (const { name, ...witness } of witnesses) {
    count.compared++;
    if (changes(answer.sides) > changes(witness.sides)) {
      found('moreChanges', `${changes(answer.sides)} side changes, but ${name} ties it with ${changes(witness.sides)}`);
    } else if (changes(answer.sides) === changes(witness.sides) && rank(answer.sides) > rank(witness.sides)) {
      const row = [...rank(answer.sides)].findIndex((x, i) => x !== rank(witness.sides)[i]);
      found('sideNotHonored', `stripe ${row + 1} is not on the ${preferred}, but ${name} has it there with no more changes`);
    }
    // With the same sides, no unmatched half-diamond may be addable to those matched.
    if (witness.sides.join() === answer.sides.join()) {
      sameSides = true;
      if ([...answer.matched].every((k) => witness.matched.has(k))) {
        const more = answer.soft.find((k) => !answer.matched.has(k) && witness.matched.has(k));
        if (more) found('missedHalfDiamond', `half-diamond ${more} left unmatched, but ${name} matches it and all the others`);
      }
    }
  }
  if (sameSides) count.sameSides++;
  // "other side" reasons: is there a witness with the same earlier sides and the preferred side here?
  answer.reasons.forEach((reason, i) => {
    if (!reason) return;
    const witness = witnesses.find(
      (w) => w.sides[i] === preferred && w.sides.slice(0, i).join() === answer.sides.slice(0, i).join(),
    );
    if (reason === 'required') {
      count.required++;
      if (witness) {
        count.requiredRefutable++;
        found('falseRequired', `stripe ${i + 1} says the pattern requires the other side, but ${witness.name} has it on the ${preferred}`);
      }
    } else {
      count.changesReason++;
      if (witness) count.changesConfirmed++;
    }
  });
  for (const kind of problems.keys()) count[kind]++;
  return [...problems.values()];
}
