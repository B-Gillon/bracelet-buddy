# Debugging Notes

Practices adopted from real incidents in this project - not a general style guide, each entry below traces back to something that actually went wrong once.

## Verify against the import graph, not against a filename or an attachment label

**What happened:** a report that Build Center still blocked a pattern after the family-aware V2 solver routing was wired in included an attached file named `BuildCenterScreen-6.tsx`, sourced from an external tool export. That attachment's contents (`computePatternValidityV2` called directly, gate `!validity.valid`) did not match the live screen. The actual cause: this repo has two files with similar names - `screens/BuildCenterScreen.tsx` (imported by `App.tsx`, the one the app renders) and `screens/BuildCenterScreenV2.tsx` (unused, no importer anywhere, predates the family-aware routing work). The external export had captured the dead file, not the live one - confirmed by direct `grep`/`Read` against `App.tsx`'s actual import statement and the live file's actual gate expression, cross-checked with mtime and a sha256 hash of the real file on disk.

**Rule going forward:** the import graph is the only source of truth for "what does the running app actually execute." Concretely, for any "is X wired in" question:

1. Start at the real entry point (`App.tsx` for this project) and follow its actual `import` statements - never a filename that merely looks right, never a screen name mentioned in a bug report, never a file whose name has a numeric or "V2"-style suffix similar to a known-live file.
2. If a report includes an attached file, exported snapshot, or any other externally-sourced code (a different tool's export, a pasted snippet, an S3-hosted "current" copy, etc.), treat it as unverified until it's been checked against the live imported file - by content, not by filename. A plausible-looking file is not evidence; only a diff or an independent read of the actual file the import graph resolves to counts as evidence. This matters more, not less, when the attachment "looks right" - a stale-but-structurally-similar file is exactly the case where a name-only check gives false confidence.
3. When a similarly-named alternate file is found during this kind of audit, mark it (a top-of-file comment stating it isn't imported anywhere, per the existing convention on `screens/BuildCenterScreenV2.tsx`) rather than silently ignoring or deleting it - future audits should see the marker immediately instead of re-discovering the same dead end.
