# MVP Spec: Basic Chevron Bracelet Build Pattern Generator

## Purpose

Build a minimum viable product (MVP) that generates valid build patterns for the basic chevron friendship-bracelet family.

The MVP must accept a supported chevron configuration and return a correct, readable, step-by-step knot plan. The goal is to prove that the generator can reliably create a valid basic chevron pattern before expanding to other bracelet families, custom structural variations, or advanced design tools.

## MVP Goal

Given a supported set of mirrored string colors, the system generates the build instructions for a basic chevron bracelet.

A generated build pattern must explain:

- The starting string order
- Each chevron row
- The left-side knot sequence
- The right-side knot sequence
- The center connection knot
- The resulting string order after each completed row

## Supported Bracelet Family

### Basic Chevron

A basic chevron bracelet is a symmetrical V-shaped friendship bracelet pattern.

The bracelet starts with an even number of strings arranged in mirrored order. For example:

`A, B, C, D, D, C, B, A`

Each chevron row is formed by:

1. Moving the active outer-left string toward the center using forward knots.
2. Moving the active outer-right string toward the center using backward knots.
3. Connecting the two matching active strings at the center.
4. Repeating the process with the new outer strings.

This creates a repeating sequence of V shapes. Basic chevrons use forward and backward knots equally [51][55][60].

## In Scope

- Basic chevron bracelet structure only
- Even number of strings
- Mirrored string/color order
- Minimum supported width: 4 strings
- Maximum supported width: a defined practical limit set by implementation
- One or more mirrored color pairs
- Repeating chevron rows
- Forward knots on the left half
- Backward knots on the right half
- One center connection knot per row
- A readable row-by-row build-plan output
- Input validation with clear error messages
- Test cases for valid and invalid chevron configurations

## Out of Scope

- Alpha-style bracelets
- Diamond, zigzag, stripe, wave, heart, letter, image, or custom-picture patterns
- Uneven string counts
- Non-mirrored starting string arrangements
- Asymmetrical chevrons
- Advanced knot types beyond the knots required for a basic chevron
- Multiple bracelet families
- Freeform pattern editing
- Automatic color palette design
- Physical-material advice, such as floss length or clasp selection
- Tutorial video generation
- Export formats beyond the initial standard output format
- Generating every possible bracelet variation

## Definitions

### String

A physical strand of floss used to make the bracelet.

Each string has:
- A stable unique identifier
- A color or color label
- A current left-to-right position

### String Pair

Two strings placed in mirrored positions that have the same color label.

For example, in:

`A, B, C, C, B, A`

The first and last strings are one pair, the second and second-to-last strings are another pair, and so on.

### Chevron Row

One complete V-shaped unit across the bracelet width.

A complete row includes:
- All left-side forward knots
- All right-side backward knots
- The center connection knot

### Working String

The active string that moves from an outside position toward the center while tying knots onto neighboring strings.

### Forward Knot

A knot made by the left working string onto the string immediately to its right.

For the MVP, one displayed `Forward Knot` represents one completed friendship-bracelet forward knot, not an individual half-hitch.

### Backward Knot

A knot made by the right working string onto the string immediately to its left.

For the MVP, one displayed `Backward Knot` represents one completed friendship-bracelet backward knot, not an individual half-hitch.

### Center Connection Knot

The knot that joins the two working strings after they reach the middle of the bracelet.

For the basic chevron MVP, the center connection is represented as one explicit operation. The exact canonical knot direction must be defined once in the solver rules and used consistently for every generated pattern.

## Input Model

The MVP accepts the following input:

```ts
type ChevronInput = {
  colors: string[];
  rowCount: number;
};
```

Example:

```json
{
  "colors": ["red", "blue", "green", "green", "blue", "red"],
  "rowCount": 8
}
```

## Input Rules

A valid basic chevron input must meet all of these rules:

1. `colors` must contain an even number of values.
2. At least four strings are required.
3. `colors` must be mirrored from left to right.
4. Each color value must be non-empty.
5. `rowCount` must be a positive whole number.
6. The requested row count must not exceed the implementation’s defined safety limit.

### Valid examples

```text
A, A
```

```text
A, B, B, A
```

```text
A, B, C, C, B, A
```

```text
A, B, C, D, D, C, B, A
```

### Invalid examples

```text
A, B, C
```

Reason: An odd number of strings is not supported by the basic chevron MVP.

```text
A, B, C, A
```

Reason: The string order is not mirrored.

```text
A, B, C, C, A, B
```

Reason: The string order is not mirrored.

```text
A, B, B, A with rowCount = 0
```

Reason: At least one row is required.

## Generation Rules

For a bracelet with `2N` strings:

- There are `N` strings on the left half.
- There are `N` strings on the right half.
- Each chevron row has:
  - `N - 1` left-side forward knots
  - `N - 1` right-side backward knots
  - `1` center connection knot
- Each complete chevron row therefore contains `2N - 1` knot operations.

For example, an 8-string bracelet has:

- 4 strings on each side
- 3 forward knots on the left
- 3 backward knots on the right
- 1 center connection knot
- 7 total knot operations per chevron row

## Generation Algorithm

For each chevron row:

1. Identify the outermost remaining string on the left side as the left working string.
2. Tie forward knots with that working string across each eligible string toward the center.
3. Identify the outermost remaining string on the right side as the right working string.
4. Tie backward knots with that working string across each eligible string toward the center.
5. Create the center connection knot between the two working strings.
6. Update the current string order and positions.
7. Record the completed row in the output.
8. Repeat until the requested number of rows is generated.

The solver must use string identifiers and positions, not color names alone. Two strings can have the same color but still be different physical strings.

## Output Model

The MVP produces one standard output format.

```ts
type ChevronBuildPattern = {
  family: "basic-chevron";
  input: ChevronInput;
  initialStringOrder: StringState[];
  rows: ChevronRow[];
};

type StringState = {
  stringId: string;
  color: string;
  position: number;
};

type ChevronRow = {
  rowNumber: number;
  leftOperations: KnotOperation[];
  rightOperations: KnotOperation[];
  centerOperation: KnotOperation;
  resultingStringOrder: StringState[];
};

type KnotOperation = {
  step: number;
  knotType: "forward" | "backward" | "center";
  workingStringId: string;
  targetStringId: string;
  workingStringColor: string;
  targetStringColor: string;
  description: string;
};
```

## Human-Readable Output Requirements

For each row, the UI or formatter must display:

```text
Row 1

Starting order:
A1, B1, C1, C2, B2, A2

Left side:
1. A1 makes a forward knot onto B1.
2. A1 makes a forward knot onto C1.

Right side:
3. A2 makes a backward knot onto B2.
4. A2 makes a backward knot onto C2.

Center:
5. Connect A1 and A2 at the center using the canonical center knot.

Resulting order:
B1, C1, A1, A2, C2, B2
```

The exact resulting string order must be calculated by the solver. It must never be guessed or hard-coded from color labels.

## Validation Behavior

The system must validate inputs before generation.

When an input is invalid, the system must:
- Stop generation
- Return a clear error message
- Identify which rule failed where practical
- Avoid partial or misleading output

Example errors:

```text
Basic chevron requires an even number of strings. Received 5.
```

```text
Basic chevron requires mirrored colors. Position 1 is "blue" but its mirrored position is "green".
```

```text
At least 4 strings are required for the basic chevron MVP.
```

```text
Row count must be a positive whole number.
```

## Acceptance Criteria

The MVP is complete when all of the following are true:

1. The only supported family is `basic-chevron`.
2. Inputs require an even, mirrored string arrangement.
3. Inputs with fewer than four strings are rejected.
4. Non-mirrored string arrangements are rejected.
5. Invalid row counts are rejected.
6. Valid inputs generate the requested number of chevron rows.
7. Each row includes left forward knots, right backward knots, and one center connection.
8. Each operation identifies actual physical strings using stable IDs.
9. Each row provides a computed resulting string order.
10. Output is available in one consistent, readable build-pattern format.
11. Known-valid test cases produce expected operation counts.
12. Known-invalid test cases fail with clear messages.

## Required Test Cases

### Valid Input: Four strings

```json
{
  "colors": ["red", "blue", "blue", "red"],
  "rowCount": 1
}
```

Expected:
- Input accepted
- One generated chevron row
- 3 knot operations total

### Valid Input: Six strings

```json
{
  "colors": ["red", "yellow", "blue", "blue", "yellow", "red"],
  "rowCount": 3
}
```

Expected:
- Input accepted
- Three generated chevron rows
- 5 knot operations per row
- 15 knot operations total

### Valid Input: Eight strings

```json
{
  "colors": ["A", "B", "C", "D", "D", "C", "B", "A"],
  "rowCount": 2
}
```

Expected:
- Input accepted
- Two generated chevron rows
- 7 knot operations per row
- 14 knot operations total

### Invalid Input: Odd string count

```json
{
  "colors": ["red", "blue", "red"],
  "rowCount": 1
}
```

Expected:
- Input rejected
- Error states that the basic chevron requires an even number of strings

### Invalid Input: Not mirrored

```json
{
  "colors": ["red", "blue", "green", "red"],
  "rowCount": 1
}
```

Expected:
- Input rejected
- Error states that the colors must be mirrored

### Invalid Input: Invalid row count

```json
{
  "colors": ["red", "blue", "blue", "red"],
  "rowCount": 0
}
```

Expected:
- Input rejected
- Error states that the row count must be a positive whole number

## Definition of Done

The basic chevron MVP is done when a user can enter a valid mirrored string arrangement and a positive row count, and the system reliably returns a correct row-by-row chevron build pattern.

The generated pattern must:
- Use forward knots from the left
- Use backward knots from the right
- Join the two working strings in the center
- Track individual string identities and resulting positions
- Reject invalid configurations clearly

## Post-MVP Candidates

These are intentionally not part of the MVP:

- Additional bracelet families
- Asymmetrical chevrons
- More center-knot options
- Pattern preview modes
- Square versus diamond display modes
- Color picker and palette tools
- Advanced pattern editing
- Save, share, print, and export features
- Tutorials and teaching modes
- Performance optimization for large configurations