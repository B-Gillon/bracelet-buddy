@AGENTS.md

# Bracelet Buddy - Claude Code Conventions

Friendship bracelet designer app. Expo (React Native) + TypeScript, targeting web, iOS, and Android from one codebase. Expo SDK ~56, Metro bundler, **no expo-router** - `App.tsx` does manual screen-state routing, not file-based routing.

Repo: `B-Gillon/bracelet-buddy` (GitHub). Supabase project ref: `erjlwjaosuagxpqamplb`.

## Non-negotiable conventions

- **Full file overwrites only.** Never partial diffs/snippets for existing files - always the complete file content.
- **Brand color:** `PURPLE = '#7c3aed'`. Centralized as `LIGHT_THEME.purple` in `constants/theme.ts` for BuildScreen and everything it renders; `GlobalHeader.tsx` and `SettingsScreen.tsx` still keep their own local `PURPLE` const and were deliberately not migrated.
- **No independent design/layout decisions** without asking first - architecture and schema changes especially need sign-off before applying.

## Runtime and repo guardrails

- Use the **actual import graph** as the source of truth for what the running app executes; do not trust a filename, export snapshot, or similarly named V2 file without tracing imports from `App.tsx`.
- If an attachment or pasted file disagrees with repo code, treat the attachment as unverified until checked against the live imported file by content, not by filename.
- When a similarly named alternate file is found and it is not imported anywhere, mark it clearly rather than silently treating it as live.
- Read the exact Expo versioned docs for SDK 56 before writing Expo-specific code.

## Canonical bracelet-model rules

These rules are the source of truth for reasoning about pattern validity, family detection, and future instruction rendering.

### 1. Separate physics, construction, and UI labels

Keep these as three different layers:

- **Physical effect layer:** the knot model only needs two strand-order effects, **swap** and **hold**. Forward and backward differ by sweep direction, not by a different strand-permutation effect; forward-backward and backward-forward likewise share a hold/no-swap effect.
- **Construction-technique layer:** row-level techniques such as `diagonal`, `chevron`, and `wrap` are higher-level ways to generate a pattern from a starting string order. They are not the same thing as per-knot physical labels.
- **Rendering / UI layer:** arrows, square-vs-diamond display, and other presentation details must not be treated as if they prove physical knot identity by themselves.

### 2. Direction is separate from color propagation

Direction is a separate axis from color/identity propagation. In current code it is either a rendering annotation (`InstructionKnot.arrow`) or a search-order hint, and it must not override solved color evidence. `RowTechniques` metadata is optional construction metadata, not authoritative solver input for freely painted patterns unless a future feature explicitly decides otherwise.

### 3. Validity solver scope

The current live validity path is the V2 family-aware flow used by the imported Build Center codepath, not legacy V1 alone. Treat `computeFamilyAwareValidity` and the V2 validity functions as the active checker path unless the current import graph proves otherwise.

This still solves the **inverse** problem: given a painted grid, determine whether some physically consistent hidden-color assignment exists. This is different from construction simulation, which solves the **forward** problem from a starting string order plus chosen techniques.

### 4. Family detection scope

Family detection is a pre-check, not a replacement for the general solver. A family match only counts when simulation reproduces the painted main-row colors exactly; visual resemblance or periodic-looking output is not enough. On any non-match, the code must fall through to the existing general solver unchanged.

**Note:** The implemented diagonal family detection corresponds to the candy-stripe tutorial method. These are the same technique under different names; there is no separate candy-stripe path.

### 5. Build Center status

Do not assume Build Center instructions are already built. The Build Center instruction system remains a proposed design unless the live import graph and current code prove otherwise. The design notes are planning documents, not proof of implementation.

## Routing - deliberately not a real router

`App.tsx` holds a single `screen` state (`useState<Screen>`) and conditionally renders screens - there is no React Navigation or expo-router. On web, the current screen is mirrored into a `?screen=` query string via `history.replaceState` so refresh returns to the same screen without requiring path-based hosting rewrites.

## BuildScreen's layout quirk - do not "fix" this

`BuildScreen` must NOT be wrapped in a `flex: 1` / height-constrained parent, because that breaks its internal `ScrollView` + `stickyHeaderIndices` behavior on web. It **does** need an explicit `width: '100%'` on its wrapper because Expo Web's root container lays out as a row internally and an unstyled wrapper will not stretch automatically.

## Theme system

- `constants/theme.ts` is the single source of truth for BuildScreen colors.
- `context/ThemeContext.tsx` returns `{ theme, mode }`, currently hardcoded to `LIGHT_THEME` / `'light'`, and is the intended future dark-mode insertion point.
- Theme rollout is currently scoped to BuildScreen and its extracted pieces, not the whole app.

## Explicitly not built yet

- Do not assume a complete "Make the Bracelet" instructional screen exists; prior notes about instruction rendering are design notes unless verified against the live code path.
- Do not assume pattern likes/favorites, bracelet end-handling, realistic rendering, pattern macros/stamps, tutorials content, native Android/iOS apps, or payment tiers are built.