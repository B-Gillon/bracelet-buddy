"""Independent check of a "valid" answer.

Deliberately uses neither the lattice edges nor the CP-SAT model. It simulates
2N physical strings, left to right in display order, applying one swap/hold
choice per knot, and compares the result with the paint.

Main row, knot p, ties string slots 2p and 2p+1. Gap row, knot p (1..N-1),
ties slots 2p-1 and 2p; slots 0 and 2N-1 pass straight through (they are the
edge half-diamonds).

New rules: the start strings are given by the caller. Every edge half-diamond
must equal its string (this includes the quarter-diamonds of the two ends). The
middle diamonds of the first and last columns are not checked by default; with
`boundary` "member" each must equal at least one of its two strings.
Old rules: boundary paint fixes both strings; interior-column half-diamonds
are ignored.
"""
from __future__ import annotations

from typing import Dict, List, Optional, Sequence, Tuple

from lattice import Boundary, raw_rows, resolve_boundary
from parser import Pattern

Swaps = Dict[Tuple[int, int], bool]


def check_boundary(row: List[str], strings: List[str], where: str, interior: str = "member") -> None:
    """New-rules check of a first or last column against the strings there."""
    n = len(row) - 1
    for p, color in enumerate(row):
        if p in (0, n):
            actual = strings[0 if p == 0 else -1]
            assert color == actual, f"{where} column half-diamond {p}: painted {color}, string is {actual}"
        elif interior == "member":
            pair = (strings[2 * p - 1], strings[2 * p])
            assert color in pair, f"{where} column diamond {p}: painted color is on neither string {pair}"


def simulate(pattern: Pattern, swaps: Swaps, start: Optional[Sequence[str]] = None,
             rules: str = "new", boundary: Optional[Boundary] = None) -> List[List[str]]:
    """Strings after each raw row except the last (index 0 is the start).
    `start` is required under the new rules and not allowed under the old.
    Raises AssertionError if the strings contradict the paint."""
    boundary = resolve_boundary(boundary, rules)
    rows = raw_rows(pattern)
    n = pattern.width
    if rules == "new":
        assert start is not None and len(start) == 2 * n, "new rules need 2N start strings"
        strings = list(start)
        check_boundary(rows[0], strings, "first", boundary[0])
    else:
        assert start is None, "old rules derive the start from the first column"
        strings = [rows[0][(slot + 1) // 2] for slot in range(2 * n)]
    history = [list(strings)]
    for r in range(1, len(rows) - 1):
        is_main = r % 2 == 1
        for p in range(n) if is_main else range(1, n):
            left = 2 * p if is_main else 2 * p - 1
            pair = (strings[left], strings[left + 1])
            assert rows[r][p] in pair, f"raw row {r} knot {p}: painted color is on neither input {pair}"
            if swaps[(r, p)]:
                strings[left], strings[left + 1] = pair[1], pair[0]
        if rules == "new" and not is_main:
            for p, actual in ((0, strings[0]), (n, strings[-1])):
                assert rows[r][p] in (None, actual), f"raw row {r} half-diamond {p}: string is {actual}"
        history.append(list(strings))
    if rules == "new":
        check_boundary(rows[-1], strings, "last", boundary[1])
    else:
        expected = [rows[-1][(slot + 1) // 2] for slot in range(2 * n)]
        assert strings == expected, "final strings do not match the end column"
    return history
