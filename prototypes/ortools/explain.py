"""Explain why a pattern is invalid, and the end-cell notice (new rules only).

A notice applies to a pattern that is valid but would be invalid if the middle
diamonds of the first and last columns had to match a string ("strict",
boundary member/member). It lists the end cells that cannot all match and the
repairs found under the strict rule, ranked like any other repairs.

1. Every smallest repaint, up to MAX_REPAIRS. Each one is re-solved.
2. The repeat of each painted row, and which cells break it.
3. Ranking: repairs that restore the repeat first, then fewest cells. When no
   smallest repair restores it, the repair that sets every repeat-breaking cell
   back is added if it re-solves valid, however many cells it takes.
4. One irreducible set of cells that cannot all be kept.
5. Text, out/explain-<n>.json and out/explain-<n>.html.

Positions are in the stored grids: rows count from the top and columns from the
left, both from 0.
"""
from __future__ import annotations

import json
import time
from dataclasses import replace
from collections import Counter
from pathlib import Path

from ortools.sat.python import cp_model

from lattice import (BOUNDARY_DEFAULT, BOUNDARY_STRICT, build_lattice, ignored_nodes, is_complete, read_nodes,
                     resolve_boundary)
from model import TIME_LIMIT_S, solve
from parser import Pattern
from suggest import smallest_repaint
from visualize import STYLE, View, both_views, esc, grid_svg, svg

OUT_DIR = Path(__file__).resolve().parent / "out"
MAX_REPAIRS = 20
MAX_ODD_CELLS = 2
REPAIR_TIME_LIMIT_S = 60.0      # to prove the smallest size
ENUMERATE_BUDGET_S = 60.0       # to list the repairs of that size
TEXT_CELL_LIMIT = 12            # longer repairs are listed in full only once
TEXT_LONG_LIMIT = 3             # above this many cells, the text shows only a few repairs
TEXT_LONG_SHOWN = 3
REPEAT_NAME, SMALLEST_NAME = "Breaks the repeating pattern", "Smallest fix"


# --- repeats -----------------------------------------------------------------

def row_repeat(row):
    """(period, predicted row) for the shortest period, shown at least twice,
    that misses at most MAX_ODD_CELLS cells and clearly predicts each of them.
    (None, None) when there is none."""
    for period in range(1, len(row) // 2 + 1):
        classes = [Counter(row[i::period]).most_common() for i in range(period)]
        predicted = [classes[i % period][0][0] for i in range(len(row))]
        odd = [i for i, color in enumerate(row) if color != predicted[i]]
        clear = all(len(classes[i % period]) > 1 and classes[i % period][0][1] > classes[i % period][1][1]
                    for i in odd)
        if len(odd) <= MAX_ODD_CELLS and 2 * len(odd) < len(row) and clear:
            return period, predicted
    return None, None


def predictions(pattern: Pattern):
    """{(grid, row): (period, predicted row)}"""
    return {(name, w): row_repeat(row)
            for name, grid in (("main", pattern.main), ("gap", pattern.gap))
            for w, row in enumerate(grid)}


# --- cells -------------------------------------------------------------------

def cell_of(pattern: Pattern, node):
    """(grid, row, column) of a lattice node."""
    r, p = node
    name, grid = ("main", pattern.main) if r % 2 else ("gap", pattern.gap)
    return name, len(grid) - 1 - p, r // 2


def painted_color(pattern: Pattern, cell):
    name, w, col = cell
    return (pattern.main if name == "main" else pattern.gap)[w][col]


def where(pattern: Pattern, cell) -> str:
    name, w, col = cell
    tags = []
    if name == "gap" and col in (0, pattern.length):
        tags.append("left end" if col == 0 else "right end")
    if name == "gap" and w in (0, pattern.width):
        tags.append("top edge" if w == 0 else "bottom edge")
    return f"{name} row {w}, column {col}" + (f" ({', '.join(tags)})" if tags else "")


def cell_entry(pattern: Pattern, cell, repeats) -> dict:
    name, w, col = cell
    color = painted_color(pattern, cell)
    predicted = repeats[(name, w)][1]
    expected = None if predicted is None else predicted[col]
    return {"grid": name, "row": w, "col": col, "color": color, "where": where(pattern, cell),
            "breaks_repeat": expected is not None and color != expected, "repeat_color": expected}


# --- CP-SAT ------------------------------------------------------------------

class Strings:
    """The string part of the model: edge colors and swaps, no paint yet."""

    def __init__(self, pattern: Pattern, boundary=None):
        lat = self.lat = build_lattice(pattern)
        self.nodes = read_nodes(lat, resolve_boundary(boundary))
        self.colors = list(dict.fromkeys(
            pattern.string_palette()
            + [lat.rows[r][p] for r, p in lat.knots + lat.boundary + lat.passthrough]))
        k = self.k = range(len(self.colors))
        model = self.model = cp_model.CpModel()
        x = {e: [model.new_bool_var(f"e{e}c{c}") for c in k] for e in lat.edges}
        for e in lat.edges:
            model.add_exactly_one(x[e])
        for node in lat.knots:
            (in_l, in_r), (out_l, out_r) = lat.incoming[node], lat.outgoing[node]
            swap = model.new_bool_var(f"swap{node}")
            for c in k:
                model.add(x[out_l][c] == x[in_l][c]).only_enforce_if(~swap)
                model.add(x[out_r][c] == x[in_r][c]).only_enforce_if(~swap)
                model.add(x[out_l][c] == x[in_r][c]).only_enforce_if(swap)
                model.add(x[out_r][c] == x[in_l][c]).only_enforce_if(swap)
        for node in lat.passthrough:
            (before,), (after,) = lat.incoming[node], lat.outgoing[node]
            for c in k:
                model.add(x[after][c] == x[before][c])
        # Redundant: every cut holds the same number of strings of each color.
        total = self.total = [model.new_int_var(0, 2 * pattern.width, f"n{c}") for c in k]
        model.add(sum(total) == 2 * pattern.width)
        for r in range(len(lat.rows) - 1):
            for c in k:
                model.add(sum(x[e][c] for e in lat.edges if e[0] == r) == total[c])
        self.x = x
        # The edges that may carry a node's painted color.
        one_sided = set(lat.knots + lat.passthrough)
        self.carriers = {node: lat.incoming[node] if node in one_sided
                         else lat.incoming[node] + lat.outgoing[node] for node in self.nodes}

    def cell_rule(self, node, c, literal) -> None:
        """If `literal`, color c is on one of the node's strings."""
        self.model.add_bool_or([self.x[e][c] for e in self.carriers[node]]).only_enforce_if(literal)

    def count_bound(self, literal_for) -> None:
        """Redundant: cells of one column sit on separate strings."""
        read = set(self.nodes)
        for r, row in enumerate(self.lat.rows):
            for c in self.k:
                same = [lit for lit in (literal_for((r, p), c) for p in range(len(row)) if (r, p) in read)
                        if lit is not None]
                if same:
                    self.model.add(sum(same) <= self.total[c])


def solver_for(time_limit: float, workers: int) -> cp_model.CpSolver:
    solver = cp_model.CpSolver()
    solver.parameters.max_time_in_seconds = max(time_limit, 0.1)
    solver.parameters.num_workers = workers
    solver.parameters.random_seed = 0
    return solver


def list_repairs(pattern: Pattern, repeats, size: int, restoring_only: bool, exclude, limit: int,
                 deadline: float, boundary=None):
    """Repairs of exactly `size` cells, as {node: new color}. Returns
    (repairs, how): how is 'all', 'limit' (more exist) or 'time'."""
    s = Strings(pattern, boundary)
    model, rows = s.model, s.lat.rows
    paint = {node: [model.new_bool_var(f"p{node}c{c}") for c in s.k] for node in s.nodes}
    own = {}
    for node in s.nodes:
        r, p = node
        own[node] = s.colors.index(rows[r][p])
        model.add_exactly_one(paint[node])
        for c in s.k:
            s.cell_rule(node, c, paint[node][c])
        if restoring_only:
            name, w, col = cell_of(pattern, node)
            predicted = repeats[(name, w)][1]
            allowed = {own[node]} | ({s.colors.index(predicted[col])} if predicted else set())
            for c in s.k:
                if c not in allowed:
                    model.add(paint[node][c] == 0)
    s.count_bound(lambda node, c: paint[node][c])
    model.add(sum(1 - paint[n][own[n]] for n in s.nodes) == size)
    for repair in exclude:
        model.add_bool_or([~paint[n][s.colors.index(color)] for n, color in repair.items()])

    found = []
    while True:
        left = deadline - time.perf_counter()
        if left <= 0:
            return found, "time"
        solver = solver_for(left, 1)
        status = solver.solve(model)
        if status == cp_model.INFEASIBLE:
            return found, "all"
        if status not in (cp_model.OPTIMAL, cp_model.FEASIBLE):
            return found, "time"
        if len(found) == limit:
            return found, "limit"
        repair = {n: s.colors[c] for n in s.nodes for c in s.k
                  if c != own[n] and solver.value(paint[n][c])}
        found.append(repair)
        model.add_bool_or([~paint[n][s.colors.index(color)] for n, color in repair.items()])


def conflict_cells(pattern: Pattern, time_limit: float = TIME_LIMIT_S, boundary=None) -> dict:
    """An irreducible set of painted cells that cannot all be kept: dropping any
    one of them makes the rest satisfiable. It need not be the smallest such
    set, and there may be others."""
    started = time.perf_counter()
    s = Strings(pattern, boundary)
    model, rows = s.model, s.lat.rows
    keep = {node: model.new_bool_var(f"keep{node}") for node in s.nodes}
    color = {(r, p): s.colors.index(rows[r][p]) for r, p in s.nodes}
    for node in s.nodes:
        s.cell_rule(node, color[node], keep[node])
    s.count_bound(lambda node, c: keep[node] if color[node] == c else None)
    by_index = {keep[node].index: node for node in s.nodes}

    def check(chosen):
        """(status, core) with only `chosen` cells enforced."""
        model.clear_assumptions()
        model.add_assumptions([keep[n] for n in chosen])
        solver = solver_for(time_limit, 1)       # cores need one worker
        status = solver.solve(model)
        core = None
        if status == cp_model.UNKNOWN:           # try again with more workers, no assumptions
            fixed = model.clone()
            fixed.clear_assumptions()
            for n in chosen:
                fixed.add_bool_and([fixed.get_bool_var_from_proto_index(keep[n].index)])
            status = solver_for(3 * time_limit, 8).solve(fixed)
        elif status == cp_model.INFEASIBLE:
            core = [by_index[i] for i in solver.sufficient_assumptions_for_infeasibility()]
        return status, core

    status, core = check(s.nodes)
    if status != cp_model.INFEASIBLE:
        return {"found": False, "reason": "infeasibility was not proven within the time limit",
                "seconds": round(time.perf_counter() - started, 2)}
    chosen = sorted(core) if core else list(s.nodes)
    first_core, needed, unsure = len(chosen), set(), 0
    while True:
        node = next((n for n in chosen if n not in needed), None)
        if node is None:
            break
        rest = [n for n in chosen if n != node]
        status, core = check(rest)
        if status == cp_model.INFEASIBLE:       # not needed; the new core may drop more
            smaller = set(core) | needed if core else set(rest)
            chosen = [n for n in rest if n in smaller]
        else:
            unsure += status == cp_model.UNKNOWN
            needed.add(node)
    return {"found": True, "irreducible": unsure == 0, "unproven_cells": unsure, "first_core_size": first_core,
            "size": len(chosen), "nodes": sorted(chosen), "seconds": round(time.perf_counter() - started, 2)}


def still_infeasible(pattern: Pattern, cells, time_limit: float = TIME_LIMIT_S, boundary=None) -> bool:
    """Are these (grid, row, column) cells infeasible on their own?"""
    s = Strings(pattern, boundary)
    for node in s.nodes:
        if cell_of(pattern, node) in cells:
            r, p = node
            yes = s.model.new_bool_var("yes")
            s.model.add(yes == 1)
            s.cell_rule(node, s.colors.index(s.lat.rows[r][p]), yes)
    return solver_for(time_limit, 1).solve(s.model) == cp_model.INFEASIBLE


# --- explanation -------------------------------------------------------------

def repainted(pattern: Pattern, cells) -> Pattern:
    grids = {"main": [list(r) for r in pattern.main], "gap": [list(r) for r in pattern.gap]}
    for c in cells:
        grids[c["grid"]][c["row"]][c["col"]] = c["new"]
    return replace(pattern, main=grids["main"], gap=grids["gap"])


def entry_for(pattern: Pattern, repeats, changes, time_limit: float, boundary=None) -> dict:
    """One repair, with its re-solve. `changes` is {(grid, row, col): color}."""
    cells = []
    for cell, new in sorted(changes.items(), key=lambda t: (t[0][2], t[0][0] != "gap", t[0][1])):
        info = cell_entry(pattern, cell, repeats)
        cells.append({**info, "old": info.pop("color"), "new": new,
                      "to_repeat_color": info["repeat_color"] == new})
    check = solve(repainted(pattern, cells), time_limit=time_limit, boundary=boundary, prefer_matching_ends=False)
    return {"size": len(cells), "restores_repeat": all(c["to_repeat_color"] for c in cells),
            "cells": cells, "check_verdict": check.verdict}


def rank(repairs: list) -> list:
    """Sort and number: restores-the-repeat first, then fewest cells. Ties share a rank."""
    key = lambda r: (not r["restores_repeat"], r["size"])
    repairs = sorted(repairs, key=lambda r: key(r) + tuple((c["col"], c["grid"], c["row"], c["new"])
                                                           for c in r["cells"]))
    for i, repair in enumerate(repairs):
        repair["rank"] = repairs[i - 1]["rank"] if i and key(repairs[i - 1]) == key(repair) else i + 1
    for repair in repairs:
        repair["tied_with"] = sum(r["rank"] == repair["rank"] for r in repairs) - 1
    return repairs


def whole_repeat_repair(pattern: Pattern, repeats, breaking, time_limit: float, boundary=None):
    """Every repeat-breaking cell set to the predicted color, or None when there
    is no such cell or the result does not re-solve valid."""
    if not breaking:
        return None
    entry = entry_for(pattern, repeats, {(c["grid"], c["row"], c["col"]): c["repeat_color"] for c in breaking},
                      time_limit, boundary)
    return entry if entry["check_verdict"] == "valid" else None


def name_repairs(repairs: list, smallest_size) -> None:
    """`smallest_size` is None when the minimum was not proven."""
    for r in repairs:
        r["names"] = ([REPEAT_NAME] if r["restores_repeat"] else []) \
            + ([SMALLEST_NAME] if r["size"] == smallest_size else [])


def color_needs(pattern: Pattern, boundary=None) -> dict:
    """Cheap lower bound on strings of each color: the most cells of it in one column."""
    lat = build_lattice(pattern)
    skip = ignored_nodes(lat, resolve_boundary(boundary))
    need = {}
    for r, row in enumerate(lat.rows):
        for color, n in Counter(c for p, c in enumerate(row) if (r, p) not in skip).items():
            need[color] = max(need.get(color, 0), n)
    total = sum(need.values())
    return {"strings": 2 * pattern.width, "at_least": need, "sum": total,
            "proves_invalid": total > 2 * pattern.width}


def cells_read(pattern: Pattern, repeats, boundary) -> list:
    lat = build_lattice(pattern)
    return [cell_entry(pattern, cell_of(pattern, n), repeats) for n in read_nodes(lat, boundary)]


def repair_report(pattern: Pattern, boundary, time_limit: float, budget: float, max_repairs: int):
    """(search info, ranked and named repairs) under `boundary`."""
    repeats = predictions(pattern)
    breaking = [c for c in cells_read(pattern, repeats, boundary) if c["breaks_repeat"]]
    smallest = smallest_repaint(pattern, time_limit, boundary)
    repairs_started = time.perf_counter()
    info = {"found": smallest["found"], "proven": smallest["found"] and not smallest["timed_out"]}
    repairs = []
    entry = lambda changes: entry_for(pattern, repeats, changes, TIME_LIMIT_S, boundary)
    if info["proven"]:
        size = info["smallest_size"] = smallest["changes"]
        # Restoring repairs are listed first, so a cap can never hide one behind others.
        deadline = time.perf_counter() + budget
        restoring, how_restoring = list_repairs(pattern, repeats, size, True, [], max_repairs, deadline, boundary)
        others, how = [], how_restoring
        if how_restoring == "all":
            others, how = list_repairs(pattern, repeats, size, False, restoring,
                                       max_repairs - len(restoring), deadline, boundary)
        info["listing"] = {"all": "complete", "limit": f"more than {max_repairs} exist",
                           "time": "stopped at the time budget; more may exist"}[how]
        repairs = [entry({cell_of(pattern, n): c for n, c in r.items()}) for r in restoring + others]
        if not repairs:     # listing ran out of time: keep the one that proved the size
            repairs = [entry({(c["grid"], c["row"], c["col"]): c["new"] for c in smallest["cells"]})]
    elif smallest["found"]:
        info.update(best_size=smallest["changes"], at_least=smallest["at_least"],
                    listing="not listed: the smallest size was not proven")
        repairs = [entry({(c["grid"], c["row"], c["col"]): c["new"] for c in smallest["cells"]})]
    if not any(r["restores_repeat"] for r in repairs):
        whole = whole_repeat_repair(pattern, repeats, breaking, TIME_LIMIT_S, boundary)
        if whole:
            repairs.append(whole)
    name_repairs(repairs, info.get("smallest_size"))
    info["seconds"] = round(smallest["seconds"] + time.perf_counter() - repairs_started, 2)
    return info, rank(repairs)


def end_cell_groups(pattern: Pattern) -> list:
    """Disjoint sets of end middle diamonds that cannot all match their strings,
    given every other painted cell. Each set is irreducible; a set of one is a
    cell that matches no string there in any build."""
    lat = build_lattice(pattern)
    left = sorted(cell_of(pattern, n) for n in ignored_nodes(lat, BOUNDARY_DEFAULT))
    others = {cell_of(pattern, n) for n in read_nodes(lat, BOUNDARY_DEFAULT)}
    broken = lambda cells: still_infeasible(pattern, others | set(cells), boundary=BOUNDARY_STRICT)
    groups = []
    while left and broken(left):
        group = list(left)
        for cell in list(group):
            rest = [c for c in group if c != cell]
            if broken(rest):
                group = rest
        if not group:
            break
        groups.append(group)
        left = [c for c in left if c not in group]
    return groups


NOTICE_ONE = "A painted end half-diamond can't match any string there in any build."
NOTICE_SEVERAL = "No build can match all of the painted end half-diamonds."


def no_notice() -> dict:
    return {"applies": False, "message": None, "cells": [], "groups": [], "repair_search": None, "repairs": []}


def end_notice(pattern: Pattern, boundary=None, time_limit: float = REPAIR_TIME_LIMIT_S,
               budget: float = ENUMERATE_BUDGET_S, max_repairs: int = MAX_REPAIRS) -> dict:
    """The notice for a pattern that is VALID under `boundary`."""
    if resolve_boundary(boundary) == BOUNDARY_STRICT:
        return no_notice()
    strict = solve(pattern, boundary=BOUNDARY_STRICT, prefer_matching_ends=False)
    if strict.verdict != "invalid":
        out = no_notice()
        if strict.verdict == "unresolved":
            out["message"] = "Whether the end half-diamonds can all match was not decided within the time limit."
        return out
    repeats = predictions(pattern)
    groups = [[cell_entry(pattern, cell, repeats) for cell in group] for group in end_cell_groups(pattern)]
    message = NOTICE_ONE if groups and all(len(g) == 1 for g in groups) else NOTICE_SEVERAL
    search, repairs = repair_report(pattern, BOUNDARY_STRICT, time_limit, budget, max_repairs)
    return {"applies": True, "message": message, "cells": [c for g in groups for c in g], "groups": groups,
            "repair_search": search, "repairs": repairs}


def explain(pattern: Pattern, time_limit: float = REPAIR_TIME_LIMIT_S, budget: float = ENUMERATE_BUDGET_S,
            max_repairs: int = MAX_REPAIRS, boundary=None) -> dict:
    if not is_complete(pattern):
        raise ValueError(f"pattern #{pattern.display_number} has unpainted cells; not supported yet")
    started = time.perf_counter()
    boundary = resolve_boundary(boundary)
    result = solve(pattern, boundary=boundary, prefer_matching_ends=False)
    out = {"display_number": pattern.display_number, "name": pattern.name, "rules": "new",
           "boundary": list(boundary), "strings": 2 * pattern.width, "length": pattern.length,
           "verdict": result.verdict, "notice": no_notice()}
    if result.verdict != "invalid":
        if result.verdict == "valid":
            out["notice"] = end_notice(pattern, boundary, time_limit, budget, max_repairs)
        return {**out, "seconds": round(time.perf_counter() - started, 2)}

    repeats = predictions(pattern)
    out["colors_needed"] = color_needs(pattern, boundary)
    out["row_repeats"] = [{"grid": g, "row": w, "period": period} for (g, w), (period, _) in repeats.items()]
    out["cells_breaking_repeat"] = [c for c in cells_read(pattern, repeats, boundary) if c["breaks_repeat"]]

    conflict = conflict_cells(pattern, boundary=boundary)
    if conflict["found"]:
        conflict["cells"] = [cell_entry(pattern, cell_of(pattern, n), repeats) for n in conflict.pop("nodes")]
    out["conflict"] = conflict

    out["repair_search"], out["repairs"] = repair_report(pattern, boundary, time_limit, budget, max_repairs)
    out["seconds"] = round(time.perf_counter() - started, 2)
    return out


def repair_lines(search: dict, repairs: list) -> list:
    if not search["found"]:
        return ["  none found within the time limit"]
    lines = []
    if search["proven"]:
        listed = sum(SMALLEST_NAME in r["names"] for r in repairs)
        lines.append(f"  smallest: {search['smallest_size']} cell(s), proven. Smallest fixes listed: {listed}, "
                     f"{search['listing']}.")
    else:
        lines.append(f"  smallest size NOT proven: best found {search['best_size']} cells, at least "
                     f"{search['at_least']}. The best found is shown; it is not a recommendation.")
    shown = repairs
    if search.get("smallest_size", search.get("best_size")) > TEXT_LONG_LIMIT:
        shown = repairs[:TEXT_LONG_SHOWN]
    for i, repair in enumerate(shown):
        tie = f", ties with {repair['tied_with']} other(s)" if repair["tied_with"] else ""
        names = " + ".join(repair["names"]) or "unnamed (smallest not proven)"
        lines.append(f"  [{i + 1}] {names}; rank {repair['rank']}{tie}; {repair['size']} cell(s); "
                     f"re-solve: {repair['check_verdict']}")
        if repair["size"] <= TEXT_CELL_LIMIT or i == 0:
            lines += [f"        {c['where']}: {c['old']} -> {c['new']}" for c in repair["cells"]]
        else:
            lines.append(f"        {repair['size']} cells, listed in the JSON")
    if len(shown) < len(repairs):
        lines.append(f"  ({len(repairs) - len(shown)} more in the JSON and picture)")
    return lines


def notice_lines(notice) -> list:
    if not notice or not notice["applies"]:
        return [notice["message"]] if notice and notice["message"] else []
    lines = [f"NOTICE (the pattern is valid): {notice['message']}"]
    for group in notice["groups"]:
        lines.append("  cannot match:" if len(group) == 1 else "  these cannot all match in one build:")
        lines += [f"    {c['where']}: {c['color']}" for c in group]
    lines.append("Repairs that let every end half-diamond match:")
    return lines + repair_lines(notice["repair_search"], notice["repairs"])


def describe(data: dict) -> str:
    first, last = data["boundary"]
    lines = [f"#{data['display_number']} {data['name']}: {data['strings']} strings x {data['length']}: "
             f"{data['verdict']}" + (", with a notice" if data["notice"]["applies"] else "")
             + f"  (boundary first={first}, last={last})"]
    if data["verdict"] != "invalid":
        lines += notice_lines(data["notice"]) or ["No notice. Only invalid patterns have a conflict to explain."]
        return "\n".join(lines)

    need = data["colors_needed"]
    lines.append(f"\nStrings needed (at least), {need['sum']} in total for {need['strings']} strings"
                 + (": too many" if need["proves_invalid"] else ""))
    lines += [f"  {color}: {n}" for color, n in need["at_least"].items()]

    conflict = data["conflict"]
    lines.append("\nWhere the problem is:")
    if not conflict["found"]:
        lines.append(f"  {conflict['reason']}")
    else:
        lines.append(f"  {conflict['size']} cells that cannot all stay as painted"
                     + ("" if conflict["irreducible"] else " (some could not be checked)")
                     + ". Other such sets may exist.")
        for c in conflict["cells"][:30]:
            lines.append(f"  {c['where']}: {c['color']}" + ("  [breaks the repeat]" if c["breaks_repeat"] else ""))
        if conflict["size"] > 30:
            lines.append(f"  ... {conflict['size'] - 30} more in the JSON and picture")

    lines.append("\nRepairs:")
    return "\n".join(lines + repair_lines(data["repair_search"], data["repairs"]))


# --- picture -----------------------------------------------------------------

def outline(pattern: Pattern, view: View, cell, css: str) -> str:
    name, w, col = cell
    cx, cy = (col + 0.5, w + 0.5) if name == "main" else (col, w)
    x, y = view.pt(cx * view.d, cy * view.d)
    h = view.d / 2 - (7 if css == "fix" else 1.5)
    points = f"{x},{y - h} {x + h},{y} {x},{y + h} {x - h},{y}"
    return f'<polygon class="{css}-edge" points="{points}"/><polygon class="{css}" points="{points}"/>'


def number(view: View, cell, text: str) -> str:
    """A label at the cell, pulled inside the grid for cells cut by its border."""
    name, w, col = cell
    cx, cy = (col + 0.5, w + 0.5) if name == "main" else (col, w)
    x, y = view.pt(cx * view.d, cy * view.d)
    width, height = view.size
    inset = view.d * 0.2
    x, y = min(max(x, inset), width - inset), min(max(y, inset), height - inset)
    return f'<text class="mark" x="{x:.1f}" y="{y + 4:.1f}">{esc(text)}</text>'


MARKS = """
.halo-edge,.halo,.fix-edge,.fix{fill:none} .halo-edge{stroke:#fff;stroke-width:5} .halo{stroke:#000;stroke-width:2.5}
.fix-edge{stroke:#000;stroke-width:2.5} .fix{stroke:#fff;stroke-width:1.5;stroke-dasharray:4,3}
.mark{font:bold 12px system-ui,sans-serif;text-anchor:middle;fill:#fff;stroke:#000;stroke-width:3;paint-order:stroke}
"""
MARK_D = 56             # larger than the Build screen, so outlines leave the color visible


def cell_key(c):
    return c["grid"], c["row"], c["col"]


def picture(shown: Pattern, outlined, fixes) -> str:
    """The painted grid with `outlined` cells and `fixes` {cell: label}."""
    def draw(vertical):
        view = View(shown, MARK_D, vertical)
        width, height = view.size
        name = f"box{int(vertical)}"
        marks = "".join(outline(shown, view, cell, "halo") for cell in outlined)
        marks += "".join(outline(shown, view, cell, "fix") for cell in fixes)
        clipped = (f'<clipPath id="{name}"><rect x="0" y="0" width="{width}" height="{height}"/></clipPath>'
                   f'<g clip-path="url(#{name})">{marks}</g>')
        labels = "".join(number(view, cell, text) for cell, text in fixes.items() if text)
        return svg(grid_svg(shown, view) + clipped + labels, view, 8)
    return both_views(draw)


def repair_labels(search: dict, repairs: list) -> dict:
    numbers: dict = {}
    for i, repair in enumerate(repairs, 1):
        for c in repair["cells"]:
            numbers.setdefault(cell_key(c), []).append(i)
    return {cell: (str(n[0]) if len(n) == 1 else f"{n[0]}+") for cell, n in numbers.items() if search["proven"]}


def repair_table(search: dict, repairs: list) -> str:
    if not repairs:
        return "<p>None found within the time limit.</p>"
    out = [] if search["proven"] else ["<p><b>The smallest size was not proven.</b></p>"]
    out.append("<table><tr><th>#</th><th>rank</th><th>name</th><th>cells</th><th>changes</th></tr>")
    for i, r in enumerate(repairs, 1):
        chips = "; ".join(
            f"{esc(c['where'])}: <span style='background:{esc(c['old'])}'>&emsp;</span> &rarr; "
            f"<span style='background:{esc(c['new'])}'>&emsp;</span>" for c in r["cells"][:TEXT_CELL_LIMIT])
        if r["size"] > TEXT_CELL_LIMIT:
            chips += f"; and {r['size'] - TEXT_CELL_LIMIT} more"
        names = "<br>".join(esc(n) for n in r["names"]) or "&mdash;"
        out.append(f"<tr><td>{i}</td><td>{r['rank']}</td><td>{names}</td>"
                   f"<td>{r['size']}</td><td class='k'>{chips}</td></tr>")
    return "".join(out) + "</table>"


def notice_html(notice: dict) -> str:
    """The notice block used by both kinds of page."""
    if not notice["applies"]:
        return ""
    out = ['<div style="background:#fef3c7;color:#78350f;padding:4px 16px;border-radius:8px">'
           f"<p><b>Notice:</b> {esc(notice['message'])}</p><ul>"]
    for group in notice["groups"]:
        cells = "; ".join(f"{esc(c['where'])} <span style='background:{esc(c['color'])}'>&emsp;</span>" for c in group)
        out.append(f"<li>{'Cannot match' if len(group) == 1 else 'Cannot all match in one build'}: {cells}</li>")
    out.append("</ul></div><h3>Repairs that let every end half-diamond match</h3>")
    return "".join(out) + repair_table(notice["repair_search"], notice["repairs"])


def render(pattern: Pattern, data: dict) -> str:
    """The explanation page, for an invalid pattern or one with a notice."""
    title = f"#{data['display_number']} {data['name']}"
    invalid = data["verdict"] == "invalid"
    out = [f'<!doctype html><html><head><meta charset="utf-8"><title>{esc(title)}</title>'
           f"<style>{STYLE}{MARKS}</style></head><body><h1>{esc(title)}</h1>",
           '<div class="banner bad">INVALID</div>' if invalid
           else '<div class="banner good">VALID, WITH A NOTICE</div>',
           '<p><button onclick="document.body.classList.remove(\'v\')">Horizontal</button>'
           '<button onclick="document.body.classList.add(\'v\')">Vertical</button></p>']
    if invalid:
        search, repairs = data["repair_search"], data["repairs"]
        marked = [cell_key(c) for c in data["conflict"].get("cells", [])]
        out += [f"<h2>Where the problem is: {len(marked)} cells</h2>"
                "<p>Solid black outline: cells that cannot all stay as painted. Dashed inner outline with a number: "
                "a cell used by that repair in the table (+ means by later ones too).</p>",
                picture(pattern, marked, repair_labels(search, repairs)), "<h2>Repairs</h2>",
                repair_table(search, repairs)]
    else:
        search, repairs = data["notice"]["repair_search"], data["notice"]["repairs"]
        marked = [cell_key(c) for c in data["notice"]["cells"]]
        out += [notice_html(data["notice"]),
                "<h2>Where</h2><p>Solid black outline: end cells that cannot all match. Dashed inner outline with "
                "a number: a cell used by that repair (+ means by later ones too).</p>",
                picture(pattern, marked, repair_labels(search, repairs))]
    if repairs:
        top = repairs[0]
        out.append("<h2>After repair 1</h2>")
        out.append(picture(repainted(pattern, top["cells"]), [], {cell_key(c): "" for c in top["cells"]}))
    out.append("</body></html>")
    return "".join(out)


def write_files(pattern: Pattern, data: dict, out_dir: Path = OUT_DIR):
    out_dir.mkdir(parents=True, exist_ok=True)
    stem = out_dir / f"explain-{data['display_number']}"
    paths = [stem.with_suffix(".json")]
    paths[0].write_text(json.dumps(data, indent=1), encoding="utf-8")
    if data["verdict"] == "invalid" or data["notice"]["applies"]:
        paths.append(stem.with_suffix(".html"))
        paths[1].write_text(render(pattern, data), encoding="utf-8")
    return paths
