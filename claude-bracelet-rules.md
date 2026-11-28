# Bracelet Pattern Rules for Claude

## Purpose

This file defines the core bracelet concepts, vocabulary, and non-negotiable rules for the solver and related UI logic. It exists to prevent confusion between visual display choices and actual bracelet construction rules.

## Core principle

Square vs. diamond is **display-only**. It is a visual choice for how the pattern is shown on screen, and it must never change solver behavior, pattern classification, row structure, string count, or knot logic. The underlying bracelet model must be identical in square view and diamond view.[cite:721][cite:723][cite:726]

## Pattern styles

### Alpha style

Alpha style means a grid-based bracelet pattern used for letters, names, symbols, and image-like designs. It is commonly planned on a square grid because that makes text and image layout easier, but that grid is only a planning/display format. The bracelet is still tied in rows using real strings and knots.[cite:709][cite:715][cite:717]

Alpha bracelets differ from normal bracelets because they use base strings and a working string that moves side to side across rows to create the visible design.[cite:723]

### Normal style

Normal style means the traditional friendship-bracelet pattern family where all strings are present from the start and the design comes from the order of the strings plus the sequence of knots. This includes patterns such as stripes, chevrons, diamonds, and similar repeating structures.[cite:721][cite:723][cite:724]

Do not infer “normal style” from diamond display alone. A diamond display is still only a screen representation.[cite:721][cite:723]

## Grid representation

### Squares

Squares are a planning/display representation. They are especially common for alpha-style patterns because they make letters and image-like motifs easy to draw and reason about.[cite:706][cite:709][cite:712]

### Diamonds

Diamonds are also a planning/display representation. They may better match the visual feel of knot placement in some friendship-bracelet editors, but they do not define a different bracelet type or tying method.[cite:713][cite:718]

## Tying methods

### 1. One-string-across rows

In this method, one string ties across the whole row, then the next row is tied with another string moving back across, and so on. This is the side-to-side row behavior commonly associated with alpha construction.[cite:709][cite:714][cite:723]

### 2. Alternating-width paired rows

In this method, strings are tied in adjacent pairs across one row, such as first and second, third and fourth, and so on. On the next row, the first outer string is skipped and the tying starts with the second and third strings, then continues pairwise across that offset row. This creates alternating row widths, where one row has the full knot count and the next row has one fewer knot.[cite:675][cite:721][cite:726]

This alternating-width paired-row structure is the current pattern type being worked on in the solver.[cite:675]

## Reading and execution methods

### Row-by-row

Row-by-row means the pattern is read and tied horizontally, one row at a time, completing the knots in that row before moving to the next row.[cite:721][cite:726]

### Segment knotting

Segment knotting means working a whole color segment or logical section at a time instead of strictly following horizontal rows from left to right. This is a tying/reading strategy, not a display mode.[cite:721][cite:726]

## Width, knots, and strings

For the current alternating-width normal-pattern type in this project:

- Width means the number of knots across the **full** row.[cite:675]
- String count is twice the full-row width.[cite:675]
- Formula: strings = 2 × full-row knot width.[cite:675]

Examples:

- 6 knots wide = 12 strings.[cite:675]
- 7 knots wide = 14 strings.[cite:675]
- 8 knots wide = 16 strings.[cite:675]

For this current pattern family, the row structure alternates as follows:

- Full row: \(N\) knots.[cite:675]
- Offset row: \(N - 1\) knots.[cite:675]
- Then repeat.[cite:675]

So if the pattern is 6 knots wide, the rows alternate 6, 5, 6, 5, and the bracelet uses 12 strings.[cite:675]

## Solver rules

The solver must keep these concepts separate:

- Pattern style: alpha vs. normal.[cite:709][cite:723]
- Display style: squares vs. diamonds.[cite:721][cite:723]
- Tying method: one-string-across vs. alternating-width paired rows.[cite:709][cite:721]
- Reading method: row-by-row vs. segment knotting.[cite:721][cite:726]
- Width: knot count, not string count, for the current normal-pattern family.[cite:675]

The solver must not infer bracelet type from square or diamond display. It must infer bracelet type from string behavior, row structure, and knot logic.[cite:721][cite:723]

## Non-negotiable rules

1. Square vs. diamond is visual only and must never affect solving logic.[cite:721][cite:723][cite:726]
2. Alpha vs. normal is a real pattern-style distinction.[cite:709][cite:723]
3. Row-by-row vs. segment knotting is a real tying/reading distinction.[cite:721][cite:726]
4. The current solver target is a **normal pattern with alternating row widths**.[cite:675]
5. For that current pattern family, full width \(N\) implies 2\(N\) strings.[cite:675]
6. For that current pattern family, rows alternate between \(N\) and \(N - 1\) knots.[cite:675]
7. Do not confuse the planning grid with the physical bracelet structure.[cite:709][cite:715][cite:717]

## Preferred wording

Use these phrases consistently:

- “Designed on a square grid” instead of “made of squares.”[cite:709][cite:715]
- “Displayed as diamonds” instead of “diamond-style bracelet.”[cite:713][cite:718]
- “Normal pattern with alternating row widths” for the current bracelet type.[cite:675]
- “Width in knots” and “string count” as separate concepts.[cite:675]

## Short version

- Square vs. diamond = display only.[cite:721][cite:723]
- Alpha vs. normal = real pattern-style distinction.[cite:709][cite:723]
- Row-by-row vs. segment knotting = real tying/reading distinction.[cite:721][cite:726]
- Current project type = normal pattern with alternating row widths.[cite:675]
- Current width rule = full-row width \(N\) means 2\(N\) strings and alternating rows of \(N\), \(N - 1\), \(N\), \(N - 1\). [cite:675]
