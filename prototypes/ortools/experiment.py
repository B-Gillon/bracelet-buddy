"""Chevron and wave experiment (step 3). All data here is SYNTHETIC.

Builds follow real knots: forward and backward knots both exchange the two
strings; forward shows the left (low position) string, backward the right one.
A first/last column diamond is painted as if the same knots continued there.

python3 experiment.py [A B C D]
"""
from __future__ import annotations

import itertools
import sys

from model import solve
from parser import Pattern

LENGTH = 40
LETTERS = "ABCDEFGHIJKL"


def knot_pairs(n: int, row: int):
    """Low slot of every knot in raw row `row` (odd = main, even = gap)."""
    return [2 * p for p in range(n)] if row % 2 else [2 * p - 1 for p in range(1, n)]


def build(n: int, start, direction, length: int = LENGTH):
    """(main, gap) painted by a build in which every knot exchanges its strings.
    direction(raw_row, low_slot) is "F" or "B"."""
    last = 2 * length
    strings = list(start)
    rows = []

    def column(row, shift_back):
        shown = [strings[0]]
        for p in range(1, n):
            low = 2 * p - 1
            use_low = (direction(row, low) == "F") != shift_back
            shown.append(strings[low] if use_low else strings[low + 1])
        shown.append(strings[-1])
        return shown

    rows.append(column(0, True))               # as if a knot had just happened
    for row in range(1, last):
        shown = []
        for low in knot_pairs(n, row):
            shown.append(strings[low] if direction(row, low) == "F" else strings[low + 1])
            strings[low], strings[low + 1] = strings[low + 1], strings[low]
        if row % 2 == 0:                       # gap row: edge half-diamonds
            shown = [strings[0]] + shown + [strings[-1]]
        rows.append(shown)
    rows.append(column(last, False))
    # raw rows list display position 0 first; stored grids have row 0 on top
    main = [[rows[2 * c + 1][n - 1 - w] for c in range(length)] for w in range(n)]
    gap = [[rows[2 * c][n - w] for c in range(length + 1)] for w in range(n + 1)]
    return main, gap


def cells(n: int, length: int):
    """(grid, w, c, x, y) in horizontal-view units; y from the top edge."""
    for w in range(n):
        for c in range(length):
            yield 0, w, c, c + 0.5, w + 0.5
    for w in range(n + 1):
        for c in range(length + 1):
            yield 1, w, c, c, w


def design(n: int, cycle, coordinate, length: int = LENGTH):
    """A grid whose color is cycle[coordinate(x, y, n) mod T]."""
    main = [[None] * length for _ in range(n)]
    gap = [[None] * (length + 1) for _ in range(n + 1)]
    for grid, w, c, x, y in cells(n, length):
        d = coordinate(x, y, n)
        assert d == int(d)
        (main, gap)[grid][w][c] = cycle[int(d) % len(cycle)]
    return main, gap


def design_period(main, gap, coordinate):
    """(T, cycle) if the grid is cycle[coordinate mod T] for some T <= 24."""
    n, length = len(main), len(main[0])
    points = [(int(coordinate(x, y, n)), (main, gap)[g][w][c]) for g, w, c, x, y in cells(n, length)]
    for t in range(1, 25):
        cycle = {}
        if all(cycle.setdefault(d % t, color) == color for d, color in points) and len(cycle) == t:
            return t, [cycle[i] for i in range(t)]
    return None


def chevron_x(sign):
    return lambda x, y, n: x + sign * min(y, n - y)


def triangle(x, segment):
    m = x % (2 * segment)
    return m if m <= segment else 2 * segment - m


def wave_x(sign, segment):
    return lambda x, y, n: y + sign * triangle(x, segment)


def chevron_direction(n, low_half, center):
    other = "B" if low_half == "F" else "F"

    def direction(row, low):
        if low + 1 <= n - 1:
            return low_half
        if low >= n:
            return other
        return center
    return direction


def wave_direction(segment, first):
    other = "B" if first == "F" else "F"
    # raw row r covers column position r/2
    return lambda row, low: first if (row / 2 // segment) % 2 == 0 else other


def stripes(k, wd):
    return [LETTERS[(i // wd) % k] for i in range(k * wd)]


def circle_start(n: int, cycle, rotation: int = 0):
    """Start colors that give clean stripes with one knot direction: the cycle
    is laid out in the order strings follow each other, 0,2,4,...,5,3,1."""
    order = list(range(0, 2 * n, 2)) + list(range(2 * n - 1, 0, -2))
    start = [None] * (2 * n)
    for i, slot in enumerate(order):
        start[slot] = cycle[(i + rotation) % len(cycle)]
    return start


def smallest_period(seq) -> int:
    return next(t for t in range(1, len(seq) + 1) if all(seq[i] == seq[(i + t) % len(seq)] for i in range(len(seq))))


def mirrored_about(cycle, segment) -> bool:
    return all(cycle[u] == cycle[(2 * segment - u) % len(cycle)] for u in range(len(cycle)))


def verdict(main, gap):
    colors = sorted({c for r in main + gap for c in r})
    return solve(Pattern(0, "synthetic", colors, main, gap), time_limit=10, prefer_matching_ends=False).verdict


def same_knots_can_paint(main, gap, direction):
    """Can SOME start colors give exactly this grid with these knot directions?"""
    n, length = len(main), len(main[0])
    labels_main, labels_gap = build(n, range(2 * n), direction, length)
    color = {}
    return all(color.setdefault(label, want) == want
               for labels, grid in ((labels_main, main), (labels_gap, gap))
               for lr, gr in zip(labels, grid) for label, want in zip(lr, gr))


def part_convention():
    print("== convention check: one direction everywhere gives diagonal stripes ==")
    for d, sign in (("F", 1), ("B", -1)):
        n = 4
        start = circle_start(n, list(LETTERS[:8]))
        m, g = build(n, start, lambda r, l: d)
        found = design_period(m, g, lambda x, y, n_: x + sign * y)
        print(f"  all {d}: color = f(x {'+' if sign > 0 else '-'} y), period {found[0]}, cycle {''.join(found[1])}")


def part_a():
    print("\n== A. simulated chevrons: mirrored start, half = ANY colors from each edge inward ==")
    total = invalid = not_exact = wrong_period = 0
    for n in range(2, 9):
        halves = (itertools.product("ABC", repeat=n) if n <= 4 else
                  [[LETTERS[(i // wd) % k] for i in range(n)] for k in (2, 3, 4) for wd in (1, 2, 3)])
        for half in halves:
            half = list(half)
            if len(set(half)) < 2:
                continue
            for low_half, center in itertools.product("FB", "FB"):
                m, g = build(n, half + half[::-1], chevron_direction(n, low_half, center))
                total += 1
                invalid += verdict(m, g) != "valid"
                found = design_period(m, g, chevron_x(-1 if low_half == "F" else 1))
                not_exact += found is None
                # the half read in the order strings follow each other: 0,2,4,...,5,3,1
                travel = [half[i] for i in list(range(0, n, 2)) + list(range(n - 1 - n % 2, 0, -2))]
                assert sorted(travel) == sorted(half)
                wrong_period += found is not None and found[0] != smallest_period(travel)
    print(f"  {total} builds: not solver-valid {invalid}; not an exact chevron design {not_exact}; "
          f"color repeat differs from the repeat of the half in travel order {wrong_period}")
    print("  (low half forward slants one way, low half backward the other; the center knot's direction does not matter)")


def part_b():
    print("\n== B. chevron designs color = stripes(K,wd)[(x + s*min(y,N-y) + phase) mod T], N = 2..12, length 40 ==")
    exceptions = below = 0
    for k, wd in itertools.product((2, 3, 4), (1, 2, 3)):
        cycle = stripes(k, wd)
        t = len(cycle)
        rows = {}
        for sign in (1, -1):
            for phase in range(wd):
                shifted = cycle[phase:] + cycle[:phase]
                valid, real, unknown = [], [], []
                for n in range(2, 13):
                    m, g = design(n, shifted, chevron_x(sign))
                    knots = any(same_knots_can_paint(m, g, chevron_direction(n, lh, ce))
                                for lh, ce in itertools.product("FB", "FB"))
                    answer = verdict(m, g)
                    if answer == "valid":
                        valid.append(n)
                    if answer == "unresolved":
                        unknown.append(n)
                    if knots:
                        real.append(n)
                    exceptions += knots != (n % t == 0)
                    below += answer == "valid" and n < t
                rows.setdefault((tuple(valid), tuple(real), tuple(unknown)), []).append((sign, phase))
        for (valid, real, unknown), which in rows.items():
            note = f"; unresolved N={list(unknown)}" if unknown else ""
            print(f"  K={k} wd={wd} T={t:>2} ({len(which)} slant/phase): chevron knots N={list(real)}; "
                  f"any knots N={list(valid)}{note}", flush=True)
    print(f"  exceptions to 'chevron knots paint it exactly when T divides N': {exceptions}")
    print(f"  solver-valid cases with N < T: {below}")


def part_c():
    print("\n== C. simulated waves: all knots one direction, switching every S columns ==")
    total = zigzag = wrong = solved = invalid = 0
    for n in range(2, 7):
        for t in [t for t in range(2, min(2 * n, 8) + 1) if (2 * n) % t == 0]:
            for cycle in itertools.product("ABC", repeat=t):
                cycle = list(cycle)
                if smallest_period(cycle) != t:
                    continue
                for segment in range(2, 9):
                    m, g = build(n, circle_start(n, cycle), wave_direction(segment, "F"), length=36)
                    # leave out the two end columns: their paint is only a convention
                    mm, gg = [r[1:-1] for r in m], [r[1:-1] for r in g]
                    hit = design_period(mm, gg, lambda x, y, n_: y + triangle(x + 1, segment)) is not None
                    if total % 50 == 0:     # a sample also goes to the solver
                        solved += 1
                        invalid += verdict(m, g) != "valid"
                    total += 1
                    zigzag += hit
                    wrong += hit != (2 * segment % t == 0 and mirrored_about(cycle, segment))
    print(f"  {total} builds (every cycle over 3 colors with repeat T <= 8 dividing 2N): {zigzag} are clean zigzag stripes")
    print(f"  exceptions to 'clean zigzag exactly when T divides 2S and color(u) == color(2S - u)': {wrong}")
    print(f"  sample of {solved} builds solved, not valid: {invalid}")
    stripy = [(k, wd) for k, wd in itertools.product((2, 3, 4), range(1, 6))
              if k * wd <= 12 and any(mirrored_about(stripes(k, wd), s) for s in range(1, 13))]
    print(f"  equal-width stripe cycles (K, wd) that can ever satisfy it: {stripy}")


def part_d():
    print("\n== D. zigzag stripe designs color = stripes(K,wd)[(y + triangle(x,S)) mod T], any knots, length 40 ==")
    for k, wd in itertools.product((2, 3, 4), (1, 2)):
        cycle = stripes(k, wd)
        for segment in (3, 4, 6):
            valid, unknown = [], []
            for n in range(2, 13):
                m, g = design(n, cycle, wave_x(1, segment))
                answer = verdict(m, g)
                if answer == "valid":
                    valid.append(n)
                if answer == "unresolved":
                    unknown.append(n)
            note = f"; unresolved N={unknown}" if unknown else ""
            print(f"  K={k} wd={wd} T={k * wd:>2} S={segment}: valid N={valid}{note}", flush=True)


PARTS = {"A": part_a, "B": part_b, "C": part_c, "D": part_d}


def main_report(wanted):
    part_convention()
    for name in wanted or PARTS:
        PARTS[name]()


if __name__ == "__main__":
    main_report(sys.argv[1:])
