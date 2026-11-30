// Confirms a solver answer with the simulator.
import { BadBuild, toSectionBuild } from './convert.mjs';
import { asSections, cellKey, paintedColors, simulatePattern } from './simulator.mjs';

const color = (section, cell) => section[cell.grid][cell.row][cell.col];

// Plain answers list edges; stripe answers list sections.
const solvedSections = (painting, solved) =>
  painting.sections || !solved ? solved : { start: solved.start, sections: [{ type: 'diamonds', section: 0, edges: solved.edges }] };

function tieAnswer(painting, solved) {
  const pattern = asSections(painting);
  const build = toSectionBuild(pattern, solvedSections(painting, solved));
  return { pattern, build, ...simulatePattern(pattern, build) };
}

// '' when the build ties the painting, otherwise what is wrong with it.
export function checkBuild(painting, solved) {
  try {
    const { pattern, build, shown } = tieAnswer(painting, solved);
    const painted = paintedColors(pattern);
    const foreign = build.start.find((c) => !painted.has(c));
    if (foreign !== undefined) return `uses a string color (${foreign}) that is painted nowhere`;
    const wrong = [];
    pattern.sections.forEach((section, i) => {
      const where = pattern.sections.length > 1 ? `section ${i + 1} ` : '';
      if (section.type === 'stripe') {
        if (shown[i].color !== section.color) wrong.push(`${where}stripe painted ${section.color}, tied ${shown[i].color}`);
        return;
      }
      for (const grid of ['main', 'gap']) {
        shown[i][grid].forEach((line, row) =>
          line.forEach((tied, col) => {
            if (tied !== null && section[grid][row][col] !== tied) {
              wrong.push(`${where}${grid}[${row}][${col}] painted ${section[grid][row][col]}, tied ${tied}`);
            }
          }),
        );
      }
    });
    return wrong.length ? `${wrong.length} cell(s) differ; first: ${wrong[0]}` : '';
  } catch (error) {
    if (error instanceof BadBuild) return error.message;
    throw error;
  }
}

export const changes = (sides) => sides.filter((s, i) => i > 0 && s !== sides[i - 1]).length;

// What the solver says ABOUT its build, checked against that build: the sides,
// the side-change count, and the notice for unmatched half-diamonds. '' if true.
export function checkClaims(painting, result, preferred = 'left') {
  const { pattern, build, soft } = tieAnswer(painting, result.build);
  const unmatched = soft.filter((c) => !c.strings.includes(color(pattern.sections[c.section], c))).map(cellKey);
  const listed = result.notice.cells.map((c) => cellKey({ section: 0, ...c }));
  if (unmatched.sort().join() !== listed.sort().join()) {
    return `notice lists [${listed.join(' ')}], the build leaves [${unmatched.join(' ')}] unmatched`;
  }
  if (result.notice.applies !== unmatched.length > 0) return 'notice flag disagrees with its cells';
  const sides = build.sections.filter((x) => x.side).map((x) => x.side);
  if (!sides.length) return '';
  if (result.sideChanges !== changes(sides)) return `says ${result.sideChanges} side changes, build has ${changes(sides)}`;
  let i = 0;
  for (const part of result.build.sections.filter((x) => x.type === 'stripe')) {
    const other = sides[i++] !== preferred;
    if (other !== Boolean(part.otherSide)) return `stripe ${i}: "other side" reason ${other ? 'missing' : 'on a preferred-side row'}`;
  }
  return '';
}

// Turns a solver result into { outcome, detail }.
// outcome: 'ok' | 'rejected' | 'bad build' | 'wrong claim' | 'crash' | 'timeout'
export function classify(painting, result, preferred = 'left') {
  if (result.verdict === 'invalid') return { outcome: 'rejected', detail: 'solver said invalid' };
  if (result.verdict !== 'valid') {
    return result.reason === 'timeout'
      ? { outcome: 'timeout', detail: 'time limit reached' }
      : { outcome: 'crash', detail: `solver failed (${result.reason ?? 'no reason given'})` };
  }
  try {
    const problem = checkBuild(painting, result.build);
    if (problem) return { outcome: 'bad build', detail: problem };
    const claim = checkClaims(painting, result, preferred);
    return claim ? { outcome: 'wrong claim', detail: claim } : { outcome: 'ok', detail: '' };
  } catch (error) {
    return { outcome: 'crash', detail: `checker could not read the answer: ${error.message}` };
  }
}
