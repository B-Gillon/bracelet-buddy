# Solver verification (utils/solver), 2026-12-01

Branch `integrate-solver`, not pushed. Figures were measured at commit `dcdfdbd`, on Claude's cloud Linux machine in Node, not a browser or phone.

## Supported sizes

**Sizes above the tested range are unsupported.** The tested range is up to 30 strings by 100 knot rows. The app allows no more than Width 15 (30 strings) by Length 50 (99 knot rows).

| Setting (`utils/sizeLimits.ts`) | Width x Length | Applies |
|---|---|---|
| `APP_MAX_SIZE` | 15 x 50 | everywhere but the public site |
| `PUBLIC_MAX_SIZE` | 11 x 25 | the public site |
| `PUBLIC_CEILING_SIZE` | 13 x 38 | the most the public limit may be raised to (tests enforce it) |
| `PUBLIC_HOSTNAME` | `bracelet-buddy.vercel.app` | how the public site is recognised |

**A custom domain needs `PUBLIC_HOSTNAME` updated**, or it gets the larger app maximum. The same is true of any other address that serves the live site. The name is matched exactly.

- Units: Width = knots across (strings = 2 x Width). A length of L is 2L-1 knot rows; each stripe row is one more. A pattern is held to 2 x Length limit - 1 knot rows (99 in the app, 49 on the public site).
- A stripe between two columns adds no knot row (it splits the diamonds); one at an end, or beside another stripe, adds one.
- Existing larger patterns still open, paint, save (including Save As New), solve and shrink, but cannot grow. No saved data changes.
- The limits are in the app only, not in the database or the solver. The live site (`master`) has none until this is merged.
- Within Set 4, widths 12 and 14 were not generated (22, 26 and 30 strings were).
- Phones are slower and untested; measure on a real phone before raising a limit.

## Command

`npm run test:verify` (details in `verify/README.md`)

| Option | Meaning |
|---|---|
| `set=1` to `set=4` | plain small (default) / stripes and mixed / medium / large |
| `count=N` | generated patterns (default 20; Set 4: 18) |
| `near=`, `random=` | one-change and random patterns (near: Set 4) |
| `seed=N` | rerun one pattern (add its `set=`) |

Full Set 4: `set=4 count=180 near=720 random=45` (about 30 minutes here). Solver unit tests are separate: `npm run test:solver`.

## Results (no problems found in any set)

| Set | Sizes | Run | Result |
|---|---|---|---|
| 1 plain | widths 2,3,4,5,7,9 (4-18 strings), 1-19 knot rows | count=1000 | 1000/1000 pass; brute force 22,801 answers, 0 disagreements |
| 2 stripes, mixed | 4-10 strings | count=1000 | 1000/1000 pass; brute force 18,328 answers, 0 disagreements |
| 3 medium | 12-20 strings, 8-50 rows | count=1000 random=100 | 1000/1000 pass; no choice proven wrong; slowest seen 3.15 s |
| 4 large | 22-30 strings, 46-100 rows | count=180 near=720 random=45 | 180/180 pass; 1125 first solves, 0 unresolved; median 0.24 s, 99th 3.91 s, slowest 14.09 s |

Set 4 also: ortools-solver 0 disagreements (142 plain "invalid", 241 other plain). Fresh and reused-solver repeats identical, except one case where highlights were found in one run and not the other (3 s cap).

Set 4 slowest by size (strings x knot rows): 22x50 1.76 s, 22x75 3.21, 22x100 9.69; 26x50 3.16, 26x75 3.17, 26x100 5.02; 30x50 2.79, 30x75 10.16, 30x100 14.09.

Every tested solve at 26 strings x 75 knot rows or smaller (within Set 4's 22+ string sizes) finished within 3.21 s. At the public limit's nearest class, 22 strings x 50 rows, the slowest was 1.76 s.

## Known limits

- Stripes-only solves take up to about 14 s (12 s in most repeats), spent proving the fewest side changes. Accepted by Brandon: no change, no work limit.
- "invalid" for patterns with stripes is NOT compared with ortools-solver (it has no stripes): 165 verdicts in Set 4. Brute force covers only very small stripe patterns.
- At Set 3 and 4 sizes, the choice among valid builds can be proven wrong by a witness, never proven right.
- Highlights have a 3 s time cap, so a slower device may show none.
- 4 of 105 notices in Set 4 generated answers were "not proven" (10,000-conflict limit).
- Above the tested range: in a spot check at Width 30, Length 100 (20 s limit), 3 of 9 buildable patterns were unresolved and others took up to 13.7 s. The 3 had been proven buildable and ran out of time choosing the build.
- The "couldn't be checked in time" message says it cannot tell whether the pattern can be tied, which is untrue in that last case. To be changed separately.
