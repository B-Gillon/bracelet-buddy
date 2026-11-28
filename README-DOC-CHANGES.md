# Recommended doc changes

## Overwrite these files

- `CLAUDE.md` -> replace with the new `CLAUDE.md`
- `AGENTS.md` -> replace with the new `AGENTS.md`
- `BUILDCENTER.md` -> replace with the new `BUILDCENTER.md`
- `PATTERN-FAMILY-DESIGN-NOTE.md` -> replace with the new `PATTERN-FAMILY-DESIGN-NOTE.md`

## Add this new file

- `KNOT-MODEL-RULES.md`

## Keep as-is for now

- `DEBUGGING-NOTES.md` is useful and internally consistent. [file:748]
- `PATTERN-VALIDITY-PLAN.md` is dense, but it contains important implementation history and current limitations. [file:751]
- `KNOT-MODEL-AUDIT.md` is valuable as evidence backing the canonical rules. [file:753]

## Consider deleting or archiving

- `BUILD-CENTER-INSTRUCTIONS-PLAN.md` appears materially duplicative of `BUILDCENTER.md`; keeping both increases drift risk unless you want one moved to an archive/history folder. [file:746][file:749]
