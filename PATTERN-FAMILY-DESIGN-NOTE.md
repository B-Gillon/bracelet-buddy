# Constructive Techniques vs. the General Solver

Status: design note / analysis. This file explains when a freely painted pattern may also match a known constructive family. It does not redefine the physical knot model. Use `KNOT-MODEL-RULES.md` as the canonical terminology guide if there is ever any wording tension.

## 1. Two different problems

The system has two distinct problem types:

- **Forward / generative**: start from a string order and a chosen technique sequence, then simulate the resulting pattern. This is what row-level constructive techniques are for.
- **Inverse / inferential**: start from a painted grid and ask whether some hidden assignment makes it physically consistent. This is what the validity solver does.

These are complementary, not competing, systems.

## 2. What counts as a family match

A pattern should only be classified into a known family when exact simulation reproduces the visible painted result completely. Visual similarity, periodic structure, or “looks like a candy stripe” is not sufficient evidence.

For currently modeled constructive techniques, a necessary pre-check is that every candidate row has the same color multiset as the starting row, because these techniques are permutations of the starting string order. A multiset mismatch rules them out immediately.

## 3. Safety rule

Family detection is a proof-producing pre-check, not a heuristic replacement for the general solver. On any non-match, the code must fall straight through to the existing solver path with no altered behavior.

## 4. Terminology guardrail

Do not describe family detection as if it were identifying four distinct physical knot types. Construction families are row-level or pattern-level generation methods; the canonical physical model remains two effects (swap, hold) plus direction as a separate axis.

## 5. Scope

This note supports future classifier work such as diagonal-only detection, but it does not by itself justify changes to solver architecture, UI claims about knot identity, or Build Center authoring rules beyond those separately approved.
