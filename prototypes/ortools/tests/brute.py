"""Exhaustive checker for small patterns, for tests. It shares no code with the
model, the lattice or checker.py: it reads the stored grids itself, starts from
every color string, and keeps every string state reachable column by column."""
from itertools import product


def valid(pattern, first="member", last="member"):
    n = len(pattern.main)
    length = len(pattern.main[0])
    column = lambda grid, c: [row[c] for row in reversed(grid)]     # position 0 first
    colors = {c for grid in (pattern.main, pattern.gap) for row in grid for c in row}

    def edges_ok(paint, s):
        return paint[0] == s[0] and paint[-1] == s[-1]

    def boundary_ok(paint, s, rule):
        return edges_ok(paint, s) and (rule == "none"
                                       or all(paint[p] in (s[2 * p - 1], s[2 * p]) for p in range(1, n)))

    def knots(states, paint, lefts):
        for p, left in lefts:
            new = set()
            for s in states:
                if paint[p] in (s[left], s[left + 1]):
                    new.add(s)
                    new.add(s[:left] + (s[left + 1], s[left]) + s[left + 2:])
            states = new
        return states

    begin = column(pattern.gap, 0)
    states = {s for s in product(sorted(colors), repeat=2 * n) if boundary_ok(begin, s, first)}
    for c in range(length):
        states = knots(states, column(pattern.main, c), [(p, 2 * p) for p in range(n)])
        paint = column(pattern.gap, c + 1)
        if c + 1 < length:
            states = knots(states, paint, [(p, 2 * p - 1) for p in range(1, n)])
            states = {s for s in states if edges_ok(paint, s)}
    end = column(pattern.gap, length)
    return any(boundary_ok(end, s, last) for s in states)
