"""Fast proofs of invalidity for complete patterns. A pass proves nothing."""
from __future__ import annotations

from collections import Counter
from typing import List, Optional

from lattice import build_lattice
from parser import Cell, Pattern


def string_colors(boundary_row: List[Cell]) -> Counter:
    """Colors of the 2N strings in a start or end row: the two edge diamonds
    are one string each, every interior diamond is two."""
    counts: Counter = Counter()
    for p, color in enumerate(boundary_row):
        counts[color] += 1 if p in (0, len(boundary_row) - 1) else 2
    return counts


def check_counts(pattern: Pattern) -> Optional[str]:
    rows = build_lattice(pattern).rows
    start, end = string_colors(rows[0]), string_colors(rows[-1])
    if start == end:
        return None
    diff = ", ".join(f"{c} {start[c]}->{end[c]}" for c in sorted(set(start) | set(end)) if start[c] != end[c])
    return f"start and end color counts differ: {diff}"


def check_absent_colors(pattern: Pattern) -> Optional[str]:
    lattice = build_lattice(pattern)
    available = set(lattice.rows[0])
    bad = [lattice.rows[r][p] for r, p in lattice.knots if lattice.rows[r][p] not in available]
    if not bad:
        return None
    return f"{len(bad)} knot(s) use colors no starting string has: {', '.join(sorted(set(bad)))}"


def run_prechecks(pattern: Pattern) -> Optional[str]:
    """The first failure reason, or None."""
    return check_counts(pattern) or check_absent_colors(pattern)
