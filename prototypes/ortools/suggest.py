"""Suggestions for patterns the solver calls invalid (new rules only).

CP-SAT `solve` is the only judge: a candidate is listed only if it returns
valid. Three kinds:

1. String counts: the same diagonal pattern at other widths (2..12 knots).
2. Stripe periods: same width, other stripe widths and color counts.
3. Smallest repaint: fewest painted cells to change so it becomes valid.

Kinds 1 and 2 (and uneven stripe widths) need a recognised shape. With x, y a
cell's position in the horizontal view (y from the top), every color is
cycle[coordinate mod T], where the coordinate is
  diagonal  x + s*y
  chevron   x + s*min(y, N - y)
  zigzag    y + s*triangle(x + offset, S)
and s = +1 or -1. For diagonals and chevrons the repeat must show at least
twice along the length; for zigzags it must fit within width + segment.

The rules used to pick what to try come from experiment.py. The solver still
judges every candidate.
"""
from __future__ import annotations

import json
import math
import time
from collections import Counter
from dataclasses import dataclass, replace
from pathlib import Path
from typing import List, Optional

from ortools.sat.python import cp_model

from experiment import chevron_direction, chevron_x, design, same_knots_can_paint, triangle, wave_direction
from experiment import build as simulate_build
from lattice import Boundary, build_lattice, is_complete, read_nodes, resolve_boundary
from model import TIME_LIMIT_S, solve
from parser import Grid, Pattern

OUT_DIR = Path(__file__).resolve().parent / "out"
MIN_WIDTH, MAX_WIDTH = 2, 12
MIN_TEST_LENGTH = 40
# A repaint is only offered when it is a proven minimum within both limits.
REPAINT_MAX_PERCENT, REPAINT_MAX_CELLS = 5.0, 10
# Uneven stripe widths: stop after this many valid candidates or solver calls.
UNEVEN_MAX_VALID, UNEVEN_MAX_TRIED, UNEVEN_MAX_CHANGE = 8, 200, 8


@dataclass(frozen=True)
class Diagonal:
    shift: int          # +1 or -1
    cycle: List[str]    # one period of the top row


@dataclass(frozen=True)
class Stripes:
    colors: List[str]   # colors of one period, in order
    width: int
    phase: int          # columns of the first stripe cut off at the left end


def generate(cycle: List[str], shift: int, width: int, length: int) -> tuple:
    """(main, gap) grids of a diagonal pattern, stored layout (row 0 = top)."""
    t = len(cycle)
    ahead = 1 if shift == 1 else 0
    main = [[cycle[(c + shift * w + ahead) % t] for c in range(length)] for w in range(width)]
    gap = [[cycle[(c + shift * w) % t] for c in range(length + 1)] for w in range(width + 1)]
    return main, gap


def detect_diagonal(pattern: Pattern) -> Optional[Diagonal]:
    top = pattern.gap[0]
    for period in range(1, len(top) // 2 + 1):
        if any(top[i] != top[i % period] for i in range(len(top))):
            continue
        for shift in (1, -1):
            if generate(top[:period], shift, pattern.width, pattern.length) == (pattern.main, pattern.gap):
                return Diagonal(shift, top[:period])
        return None   # a longer period would be a multiple of this one
    return None


def stripe_cycle(colors: List[str], width: int, phase: int) -> List[str]:
    return [colors[((i + phase) // width) % len(colors)] for i in range(len(colors) * width)]


def detect_stripes(cycle: List[str]) -> Optional[Stripes]:
    t = len(cycle)
    for width in range(t // 2, 0, -1):
        if t % width:
            continue
        for phase in range(width):
            colors = [cycle[(k * width - phase) % t] for k in range(t // width)]
            neighbors_differ = all(colors[k] != colors[k - 1] for k in range(len(colors)))
            if neighbors_differ and stripe_cycle(colors, width, phase) == cycle:
                return Stripes(colors, width, phase)
    return None


@dataclass(frozen=True)
class Shape:
    kind: str               # diagonal | chevron | zigzag
    cycle: List[str]        # color = cycle[coordinate mod len(cycle)]
    shift: int              # s above
    segment: int = 0        # zigzag only
    offset: int = 0         # zigzag only

    def coordinate(self):
        if self.kind == "chevron":
            return chevron_x(self.shift)
        return lambda x, y, n: y + self.shift * triangle(x + self.offset, self.segment)

    def grid(self, width: int, length: int, cycle: Optional[List[str]] = None):
        cycle = self.cycle if cycle is None else cycle
        if self.kind == "diagonal":
            return generate(cycle, self.shift, width, length)
        return design(width, cycle, self.coordinate(), length)

    def period_base(self, width: int) -> int:
        """The number the color repeat should divide (see experiment.py)."""
        return width if self.kind == "chevron" else 2 * width

    def describe(self) -> dict:
        extra = {"segment": self.segment, "offset": self.offset} if self.kind == "zigzag" else {}
        return {"kind": self.kind, "shift": self.shift, "period": len(self.cycle), **extra}


def fit_cycle(pattern: Pattern, coordinate, longest_period: int) -> Optional[List[str]]:
    """Smallest cycle (at least 2 colors) with color = cycle[coordinate mod T]."""
    n = pattern.width
    cells = [(int(coordinate(c + 0.5, w + 0.5, n)), color)
             for w, row in enumerate(pattern.main) for c, color in enumerate(row)]
    cells += [(int(coordinate(c, w, n)), color)
              for w, row in enumerate(pattern.gap) for c, color in enumerate(row)]
    for period in range(2, longest_period + 1):
        cycle: dict = {}
        if all(cycle.setdefault(d % period, color) == color for d, color in cells) and len(cycle) == period:
            colors = [cycle[i] for i in range(period)]
            return colors if len(set(colors)) > 1 else None
    return None


def detect_shape(pattern: Pattern) -> Optional[Shape]:
    diagonal = detect_diagonal(pattern)
    if diagonal is not None:
        return Shape("diagonal", diagonal.cycle, diagonal.shift)
    if len({color for row in pattern.main + pattern.gap for color in row}) < 2:
        return None
    for shift in (1, -1):
        cycle = fit_cycle(pattern, chevron_x(shift), min(24, pattern.length // 2))
        if cycle:
            return Shape("chevron", cycle, shift)
    for segment in range(2, pattern.length // 2 + 1):       # at least one full wave
        for offset in range(2 * segment):
            for shift in (1, -1):
                shape = Shape("zigzag", [], shift, segment, offset)
                # the coordinate only spans width + segment, so the repeat must fit in that
                cycle = fit_cycle(pattern, shape.coordinate(), min(24, pattern.width + segment))
                if cycle:
                    return Shape("zigzag", cycle, shift, segment, offset)
    return None


def simple_build(shape: Shape, main: Grid, gap: Grid) -> Optional[bool]:
    """Can the plain technique from experiment.py paint this grid? None when
    there is no such technique for the shape."""
    n = len(main)
    if shape.kind == "chevron":
        return any(same_knots_can_paint(main, gap, chevron_direction(n, low, center))
                   for low in "FB" for center in "FB")
    if shape.kind != "zigzag":
        return None
    for first in "FB":
        base = wave_direction(shape.segment, first)
        direction = lambda row, low: base(row + 2 * shape.offset, low)
        labels_main, labels_gap = simulate_build(n, range(2 * n), direction, len(main[0]))
        color: dict = {}
        # the first and last columns are left out: their paint is only a convention
        if all(color.setdefault(label, want) == want
               for labels, grid in ((labels_main, main), (labels_gap, gap))
               for lr, gr in zip(labels, grid) for label, want in list(zip(lr, gr))[1:-1]):
            return True
    return False


def judge(pattern: Pattern, time_limit: float, boundary: Optional[Boundary] = None):
    return solve(pattern, time_limit=time_limit, boundary=boundary, prefer_matching_ends=False)


def column_period(main: Grid, gap: Grid) -> Optional[int]:
    """Smallest column period that repeats at least twice, or None."""
    length = len(main[0])
    for period in range(1, length // 2 + 1):
        if (all(row[c] == row[c % period] for row in main for c in range(length))
                and all(row[c] == row[c % period] for row in gap for c in range(length + 1))):
            return period
    return None


def repeat_columns(main: Grid, gap: Grid, period: int):
    """length -> (main, gap), continuing a column-periodic grid."""
    return lambda length: ([[row[c % period] for c in range(length)] for row in main],
                           [[row[c % period] for c in range(length + 1)] for row in gap])


def first_columns(main: Grid, gap: Grid):
    return lambda length: ([row[:length] for row in main], [row[:length + 1] for row in gap])


def length_report(maker, width: int, stored_length: int, extendable: bool, palette, time_limit: float,
                  boundary: Optional[Boundary] = None) -> dict:
    """Solve every length from 1 to the test length (the stored length when the
    grid cannot be extended). Shorter is not assumed to be easier."""
    started = time.perf_counter()
    test = max(MIN_TEST_LENGTH, 3 * 2 * width, stored_length) if extendable else stored_length
    valid, invalid, unresolved = [], [], []
    for length in range(1, test + 1):
        main, gap = maker(length)
        verdict = judge(Pattern(0, "length check", palette, main, gap), time_limit, boundary).verdict
        {"valid": valid, "invalid": invalid, "unresolved": unresolved}[verdict].append(length)
    longest = max(valid, default=0)
    gaps = [n for n in invalid if n < longest]
    if longest == 0:
        label = "not valid at any length tested"
    elif len(valid) == test:
        label = "valid at any length tested" if extendable else f"valid up to {longest} columns"
    else:
        label = f"valid up to {longest} columns"
        if gaps:
            label += f", but not at {len(gaps)} shorter length(s)"
    if unresolved:
        label += f" ({len(unresolved)} length(s) unresolved)"
    return {"label": label, "extendable": extendable, "test_length": test, "longest": longest,
            "invalid_lengths": invalid, "unresolved_lengths": unresolved,
            "length_seconds": round(time.perf_counter() - started, 2)}


def as_drawn_report(pattern: Pattern, shape: Optional[Shape], time_limit: float,
                    boundary: Optional[Boundary] = None) -> dict:
    period = column_period(pattern.main, pattern.gap)
    if shape is not None:
        maker = lambda n: shape.grid(pattern.width, n)
    elif period is not None:
        maker = repeat_columns(pattern.main, pattern.gap, period)
    else:
        maker = first_columns(pattern.main, pattern.gap)
    return length_report(maker, pattern.width, pattern.length, shape is not None or period is not None,
                         pattern.palette, time_limit, boundary)


NO_SHAPE = "no diagonal, chevron or zigzag structure found"


def check_candidate(pattern: Pattern, shape: Shape, width: int, cycle: List[str], palette, time_limit: float,
                    check_lengths: bool, boundary: Optional[Boundary] = None):
    """(verdict, entry) for one regenerated grid; the entry has the grids."""
    main, gap = shape.grid(width, pattern.length, cycle)
    result = judge(replace(pattern, palette=palette, main=main, gap=gap), time_limit, boundary)
    entry = {"seconds": round(result.seconds, 3)}
    if result.verdict == "valid":
        built = simple_build(shape, main, gap)
        if built is not None:
            entry["simple_build"] = built
        if check_lengths:
            entry.update(length_report(lambda m: shape.grid(width, m, cycle), width, pattern.length, True,
                                       palette, time_limit, boundary))
        entry.update(main=main, gap=gap)
    return result.verdict, entry


def string_count_suggestions(pattern: Pattern, shape: Optional[Shape], time_limit: float,
                             check_lengths: bool = True,
                             boundary: Optional[Boundary] = None) -> dict:
    if shape is None:
        return {"applicable": False, "reason": NO_SHAPE}
    candidates, unresolved, tried = [], [], 0
    widths = sorted((n for n in range(MIN_WIDTH, MAX_WIDTH + 1) if n != pattern.width),
                    key=lambda n: (abs(n - pattern.width), n))
    for n in widths:
        verdict, entry = check_candidate(pattern, shape, n, shape.cycle, pattern.palette, time_limit, check_lengths,
                                        boundary)
        tried += 1
        entry = {"width": n, "strings": 2 * n, **entry}
        if verdict == "valid":
            candidates.append(entry)
        elif verdict == "unresolved":
            unresolved.append(entry)
    return {"applicable": True, "tried": tried, "candidates": candidates, "unresolved": unresolved}


def color_pool(pattern: Pattern, own: List[str], size: int) -> List[str]:
    """The stripe colors, then the rest of the palette, then placeholders."""
    spare = [c for c in dict.fromkeys(pattern.palette) if c is not None and c not in own]
    pool = own + spare
    return pool + [f"NEW{i}" for i in range(1, size - len(pool) + 1)]


def stripe_suggestions(pattern: Pattern, shape: Optional[Shape], time_limit: float,
                       check_lengths: bool = True,
                       boundary: Optional[Boundary] = None) -> dict:
    """Other equal stripe widths and color counts, same string count."""
    if shape is None:
        return {"applicable": False, "reason": NO_SHAPE}
    stripes = detect_stripes(shape.cycle)
    if stripes is None:
        return {"applicable": False, "reason": "the repeat is not made of equal-width stripes"}
    base = shape.period_base(pattern.width)
    own = list(dict.fromkeys(stripes.colors))
    pool = color_pool(pattern, own, base)
    original = (len(stripes.colors), stripes.width)

    options = [(k, w) for k in range(2, base + 1) for w in range(1, base // k + 1)
               if base % (k * w) == 0 and (k, w) != original]
    if shape.kind == "zigzag":
        # only 2 colors of odd width keep a switched build continuous
        options = [(k, w) for k, w in options if k == 2 and w % 2 and (2 * shape.segment) % (k * w) == 0]
    options.sort(key=lambda o: (max(0, o[0] - len(own)), abs(o[0] - original[0]), abs(o[1] - original[1]), o))

    candidates, unresolved = [], []
    for k, width in options:
        colors = pool[:k]
        if shape.kind == "zigzag":      # centred, so it reads the same both ways
            phase = (width - 1) // 2
        else:
            phase = min(stripes.phase, width - 1)
        verdict, entry = check_candidate(pattern, shape, pattern.width, stripe_cycle(colors, width, phase),
                                         colors, time_limit, check_lengths, boundary)
        entry = {"colors": k, "stripe_width": width, "added_colors": [c for c in colors if c not in own],
                 "palette": colors, **entry}
        if verdict == "valid":
            candidates.append(entry)
        elif verdict == "unresolved":
            unresolved.append(entry)
    return {"applicable": True, "original": {"colors": original[0], "stripe_width": original[1]},
            "tried": len(options), "candidates": candidates, "unresolved": unresolved}


def runs_of(cycle: List[str]):
    """(colors, widths, start): the repeat as stripes, going round the cycle.
    `start` is the position in the cycle where the first listed stripe begins."""
    t = len(cycle)
    start = next(i for i in range(t) if cycle[i] != cycle[i - 1])
    colors, widths = [], []
    for k in range(t):
        color = cycle[(start + k) % t]
        if colors and colors[-1] == color:
            widths[-1] += 1
        else:
            colors.append(color)
            widths.append(1)
    return colors, widths, start


def cycle_from_runs(colors: List[str], widths, start: int) -> List[str]:
    flat = [color for color, width in zip(colors, widths) for _ in range(width)]
    return [flat[(i - start) % len(flat)] for i in range(len(flat))]


def width_changes(widths, targets):
    """Every other list of stripe widths whose total is in `targets`, as
    (total change, widths), smallest change first."""
    found = []

    def extend(prefix, change, total):
        if len(prefix) == len(widths):
            if total in targets and change:
                found.append((change, tuple(prefix)))
            return
        old = widths[len(prefix)]
        for new in range(max(1, old - (UNEVEN_MAX_CHANGE - change)), old + (UNEVEN_MAX_CHANGE - change) + 1):
            if total + new <= max(targets):
                extend(prefix + [new], change + abs(new - old), total + new)

    if targets:
        extend([], 0, 0)
    return sorted(found)


def uneven_suggestions(pattern: Pattern, shape: Optional[Shape], time_limit: float,
                       check_lengths: bool = True,
                       boundary: Optional[Boundary] = None) -> dict:
    """Small changes to the stripe widths so that the repeat divides the base;
    colors stay in order. Ranked by total change."""
    if shape is None:
        return {"applicable": False, "reason": NO_SHAPE}
    if shape.kind == "zigzag":
        return {"applicable": False, "reason": "no reliable rule for changing stripe widths in a zigzag"}
    colors, widths, start = runs_of(shape.cycle)
    if len(colors) > 12:
        return {"applicable": False, "reason": "more than 12 stripes in one repeat"}
    base = shape.period_base(pattern.width)
    targets = {t for t in range(len(widths), base + 1) if base % t == 0}
    candidates, unresolved, tried, capped = [], [], 0, False
    for change, new in width_changes(widths, targets):
        if len(candidates) >= UNEVEN_MAX_VALID or tried >= UNEVEN_MAX_TRIED:
            capped = True
            break
        cycle = cycle_from_runs(colors, new, start)
        verdict, entry = check_candidate(pattern, shape, pattern.width, cycle, pattern.palette,
                                         time_limit, check_lengths, boundary)
        tried += 1
        entry = {"widths": list(new), "repeat": sum(new), "total_change": change, **entry}
        if verdict == "valid":
            candidates.append(entry)
        elif verdict == "unresolved":
            unresolved.append(entry)
    return {"applicable": True, "original": {"colors": colors, "widths": widths}, "tried": tried,
            "stopped_early": capped, "candidates": candidates, "unresolved": unresolved}


def smallest_repaint(pattern: Pattern, time_limit: float, boundary: Optional[Boundary] = None) -> dict:
    """Fewest cells to repaint. A kept cell enforces the new rules for its
    color; a changed cell enforces nothing and takes a color from its strings."""
    started = time.perf_counter()
    lat = build_lattice(pattern)
    rows = lat.rows
    nodes = read_nodes(lat, resolve_boundary(boundary))      # ignored end cells never need a change
    colors = list(dict.fromkeys(pattern.string_palette()
                                + [rows[r][p] for r, p in nodes]))
    index = {c: i for i, c in enumerate(colors)}
    k = range(len(colors))
    strings = 2 * pattern.width

    model = cp_model.CpModel()
    x = {e: [model.new_bool_var(f"e{e}c{c}") for c in k] for e in lat.edges}
    for e in lat.edges:
        model.add_exactly_one(x[e])
    keep = {node: model.new_bool_var(f"keep{node}") for node in nodes}

    for node in lat.knots:
        (in_l, in_r), (out_l, out_r) = lat.incoming[node], lat.outgoing[node]
        swap = model.new_bool_var(f"swap{node}")
        for c in k:
            model.add(x[out_l][c] == x[in_l][c]).only_enforce_if(~swap)
            model.add(x[out_r][c] == x[in_r][c]).only_enforce_if(~swap)
            model.add(x[out_l][c] == x[in_r][c]).only_enforce_if(swap)
            model.add(x[out_r][c] == x[in_l][c]).only_enforce_if(swap)
        own = index[rows[node[0]][node[1]]]
        model.add_bool_or([x[in_l][own], x[in_r][own]]).only_enforce_if(keep[node])
    for node in lat.passthrough:
        (before,), (after,) = lat.incoming[node], lat.outgoing[node]
        for c in k:
            model.add(x[after][c] == x[before][c])
        model.add(x[before][index[rows[node[0]][node[1]]]] == 1).only_enforce_if(keep[node])
    for node in [n for n in lat.boundary if n in keep]:
        own = index[rows[node[0]][node[1]]]
        model.add_bool_or([x[e][own] for e in lat.incoming[node] + lat.outgoing[node]]).only_enforce_if(keep[node])

    # Redundant, but gives the solver its lower bound: colors are conserved, and
    # the kept cells of one column sit on separate strings.
    total = [model.new_int_var(0, strings, f"n{c}") for c in k]
    model.add(sum(total) == strings)
    for r in range(len(rows) - 1):
        for c in k:
            model.add(sum(x[e][c] for e in lat.edges if e[0] == r) == total[c])
    for r, row in enumerate(rows):
        for c in k:
            same = [keep[(r, p)] for p, color in enumerate(row) if color == colors[c] and (r, p) in keep]
            if same:
                model.add(sum(same) <= total[c])

    # A starting hint that always works: every string the most common color.
    common = Counter(rows[r][p] for r, p in nodes).most_common(1)[0][0]
    for node in nodes:
        model.add_hint(keep[node], rows[node[0]][node[1]] == common)
    for e in lat.edges:
        for c in k:
            model.add_hint(x[e][c], c == index[common])
    for c in k:
        model.add_hint(total[c], strings if c == index[common] else 0)
    model.maximize(sum(keep.values()))

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = time_limit
    solver.parameters.num_workers = 8
    solver.parameters.random_seed = 0
    status = solver.solve(model)
    out = {"solver_status": solver.status_name(status), "time_limit": time_limit,
           "timed_out": status != cp_model.OPTIMAL}
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        if status != cp_model.UNKNOWN:
            raise RuntimeError(f"repaint model returned {out['solver_status']}")
        return {**out, "found": False, "seconds": round(time.perf_counter() - started, 3)}

    painted = {rows[r][p] for r, p in nodes}
    main = [list(row) for row in pattern.main]
    gap = [list(row) for row in pattern.gap]
    cells = []
    for r, p in sorted(nodes):
        if solver.value(keep[(r, p)]):
            continue
        old = rows[r][p]
        edges = lat.incoming[(r, p)] + lat.outgoing[(r, p)]
        if (r, p) in lat.knots:
            edges = lat.incoming[(r, p)]
        options = [colors[next(c for c in k if solver.value(x[e][c]))] for e in edges]
        if old in options:      # not really a change
            continue
        new = next((c for c in options if c in painted), options[0])
        grid_name, grid = ("main", main) if r % 2 else ("gap", gap)
        w, col = len(grid) - 1 - p, r // 2
        assert grid[w][col] == old
        grid[w][col] = new
        cells.append({"grid": grid_name, "row": w, "col": col, "old": old, "new": new})

    check = solve(replace(pattern, main=main, gap=gap),
                  time_limit=max(time_limit, TIME_LIMIT_S), boundary=boundary, prefer_matching_ends=False)
    return {**out, "found": check.verdict == "valid", "changes": len(cells),
            "at_least": len(nodes) - int(solver.best_objective_bound + 1e-6),
            "total_cells": len(nodes), "cells": sorted(cells, key=lambda c: (c["col"], c["grid"] != "gap", c["row"])),
            "main": main, "gap": gap, "check_verdict": check.verdict,
            "check_seconds": round(check.seconds, 3), "seconds": round(time.perf_counter() - started, 3)}


def repaint_length(pattern: Pattern, repaint: dict, time_limit: float,
                   boundary: Optional[Boundary] = None) -> dict:
    """A repaired grid is only extendable if its columns still repeat."""
    period = column_period(repaint["main"], repaint["gap"])
    if period is None:
        return {"label": "valid at the stored length; cannot be extended (the columns do not repeat)",
                "extendable": False, "test_length": pattern.length, "longest": pattern.length}
    return length_report(repeat_columns(repaint["main"], repaint["gap"], period), pattern.width,
                         pattern.length, True, pattern.palette, time_limit, boundary)


def apply_threshold(repaint: dict, max_percent: float, max_cells: int) -> None:
    """Decide whether a repaint is worth offering."""
    if not repaint["found"]:
        why = "no repaint was found"
    elif repaint["timed_out"]:
        why = "not a proven minimum"
    elif repaint["changes"] > max_cells or 100 * repaint["changes"] > max_percent * repaint["total_cells"]:
        why = f"more than {max_cells} cells or {max_percent:g}% of the painted cells"
    else:
        why = None
    repaint.update(offered=why is None, not_offered_because=why,
                   threshold={"max_percent": max_percent, "max_cells": max_cells})


def suggest(pattern: Pattern, time_limit: float = TIME_LIMIT_S, check_lengths: bool = True,
            max_percent: float = REPAINT_MAX_PERCENT, max_cells: int = REPAINT_MAX_CELLS,
            boundary: Optional[Boundary] = None) -> dict:
    """The verdict and, only if it is invalid, the three kinds of suggestion."""
    if not is_complete(pattern):
        raise ValueError(f"pattern #{pattern.display_number} has unpainted cells; not supported yet")
    boundary = resolve_boundary(boundary)
    result = solve(pattern, time_limit=time_limit, boundary=boundary, prefer_matching_ends=False)
    out = {"display_number": pattern.display_number, "name": pattern.name, "rules": "new",
           "width": pattern.width, "strings": 2 * pattern.width, "length": pattern.length,
           "verdict": result.verdict, "seconds": round(result.seconds, 3), "boundary": list(boundary)}
    if result.verdict != "invalid":
        return out
    shape = detect_shape(pattern)
    out["shape"] = None if shape is None else shape.describe()
    if check_lengths:
        out["as_drawn"] = as_drawn_report(pattern, shape, time_limit, boundary)
    out["string_counts"] = string_count_suggestions(pattern, shape, time_limit, check_lengths, boundary)
    out["stripe_periods"] = stripe_suggestions(pattern, shape, time_limit, check_lengths, boundary)
    out["stripe_widths"] = uneven_suggestions(pattern, shape, time_limit, check_lengths, boundary)
    out["repaint"] = smallest_repaint(pattern, time_limit, boundary)
    apply_threshold(out["repaint"], max_percent, max_cells)
    if check_lengths and out["repaint"]["found"]:
        out["repaint"].update(repaint_length(pattern, out["repaint"], time_limit, boundary))
    return out


def describe(data: dict) -> str:
    lines = [f"#{data['display_number']} {data['name']}: {data['strings']} strings x {data['length']}: "
             f"{data['verdict']} ({data['seconds']:.2f}s)"]
    if data["verdict"] != "invalid":
        lines.append("Suggestions are only made for invalid patterns.")
        return "\n".join(lines)

    if data.get("shape"):
        lines.append(f"Shape: {data['shape']['kind']}, color repeat {data['shape']['period']}")
    drawn = data.get("as_drawn")
    if drawn:
        lines.append(f"As drawn: longest valid length {drawn['longest']} of {drawn['test_length']} tested"
                     + ("" if drawn["extendable"] else " (cannot be extended past its own length)"))

    def section(title, part, show):
        lines.append(f"\n{title}")
        if not part["applicable"]:
            lines.append(f"  skipped: {part['reason']}")
            return
        if not part["candidates"]:
            lines.append(f"  none valid ({part['tried']} tried)")
        for c in part["candidates"]:
            lengths = f": {c['label']} (tested to {c['test_length']})" if "label" in c else ""
            if "simple_build" in c:
                lengths += ", plain technique works" if c["simple_build"] else ", needs mixed knots"
            lines.append(f"  {show(c)}{lengths}  ({c['seconds']:.2f}s)")
        if part.get("stopped_early"):
            lines.append(f"  (stopped after {len(part['candidates'])} valid; more may exist)")
        if part["unresolved"]:
            lines.append(f"  unresolved within the time limit: {len(part['unresolved'])}")

    section("String counts that work (nearest first):", data["string_counts"],
            lambda c: f"{c['strings']:>2} strings ({c['width']} wide)")
    section("Stripe periods that work (colors x stripe width, same strings):", data["stripe_periods"],
            lambda c: f"{c['colors']:>2} x {c['stripe_width']}"
            + (f", needs {len(c['added_colors'])} more color(s)" if c["added_colors"] else ""))

    section("Stripe width changes that work (same strings and colors, least change first):", data["stripe_widths"],
            lambda c: f"widths {'-'.join(map(str, c['widths']))} (total change {c['total_change']})")

    r = data["repaint"]
    lines.append("\nSmallest repaint:")
    if not r["found"]:
        lines.append(f"  none found within {r['time_limit']:g}s")
        return "\n".join(lines)
    if r["timed_out"]:
        lines.append(f"  TIMED OUT after {r['time_limit']:g}s: best found {r['changes']} of {r['total_cells']} cells "
                     f"(the minimum is at least {r['at_least']})")
    else:
        lines.append(f"  {r['changes']} of {r['total_cells']} cells (proven minimum, {r['seconds']:.2f}s)")
    if not r["offered"]:
        lines.append(f"  not offered: {r['not_offered_because']}")
        return "\n".join(lines)
    if "label" in r:
        lines.append(f"  {r['label']}")
    lines.append("  rows count from the top and columns from the left, both from 0:")
    for c in r["cells"]:
        lines.append(f"  {c['grid']} row {c['row']}, column {c['col']}: {c['old']} -> {c['new']}")
    return "\n".join(lines)


def write_json(data: dict, out_dir: Path = OUT_DIR) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    path = out_dir / f"suggest-{data['display_number']}.json"
    path.write_text(json.dumps(data, indent=1), encoding="utf-8")
    return path
