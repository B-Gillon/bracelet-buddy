# Build Center - Step-by-Step Instructions: Design Plan

Status: proposed design only, not implementation truth. This file describes a possible direction for turning a saved pattern's Build Center detail page from a placeholder into row-by-row build instructions. Confirm against the live import graph before treating any part of this as current behavior.

## Purpose

The goal is to add a parallel instruction layer on top of the painted pattern, without changing how patterns are designed or stored as color grids.

## Key modeling rule

This document is about instruction authoring and rendering, not about changing the physical-validity solver. Keep these concepts separate:

- The painted `main` / `gap` grid is the visible pattern.
- Row-level techniques such as `diagonal` and `chevron` are proposed instruction metadata.
- Physical validity remains the job of the general solver, not this planning note.

## Core premise

Direction cannot be recovered reliably from painted color alone in the general case, especially when repeated colors allow multiple physically different tie histories to produce the same visible result. Because of that, any future instruction system that needs explicit per-row direction should store instruction metadata rather than pretending it can always reconstruct a unique tying history from color alone.

## Proposed metadata

Potential future fields:

- `row_techniques`: optional row-level instruction metadata such as `{ type: 'diagonal', direction }` or `{ type: 'chevron', splitCol }`.
- `build_progress`: optional per-row completion tracking.

These are proposed authoring/progress fields, not solver truth. They must not be confused with the general validity model or treated as if they prove knot identity.

## Rendering guidance

If this feature is built later:

- Arrows should be derived from the chosen instruction metadata at render time, not stored redundantly per knot.
- A row-level technique override is acceptable as user-authored instructional data.
- Any future implementation should clearly distinguish “instruction choice” from “physically inferred fact.”

## Out of scope

- Mixed technique inside one row.
- Changes to how the pattern paint grid works.
- Reframing row-level techniques as if they were the same thing as solver-level physical knot types.
