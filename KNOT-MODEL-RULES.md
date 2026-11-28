# Knot Model Rules

Status: canonical guidance for bracelet-physics terminology and solver framing. This file is the source of truth when other notes use looser language.

## 1. Core separation

Always separate these three layers:

1. **Physical knot effects** - what happens to strand order at one knot.
2. **Construction techniques** - higher-level row or pattern methods like diagonal/candy-stripe, chevron, or wrap.
3. **UI / display language** - arrows, square-vs-diamond presentation, and other rendering choices.

Do not collapse these layers into one vocabulary.

## 2. Physical model

For solver purposes, there are two physical strand-order effects:

- **Swap**: the two participating strands exchange positions. Forward and backward knots share this effect; they differ by sweep direction, not by a different permutation rule.
- **Hold**: the working strand returns to its starting side instead of swapping sides. Forward-backward and backward-forward share this effect; they differ by sweep direction/context, not by a different permutation rule.

So the right abstraction is **two effects plus a direction axis**, not four independent physical permutation types.

## 3. Solver framing

The current validity solver is color-based. It reasons about visible color, hidden color, and edge consistency; it does **not** maintain persistent strand identity. That is acceptable for validity/color reasoning, but it means the solver cannot always distinguish a genuine structural hold from a same-color coincidence at a swap knot. This is a known limitation of interpretation, not a proven validity bug.

Direction must stay separate from solved color evidence. In current code, direction is only a rendering annotation or search-order hint and must not be treated as authoritative physical evidence by itself.

## 4. Construction-technique framing

`RowTechnique` values such as `diagonal`, `chevron`, and `wrap` are row-level constructive methods. They belong to the forward/generative side of the system, where a starting string order and chosen technique sequence produce a guaranteed buildable output. They are not per-knot labels and must not be used as if they describe every knot's physical effect directly.

## 5. Family detection rule

Family detection is allowed only as a proof-producing pre-check. A pattern counts as belonging to a known constructive family only when exact simulation reproduces the painted main-row colors completely. Visual resemblance, periodicity, or “looks like candy stripe” is not enough. On non-match, fall through to the general solver unchanged.

## 6. Build Center rule

Build Center instruction planning may use row-level techniques and arrows as authoring or display concepts, but those must not be mistaken for proof that the general validity solver has inferred physical knot types. If future UI wants to label a knot as forward/backward/forward-backward/backward-forward, that is new feature work and may require an added strand-identity layer.

## 7. Basic Chevron center rule

For the Basic Chevron MVP, use this one canonical center rule:

1. The left working string moves from the outside toward the center using forward knots.
2. The right working string moves from the outside toward the center using backward knots.
3. When the two working strings meet at the center, the right working string makes one complete backward knot onto the left working string.
4. A complete backward knot consists of two backward half-hitches.
5. Because a backward knot has the `Swap` physical effect, the two participating strings exchange positions.
6. The center knot is the final knot operation of that chevron row.

This rule is specific to the Basic Chevron MVP. The generator, simulator, Build Center formatter, and tests must use it consistently.

This does not change the general knot model:
- Forward and backward knots both have the `Swap` effect.
- The selected forward/backward direction communicates construction direction.
- Chevron is a row-level construction technique, not a separate physical knot effect.