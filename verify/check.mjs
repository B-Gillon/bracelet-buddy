// Confirms a solver answer with the simulator.
import { BadBuild, toKnots } from './convert.mjs';
import { differences, paintedColors, simulate } from './simulator.mjs';

// '' when the build ties the painting, otherwise what is wrong with it.
export function checkBuild(painting, solved) {
  try {
    const build = toKnots(painting, solved);
    const painted = paintedColors(painting);
    const foreign = build.start.find((c) => !painted.has(c));
    if (foreign !== undefined) return `uses a string color (${foreign}) that is painted nowhere`;
    const wrong = differences(painting, simulate(build));
    if (!wrong.length) return '';
    const w = wrong[0];
    return `${wrong.length} cell(s) differ; first: ${w.grid}[${w.row}][${w.col}] painted ${w.painted}, tied ${w.tied}`;
  } catch (error) {
    if (error instanceof BadBuild) return error.message;
    throw error;
  }
}

// Turns a solver result into { outcome, detail }.
// outcome: 'ok' | 'rejected' | 'bad build' | 'crash' | 'timeout'
export function classify(painting, result) {
  if (result.verdict === 'invalid') return { outcome: 'rejected', detail: 'solver said invalid' };
  if (result.verdict !== 'valid') {
    return result.reason === 'timeout'
      ? { outcome: 'timeout', detail: 'time limit reached' }
      : { outcome: 'crash', detail: `solver failed (${result.reason ?? 'no reason given'})` };
  }
  try {
    const problem = checkBuild(painting, result.build);
    return problem ? { outcome: 'bad build', detail: problem } : { outcome: 'ok', detail: '' };
  } catch (error) {
    return { outcome: 'crash', detail: `checker could not read the answer: ${error.message}` };
  }
}
