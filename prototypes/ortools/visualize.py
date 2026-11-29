"""Self-contained HTML pictures of a pattern and one solution.

Geometry matches the app's Build screen (components/PatternGridView.tsx and
utils/diamondGrid.ts). Default "horizontal" view: stored width index 0 at the
top, length running left to right, so display position 0 is at the BOTTOM.
"Vertical" is the same picture turned 90 degrees clockwise.

No external libraries, fonts or network access.
"""
from __future__ import annotations

import html
from pathlib import Path
from typing import Optional

from checker import simulate
from lattice import BOUNDARY_DEFAULT, BOUNDARY_STRICT, Boundary, build_lattice, resolve_boundary
from model import solve
from parser import Pattern
from prechecks import check_absent_colors, check_counts

OUT_DIR = Path(__file__).resolve().parent / "out"

# From constants/theme.ts (LIGHT_THEME).
EMPTY, GRID, BORDER = "#f0efeb", "#c8c6bc", "#b0aea4"

PAINT_D = 40            # the app's diamond size at zoom 1
STRING_D = 88           # same shape, larger, to leave room for strings
MARGIN = 56             # room for string numbers


def esc(value) -> str:
    return html.escape(str(value), quote=True)


def luminance(color: str) -> float:
    try:
        r, g, b = (int(color[i:i + 2], 16) for i in (1, 3, 5))
    except (ValueError, IndexError):
        return 255.0
    return 0.299 * r + 0.587 * g + 0.114 * b


def ink(color: str) -> str:
    return "#000" if luminance(color) > 140 else "#fff"


class View:
    """Maps horizontal-view coordinates to the chosen orientation."""

    def __init__(self, pattern: Pattern, d: float, vertical: bool):
        self.d, self.vertical = d, vertical
        self.along = pattern.length * d      # length axis
        self.across = pattern.width * d      # width axis

    def pt(self, x: float, y: float):
        return (self.across - y, x) if self.vertical else (x, y)

    @property
    def size(self):
        return (self.across, self.along) if self.vertical else (self.along, self.across)


def diamonds(pattern: Pattern):
    """(pass, width index, length index, center x, center y) in horizontal
    view units of one diamond."""
    for w, row in enumerate(pattern.main):
        for col in range(len(row)):
            yield "main", w, col, col + 0.5, w + 0.5
    for w, row in enumerate(pattern.gap):
        for col in range(len(row)):
            yield "gap", w, col, col, w


def grid_svg(pattern: Pattern, view: View, opacity: float = 1.0, mark_pass: bool = False) -> str:
    d, h = view.d, view.d / 2
    width, height = view.size
    clip = f"clip{'v' if view.vertical else 'h'}{int(d)}{int(opacity * 100)}"
    out = [f'<clipPath id="{clip}"><rect x="0" y="0" width="{width}" height="{height}"/></clipPath>',
           f'<g clip-path="url(#{clip})">']
    marks = []
    for kind, w, col, cx, cy in diamonds(pattern):
        color = (pattern.main if kind == "main" else pattern.gap)[w][col]
        x, y = view.pt(cx * d, cy * d)
        points = f"{x},{y - h} {x + h},{y} {x},{y + h} {x - h},{y}"
        out.append(f'<polygon points="{points}" fill="{EMPTY}" stroke="{GRID}" stroke-width="0.75"/>')
        if color:
            out.append(f'<polygon data-cell="{kind}-{w}-{col}" points="{points}" fill="{esc(color)}" '
                       f'fill-opacity="{opacity}" stroke="{GRID}" stroke-width="0.75"/>')
        edge = kind == "gap" and w in (0, pattern.width) and 0 < col < pattern.length
        if mark_pass and edge:
            marks.append(f'<polygon points="{points}" fill="none" stroke="#555" stroke-width="1.5" '
                         f'stroke-dasharray="4,3"/>')
            if view.vertical:       # label just outside the grid
                tx, ty = (width + 24 if x >= width - 1 else -24), y + 3
            else:
                tx, ty = x, (-14 if y <= 1 else height + 20)
            marks.append(f'<text x="{tx}" y="{ty}" class="pass">pass</text>')
    out.append("</g>")
    out.append(f'<rect x="0" y="0" width="{width}" height="{height}" rx="6" fill="none" '
               f'stroke="{BORDER}" stroke-width="1.25"/>')
    return "".join(out + marks)


def string_ids(pattern: Pattern, swaps):
    """order[r] = string numbers, left to right (build order), after raw row r."""
    lat = build_lattice(pattern)
    n = pattern.width
    order = [list(range(1, 2 * n + 1))]
    for r in range(1, len(lat.rows) - 1):
        ids = list(order[-1])
        for p in range(n) if r % 2 == 1 else range(1, n):
            left = 2 * p if r % 2 == 1 else 2 * p - 1
            if swaps[(r, p)]:
                ids[left], ids[left + 1] = ids[left + 1], ids[left]
        order.append(ids)
    return order


def strings_svg(pattern: Pattern, swaps, history, view: View):
    lat = build_lattice(pattern)
    order = string_ids(pattern, swaps)
    n, d = pattern.width, view.d
    last = len(lat.rows) - 1
    dx, off = d * 0.18, d * 0.14
    color_of = {i + 1: history[0][i] for i in range(2 * n)}

    def center(r, p):
        w = n - 1 - p if r % 2 == 1 else n - p
        return r * d / 2, (w + 0.5 if r % 2 == 1 else w) * d

    def side(edges, edge):
        # The left (build order) string of a pair is drawn lower on screen.
        return 0 if len(edges) == 1 else (off if edges.index(edge) == 0 else -off)

    def port(node, edge, leaving):
        x, y = center(*node)
        edges = (lat.outgoing if leaving else lat.incoming)[node]
        return x + (dx if leaving else -dx), y + side(edges, edge)

    def line(a, b, number, tag=""):
        (x1, y1), (x2, y2) = view.pt(*a), view.pt(*b)
        coords = f'x1="{x1:.1f}" y1="{y1:.1f}" x2="{x2:.1f}" y2="{y2:.1f}"'
        return (f'<g class="seg s{number}" data-s="{number}"{tag}><line {coords} class="case"/>'
                f'<line {coords} class="core" stroke="{esc(color_of[number])}"/></g>')

    def label(point, number):
        x, y = view.pt(*point)
        c = color_of[number]
        return (f'<g class="num s{number}" data-s="{number}"><circle cx="{x:.1f}" cy="{y:.1f}" r="8" '
                f'fill="{esc(c)}" stroke="#222"/><text x="{x:.1f}" y="{y + 3.5:.1f}" fill="{ink(c)}">{number}</text></g>')

    cuts = [sorted((e for e in lat.edges if e[0] == r), key=lambda e: (e[1] + e[2], e[1])) for r in range(last)]
    out, outlines, badges, labels = [], [], [], []

    # Lead-ins and lead-outs with the string numbers.
    for slot, edge in enumerate(cuts[0]):
        node = (0, edge[1])
        px, py = port(node, edge, True)
        at = (-MARGIN * 0.65, center(*node)[1] + side(lat.outgoing[node], edge) * 1.3)
        out.append(line(at, (px, py), order[0][slot]))
        labels.append(label(at, order[0][slot]))
    for slot, edge in enumerate(cuts[-1]):
        node = (last, edge[2])
        px, py = port(node, edge, False)
        at = (view.along + MARGIN * 0.65, center(*node)[1] + side(lat.incoming[node], edge) * 1.3)
        out.append(line((px, py), at, order[-1][slot]))
        labels.append(label(at, order[-1][slot]))

    for r in range(last):
        # Between raw row r and r + 1.
        for slot, (_, p, q) in enumerate(cuts[r]):
            edge = (r, p, q)
            out.append(line(port((r, p), edge, True), port((r + 1, q), edge, False), order[r][slot]))
        row = r + 1
        if row == last:
            break
        # Through the nodes of row r + 1: knots and pass-throughs.
        for p in range(len(lat.rows[row])):
            node = (row, p)
            ins = lat.incoming[node]
            pieces = []
            for k, e_in in enumerate(ins):
                swapped = len(ins) == 2 and swaps[node]
                e_out = lat.outgoing[node][1 - k if swapped else k]
                number = order[r][cuts[r].index(e_in)]
                pieces.append((color_of[number] == lat.rows[row][p], number,
                               port(node, e_in, False), port(node, e_out, True)))
            # The string showing the painted color is drawn on top.
            for _, number, a, b in sorted(pieces, key=lambda t: t[0]):
                if len(ins) == 2 and not swaps[node]:
                    # Hold: come in to touch the other string, turn back.
                    cx, cy = center(*node)
                    mid = (cx, cy + (3.5 if a[1] > cy else -3.5))
                    out.append(line(a, mid, number))
                    out.append(line(mid, b, number))
                else:
                    out.append(line(a, b, number))
            if len(ins) == 2:
                x, y = view.pt(*center(*node))
                by = y + (dx if view.vertical else off) + 12
                paint = lat.rows[row][p]
                same = color_of[pieces[0][1]] == color_of[pieces[1][1]]
                half = d / 2
                corners = ((0, -half), (half, 0), (0, half), (-half, 0))
                outline = " ".join(f"{x + i:.1f},{y + j:.1f}" for i, j in corners)
                outlines.append(f'<polygon points="{outline}" fill="none" stroke="#777" stroke-width="1"/>')
                badges.append(
                    f'<g class="knot{" same" if same else ""}" data-knot="{row}-{p}">'
                    f'<circle cx="{x:.1f}" cy="{by:.1f}" r="7.5" fill="{esc(paint)}"/>'
                    f'<text x="{x:.1f}" y="{by + 3.5:.1f}" fill="{ink(paint)}">{"S" if swaps[node] else "H"}</text></g>')
    return "".join(outlines + out + badges + labels)


def svg(content: str, view: View, margin: float) -> str:
    width, height = view.size
    w, h = width + 2 * margin, height + 2 * margin
    return (f'<svg width="{w:.0f}" height="{h:.0f}" viewBox="{-margin} {-margin} {w} {h}">'
            f"{content}</svg>")


def string_strip(label: str, order, color_of) -> str:
    """The strings one by one, in place order, each with its number and color."""
    chips = "".join(
        f'<span class="chip" data-end="{label.split()[0].lower()}" '
        f'style="background:{esc(color_of[i])};color:{ink(color_of[i])}"><b>{i}</b><small>{esc(color_of[i])}</small></span>'
        for i in order)
    return f'<div class="strip"><span class="striplabel">{label}</span>{chips}</div>'


def end_strings(pattern: Pattern, swaps, history) -> str:
    order = string_ids(pattern, swaps)
    color_of = {i + 1: history[0][i] for i in range(2 * pattern.width)}
    return (string_strip("Start strings, place 1 first:", order[0], color_of)
            + string_strip("End strings, after the last row of knots, place 1 first:", order[-1], color_of))


def order_table(pattern: Pattern, swaps, history) -> str:
    order = string_ids(pattern, swaps)
    rows = build_lattice(pattern).rows
    n = pattern.width
    color_of = {i + 1: history[0][i] for i in range(2 * n)}
    out = ['<table><tr><th>after row</th>']
    out += [f"<th>{i}</th>" for i in range(1, 2 * n + 1)]
    out.append("<th>knots (position: swap/hold, string numbers going in)</th></tr>")
    for r, ids in enumerate(order):
        if r == 0:
            name, knots = "start", ""
        else:
            main = r % 2 == 1
            name = f"main column {(r - 1) // 2 + 1}" if main else f"gap column {r // 2 + 1}"
            parts = []
            for p in range(n) if main else range(1, n):
                left = 2 * p if main else 2 * p - 1
                a, b = order[r - 1][left], order[r - 1][left + 1]
                parts.append(f"p{p}: {'swap' if swaps[(r, p)] else 'hold'} ({a},{b})")
            knots = "; ".join(parts) + ("" if main or n == 1 else f"; pass: {order[r - 1][0]}, {order[r - 1][-1]}")
        cells = "".join(
            f'<td style="background:{esc(color_of[i])};color:{ink(color_of[i])}">{i}</td>' for i in ids)
        out.append(f"<tr><th>{name}</th>{cells}<td class='k'>{knots}</td></tr>")
    cells = "".join(
        f'<td style="background:{esc(color_of[i])};color:{ink(color_of[i])}">{i}</td>' for i in order[-1])
    out.append(f"<tr class='end'><th>end strings</th>{cells}<td class='k'>after the last row of knots</td></tr>")
    end = ", ".join(esc(c) for c in rows[-1])
    out.append(f"</table><p>End column paint, position 0 first: {end}</p>")
    return "".join(out)


STYLE = """
body{font:14px system-ui,sans-serif;margin:20px;color:#111}
h2{margin:26px 0 8px} .scroll{overflow-x:auto;padding-bottom:8px} svg{display:block}
.vertical{display:none} body.v .vertical{display:block} body.v .horizontal{display:none}
.case{stroke:#222;stroke-width:6;stroke-linecap:round} .core{stroke-width:3.5;stroke-linecap:round}
.num text,.knot text{font:bold 10px system-ui,sans-serif;text-anchor:middle}
.knot circle{stroke:#000;stroke-width:1.5} .knot.same{opacity:.55} .num{cursor:pointer}
.pass{font:10px system-ui,sans-serif;text-anchor:middle;fill:#333}
body.focus .seg:not(.on),body.focus .num:not(.on){opacity:.1}
.banner{padding:12px 16px;border-radius:8px;font-size:18px;font-weight:bold}
.bad{background:#fee2e2;color:#991b1b} .good{background:#dcfce7;color:#166534}
table{border-collapse:collapse} th,td{border:1px solid #ccc;padding:2px 7px;text-align:center;white-space:nowrap}
td.k{text-align:left;font-size:12px} tr.end td,tr.end th{border-top:3px solid #111}
.strip{display:flex;flex-wrap:wrap;gap:6px;align-items:center;margin:8px 0} .striplabel{width:100%;font-weight:bold}
.chip{display:inline-flex;flex-direction:column;align-items:center;min-width:58px;padding:4px 6px;border:1.5px solid #222;border-radius:6px}
.chip small{font-size:10px} button{padding:6px 12px;margin-right:8px}
"""

SCRIPT = """
let picked=null;
document.addEventListener('click',e=>{
  const g=e.target.closest('[data-s]'), s=g?g.dataset.s:null;
  if(!e.target.closest('svg'))return;
  picked=(s&&s!==picked)?s:null;
  document.body.classList.toggle('focus',picked!==null);
  document.querySelectorAll('[data-s]').forEach(n=>n.classList.toggle('on',n.dataset.s===picked));
});
function orient(v){document.body.classList.toggle('v',v)}
"""


def both_views(draw) -> str:
    return (f'<div class="scroll horizontal">{draw(False)}</div>'
            f'<div class="scroll vertical">{draw(True)}</div>')


def render(pattern: Pattern, rules: str = "new", boundary: Optional[Boundary] = None) -> str:
    result = solve(pattern, prechecks=False, rules=rules, boundary=boundary)   # CP-SAT on its own
    effective = resolve_boundary(boundary, rules)
    notice = None
    if rules == "new" and result.verdict == "valid":
        from explain import end_notice, notice_html     # explain imports this module
        notice = end_notice(pattern, boundary)
    # The pre-checks only describe the old rules.
    failures = [] if rules == "new" else [(name, reason) for name, reason in (
        ("color-count pre-check", check_counts(pattern)),
        ("absent-color pre-check", check_absent_colors(pattern))) if reason]
    if result.verdict == "valid" and failures:
        raise AssertionError(f"pattern #{pattern.display_number}: valid, but a pre-check failed: {failures}")

    title = f"#{pattern.display_number} {pattern.name}"
    out = [f'<!doctype html><html><head><meta charset="utf-8"><title>{esc(title)}</title>'
           f"<style>{STYLE}</style></head><body>",
           f"<h1>{esc(title)}</h1><p>{pattern.width} x {pattern.length}, {2 * pattern.width} strings. "
           f"<b>{rules.upper()} rules.</b>"
           + ("" if rules == "old" or effective == BOUNDARY_DEFAULT else
              f" <b>Non-default boundary: first={effective[0]}, last={effective[1]}.</b>") + "</p>"]
    if result.verdict == "valid":
        flag = ", WITH A NOTICE" if notice and notice["applies"] else ""
        out.append(f'<div class="banner good">VALID{flag} (CP-SAT {result.solver_status}). One solution is shown; '
                   "there may be others.</div>")
        if flag:
            out.append(notice_html(notice))
    else:
        word = "INFEASIBLE" if result.verdict == "invalid" else "UNRESOLVED"
        out.append(f'<div class="banner bad">{word} (CP-SAT {result.solver_status}, solver on its own)</div>')
        if failures:
            out += [f"<p><b>{name} fired:</b> {esc(reason)}</p>" for name, reason in failures]
        elif rules == "old":
            out.append("<p>No pre-check fired.</p>")
        else:
            out.append("<p>Pre-checks are off under the new rules. CP-SAT gives no single cause.</p>")
    out.append('<p><button onclick="orient(false)">Horizontal (Build screen default)</button>'
               '<button onclick="orient(true)">Vertical ("Show Vertical")</button></p>')

    out.append("<h2>1. Painted pattern</h2>")
    out.append(both_views(lambda v: svg(grid_svg(pattern, View(pattern, PAINT_D, v)),
                                        View(pattern, PAINT_D, v), 4)))

    if result.verdict == "valid":
        start = result.start if rules == "new" else None
        history = simulate(pattern, result.swaps, start, rules, effective if rules == "new" else None)
        if effective == BOUNDARY_DEFAULT:
            inner = ("The first and last columns of half-diamonds stand for the incoming and outgoing strings: their "
                     "top and bottom quarter-diamonds are exact, and the middle ones are not checked. A build where "
                     "they also match is shown when one exists.")
        elif effective == BOUNDARY_STRICT:
            inner = "An interior diamond in the first or last column has to match one of its two strings."
        else:
            text = {"member": "have to match one of their two strings", "none": "are not checked"}
            inner = (f"Interior diamonds in the first column {text[effective[0]]}; "
                     f"in the last column they {text[effective[1]]}.")
        note = ("<li>The solver chose the starting colors and order. Every edge half-diamond is binding: the string "
                f"through it has that color. {inner}</li>" if rules == "new" else "")
        out.append(
            "<h2>2. Strings</h2><ul>" + note +
            "<li>Horizontal: strings run left to right; string 1 starts at the bottom. "
            "Vertical: top to bottom; string 1 starts at the left.</li>"
            "<li>Circle at each knot: <b>S</b> = swap (lines cross), <b>H</b> = hold (lines touch and turn back). "
            "It sits inside its knot's outlined diamond; its fill is the painted color. Faded = both strings are the same color, so S and H look "
            "alike" + (" and it is always shown as H.</li>" if rules == "new" else " and the choice is arbitrary.</li>") +
            "<li>Dashed half-diamonds marked <b>pass</b> are not knots"
            + (", but the string must still be that color.</li>" if rules == "new" else ".</li>") +
            "<li>Click a string or its number to isolate it; click empty space to reset.</li></ul>")

        def draw(vertical):
            view = View(pattern, STRING_D, vertical)
            return svg(grid_svg(pattern, view, opacity=0.3, mark_pass=True)
                       + strings_svg(pattern, result.swaps, history, view), view, MARGIN)

        out.append(both_views(draw))
        out.append(end_strings(pattern, result.swaps, history))
        out.append("<h2>3. String order after every row</h2>"
                   "<p>Columns are places 1 to 2N from position 0 (bottom in horizontal view, left in "
                   "vertical). Each cell is the string number in that place, in its color.</p>")
        out.append(f'<div class="scroll">{order_table(pattern, result.swaps, history)}</div>')
    out.append(f"<script>{SCRIPT}</script></body></html>")
    return "".join(out)


def write_html(pattern: Pattern, rules: str = "new", out_dir: Path = OUT_DIR,
               boundary: Optional[Boundary] = None) -> Path:
    out_dir.mkdir(parents=True, exist_ok=True)
    effective = resolve_boundary(boundary, rules)
    suffix = ("" if rules == "old" or effective == BOUNDARY_DEFAULT
              else f"-first-{effective[0]}-last-{effective[1]}")
    path = out_dir / f"solution-{pattern.display_number}{suffix}.html"
    path.write_text(render(pattern, rules, boundary), encoding="utf-8")
    return path
