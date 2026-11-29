# Debugging Notes

Practices adopted from real incidents in this project - not a general style guide, each entry below traces back to something that actually went wrong once.

## Verify against the import graph, not against a filename or an attachment label

**What happened:** a report that Build Center still blocked a pattern after the family-aware V2 solver routing was wired in included an attached file named `BuildCenterScreen-6.tsx`, sourced from an external tool export. That attachment's contents (`computePatternValidityV2` called directly, gate `!validity.valid`) did not match the live screen. The actual cause: this repo has two files with similar names - `screens/BuildCenterScreen.tsx` (imported by `App.tsx`, the one the app renders) and `screens/BuildCenterScreenV2.tsx` (unused, no importer anywhere, predates the family-aware routing work). The external export had captured the dead file, not the live one - confirmed by direct `grep`/`Read` against `App.tsx`'s actual import statement and the live file's actual gate expression, cross-checked with mtime and a sha256 hash of the real file on disk.

**Rule going forward:** the import graph is the only source of truth for "what does the running app actually execute." Concretely, for any "is X wired in" question:

1. Start at the real entry point (`App.tsx` for this project) and follow its actual `import` statements - never a filename that merely looks right, never a screen name mentioned in a bug report, never a file whose name has a numeric or "V2"-style suffix similar to a known-live file.
2. If a report includes an attached file, exported snapshot, or any other externally-sourced code (a different tool's export, a pasted snippet, an S3-hosted "current" copy, etc.), treat it as unverified until it's been checked against the live imported file - by content, not by filename. A plausible-looking file is not evidence; only a diff or an independent read of the actual file the import graph resolves to counts as evidence. This matters more, not less, when the attachment "looks right" - a stale-but-structurally-similar file is exactly the case where a name-only check gives false confidence.
3. When a similarly-named alternate file is found during this kind of audit, mark it (a top-of-file comment stating it isn't imported anywhere, per the existing convention on `screens/BuildCenterScreenV2.tsx`) rather than silently ignoring or deleting it - future audits should see the marker immediately instead of re-discovering the same dead end.

## Known open bugs in `utils/patternValidityV2.ts` (logged 2026-11-28, not fixed)

Found while planning the OR-Tools prototype. V2 is deliberately unchanged.

### 1. Two-string rule skipped next to the start and end columns

**What happens:** at a real knot whose two colors differ, the two incoming strings (and the two outgoing strings) must be one of each. V2's check only looks at neighbors that are not boundary (ground-truth) positions (`propagateFrom`, "Bijectivity check", skips unless there are two such neighbors; with one, it can fill an unset edge but does not reject a wrong one). So V2 can report an impossible pattern as valid.

**Reproduction:** one knot painted pink, main width 1, length 1.
- cyan+cyan in, cyan+cyan out: V2 says valid; correct answer is invalid.
- pink+cyan in, pink+pink out: V2 says valid; correct answer is invalid.
- Control, pink+cyan in, cyan+pink out: valid.

These are regression fixtures in `prototypes/ortools/`.

### 2. "Unresolved" reported when the search was actually exhausted

**What happens:** `stepLimitReached` is computed as `!solved && solver.contradictions.length === 0`. Backtracking (`undoTo`) removes contradictions, so a search that tries everything and finds nothing is reported the same way as one that ran out of steps. This contradicts point 5 of the file header.

**Seen on saved patterns:** #11 (search ended after 186 steps) and #13 (after 6 steps), against a 500,000-step cap. Build Center shows "This Pattern Couldn't Be Fully Checked" for these instead of reporting a conflict.

## Design rule change: boundary columns and edge half-diamonds (2026-11-28)

Given by the owner of the design rules. It replaces the earlier answer that first-column paint fixes both strings.

1. Edge half-diamond paint is binding in every column. Half-diamonds are not knots, but the string passing through has exactly that color.
2. An interior diamond in the first or last gap column must equal at least one of its two strings, not both.
3. The solver chooses the start colors and order. Strings never change color; each painted knot color is carried by one of its two inputs.

**Status:** implemented only in the prototype (`prototypes/ortools/`, `--rules new`, default). `utils/patternValidityV2.ts` and the app still use the old behavior (boundary diamonds fix both strings; interior-column half-diamonds are ignored) and have not been changed. Saved patterns whose verdict flips from invalid to valid: #1 and #7.

## Prototype: stripe check and suggestions (2026-11-28)

- Diagonal stripes of 4 colors x width 2 are impossible on 12 strings but valid on 8 and 16 under the new rules. This is a property of the design, not a solver bug: all eight owner predictions matched.
- `solve.py --suggest <n>` (prototype only) proposes other string counts, other stripe periods and a smallest repaint for invalid patterns. V2 and the app are unchanged.
- Limit to know: on large or irregular patterns the repaint often times out, and its result can be hundreds of cells.



## Prototype: length limits, chevrons and waves (2026-11-28)

- A suggestion valid at a short stored length can fail longer, so every candidate is now solved at every length up to a test length (`prototypes/ortools/suggest.py`).
- "The stripe repeat must divide the string count" is not a validity rule when swap and hold are free: 18 and 20 strings build an 8-column repeat. Owner has not yet confirmed this is physically acceptable.
- Detection note: a zigzag's coordinate only spans width + segment, so requiring its color repeat to show twice rejected real waves.
- Chevron and wave rules in `experiment.py` rest on an assumed knot technique. V2 and the app are unchanged.


## Prototype: explaining invalid patterns (2026-11-28)

- `solve.py --explain <n>` (prototype only) lists the smallest repaints, ranks those that restore a row's repeat first, and marks an irreducible set of conflicting cells. V2 and the app are unchanged.
- Smallest is not always what was meant: #15 has 1-cell repairs, while restoring its rows takes 4 cells.
- Large repairs (#5, #13) are not proven minimal within 60 s, and repeated runs give different sizes (#13: 101, 119).
- Narrowing the conflict set of #13 needed a second, multi-worker try per cell when one worker gave no answer in 10 s; the full run takes about 2 minutes.

## Prototype: boundary experiment, repair names, string display (2026-11-29)

- **The boundary rule is still undecided, pending the experiment.** Default remains: interior diamonds of the first and last columns must match one of their two strings.
- `--boundary first=<member|none>,last=<member|none>` changes only #14 and #15 (invalid to valid under each of the three weaker settings). V2 and the app are unchanged.
- `--explain` now lists repeat-restoring repairs first and names them. A smallest repair and the intended one can differ (#15: 1 cell against 4).
- Solution pages list the start and end strings one by one.

## Prototype: boundary rule decided, none/none (2026-11-29)

- **Decision (owner, 2026-11-29):** the first and last columns of half-diamonds just represent the incoming and outgoing strings. Top and bottom quarter-diamonds stay exact; the middle half-diamonds at the two ends no longer constrain the build. Replaces the "undecided" entry above. `--rules old` is unchanged.
- Only #14 and #15 changed (invalid to valid). Both are flagged "valid, with a notice": either end cell can match, but not both in one build. `--boundary first=member,last=member` gives the earlier verdicts.
- Stripe length limits also moved: 12 strings now holds to 7 columns (was 5), 14 to 8 (was 6), 22 to 12 (was 10).
- Earlier explain, suggest and experiment results were measured under the strict boundary.
- V2 and the app are unchanged.

## Prototype: string colors limited to painted colors (2026-11-29)

- **Decision (owner, 2026-11-29):** a string may only be a color painted somewhere in the pattern. `--palette painted|all`, default `painted`.
- No verdict changed. Valid start orders dropped for #16 (50+ to 1), #21 (7 to 1) and #22 (7 to 3).
- Re-run under none/none and painted colors. Smallest repairs: #2 309 (was 311), #3 12 (18), #5 29 (unproven 50), #13 unproven 104 (119), #17 41 (47), #19 9 (11), #20 8 (10), #25 5 (7). None restores a repeat. Conflict cells changed only on #3 (11, was 13). These changes come from the boundary decision, not the palette one.
- Stripe suggestions unchanged; as-drawn length limit #25 7 (was 5), #13 4 (was 3). Chevron and wave experiment output unchanged.
- Fixed in `explain.py`: a proven smallest repair could go unlisted when listing ran out of time.
- V2 and the app are unchanged.
