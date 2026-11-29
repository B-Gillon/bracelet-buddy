"""Run the CP-SAT model on exported patterns.

python3 solve.py                      all complete patterns, new rules
python3 solve.py --rules old          old rules, pre-checks on and off
python3 solve.py 4 6 18               only these display numbers
python3 solve.py --starts 22 24       start strings and how many are valid
python3 solve.py --suggest 25         fixes for an invalid pattern; writes out/suggest-25.json
python3 solve.py --explain 14         smallest repairs and where the problem is; writes out/explain-14.*
python3 solve.py --boundary first=member,last=member
                                      strict ends (default: none,none); works in every new-rules mode
python3 solve.py --palette all        let strings be any palette color (default: painted colors only)
python3 solve.py --prechecks off      one mode only (UNSOUND if "on" with new rules)
python3 solve.py --show 21            print one solution, row by row
python3 solve.py --html 22            write out/solution-22.html
python3 solve.py --html all           write a page for every complete pattern
"""
from __future__ import annotations

import argparse
import string
import sys
from dataclasses import replace

from checker import simulate
from explain import (REPAIR_TIME_LIMIT_S, describe as describe_explanation, end_notice, explain, notice_lines,
                     write_files)
from lattice import (RULES, colors_only_in_ignored, is_complete, parse_boundary, raw_rows, resolve_boundary)
from model import count_starts, solve
from parser import DEFAULT_EXPORT, PALETTE_MODES, load_export
from suggest import REPAINT_MAX_CELLS, REPAINT_MAX_PERCENT, describe as describe_suggestions, suggest, write_json
from visualize import write_html


def describe(result) -> str:
    return f"{result.verdict:<10} {result.solver_status or 'pre-check':<10} {result.seconds:6.2f}s"


def color_letters(pattern) -> dict:
    painted = dict.fromkeys(c for row in raw_rows(pattern) for c in row)
    extra = dict.fromkeys(c for c in pattern.string_palette() if c not in painted)
    return {color: string.ascii_uppercase[i] for i, color in enumerate(list(painted) + list(extra))}


def show_starts(pattern, cap: int = 50, boundary=None) -> None:
    """Chosen start strings and the number of valid start assignments (new rules)."""
    result = solve(pattern, boundary=boundary)
    notice = end_notice(pattern, boundary) if result.verdict == "valid" else None
    print(f"#{pattern.display_number} {pattern.name}: {result.verdict}"
          + (", with a notice" if notice and notice["applies"] else ""))
    if result.verdict != "valid":
        return
    letters = color_letters(pattern)
    print("  colors: " + ", ".join(f"{v}={k}" for k, v in letters.items()))
    print("  strings 1..2N, bottom to top: " + " ".join(f"{i}{letters[c]}" for i, c in enumerate(result.start, 1)))
    label = "painted colors only" if pattern.palette_mode == "painted" else "all palette colors"
    n = count_starts(pattern, cap=cap, boundary=boundary)
    text = {"exact": f"{n.count}", "capped": f"{n.count}+ (cap)",
            "unresolved": f"at least {n.count} (time limit)"}[n.how]
    print(f"  valid start orders, {label}: {text}  [{n.seconds:.1f}s]", flush=True)
    hidden = colors_only_in_ignored(pattern, resolve_boundary(boundary))
    if hidden:
        print("  painted only in unconstrained end cells (still counted as painted): "
              + ", ".join(letters[c] for c in hidden))
    for line in notice_lines(notice):
        print("  " + line)


def end_rule(rules: str, boundary) -> str:
    if rules == "old":
        return "must equal the strings above"
    last = resolve_boundary(boundary)[1]
    return "half-diamonds exact, others " + ("on one of two" if last == "member" else "not checked")


def show(pattern, prechecks, rules: str, boundary=None) -> None:
    result = solve(pattern, prechecks=prechecks, rules=rules, boundary=boundary)
    print(f"#{pattern.display_number} {pattern.name}: {pattern.width} x {pattern.length}, "
          f"{2 * pattern.width} strings: {describe(result)}")
    if result.verdict != "valid":
        print(result.reason)
        return
    rows = raw_rows(pattern)
    letters = {}
    for color in dict.fromkeys(c for row in rows for c in row):
        letters[color] = string.ascii_uppercase[len(letters)]
    print("colors:", ", ".join(f"{v}={k}" for k, v in letters.items()))
    print("\nStored grids (as exported; width index runs down, length runs across):")
    for label, grid in (("main", pattern.main), ("gap", pattern.gap)):
        for i, row in enumerate(grid):
            print(f"  {label}[{i}]  " + " ".join(letters.get(c, "?") for c in row))
    for line in notice_lines(end_notice(pattern, boundary) if rules == "new" else None):
        print(line)
    history = simulate(pattern, result.swaps, result.start if rules == "new" else None, rules,
                       resolve_boundary(boundary) if rules == "new" else None)
    n = pattern.width
    print("\nOne solution. Position p = stored width index (count - 1 - p).")
    print("paint lists each diamond by position; (x) is an edge half-diamond "
          f"({'binding' if rules == 'new' else 'ignored'}).")
    print("knots: (left in, right in) action. strings: all 2N, left to right, after the row.\n")
    print(f"start       paint {' '.join(letters[c] for c in rows[0]):<14} strings {' '.join(letters[c] for c in history[0])}")
    for r in range(1, len(rows) - 1):
        is_main = r % 2 == 1
        kind = f"{'main' if is_main else 'gap '} col {(r - 1) // 2 if is_main else r // 2}"
        paint = [letters.get(c, "?") for c in rows[r]]
        if not is_main:
            paint[0], paint[-1] = f"({paint[0]})", f"({paint[-1]})"
        knots = []
        for p in range(n) if is_main else range(1, n):
            left = 2 * p if is_main else 2 * p - 1
            a, b = history[r - 1][left], history[r - 1][left + 1]
            action = "either" if a == b else ("swap" if result.swaps[(r, p)] else "hold")
            knots.append(f"p{p} {letters[rows[r][p]]}:({letters[a]},{letters[b]}) {action}")
        print(f"{kind:<11} paint {' '.join(paint):<14} strings {' '.join(letters[c] for c in history[r])}")
        print(f"{'':<12}{'; '.join(knots)}")
    print(f"end         paint {' '.join(letters[c] for c in rows[-1]):<14} ({end_rule(rules, boundary)})")


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument("numbers", type=int, nargs="*", help="display numbers (default: all)")
    ap.add_argument("--rules", choices=RULES, default="new")
    ap.add_argument("--boundary", metavar="first=..,last=..",
                    help="none (default) or member for the middle diamonds of each end column")
    ap.add_argument("--palette", choices=PALETTE_MODES, default="painted",
                    help="string colors: only colors painted in the pattern (default), or any palette color")
    ap.add_argument("--prechecks", choices=("on", "off", "both"), help="default: off (new), both (old)")
    ap.add_argument("--starts", action="store_true", help="report start strings and their count (new rules)")
    ap.add_argument("--show", type=int, metavar="N", help="print one solution for pattern N")
    ap.add_argument("--html", metavar="N|all", help="write an HTML picture to out/")
    ap.add_argument("--suggest", type=int, metavar="N", help="suggest fixes for invalid pattern N (new rules)")
    ap.add_argument("--explain", type=int, metavar="N", help="explain why pattern N is invalid (new rules)")
    ap.add_argument("--time-limit", type=float,
                    help="seconds: per solve for --suggest (default 10); to prove the smallest repair "
                         f"for --explain (default {REPAIR_TIME_LIMIT_S:g})")
    ap.add_argument("--repaint-max-percent", type=float, default=REPAINT_MAX_PERCENT,
                    help="offer a repaint only up to this share of painted cells")
    ap.add_argument("--repaint-max-cells", type=int, default=REPAINT_MAX_CELLS,
                    help="offer a repaint only up to this many cells")
    ap.add_argument("--export", default=DEFAULT_EXPORT)
    args = ap.parse_args()

    boundary = None
    if args.boundary is not None:
        if args.rules == "old":
            ap.error("--boundary only applies to the new rules")
        try:
            boundary = parse_boundary(args.boundary)
        except ValueError as err:
            ap.error(f"--boundary: {err}")
    if args.starts and args.rules == "old":
        ap.error("--starts only applies to the new rules")
    choice = args.prechecks or ("both" if args.rules == "old" else "off")
    if args.rules == "new" and choice != "off":
        print("warning: the pre-checks assume the old boundary rule; their 'invalid' is not trustworthy "
              "under the new rules", file=sys.stderr)
    single = None if args.prechecks is None else choice != "off"
    patterns = {p.display_number: replace(p, palette_mode=args.palette) for p in load_export(args.export)}
    if args.explain is not None:
        if args.rules == "old":
            ap.error("--explain only applies to the new rules")
        if args.explain not in patterns or not is_complete(patterns[args.explain]):
            print("error: --explain takes the number of a complete pattern", file=sys.stderr)
            return 1
        data = explain(patterns[args.explain], time_limit=args.time_limit or REPAIR_TIME_LIMIT_S, boundary=boundary)
        print(describe_explanation(data))
        print(f"\ntook {data['seconds']:.1f}s")
        for path in write_files(patterns[args.explain], data):
            print(f"written: {path}")
        return 0
    if args.suggest is not None:
        if args.rules == "old":
            ap.error("--suggest only applies to the new rules")
        if args.suggest not in patterns or not is_complete(patterns[args.suggest]):
            print("error: --suggest takes the number of a complete pattern", file=sys.stderr)
            return 1
        data = suggest(patterns[args.suggest], time_limit=args.time_limit or 10.0,
                       max_percent=args.repaint_max_percent, max_cells=args.repaint_max_cells, boundary=boundary)
        print(describe_suggestions(data))
        if data["verdict"] == "valid":
            for line in notice_lines(end_notice(patterns[args.suggest], boundary)):
                print(line)
        if data["verdict"] == "invalid":
            print(f"\nwritten: {write_json(data)}")
        return 0
    if args.html is not None:
        if args.html == "all":
            chosen = [n for n in sorted(patterns) if is_complete(patterns[n], args.rules)]
        elif args.html.isdigit() and int(args.html) in patterns and is_complete(patterns[int(args.html)], args.rules):
            chosen = [int(args.html)]
        else:
            print("error: --html takes 'all' or the number of a complete pattern", file=sys.stderr)
            return 1
        for n in chosen:
            print(write_html(patterns[n], rules=args.rules, boundary=boundary), flush=True)
        print(f"{len(chosen)} page(s) written")
        return 0
    wanted = [args.show] if args.show is not None else (args.numbers or sorted(patterns))
    missing = [n for n in wanted if n not in patterns]
    if missing:
        print(f"error: no such pattern: {missing}", file=sys.stderr)
        return 1
    if args.show is not None:
        if not is_complete(patterns[args.show], args.rules):
            print("error: that pattern has unpainted cells; not supported yet", file=sys.stderr)
            return 1
        show(patterns[args.show], single, args.rules, boundary)
        return 0

    if args.starts:
        for number in wanted:
            if is_complete(patterns[number]):
                show_starts(patterns[number], boundary=boundary)
        return 0

    modes = {"on": [True], "off": [False], "both": [True, False]}[choice]
    effective = resolve_boundary(boundary) if args.rules == "new" else None
    print(f"rules: {args.rules}, palette: {args.palette}" + (f", boundary first={effective[0]} last={effective[1]}" if effective else ""))
    print("  #  " + "".join(f"{'pre-checks ' + ('on' if m else 'off'):<32}" for m in modes))
    notices = []
    for number in wanted:
        pattern = patterns[number]
        if not is_complete(pattern, args.rules):
            print(f"{number:>3}  skipped: unpainted cells", flush=True)
            continue
        results = [solve(pattern, prechecks=m, rules=args.rules, boundary=boundary) for m in modes]
        flag = ""
        if args.rules == "new" and results[-1].verdict == "valid":
            notice = end_notice(pattern, boundary)
            if notice["applies"]:
                flag = "valid, with a notice"
                notices.append((number, notice))
        print(f"{number:>3}  " + "".join(f"{describe(r):<32}" for r in results) + flag, flush=True)
    for number, notice in notices:
        print(f"\n#{number}")
        print("\n".join(notice_lines(notice)))
    return 0


if __name__ == "__main__":
    sys.exit(main())
