"""The knot lattice, matching utils/knotInstructions.ts (buildRawRows and
candidatePositions).

Raw rows run gap, main, ..., gap (2 * length + 1 rows). Display position p is
the reverse of the stored width index. There are 2N edges between neighboring
rows. An edge is (row, p, q): from position p of `row` to position q of row + 1.
"""
from __future__ import annotations

from dataclasses import dataclass
from typing import Dict, List, Optional, Tuple

from parser import Cell, Pattern

Edge = Tuple[int, int, int]
Node = Tuple[int, int]


def raw_rows(pattern: Pattern) -> List[List[Cell]]:
    """Painted colors of every raw row, in display order."""
    rows: List[List[Cell]] = []
    for col in range(pattern.length + 1):
        rows.append([r[col] for r in reversed(pattern.gap)])
        if col < pattern.length:
            rows.append([r[col] for r in reversed(pattern.main)])
    return rows


@dataclass(frozen=True)
class Lattice:
    rows: List[List[Cell]]
    edges: List[Edge]
    incoming: Dict[Node, List[Edge]]   # left input first
    outgoing: Dict[Node, List[Edge]]   # left output first
    knots: List[Node]                  # real knots
    passthrough: List[Node]            # interior gap edge diamonds
    boundary: List[Node]               # every position of the two end rows


def build_lattice(pattern: Pattern) -> Lattice:
    rows = raw_rows(pattern)
    last = len(rows) - 1
    edges: List[Edge] = []
    incoming: Dict[Node, List[Edge]] = {(r, p): [] for r, row in enumerate(rows) for p in range(len(row))}
    outgoing: Dict[Node, List[Edge]] = {node: [] for node in incoming}

    for r in range(last):
        here, below = len(rows[r]), len(rows[r + 1])
        for p in range(here):
            targets = (p - 1, p) if here > below else (p, p + 1)
            for q in targets:
                if 0 <= q < below:
                    edge = (r, p, q)
                    edges.append(edge)
                    outgoing[(r, p)].append(edge)
                    incoming[(r + 1, q)].append(edge)

    knots, passthrough, boundary = [], [], []
    for r, row in enumerate(rows):
        for p in range(len(row)):
            if r in (0, last):
                boundary.append((r, p))
            elif r % 2 == 0 and p in (0, len(row) - 1):   # even rows are gap rows
                passthrough.append((r, p))
            else:
                knots.append((r, p))
    return Lattice(rows, edges, incoming, outgoing, knots, passthrough, boundary)


RULES = ("old", "new")

# New rules only. The first and last columns of half-diamonds stand for the
# incoming and outgoing strings. Their top and bottom quarter-diamonds are single
# strings and are always exact. The middle diamonds at the two ends each cover
# two strings:
#   "none"    they do not constrain the build (the rule, decided 2026-11-29)
#   "member"  strict: the color must be on one of the two strings
Boundary = Tuple[str, str]          # (first column, last column)
BOUNDARY_CHOICES = ("member", "none")
BOUNDARY_DEFAULT: Boundary = ("none", "none")
BOUNDARY_STRICT: Boundary = ("member", "member")


def parse_boundary(text: str) -> Boundary:
    """'first=member,last=none' -> ("member", "none"). A side left out keeps the default."""
    sides = {}
    for part in text.split(","):
        key, _, value = part.strip().partition("=")
        if key not in ("first", "last") or value not in BOUNDARY_CHOICES or key in sides:
            raise ValueError("expected first=<member|none>,last=<member|none>")
        sides[key] = value
    return sides.get("first", BOUNDARY_DEFAULT[0]), sides.get("last", BOUNDARY_DEFAULT[1])


def resolve_boundary(boundary: Optional[Boundary], rules: str = "new") -> Boundary:
    """None means the default. The old rules have no such option: their boundary
    paint fixes both strings, which is returned here as strict."""
    if rules == "old":
        if boundary is not None:
            raise ValueError("--boundary only applies to the new rules")
        return BOUNDARY_STRICT
    boundary = BOUNDARY_DEFAULT if boundary is None else tuple(boundary)
    if len(boundary) != 2 or any(side not in BOUNDARY_CHOICES for side in boundary):
        raise ValueError(f"boundary must be two of {BOUNDARY_CHOICES}")
    return boundary


def ignored_nodes(lattice: Lattice, boundary: Boundary) -> set:
    """End-column middle diamonds that place no constraint."""
    return {(r, p) for r, p in lattice.boundary
            if 0 < p < len(lattice.rows[r]) - 1 and boundary[0 if r == 0 else 1] == "none"}


def colors_only_in_ignored(pattern: Pattern, boundary: Boundary) -> List[str]:
    """Colors painted only in end cells that constrain nothing. They still
    count as painted."""
    lattice = build_lattice(pattern)
    skip = ignored_nodes(lattice, boundary)
    seen: Dict[str, bool] = {}
    for r, row in enumerate(lattice.rows):
        for p, color in enumerate(row):
            if color is not None:
                seen[color] = seen.get(color, True) and (r, p) in skip
    return [color for color, only in seen.items() if only]


def read_nodes(lattice: Lattice, boundary: Boundary) -> List[Node]:
    """Every painted cell that constrains the build under the new rules."""
    skip = ignored_nodes(lattice, boundary)
    return sorted(n for n in lattice.knots + lattice.boundary + lattice.passthrough if n not in skip)


def is_complete(pattern: Pattern, rules: str = "new") -> bool:
    """True when every cell the model reads is painted. The new rules also
    read the edge half-diamonds of the interior gap columns."""
    lattice = build_lattice(pattern)
    read = lattice.knots + lattice.boundary + (lattice.passthrough if rules == "new" else [])
    return all(lattice.rows[r][p] is not None for r, p in read)
