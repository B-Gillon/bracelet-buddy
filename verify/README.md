# Solver verification

    npm run test:verify                          Set 1: plain diamond patterns, 20
    npm run test:verify -- count=1000
    npm run test:verify -- set=2                 Set 2: stripes and mixed, 20
    npm run test:verify -- set=2 count=1000
    npm run test:verify -- seed=17               rerun one pattern (add set=2 for Set 2)

Other options: `first=101` (first seed), `random=50` (random paintings),
`max-rows=20` (rows), `timeout=20` (seconds), `brute=no`. The same seed gives
the same pattern only with the same `max-rows` and the same generator version.

Results are saved in `verify/output/` (ignored by git).

## What is independent

`simulator.mjs`, `generator.mjs`, `convert.mjs`, `check.mjs` and `brute.mjs`
import no solver or app code. `solver-entry.mjs` is the only file that touches
the solver. The generator and brute force use the simulator's knot, so a wrong
rule there would be wrong in all three; it would show as a disagreement with
the solver unless the solver had the same mistake.

## Rules checked

- 4 knot types: either string shows; the two trade places or stay.
- Edge strings pass through interior half-diamonds and match the paint.
- The two ends of the bracelet: corner quarter-diamonds are exact.
- Stripe: an edge string knots across all the others and ends on the far side.
  A turn-back is a stripe starting from the other side than the one before.
- Seams (a diamond section next to a stripe): no half-diamond decides.
- Half-diamonds that do not decide count as matched when either string there has
  the color. The notice must list exactly those the build leaves unmatched.
- Order of choice: fewest side changes, then the preferred side at the earliest
  stripe, then those half-diamonds. Checked in full by brute force; on larger
  patterns only against the generator's own build.
- Starting strings use only painted colors.

## Widths

Width is knots across a full row, strings = 2 x width. Set 1: widths 2, 3, 4, 5,
7, 9. Set 2: widths 2 to 5. The app and solver have no odd string counts.

## Not covered

Unfinished patterns, conflict highlights, knot arrows, the row messages, how
the app cuts its stored grid at a stripe, any screen, and the built
`public/solver/` worker (the sources are tested; `npm run build:solver --
--check` confirms the built file matches them).
