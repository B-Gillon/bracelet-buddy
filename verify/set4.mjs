// Set 4: large sizes, up to 30 strings by 100 rows. Time and memory by size,
// near-misses (one cell changed), "invalid" verdicts against the ortools-solver
// prototype, and the same pattern giving the same build.
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { bruteForce } from './brute.mjs';
import { classify } from './check.mjs';
import { disagreements, ortools } from './compare.mjs';
import { generate, generateLarge, LARGE_CLASSES, LARGE_KINDS, nearMiss, randomLarge, randomPainting } from './generator.mjs';
import { KIND } from './harness.mjs';
import { againstWitnesses, answerFacts, facts, tally } from './witness.mjs';
import { witnessSelfTest } from './witness.selftest.mjs';

const here = fileURLToPath(new URL('.', import.meta.url));
const secs = (t) => `${t.toFixed(2)} s`;
const mb = (bytes) => `${Math.round(bytes / 1048576)} MB`;
const median = (list) => [...list].sort((a, b) => a - b)[list.length >> 1];
const max = (list) => Math.max(...list);
const classOf = (c) => `${c.strings} strings x ${c.rows} rows`;
const size = (p) => `${p.strings} strings, ${p.knotRows} rows, ${p.kind}`;

// Everything in an answer that a user could see. Time taken is left out.
export const fingerprint = (r) =>
  JSON.stringify([r.verdict, r.build ?? null, r.sideChanges ?? null, r.notice ?? null, r.conflictCells ?? [], r.conflictStripes ?? []]);

// The n-th pattern of a group: the size classes in turn, and within each the
// kinds in turn. Seeds say which, so seed=N reruns the same one.
const placed = (seed) => {
  const at = (seed - 1) % LARGE_CLASSES.length;
  const round = Math.floor((seed - 1) / LARGE_CLASSES.length);
  return { size: LARGE_CLASSES[at], kind: LARGE_KINDS[(at + round) % LARGE_KINDS.length] };
};

export async function set4(args, { log, solve, direct, asInput, bundle }) {
  const single = args.seed !== null;
  let problems = 0;

  const measured = [];
  const ask = async (pattern, preferred, group) => {
    const measure = {};
    const from = performance.now();
    const result = await solve(pattern.painting, preferred, measure);
    const entry = { group, pattern, preferred, result, ...measure, solving: result.seconds ?? 0, wall: (performance.now() - from) / 1000 };
    entry.cut = entry.solving >= args.timeout;
    measured.push(entry);
    if (measured.length % 25 === 0) process.stderr.write(`  ...${measured.length} solves\n`);
    return entry;
  };

  if (!single) {
    log();
    log('1. Checker self-tests (does each check catch a mistake?)');
    problems += witnessSelfTest(log);
    const test = (title, ok) => {
      log(`  ${ok ? 'ok  ' : 'FAIL'} ${title}`);
      if (!ok) problems++;
    };
    const sample = generate(7, { widths: [5], maxRows: 19 });
    const one = await direct(sample.painting, 'left');
    const other = structuredClone(one);
    const edge = other.build.edges[0];
    edge.color = edge.color === 'c1' ? 'c2' : 'c1';
    test('determinism check: one changed thread color counts as a different build', fingerprint(one) !== fingerprint(other));
    // 0 is tied by construction; 1 onward are random, to find one that is not
    const known = [{ id: 0, painting: sample.painting }];
    for (let seed = 1; known.length < 7; seed++) known.push({ id: known.length, painting: randomPainting(seed, { widths: [3], maxRows: 7 }).painting });
    const theirs = ortools(known, args.python);
    if (typeof theirs === 'string') log(`  SKIPPED ortools-solver checks: ${theirs}`);
    else {
      test('ortools-solver says valid for a pattern tied by construction', theirs.get(0).verdict === 'valid');
      const brute = known.map((k) => (bruteForce(k.painting) ? 'valid' : 'invalid'));
      test(`ortools-solver agrees with brute force on small patterns (${brute.filter((v) => v === 'invalid').length} of them invalid)`,
        brute.includes('invalid') && known.every((k) => theirs.get(k.id).verdict === brute[k.id]));
      const lie = [{ id: 0, verdict: 'invalid', label: 'planted' }];
      test('a planted wrong verdict is listed as a disagreement', disagreements(lie, theirs).length === 1);
    }
  }

  const seeds = (n) => (single ? [args.seed] : Array.from({ length: n }, (_, i) => args.first + i));

  // ---- buildable patterns ----
  const patterns = [];
  const failures = [];
  const wrongChoice = [];
  const left = tally();
  const right = tally();
  let passed = 0;
  const kinds = {};
  const valid = [];
  for (const seed of seeds(args.count)) {
    const { size: at, kind } = placed(seed);
    const pattern = generateLarge(seed, at, kind);
    pattern.class = classOf(at);
    patterns.push(pattern);
    kinds[kind] = (kinds[kind] ?? 0) + 1;
    const generated = { name: "the generator's build", ...facts(pattern.painting, pattern.build) };
    const answers = {};
    for (const preferred of ['left', 'right']) {
      const entry = await ask(pattern, preferred, 'generated');
      const { outcome, detail } = classify(pattern.painting, entry.result, preferred);
      answers[preferred] = { entry, outcome, facts: outcome === 'ok' ? answerFacts(pattern.painting, entry.result) : null };
      if (outcome !== 'ok') failures.push(`seed ${seed} (${size(pattern)}), preferring ${preferred}: ${KIND[outcome]}. ${detail}`);
      else valid.push(entry);
    }
    if (answers.left.outcome === 'ok' && answers.right.outcome === 'ok') passed++;
    for (const [preferred, other, count] of [['left', 'right', left], ['right', 'left', right]]) {
      const answer = answers[preferred].facts;
      if (!answer) continue;
      const witnesses = [generated];
      if (answers[other].facts) witnesses.push({ name: `the solver's own build preferring ${other}`, ...answers[other].facts });
      for (const text of againstWitnesses(answer, witnesses, preferred, count)) wrongChoice.push(`seed ${seed} (${size(pattern)}), preferring ${preferred}: ${text}`);
    }
  }
  problems += failures.length + wrongChoice.length;
  log();
  log('2. Generated patterns (buildable by definition), each solved preferring left and right');
  log(`  total: ${patterns.length} (${Object.entries(kinds).map(([k, n]) => `${k} ${n}`).join(', ')})`);
  log(`  strings: ${Math.min(...patterns.map((p) => p.strings))} to ${max(patterns.map((p) => p.strings))}; rows: ${Math.min(...patterns.map((p) => p.knotRows))} to ${max(patterns.map((p) => p.knotRows))}`);
  log(`  passed (valid, the simulator tied both builds, sides and notice consistent): ${passed}`);
  log(`  failed: ${patterns.length - passed}`);
  for (const f of failures.slice(0, 20)) log(`    FAILED ${f}`);
  const choiceFailed = new Set(wrongChoice.map((w) => w.split(' ')[1])).size;
  log(`  witness check: patterns with a choice proven wrong: ${choiceFailed}`);
  const noticed = measured.filter((e) => e.group === 'generated' && e.result.notice?.applies);
  log(`  answers with a notice: ${noticed.length}, of which not proven (work limit reached): ${noticed.filter((e) => e.result.notice.unproven).length}`);
  for (const text of wrongChoice.slice(0, 10)) log(`    FAILED ${text}`);

  // ---- not known to be buildable ----
  const unknown = [];
  const groups = [['one change', args.near, nearMiss, 'near-miss: one deciding cell or stripe changed'], ['all random', args.random, randomLarge, 'every cell random']];
  log();
  log('3. Patterns not known to be buildable. "valid" is confirmed by the simulator; "invalid" is compared in section 4');
  for (const [group, n, make, title] of groups) {
    const counts = {};
    const notes = [];
    for (const seed of seeds(n)) {
      const { size: at, kind } = placed(seed);
      const pattern = make(seed, at, kind);
      pattern.class = classOf(at);
      pattern.id = unknown.length;
      patterns.push(pattern);
      const entry = await ask(pattern, 'left', group);
      unknown.push(entry);
      const { outcome, detail } = classify(pattern.painting, entry.result, 'left');
      const label = { ok: 'valid (simulator tied the build)', rejected: 'invalid', timeout: 'unresolved (time limit)' }[outcome] ?? KIND[outcome];
      counts[label] = (counts[label] ?? 0) + 1;
      if (outcome === 'ok') valid.push(entry);
      else if (outcome === 'timeout') notes.push(`    unresolved: ${group}, seed ${seed} (${size(pattern)})`);
      else if (outcome !== 'rejected') {
        problems++;
        notes.push(`    FAILED ${group}, seed ${seed} (${size(pattern)}): ${label}. ${detail}`);
      }
    }
    log(`  ${title}: ${seeds(n).length} (${Object.entries(counts).map(([k, c]) => `${k} ${c}`).join(', ')})`);
    for (const note of notes.slice(0, 20)) log(note);
  }

  // ---- against the ortools-solver prototype ----
  log();
  log('4. "invalid" verdicts against the ortools-solver prototype (plain diamond patterns only)');
  const invalid = unknown.filter((e) => e.result.verdict === 'invalid');
  const plain = (e) => e.pattern.kind === 'plain';
  const answered = unknown.filter((e) => plain(e) && ['valid', 'invalid', 'unresolved'].includes(e.result.verdict));
  const theirs = ortools(answered.map((e) => ({ id: e.pattern.id, painting: e.pattern.painting })), args.python);
  log(`  solver's "invalid" verdicts: ${invalid.length}`);
  log(`    with stripes, NOT COMPARED (the prototype has no stripes): ${invalid.filter((e) => !plain(e)).length}`);
  if (typeof theirs === 'string') {
    log(`    plain, NOT COMPARED: ${invalid.filter(plain).length}. ${theirs}`);
  } else {
    const listed = (some) => disagreements(some.map((e) => ({ id: e.pattern.id, verdict: e.result.verdict, label: `${e.group}, seed ${e.pattern.seed} (${size(e.pattern)})` })), theirs);
    const differ = listed(invalid.filter(plain));
    log(`    plain, compared: ${invalid.filter(plain).length}; disagreements: ${differ.length}`);
    for (const text of differ) log(`      ${text}`);
    const rest = answered.filter((e) => e.result.verdict !== 'invalid');
    const restDiffer = listed(rest);
    log(`  plain patterns the solver did not call invalid, also compared: ${rest.length}; disagreements: ${restDiffer.length}`);
    for (const text of restDiffer) log(`      ${text}`);
    problems += differ.length + restDiffer.length;
    const times = [...theirs.values()].map((x) => x.seconds);
    if (times.length) log(`  prototype's solve time: median ${secs(median(times))}, slowest ${secs(max(times))}`);
  }

  // ---- determinism ----
  log();
  log('5. Same pattern, same answer (build, notice, side changes and highlights)');
  const cut = measured.filter((e) => e.cut);
  const again = single ? [...measured] : [...measured.filter((e) => !e.cut), ...cut.slice(0, 5)];
  let highlightOnce = 0;
  const result = { fresh: { n: 0, same: 0 }, cut: { n: 0, same: 0 }, shared: { n: 0, same: 0 }, short: { n: 0, unresolved: 0, same: 0 } };
  const differences = [];
  const compare = (key, entry, second, how) => {
    result[key].n++;
    // the cells have their own time limit: found one time and not the other is
    // allowed, two different sets are not
    const found = (r) => (r.conflictCells?.length ?? 0) > 0;
    if (second.verdict === 'invalid' && entry.result.verdict === 'invalid' && found(second) !== found(entry.result)) {
      highlightOnce++;
      result[key].same++;
    } else if (fingerprint(second) === fingerprint(entry.result)) result[key].same++;
    else {
      const cells = (r) => `${r.verdict}, ${r.conflictCells?.length ?? 0} cells and ${r.conflictStripes?.length ?? 0} stripes highlighted`;
      differences.push({ key, text: `${how}: ${entry.group}, seed ${entry.pattern.seed} (${size(entry.pattern)}): ${cells(entry.result)} then ${cells(second)}` });
    }
  };
  for (const entry of again) compare(entry.cut ? 'cut' : 'fresh', entry, await solve(entry.pattern.painting, entry.preferred), 'solved again in a fresh thread');
  // one long-lived solver, after many other patterns, in reverse order
  const finished = measured.filter((e) => !e.cut && e.group === 'generated' && e.preferred === 'left').reverse();
  for (const entry of finished) compare('shared', entry, await direct(entry.pattern.painting, entry.preferred), 'solved by a reused solver');
  // too little time must give "unresolved" or the very same build, never another
  for (const entry of finished.filter((e) => e.result.verdict === 'valid')) {
    for (const share of [0.3, 0.7]) {
      const second = await direct(entry.pattern.painting, entry.preferred, Math.max(1, entry.solving * 1000 * share));
      result.short.n++;
      if (second.verdict === 'unresolved') result.short.unresolved++;
      else if (fingerprint(second) === fingerprint(entry.result)) result.short.same++;
      else differences.push({ key: 'short', text: `short time limit: seed ${entry.pattern.seed} (${size(entry.pattern)}) gave a different build` });
    }
  }
  const line = (title, r) => log(`  ${title}: ${r.same} of ${r.n} identical`);
  line('solved again in a fresh thread', result.fresh);
  line('solved again by a reused solver, in reverse order', result.shared);
  log(`  with 30% and 70% of the time it needed: ${result.short.n} tries, ${result.short.unresolved} unresolved, ${result.short.same} identical, ${result.short.n - result.short.unresolved - result.short.same} different`);
  line(`answers that reached the ${args.timeout} s limit, solved again (${cut.length} reached it)`, result.cut);
  log(`  of those, highlights found one time and not the other (their time limit): ${highlightOnce}`);
  for (const d of differences.slice(0, 20)) log(`    DIFFERENT ${d.text}`);
  problems += differences.length;
  const hash = createHash('sha256');
  const counted = measured.filter((e) => !e.cut && e.result.verdict === 'valid');
  for (const e of counted) hash.update(fingerprint(e.result));
  log(`  fingerprint of ${counted.length} valid builds: ${hash.digest('hex').slice(0, 16)} (compare between computers; needs the same count and near)`);

  // ---- time and memory ----
  log();
  log(`6. Time and memory by size, on this computer (limit ${args.timeout} s per solve). Node, not a browser or a phone`);
  log('   solving = the solver\'s own clock; solver memory = its WebAssembly memory at its peak; heap = JavaScript memory of its thread at the end');
  for (const [group, title] of [['generated', 'Generated (buildable)'], ['one change', 'Near-miss'], ['all random', 'Every cell random']]) {
    const some = measured.filter((e) => e.group === group);
    if (!some.length) continue;
    log(`  ${title}`);
    for (const c of LARGE_CLASSES.map(classOf)) {
      const rows = some.filter((e) => e.pattern.class === c);
      if (!rows.length) continue;
      const wasm = rows.map((e) => e.wasm).filter(Boolean);
      const heap = rows.map((e) => e.heap).filter(Boolean);
      log(`    ${c}: ${rows.length} solves; solving median ${secs(median(rows.map((e) => e.solving)))}, slowest ${secs(max(rows.map((e) => e.solving)))}; reached limit ${rows.filter((e) => e.cut).length}`);
      log(`      solver memory median ${mb(median(wasm))}, most ${mb(max(wasm))}; heap most ${mb(max(heap))}`);
      const bad = rows.filter((e) => e.result.verdict === 'invalid');
      if (bad.length) {
        // with no search for cells, "invalid" is first heard with the answer
        const proven = bad.map((e) => e.provenAt ?? e.solving);
        log(`      invalid ${bad.length}: proven median ${secs(median(proven))}, slowest ${secs(max(proven))}; answered median ${secs(median(bad.map((e) => e.solving)))}, slowest ${secs(max(bad.map((e) => e.solving)))}`);
      }
    }
    const slow = some.reduce((a, b) => (b.solving > a.solving ? b : a));
    const wall = some.reduce((a, b) => (b.wall > a.wall ? b : a));
    log(`    slowest: ${secs(slow.solving)} (seed ${slow.pattern.seed}, ${size(slow.pattern)}); including loading the solver: ${secs(wall.wall)}`);
    const plain = some.filter((e) => e.result.verdict === 'invalid' && e.pattern.kind === 'plain');
    if (plain.length) {
      const bare = plain.filter((e) => !e.result.conflictCells.length);
      log(`    highlights, plain "invalid" answers: ${plain.length - bare.length} found, ${bare.length} none (time limit)`);
    }
  }

  // ---- tail times by size ----
  log();
  log('7. Size against tail time: every first solve of that size, whole answer, solver\'s own clock');
  const at = (list, share) => [...list].sort((a, b) => a - b)[Math.min(list.length - 1, Math.floor(list.length * share))];
  const row = (cells) => log(`  ${cells[0].padEnd(24)}${cells.slice(1).map((c) => String(c).padStart(11)).join('')}`);
  row(['size', 'solves', 'median', '95th', '99th', 'slowest', 'over 5 s', 'unresolved']);
  for (const [name, rows] of [...LARGE_CLASSES.map((c) => [classOf(c), measured.filter((e) => e.pattern.class === classOf(c))]), ['all sizes', measured]]) {
    if (!rows.length) continue;
    const t = rows.map((e) => e.solving);
    row([name, rows.length, secs(median(t)), secs(at(t, 0.95)), secs(at(t, 0.99)), secs(max(t)), t.filter((x) => x > 5).length, rows.filter((e) => e.result.verdict === 'unresolved').length]);
  }
  for (const verdict of ['valid', 'invalid']) {
    const t = measured.filter((e) => e.result.verdict === verdict).map((e) => (verdict === 'invalid' ? e.provenAt ?? e.solving : e.solving));
    if (t.length) log(`  "${verdict}" ${verdict === 'invalid' ? 'first heard' : 'answered'}: median ${secs(median(t))}, 99th ${secs(at(t, 0.99))}, slowest ${secs(max(t))}`);
  }
  const slow5 = measured.filter((e) => e.solving > 5).map((e) => `${e.group} seed ${e.pattern.seed} (${e.pattern.kind}, ${e.result.verdict}) ${secs(e.solving)}`);
  log(`  every solve over 5 s: ${slow5.length ? '' : 'none'}`);
  for (const text of slow5) log(`    ${text}`);
  log();

  // the whole process, one pattern alone: the heaviest of each size
  log('  Whole process peak memory, one pattern solved alone (the one that used most solver memory in its size)');
  const folder = join(here, 'output');
  mkdirSync(folder, { recursive: true });
  const alone = (painting) => {
    const file = join(folder, 'memory-pattern.json');
    writeFileSync(file, JSON.stringify(asInput(painting, 'left')));
    return JSON.parse(execFileSync(process.execPath, [join(here, 'memory.mjs'), bundle, file, String(args.timeout * 1000)], { encoding: 'utf8' }));
  };
  const idle = alone(generate(7, { widths: [2], maxRows: 3 }).painting);
  log(`    for comparison, a 4 string pattern: ${mb(idle.peak)} (solver memory ${mb(idle.wasm)})`);
  for (const c of LARGE_CLASSES.map(classOf)) {
    const rows = measured.filter((e) => e.pattern.class === c && e.wasm);
    if (!rows.length) continue;
    const heavy = rows.reduce((a, b) => (b.wasm > a.wasm ? b : a));
    const used = alone(heavy.pattern.painting);
    log(`    ${c}: ${mb(used.peak)} (solver memory ${mb(used.wasm)}; ${heavy.group}, seed ${heavy.pattern.seed})`);
  }

  if (single) for (const e of measured) log(`${e.group}, seed ${e.pattern.seed}, ${size(e.pattern)}, preferring ${e.preferred}: ${e.result.verdict} in ${secs(e.solving)}${e.pattern.changed ? `; changed ${e.pattern.changed}` : ''}`);

  return { problems, patterns };
}
