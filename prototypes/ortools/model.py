"""CP-SAT validity model for COMPLETE patterns (OR-Tools prototype, step b).

One color per edge; one swap/hold boolean per real knot; the painted color is
one of the knot's two inputs. The same knot rules apply next to the boundaries.

rules="new" (default, 2026-11-28): every edge half-diamond is binding (the
string through it has exactly that color), including the quarter-diamonds of the
two ends; the middle diamonds of the first and last columns do not constrain the
build (decided 2026-11-29; boundary=("member", "member") makes each match one of
its two strings); the solver chooses the start strings, using only colors painted somewhere in
the pattern (decided 2026-11-29; palette_mode "all" allows any palette color).
Among valid builds, one
whose end cells all match is preferred when it exists.
rules="old": boundary edges equal the boundary paint; interior-column
half-diamonds pass a string through and their paint is ignored.

Pre-checks default to on for old and off for new. They assume the old boundary
rule, so under the new rules they can wrongly report "invalid". Under the old
rules, `prechecks` also controls the redundant per-cut color count constraint.
"""
from __future__ import annotations

import time
from dataclasses import dataclass
from typing import Dict, List, Optional

from ortools.sat.python import cp_model

from checker import Swaps, simulate
from lattice import (BOUNDARY_STRICT, RULES, Boundary, Edge, build_lattice, ignored_nodes, is_complete,
                     resolve_boundary)
from parser import Pattern
from prechecks import run_prechecks, string_colors

TIME_LIMIT_S = 10.0


@dataclass
class Result:
    verdict: str                  # valid | invalid | unresolved
    solver_status: Optional[str]  # CP-SAT status name; None if a pre-check decided
    reason: str
    seconds: float                # whole call, including model building
    swaps: Optional[Swaps] = None
    edges: Optional[Dict[Edge, str]] = None
    start: Optional[List[str]] = None   # strings 1..2N, display position 0 first


def solve(pattern: Pattern, prechecks: Optional[bool] = None, time_limit: float = TIME_LIMIT_S,
          rules: str = "new", colors: Optional[List[str]] = None,
          excluded_starts: Optional[List[List[str]]] = None,
          boundary: Optional[Boundary] = None, prefer_matching_ends: bool = True) -> Result:
    """Verdict and one build. With ignored end cells, a valid build is replaced by
    one whose end cells all match, if there is one; the verdict cannot change.
    Pass prefer_matching_ends=False when only the verdict matters."""
    started = time.perf_counter()
    result = _solve(pattern, prechecks, time_limit, rules, colors, excluded_starts, boundary)
    if (prefer_matching_ends and rules == "new" and result.verdict == "valid"
            and resolve_boundary(boundary) != BOUNDARY_STRICT):
        strict = _solve(pattern, prechecks, time_limit, rules, colors, excluded_starts, BOUNDARY_STRICT)
        if strict.verdict == "valid":
            result = strict
    result.seconds = time.perf_counter() - started
    return result


def _solve(pattern, prechecks, time_limit, rules, colors, excluded_starts, boundary) -> Result:
    """`colors` overrides the string color domain; `excluded_starts` forbids
    start assignments (used to count them). `boundary` is described
    in lattice.py. All three are for the new rules."""
    started = time.perf_counter()

    def done(verdict, status, reason, **extra) -> Result:
        return Result(verdict, status, reason, time.perf_counter() - started, **extra)

    if rules not in RULES:
        raise ValueError(f"rules must be one of {RULES}")
    boundary = resolve_boundary(boundary, rules)
    if prechecks is None:
        prechecks = rules == "old"
    if not is_complete(pattern, rules):
        raise ValueError(f"pattern #{pattern.display_number} has unpainted cells; not supported yet")
    if prechecks:
        failure = run_prechecks(pattern)
        if failure:
            return done("invalid", None, failure)

    lat = build_lattice(pattern)
    rows = lat.rows
    # The allowed string colors (pattern.palette_mode), plus any color the model reads.
    read = lat.knots + lat.boundary + (lat.passthrough if rules == "new" else [])
    colors = list(dict.fromkeys(
        (pattern.string_palette() if colors is None else list(colors))
        + [rows[r][p] for r, p in read]
    ))
    index = {c: i for i, c in enumerate(colors)}
    k = range(len(colors))

    model = cp_model.CpModel()
    x = {e: [model.new_bool_var(f"e{e}c{c}") for c in k] for e in lat.edges}
    for e in lat.edges:
        model.add_exactly_one(x[e])

    # First and last columns. Old: every touching edge equals the paint. New: a
    # half-diamond (one edge) equals it; an interior diamond needs it on one of two.
    ignored = ignored_nodes(lat, boundary) if rules == "new" else set()
    for node in lat.boundary:
        if node in ignored:
            continue
        paint = index[rows[node[0]][node[1]]]
        touching = lat.incoming[node] + lat.outgoing[node]
        if rules == "old":
            for e in touching:
                model.add(x[e][paint] == 1)
        else:
            model.add_bool_or([x[e][paint] for e in touching])

    for node in lat.passthrough:
        (before,), (after,) = lat.incoming[node], lat.outgoing[node]
        for c in k:
            model.add(x[after][c] == x[before][c])
        if rules == "new":
            model.add(x[before][index[rows[node[0]][node[1]]]] == 1)

    swap = {}
    for node in lat.knots:
        (in_l, in_r), (out_l, out_r) = lat.incoming[node], lat.outgoing[node]
        s = swap[node] = model.new_bool_var(f"swap{node}")
        for c in k:
            model.add(x[out_l][c] == x[in_l][c]).only_enforce_if(~s)
            model.add(x[out_r][c] == x[in_r][c]).only_enforce_if(~s)
            model.add(x[out_l][c] == x[in_r][c]).only_enforce_if(s)
            model.add(x[out_r][c] == x[in_l][c]).only_enforce_if(s)
        own = index[rows[node[0]][node[1]]]
        model.add_bool_or([x[in_l][own], x[in_r][own]])

    # Edges leaving the first column, in string order.
    first = sorted((e for e in lat.edges if e[0] == 0), key=lambda e: (e[1] + e[2], e[1]))
    for excluded in excluded_starts or []:
        model.add_bool_or([~x[e][index[c]] for e, c in zip(first, excluded)])

    if prechecks and rules == "old":
        # Redundant: every row-to-row cut holds the start's color counts.
        totals = string_colors(rows[0])
        for r in range(len(rows) - 1):
            cut = [e for e in lat.edges if e[0] == r]
            for c in k:
                model.add(sum(x[e][c] for e in cut) == totals[colors[c]])

    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = time_limit
    solver.parameters.num_workers = 1
    solver.parameters.random_seed = 0
    status = solver.solve(model)
    name = solver.status_name(status)

    if status == cp_model.INFEASIBLE:
        return done("invalid", name, "CP-SAT proved there is no assignment")
    if status == cp_model.UNKNOWN:
        return done("unresolved", name, f"no answer within {time_limit:g} s")
    if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
        raise RuntimeError(f"CP-SAT returned {name}: {model.validate()}")

    swaps = {node: bool(solver.value(s)) for node, s in swap.items()}
    edges = {e: colors[next(c for c in k if solver.value(x[e][c]))] for e in lat.edges}
    start = [edges[e] for e in first]
    if rules == "new":
        # When both inputs are the same color, swap and hold look identical:
        # report hold, so each physical string stays where it is.
        for node in swaps:
            left, right = lat.incoming[node]
            if edges[left] == edges[right]:
                swaps[node] = False
    # A "valid" verdict is only returned if the independent simulation agrees,
    # both with the paint and with the solver's own edge colors.
    history = simulate(pattern, swaps, start if rules == "new" else None, rules, boundary if rules == "new" else None)
    for r, strings in enumerate(history):
        cut = sorted((e for e in lat.edges if e[0] == r), key=lambda e: (e[1] + e[2], e[1]))
        if [edges[e] for e in cut] != strings:
            raise AssertionError(f"solver edges disagree with the simulation after raw row {r}")
    return done("valid", name, "solution confirmed by the independent checker", swaps=swaps, edges=edges, start=start)


@dataclass
class StartCount:
    count: int
    how: str            # exact | capped | unresolved (count is then a lower bound)
    seconds: float


def count_starts(pattern: Pattern, cap: int = 50, colors: Optional[List[str]] = None,
                 time_limit: float = TIME_LIMIT_S, boundary: Optional[Boundary] = None) -> StartCount:
    """How many different start color sequences (strings 1..2N) are valid under
    the new rules, counted up to `cap` by solving and excluding repeatedly."""
    started = time.perf_counter()
    found: List[List[str]] = []
    how = "capped"
    while len(found) < cap:
        result = solve(pattern, colors=colors, excluded_starts=found, time_limit=time_limit,
                       boundary=boundary, prefer_matching_ends=False)
        if result.verdict != "valid":
            how = "exact" if result.verdict == "invalid" else "unresolved"
            break
        found.append(result.start)
    return StartCount(len(found), how, time.perf_counter() - started)
