// Set 3: medium sizes. Brute force cannot reach these, so the solver's choices
// are held against builds the simulator has tied (witness.mjs). Every solve is
// timed.
import { classify } from './check.mjs';
import { generateMedium, MEDIUM, unknownMedium } from './generator.mjs';
import { KIND } from './harness.mjs';
import { againstWitnesses, answerFacts, facts, tally } from './witness.mjs';
import { witnessSelfTest } from './witness.selftest.mjs';

const size = (p) => `${p.strings} strings, ${p.knotRows} rows, ${p.kind}`;
const secs = (t) => `${t.toFixed(2)} s`;

export async function set3(args, { log, solve }) {
  const options = { ...MEDIUM, maxRows: args['max-rows'] };
  const single = args.seed !== null;
  let problems = 0;

  if (!single) {
    log();
    log('1. Checker self-test (does the witness check catch mistakes?)');
    problems += witnessSelfTest(log);
  }

  const times = [];
  // wall: from asking until answering, with loading the solver; solving: the solver's own clock
  const timed = async (pattern, preferred, group) => {
    const from = performance.now();
    const result = await solve(pattern.painting, preferred);
    // an "invalid" with no cells: the search for what to highlight did not finish
    // (patterns with stripes are never searched for what to highlight)
    const noCells = result.verdict === 'invalid' && !pattern.painting.sections && !result.conflictCells.length;
    times.push({ group, wall: (performance.now() - from) / 1000, solving: result.seconds ?? 0, noCells, verdict: result.verdict, pattern, preferred });
    return result;
  };

  const seeds = single ? [args.seed] : Array.from({ length: args.count }, (_, i) => args.first + i);
  const patterns = [];
  const failures = [];
  let passed = 0;
  const kinds = {};
  const found = { turnBack: 0, solverTurns: 0, notices: 0, few: 0, all: 0 };
  const left = tally();
  const right = tally();
  const wrongChoice = [];
  for (const seed of seeds) {
    const pattern = generateMedium(seed, options);
    patterns.push(pattern);
    kinds[pattern.kind] = (kinds[pattern.kind] ?? 0) + 1;
    if (pattern.turnBacks) found.turnBack++;
    if (pattern.repaint !== 'none') found[pattern.repaint]++;
    const generated = { name: "the generator's build", ...facts(pattern.painting, pattern.build) };

    const answers = {};
    for (const preferred of ['left', 'right']) {
      const result = await timed(pattern, preferred, 'generated');
      const { outcome, detail } = classify(pattern.painting, result, preferred);
      answers[preferred] = { result, outcome, detail, facts: outcome === 'ok' ? answerFacts(pattern.painting, result) : null };
    }
    const bad = Object.entries(answers).filter(([, a]) => a.outcome !== 'ok');
    for (const [preferred, a] of bad) failures.push({ seed, preferred, pattern, outcome: a.outcome, detail: a.detail });
    if (!bad.length) passed++;
    if (answers.left.result.sideChanges) found.solverTurns++;
    if (answers.left.result.notice?.applies) found.notices++;

    // Witnesses: the generator's build, and the build the solver gave when
    // preferring the other side (the simulator has tied it too).
    for (const [preferred, other, count] of [['left', 'right', left], ['right', 'left', right]]) {
      const answer = answers[preferred].facts;
      if (!answer) continue;
      const witnesses = [generated];
      if (answers[other].facts) witnesses.push({ name: `the solver's own build preferring ${other}`, ...answers[other].facts });
      for (const text of againstWitnesses(answer, witnesses, preferred, count)) {
        wrongChoice.push(`seed ${seed} (${size(pattern)}), preferring ${preferred}: ${text}`);
      }
    }

    if (single) {
      log();
      log(`Seed ${seed}: ${size(pattern)}, ${pattern.colors} colors${pattern.scrambled ? ', seams and ends repainted' : ''}`);
      for (const [preferred, a] of Object.entries(answers)) {
        log(`  preferring ${preferred}: ${a.result.verdict}, ${a.outcome}, sides ${a.facts?.sides.join(' ') || '(none)'}`);
      }
      log(`  generator's sides: ${generated.sides.join(' ') || '(none)'}`);
      log(`  painting: ${JSON.stringify(pattern.painting)}`);
    }
  }
  const choiceFailed = new Set(wrongChoice.map((w) => w.split(' ')[1])).size;
  problems += failures.length + wrongChoice.length;

  const range = (values) => `${Math.min(...values)} to ${Math.max(...values)}`;
  log();
  log('2. Generated patterns (buildable by definition), each solved preferring left and preferring right');
  log(`  seeds: ${single ? args.seed : `${args.first} to ${args.first + args.count - 1}`}`);
  log(`  total: ${patterns.length} (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')})`);
  log(`  strings: ${range(patterns.map((p) => p.strings))}; rows: ${range(patterns.map((p) => p.knotRows))}; painted colors: ${range(patterns.map((p) => p.colors))}`);
  log(`  generator's build turns back: ${found.turnBack}; solver's build turns back: ${found.solverTurns}`);
  log(`  seam and end half-diamonds repainted: a few in ${found.few}, all at random in ${found.all}; solver raised a notice: ${found.notices}`);
  log(`  passed (valid, the simulator tied both builds, sides and notice consistent): ${passed}`);
  log(`  failed: ${patterns.length - passed}`);
  for (const [kind, name] of Object.entries(KIND)) log(`    ${name}: ${failures.filter((f) => f.outcome === kind).length} answers`);
  for (const f of failures.slice(0, 20)) log(`    FAILED seed ${f.seed} (${size(f.pattern)}), preferring ${f.preferred}: ${KIND[f.outcome]}. ${f.detail}`);

  log();
  log('3. Witness check on the choices (answers proven wrong)');
  const line = (title, key) => log(`  ${title}: ${left[key]} preferring left, ${right[key]} preferring right`);
  line('more side changes than a witness', 'moreChanges');
  line('preferred side not honored although a witness shows it possible', 'sideNotHonored');
  line('false "the pattern requires it"', 'falseRequired');
  line('half-diamond left unmatched that a witness matches', 'missedHalfDiamond');
  log(`  patterns with any of these: ${choiceFailed}`);
  for (const text of wrongChoice.slice(0, 10)) log(`    FAILED ${text}`);
  log('  How far this reaches:');
  line('  answers compared with a witness on the very same sides (half-diamonds testable)', 'sameSides');
  line('  "the pattern requires it" rows (can be refuted, never confirmed)', 'required');
  line('  "to avoid extra changes" rows', 'changesReason');
  line('    of those, confirmed by a witness (the rest are unconfirmed)', 'changesConfirmed');

  if (!single && args.random > 0) {
    log();
    log('4. NOT INDEPENDENTLY VERIFIED (not known to be buildable)');
    for (const how of ['one change', 'all random']) {
      const counts = {};
      const notes = [];
      for (let i = 0; i < args.random; i++) {
        const pattern = unknownMedium(args.first + i, how, options);
        const result = await timed(pattern, 'left', how);
        const { outcome, detail } = classify(pattern.painting, result, 'left');
        const fine = outcome === 'ok' || outcome === 'rejected';
        const label = outcome === 'ok' ? 'valid (simulator tied the build)' : outcome === 'rejected' ? 'invalid (unconfirmed)' : KIND[outcome];
        counts[label] = (counts[label] ?? 0) + 1;
        if (!fine) {
          problems++;
          notes.push(`    FAILED ${how}, seed ${pattern.seed} (${size(pattern)}): ${label}. ${detail}`);
        }
        patterns.push(pattern);
      }
      const title = how === 'one change' ? 'generated patterns with one cell or stripe changed' : 'every cell random';
      log(`  ${title}: ${args.random} (${Object.entries(counts).map(([k, n]) => `${k} ${n}`).join(', ')})`);
      for (const note of notes.slice(0, 10)) log(note);
    }
  }

  log();
  log(`${single ? '4' : '5'}. Solve times on this computer (limit ${args.timeout} s per solve)`);
  for (const group of [...new Set(times.map((t) => t.group))]) {
    const some = times.filter((t) => t.group === group);
    const sorted = some.map((t) => t.solving).sort((a, b) => a - b);
    const slow = some.reduce((a, b) => (b.solving > a.solving ? b : a));
    const wall = some.reduce((a, b) => (b.wall > a.wall ? b : a));
    log(`  ${group}: ${some.length} solves; median ${secs(sorted[sorted.length >> 1])}, 99th percentile ${secs(sorted[Math.floor(sorted.length * 0.99)])}`);
    log(`    slowest solving: ${secs(slow.solving)} (seed ${slow.pattern.seed}, ${size(slow.pattern)}, preferring ${slow.preferred})`);
    log(`    slowest including loading the solver: ${secs(wall.wall)} (seed ${wall.pattern.seed}, ${size(wall.pattern)})`);
    log(`    over 5 s: ${some.filter((t) => t.solving > 5).length}; reached the ${args.timeout} s limit: ${some.filter((t) => t.solving >= args.timeout).length}`);
    const bare = some.filter((t) => t.noCells);
    if (some.some((t) => t.verdict === 'invalid')) {
      log(`    "invalid" answers: ${some.filter((t) => t.verdict === 'invalid').length}, of which ${bare.length} found nothing to highlight in time`);
      for (const t of bare.slice(0, 10)) log(`      seed ${t.pattern.seed} (${size(t.pattern)})`);
    }
  }

  return { problems, patterns };
}
