# Pattern solver (Build Center only)

Decides whether a fully painted pattern can be tied, and picks one build.
Rules: none/none boundary, painted palette, the solver chooses the start strings.
Hidden string colors and edge colors are one SAT problem (CaDiCaL in
WebAssembly), solved in a web worker.

## Use

`checkBuildability(dualGrid, palette)` in `checkBuildability.ts` is the only
entry point. It never rejects.

- `verdict`: `valid`, `invalid` or `unresolved`. A time limit (20 s to solve,
  15 s to load) or any failure is `unresolved`, never `invalid`.
- `reason`: for `unresolved`, `load`, `timeout` or `error`.
- `conflictCells`: for `invalid`, painted cells that cannot all be matched. Not
  searched for in a pattern with stripe rows, which the app does not highlight.
  The search gets `HIGHLIGHT_LIMIT_MS` (3 s, `engine.ts`) after "invalid" is
  proven; if it does not finish, there are none. The `onInvalid` option hears
  "invalid" before the search.
- `notice`: for `valid`, set when the build leaves a painted end half-diamond
  unmatched. `notice.unproven` is set when that is not proven for every build
  (the work limit below was reached).
- `build`: for `valid`, the start strings and every edge color of one build. The
  same pattern gives the same build.

Unpainted cells (any empty cell in either grid) are refused before solving.
Web only: where there are no web workers the answer is `unresolved`.

## Stripe rows (no editor controls or drawing yet)

`checkBuildability` also takes `{ strings, sections }`. Sections are tied in
order: diamond sections (`main`, `gap`, as above) and single stripe rows
(`color`).

- In a stripe, the string at the left or right edge knots across all the others
  and finishes on the other side; the others move one place toward the side it
  left. It must have the stripe's color. The solver picks the side.
- Each diamond section has its own two flat ends. Two diamond sections may not
  touch.
- Where an end meets a stripe (a seam), no half-diamond decides the verdict, not
  even the top and bottom ones: they only count toward the notice. The two ends
  of the whole bracelet follow the rules of a plain pattern.
- Among valid builds: the fewest side changes from one stripe to the next, then
  the preferred side at the earliest stripe, and only then painted end
  half-diamonds (as below, with the sides fixed). `preferredSide` ('left' by
  default) only breaks ties.
- A stripe on the other side has `otherSide`, judged with the stripes before it
  kept on their chosen sides: 'required' (no build then has it on the preferred
  side) or 'changes' (it would take more side changes). In a pattern with no
  diamonds every build can be mirrored.
- `build.sections` lists each section; `sideChanges` is set where it applies.
  An invalid pattern with stripe rows has no `conflictCells` or
  `conflictStripes`. `diagram.ts` does not draw sections yet.

## Build

The app loads the prebuilt files in `public/solver/`. They are committed, and
Vercel ships them as they are (its build runs only `expo export`).

    npm run build:solver              rebuild after changing utils/solver/
    npm run build:solver -- --check   fail if the committed files are stale

`public/sw.js` caches the worker and the `.wasm` when it installs, so the first
Build Center visit works offline. Renaming either file means updating it there.

## End half-diamonds

When no build matches every painted end middle half-diamond, ends are added one
at a time in a fixed order while a build still exists. No further end can then be
matched, but this is not guaranteed to be the largest possible number.

Each attempt (all ends at once, then each end) is limited to
`HALF_DIAMOND_CONFLICT_LIMIT` conflicts (`engine.ts`). Past it the end is left
out, so "as many as can be found within a fixed effort". The limit counts work,
not time, so the same pattern gives the same build on every device. The
logic-solver fallback cannot count conflicts and ignores it. The
Python prototype does not try: it returns any valid build in that case.

## Test

    cd prototypes/ortools && python golden.py   # optional, needs the export file
    npm run test:solver

The golden comparison is skipped without the golden file. Pattern data stays in
`prototypes/ortools/data/`, which git ignores.

## Fallback: logic-solver

If `cadical-wasm` has to be dropped, `backends/minisat.ts` runs the same model on
`logic-solver` (MiniSat in plain JavaScript, no `.wasm`):

    npm run build:solver -- --backend=logic-solver

Commit the new `public/solver/solver-worker.js` and delete `cadical.wasm`. It is
slower, larger, and cannot be interrupted (the time limit ends the worker). It
was measured in the spike but is not shipped or tested in the app. Run the tests
and check large patterns before relying on it.

## Cleanup, after Brandon approves the testing

- Remove the `?solver=old` switch: `utils/oldSolverSwitch.TEMPORARY.ts` and every
  use of it in `screens/BuildCenterScreen.tsx`.
- Delete the old validity files: `utils/patternValidityV2.ts`,
  `utils/familyAwareValidity.ts`, `utils/patternFamilyDetection.ts` and their
  `.test.manual.ts` files. `utils/patternValidity.ts` (V1) stays: live
  highlighting uses it.
- Remove the unused validity warnings from `SavedModal`
  (`components/BuildScreenModals.tsx`).
