# OR-Tools CP-SAT validity prototype: design plan

Status: updated 2026-11-29, branch `ortools-solver`. Build steps: (a) parser, (b) model, (c) runner and generator; stop for confirmation after each. V2 stays untouched and in use.

## Decisions
- **Rule change 2026-11-28** (replaces "boundary diamonds give both of their strings one color"):
  1. Every edge half-diamond (all columns) is binding: the string through it has exactly that color. Half-diamonds are not knots.
  2. (Replaced 2026-11-29, below.) An interior diamond in the first or last gap column had to equal one of its two strings.
  3. The solver chooses the start colors and order. Strings never change color; a knot's painted color is on one of its two inputs.
- **Boundary decision 2026-11-29 (owner): none/none.** The first and last columns of half-diamonds just represent the incoming and outgoing strings. Their top and bottom quarter-diamonds stay exact. The middle half-diamonds at the two ends no longer constrain the build. `--boundary first=member,last=member` still runs the strict rule. See "Boundary rule" below.
- **Palette decision 2026-11-29 (owner):** a string may only be a color painted somewhere in the pattern, not any palette color. `--palette painted|all`, default `painted`; `all` is the earlier behavior. A color painted only in unconstrained end cells still counts as painted and is reported by `--starts` (none of the saved patterns has one).
- `--rules old|new` keeps the previous behavior for comparison. Default `new`.
- The visible color can be either input, independent of swap/hold. No direction variable.
- The two-string rule applies at boundary knots too (V2's behavior there is a bug). It no longer applies to the end middle half-diamonds.
- When a knot's inputs are the same color, the new rules report hold.
- Unpainted cells: match V2 (skip), turn off color-count checks, return `incomplete: true`.
- CP-SAT supplies the verdict only. V2 keeps doing highlights.
- Web only. Code goes in `prototypes/ortools/`, outside the app build.
- Exported data lives in `prototypes/ortools/data/` (gitignored) and is never committed.
- Report every disagreement with V2.
- Prototype is Python only for now: no TypeScript runner, no `tsconfig.json` change.

## a) Where the solver runs

| Option | For | Against |
|---|---|---|
| (i) Local Python script | Official OR-Tools, fastest to build and debug | Cannot ship in the app |
| (ii) WebAssembly in the browser | Offline, no server, fits the static Vercel export | Community ports only (`or-tools-wasm`, `cpsat-js`, `cp-sat-wasm`), untested here; size unknown; multithreaded builds need COOP/COEP headers |
| (iii) Python service on Vercel | Official OR-Tools, 500 MB bundle limit | Breaks offline use; network, cold starts, abuse control |

**Recommendation:** (i) first. If it passes stage 1, spike (ii). Use (iii) only if (ii) fails and online-only checking is acceptable.

## b) CP-SAT model

**Lattice.** As `buildRawRows`: `2*length+1` raw rows (gap, main, ..., gap), display position `p = count-1-widthIndex`, 2N edges between neighboring rows, connected as in `candidatePositions`.

**Variables.** One color per edge (one-hot booleans); one `swap` boolean per painted real knot. Color domain: the colors painted in the pattern (`--palette all`: the palette plus any painted color missing from it). The choice cannot change a verdict or a smallest-repair size, since a string of a never-painted color satisfies nothing and can be swapped for a painted one; it changes start counts and which colors a build or repair may show.

**Constraints**
- Real knot, inputs `(L,R)`, outputs `(L',R')`: no swap gives `L'=L, R'=R`; swap gives `L'=R, R'=L`.
- Painted color `own` is on an input: `L=own OR R=own`. Hidden color is the other input.
- Interior-column half-diamonds (gap positions 0 and N): output = input = paint. (Old rules: paint ignored.)
- First and last columns: an edge piece's one edge equals the paint; a middle diamond is unconstrained by default (strict `member`: the paint is on at least one of its two edges). (Old rules: every touching edge equals the paint.)
- Start strings are the first column's outgoing edges, free apart from the above.
- Old rules only, redundant: every row-to-row cut has the start's color counts.

**Unpainted cells** (as V2): an unpainted knot has no constraint at all; an unpainted boundary diamond leaves its edges free. `incomplete` is true when any cell the model reads is unpainted (under the new rules that includes edge half-diamonds, and the end middle ones only under `member`; an unpainted one adds no constraint). A `valid` on an incomplete pattern is weak: strings need not be conserved.

**Pre-checks** (old rules, complete patterns only; both assume fixed start colors):
1. Start and end color counts must match (end diamonds 1, interior 2).
2. No painted knot may use a color that no starting string has.

Under the new rules they are **off by default** and unsound if forced on (`--prechecks on` warns).

Possible sound replacement, **not implemented, needs approval**: for each color take the most cells of that color in any one column (leaving out cells the boundary rule ignores); those totals must not exceed 2N. (Cells in one column sit on separate strings, and colors are conserved.) It replaces check 1 and absorbs check 2, which has no separate sound form. On the saved data under the strict boundary it would prove 9 of the 10 invalid patterns (not #25) and rejects no valid one; not re-measured under none/none.

**Status mapping**

| CP-SAT | Result |
|---|---|
| `OPTIMAL` / `FEASIBLE` | valid, only after an independent checker confirms every edge |
| `INFEASIBLE` | invalid |
| `UNKNOWN` (time limit) | unresolved |
| `MODEL_INVALID`, checker failure, bad input | error, never a verdict |

**Determinism and limit.** 1 worker, seed 0, 10 s wall-clock limit per solve.

**Environment.** OR-Tools **9.15.6755** (installed 2026-11-28 in the Linux sandbox, Python 3.10.12):

```
python3 -m pip install --user ortools==9.15.6755     # Linux sandbox
py -m pip install ortools==9.15.6755                 # Windows
```

Run from `prototypes/ortools`: `python3 solve.py`, `python3 solve.py --rules old`, `python3 solve.py --starts`, `python3 solve.py --palette all --starts 21`, `python3 solve.py --show 22`, `python3 -m unittest discover -s tests` (on Windows use `py`).

**Tie-break (new rules, none/none).** If a build that also matches the end middle half-diamonds exists, that build is returned. It never changes a verdict. When no such build exists, the returned build is any valid one; it does not try to match as many end cells as possible.

**Notice.** Valid under none/none but invalid under member/member = "valid, with a notice". It lists the end cells that cannot all match and the repairs found under member/member, ranked as in `--explain`. Shown in the verdict table, `--starts`, `--show`, `--suggest`, `--explain` (text and JSON field `notice`: `applies`, `message`, `cells`, `groups`, `repair_search`, `repairs`) and the HTML pages.

**Output.** `status`, `incomplete`, `reason`, `solveMs`; edges kept only for the checker.

## c) Input

`prototypes/ortools/data/patterns-export.txt`: 26 rows, pipe-delimited table with `display_number, name, palette, grid_main, grid_gap` (last three are JSON). `main` is `[N][length]`, `gap` is `[N+1][length+1]`, unreversed. The loader rejects other shapes.

V2 results come from the recorded table below. A TypeScript comparison runner is deferred; if one is added under `prototypes/`, add `prototypes` to `tsconfig.json` `exclude`.

## d) Tests

Current verdicts (2026-11-29, none/none): as the New column below, except #14 and #15 are valid, with a notice. The table and the older start counts below were measured under the strict boundary.

Valid start orders under the current defaults (cap 50), `--palette all` then `painted`:

| # | 1 | 4 | 6 | 7 | 14 | 15 | 16 | 18 | 21 | 22 | 23 | 24 |
|---|---|---|---|---|---|---|---|---|---|---|---|---|
| all | 47 | 50+ | 16 | 50+ | 3 | 3 | 50+ | 50+ | 7 | 7 | 2 | 11 |
| painted | 47 | 50+ | 16 | 50+ | 3 | 3 | **1** | 50+ | **1** | **3** | 2 | 11 |

Verdicts for all 20 complete patterns are identical under both settings.

**Saved patterns, complete** (run 2026-11-28; old = previous rules):

| Patterns | Old | New | V2 today |
|---|---|---|---|
| 16, 21, 22, 23, 24 | valid | valid | valid |
| 4, 6, 18 | valid | valid | unresolved |
| **1, 7** | invalid | **valid** | unresolved |
| 2, 3, 5, 14, 17, 19, 20 | invalid | invalid | invalid |
| 13 | invalid | invalid | reports unresolved (search exhausted) |
| 15, 25 | invalid | invalid | unresolved |

New-rule results are CP-SAT's, not yet confirmed by the owner. V2 still applies the old boundary rule, so it is no longer a reference for patterns where the rules differ.

Valid start assignments under the new rules (cap 50), palette colors / painted colors only: #1 21/21, #4 50+/50+, #6 8/8, #7 5/5, #16 50+/1, #18 50+/45, #21 7/1, #22 7/3, #23 2/2, #24 6/6.

**Incomplete patterns** (not supported yet; previous expectations were made under the old rules and need re-checking): 8, 9, 10, 26 tentatively valid; 11 invalid; 12 open.

**Synthetic**

| Case | Expected |
|---|---|
| One knot, pink: cyan+cyan in, cyan+cyan out | invalid (V2: valid) |
| One knot, pink: pink+cyan in, pink+pink out | invalid (V2: valid) |
| Control: pink+cyan in, cyan+pink out | valid |
| Braids simulated with random swaps | valid |
| All tiny grids (N up to 2, length up to 3, 2 colors) against brute force | identical |

The two invalid one-knot cases stay as permanent regression fixtures. An unexpected result is investigated and reported, never forced.

The report lists the new verdict beside V2's recorded one, with times and the cause of each disagreement. Generated cases are labeled synthetic; one corrupted cell makes a case only probably invalid.

**Prior verdicts.** #1 was valid under V1, invalid under the old rules, and is valid again under the new rules. #3 (V1: invalid) is invalid under both.

**Step (b) result, old rules (2026-11-28).** All 20 complete patterns decided, same verdict with pre-checks on and off.

**Rule change result (2026-11-28).** All 20 decided by CP-SAT alone; slowest #4 (about 0.6 s). Only #1 and #7 flip. Verdicts and start counts matched a throwaway independent search on 4,000 synthetic grids (counts checked on 500). Every saved invalid pattern was also confirmed outside CP-SAT.

**Visual check, before (c).** `py solve.py --html 22` (or `--html all`) writes `prototypes/ortools/out/solution-<n>.html` (gitignored, self-contained). Step (b) is not confirmed until these have been reviewed.

**Added to (c).** Save the 6,000-grid brute-force comparison as a repeatable test with a fixed seed, labeled synthetic. Under the new rules the brute force must also try every start assignment.

**Generator note for (c).** Paint generated braids by the new rules (half-diamonds exact). End middle diamonds are unconstrained; painting them with one of their two strings also makes the braid valid under the strict boundary.

## Suggestions for invalid patterns (updated 2026-11-28)

`python3 solve.py --suggest <n> [--time-limit 10] [--repaint-max-cells 10] [--repaint-max-percent 5]`, new rules only. `solve` is the only judge: a candidate is listed only if it returns valid. Writes text and `out/suggest-<n>.json`. Code: `suggest.py`.

**Shapes** (needed for all kinds except repaint): every color is `cycle[coordinate mod T]`.
- diagonal: `x + s*y`
- chevron: `x + s*min(y, N-y)`
- zigzag: `y + s*triangle(x + offset, S)`

**Kinds**
- **String counts:** same shape and cycle at 2-12 knots wide, nearest first.
- **Stripe periods:** equal widths. Diagonal: `K*wd` divides 2N. Chevron: divides N. Zigzag: only 2 colors, odd width, `2*wd` dividing 2N and 2S.
- **Stripe width changes** (diagonal and chevron): colors in order, new widths with a total dividing 2N (chevron: N), least total change first. Stops at 8 valid, 200 tried, or a total change of 8.
- **Smallest repaint:** CP-SAT, 8 workers. Offered only when a proven minimum within both limits (default 10 cells and 5% of painted cells); the JSON keeps the data either way. Equal minimums can give different cells between runs.
- Chevron and zigzag candidates also say whether the plain technique can paint them (`simple_build`).

**Length labels.** The test length is the largest of 40, 3 x strings and the stored length. Every length from 1 up is solved. Labels: "valid at any length tested", "valid up to N columns" (with any gaps), and candidates invalid at the stored length are dropped. Shaped grids are extended by their formula; other grids only if their columns repeat at least twice. A repaint usually cannot be extended. `as_drawn` gives the same report for the original.

## Chevron and wave experiment (2026-11-28)

`python3 experiment.py [A B C D]`, synthetic data. Re-run 2026-11-29 under none/none and painted colors: output identical to the 2026-11-28 run. The chevron comparison also has no exceptions (396 cases) when the end middle diamonds are left out of it (one-off check, not in the script). Assumption (to be confirmed by the owner): forward and backward knots both exchange the strings; forward shows the left string, backward the right; a wave switches every knot's direction every S columns.

- **Chevrons:** buildable with these knots exactly when the color repeat divides the half-width N (396 design cases, no exceptions; 576 simulated builds). The repeat is the half-start read as strings 1,3,5...6,4,2 from the edge. The center knot's direction does not matter.
- **Waves:** a continuous zigzag exactly when the repeat T divides 2N and 2S and `color(u) == color(-u)` (58,842 builds, 3 colors, T <= 8, no exceptions). Equal stripes qualify only with 2 colors of odd width.
- **Not determined:** any rule for mixed knots (e.g. 3 colors x 2 chevron valid at N = 6-9 and 12, not 10 or 11); single-switch waves; switching along diagonal knot rows; non-mirrored chevron starts.

## Findings (2026-11-28)

Re-run 2026-11-29 (none/none, painted colors): `--suggest` string counts, stripe periods and width changes for #25 and #13 are unchanged. As drawn, #25 now holds to 7 columns (was 5) and #13 to 4 (was 3). #25's repaint is a proven 5 of 192 cells (was 7 of 202) and needs more than the default 10 s. #13's repaint is still unproven (at 55 s: 113 of 675, at least 94). The bullets below are as measured on 2026-11-28.

- Owner's stripe predictions: all eight matched.
- **Open point:** 18 and 20 strings were expected to be length-limited for 4 x 2 diagonal stripes. They are not: valid at every tested length (18 also at 401), with independently checked builds that mix swaps and holds. A repeat that does not divide the string count only rules out all-swap builds. 12 strings holds to 5 columns under the strict boundary and 7 under none/none (14 strings: 6 and 8; 22: 10 and 12; 8, 16, 18, 20, 24 valid at any length tested under both).
- #25: 5 string counts, 12 stripe periods, width changes of total 2; repaint 7 of 202 cells.
- #13: 20 strings, 6 stripe periods, width changes of total 2, all buildable with plain knots.
- #14, #15: 1-cell repaint (strict boundary; under none/none they are valid, with a notice). #17, #19, #20: proven repaints over the limit. #2, #3, #5: repaint times out.

## Explaining an invalid pattern (2026-11-28)

`python3 solve.py --explain <n> [--time-limit 60] [--boundary ...] [--palette ...]`, new rules only. The table was re-run 2026-11-29 under none/none and painted colors; earlier strict-boundary values are in parentheses where they differ. Writes text, `out/explain-<n>.json` and `out/explain-<n>.html`. Code: `explain.py`. No on-screen wording yet.

- **Smallest repairs:** the size comes from the repaint model; every repair of that size is then listed, up to 20, and re-solved. No size cap. A repair is a set of cells with their new colors. Listing stops after 60 s. If the size is not proven, only the best found is shown.
- **Row repeats:** per stored row, the shortest period (shown at least twice) that misses at most 2 cells and clearly predicts them.
- **Ranking (updated 2026-11-29):** repairs that restore the repeat come first (every changed cell goes to the predicted color), then by size. Ties share a rank. If no smallest repair restores it, the repair setting every repeat-breaking cell back is added when it re-solves valid, whatever its size.
- **Names:** "Breaks the repeating pattern" (fixes repeat-breaking cells) and "Smallest fix" (proven fewest cells); a repair can have both.
- **Where the problem is:** CP-SAT assumptions give a core, shrunk one cell at a time. The result is irreducible (dropping any cell makes it satisfiable), not necessarily the smallest, and others may exist.
- **Colors needed:** lower bound per color = most cells of that color in one column. A sum above the string count proves invalid (true for 7 of the 8 invalid patterns; not #25).

| # | Smallest | Listed | Restores repeat | Conflict cells | Seconds |
|---|---|---|---|---|---|
| 2 | 309 (311) | 11, time stop (9) | no | 4 | 81 |
| 3 | 12 (18) | 4, time stop (8) | no | 11 (13) | 82 |
| 5 | 29 (not proven: 50, at least 31) | 1, time stop | no | 3 | 127 at `--time-limit 100` |
| 13 | not proven: 104, at least 94 (119, at least 97) | 1 | no | 17 | 143 |
| 17 | 41 (47) | 20, more exist | no | 4 | 3 |
| 19 | 9 (11) | 20, more exist | no | 5 | 0.3 |
| 20 | 8 (10) | 20, more exist | no | 3 | 1 |
| 25 | 5 (7) | 7, time stop (2) | no | 13 | 81 |

In every case the top repair is a smallest fix (for #13, the best found) and does not restore a repeat. #14 and #15 are now valid, with a notice.

- **Proof times vary.** #5 was not proven in a 60 s run (36, at least 29), then proven at 29. A 165 s repaint of #13 reached 99, at least 94, without proof.
- **Fixed 2026-11-29:** when the size was proven but listing ran out of time with nothing found, no repair was shown (seen on #5). The repair that proved the size is now kept.
- The column color bound still exceeds the string count for all of these except #25 (#3: 17 of 12, was 18; #5: 18 of 12, was 20).

**Intent (decided 2026-11-29):** a repeating pattern most likely contains a mistake, so #15 now lists its 4-cell repeat repair first. #14 lists its two 1-cell repeat repairs and does not add the 2-cell one. On #3 the 8-cell repeat repair is invalid, so it is not shown.

**Open:** on #15, three 2-cell and four 3-cell subsets of the 4 cells are also valid; only the full 4-cell repair is listed.

At 60 s the minimum is proven for #2 and #3, which time out in `--suggest` at 10 s.

## Boundary rule: DECIDED none/none (2026-11-29)

The owner's decision, 2026-11-29: the first and last columns of half-diamonds just represent the incoming and outgoing strings. The top and bottom quarter-diamonds stay exact. The middle half-diamonds at the two ends no longer constrain the build.

`--boundary first=<member|none>,last=<member|none>`: default `none,none`; new rules only; works with the table, `--show`, `--html`, `--starts`, `--suggest` and `--explain`. `member` requires that column's middle diamonds to be on one of their two strings. Non-default pages from `--html` are written as `solution-<n>-first-..-last-..html`. `--suggest` and `--explain` file names do not change with the boundary, so a later run overwrites an earlier one.

Verdicts under none/none (run 2026-11-29): only #14 and #15 differ from member/member. Both are valid, with a notice: two end cells can each match, but not both in one build.

The experiment that preceded the decision:

Result on the 20 complete patterns (6 skipped for blank cells: 8, 9, 10, 11, 12, 26). Order: member/member, member/none, none/member, none/none (first/last).

| Patterns | Verdicts |
|---|---|
| 14, 15 | invalid, valid, valid, valid (**changed**) |
| 1, 4, 6, 7, 16, 18, 21, 22, 23, 24 | valid under all four |
| 2, 3, 5, 13, 17, 19, 20, 25 | invalid under all four |

Every change is invalid to valid; no exceptions. `tests/brute.py` (independent exhaustive search) agrees under all four on 14-24. The other complete patterns (1-7, 13, 25) are too large for it.

## e) Pass/fail

**Stage 1, Python.** All must hold:
1. Every case with a stated expectation matches, or you accept the explained difference.
2. Old rules: same verdicts with the pre-checks and per-cut constraint off.
3. Every valid result passes the independent checker.
4. No `unresolved` on any saved pattern within 10 s; median under 1 s.
5. Same verdict on 5 repeat runs.
6. No unexplained disagreement with V2.

**Stage 2, WebAssembly.** All must hold:
1. Same verdicts as Python.
2. Runs offline on the deployed web build without breaking sign-in or sync.
3. Under 10 MB added (compressed); under 3 s per pattern on your phone, off the UI thread.

Wiring in is a separate approval.

## Known V2 issues (not fixed; logged in DEBUGGING-NOTES.md)
1. Two-string rule not enforced next to the boundaries (can report impossible as valid).
2. An exhausted search with no solution is reported as `stepLimitReached` (#11: 186 steps, #13: 6 steps, cap 500,000).
