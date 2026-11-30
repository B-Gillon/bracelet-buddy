# Solver verification (plain diamond patterns)

    npm run test:verify                      20 patterns
    npm run test:verify -- count=1000        1,000 patterns
    npm run test:verify -- seed=17           rerun one pattern, with details

Other options: `first=101` (first seed), `random=50` (random paintings),
`max-rows=20` (knot rows), `timeout=20` (seconds), `brute=no`.
The same seed gives the same pattern only with the same `max-rows`.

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
- The four end quarter-diamonds are exact.
- Starting strings use only painted colors.
- The middle end half-diamonds are not checked.

## Not covered

Stripe rows, unfinished patterns, conflict highlights, the end half-diamond
preference and notice, knot arrows, the Build Center screen, and the built
`public/solver/` worker (the sources are tested; `npm run build:solver --
--check` confirms the built file matches them).
