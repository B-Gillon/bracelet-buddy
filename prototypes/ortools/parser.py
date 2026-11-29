"""Parser for data/patterns-export.txt (OR-Tools prototype, step a).

The export is a pipe-delimited table with the columns
display_number, name, palette, grid_main, grid_gap. The last three are JSON.

Grids are returned exactly as stored (unreversed): main is [N][length],
gap is [N+1][length+1], an unpainted cell is None, and color strings are
not normalized. Anything unexpected raises ParseError; no row is skipped.

Usage: python3 parser.py [export-file]
"""
from __future__ import annotations

import json
import re
import sys
from dataclasses import dataclass
from pathlib import Path
from typing import List, Optional

DEFAULT_EXPORT = Path(__file__).resolve().parent / "data" / "patterns-export.txt"
# Which colors a string may be:
#   "painted"  only colors painted somewhere in the pattern (decided 2026-11-29)
#   "all"      any palette color
PALETTE_MODES = ("painted", "all")
COLUMNS = ["display_number", "name", "palette", "grid_main", "grid_gap"]
SEPARATOR = re.compile(r"^[\s|:+-]+$")

Cell = Optional[str]
Grid = List[List[Cell]]


class ParseError(ValueError):
    pass


@dataclass(frozen=True)
class Pattern:
    display_number: int
    name: str
    palette: List[Cell]
    main: Grid
    gap: Grid
    palette_mode: str = "painted"

    def painted_colors(self) -> List[str]:
        """Colors painted in at least one cell: palette order, then any others."""
        painted = dict.fromkeys(c for row in self.main + self.gap for c in row if c is not None)
        return list(dict.fromkeys([c for c in self.palette if c in painted] + list(painted)))

    def string_palette(self) -> List[str]:
        """The colors a string may be. Painted colors the model reads are added
        by the model itself in either mode."""
        if self.palette_mode not in PALETTE_MODES:
            raise ValueError(f"palette must be one of {PALETTE_MODES}")
        if self.palette_mode == "all":
            return [c for c in self.palette if c is not None]
        return self.painted_colors()

    @property
    def width(self) -> int:
        """N: knots in a full row (there are 2N strings)."""
        return len(self.main)

    @property
    def length(self) -> int:
        return len(self.main[0])

    @property
    def unpainted(self) -> int:
        """Unpainted cells anywhere, including ones the model ignores."""
        return sum(cell is None for row in self.main + self.gap for cell in row)


def _split_row(line: str, where: str) -> List[str]:
    text = line.strip()
    if not (text.startswith("|") and text.endswith("|")):
        raise ParseError(f"{where}: not a table row (missing outer '|')")
    return text[1:-1].split("|")


def _is_color(value: object) -> bool:
    return value is None or (isinstance(value, str) and value != "")


def _load_json(text: str, column: str, where: str):
    try:
        return json.loads(text)
    except json.JSONDecodeError as err:
        raise ParseError(f"{where}: {column} is not valid JSON ({err.msg})") from None


def _check_grid(grid: object, rows: Optional[int], cols: Optional[int], column: str, where: str) -> Grid:
    if not isinstance(grid, list) or not grid or not all(isinstance(r, list) and r for r in grid):
        raise ParseError(f"{where}: {column} must be a non-empty list of non-empty lists")
    rows = len(grid) if rows is None else rows
    cols = len(grid[0]) if cols is None else cols
    if len(grid) != rows or any(len(r) != cols for r in grid):
        raise ParseError(f"{where}: {column} must be [{rows}][{cols}]")
    if not all(_is_color(cell) for r in grid for cell in r):
        raise ParseError(f"{where}: {column} cells must be a color string or null")
    return grid


def parse_export(text: str) -> List[Pattern]:
    lines = [(i, line) for i, line in enumerate(text.lstrip("﻿").splitlines(), 1) if line.strip()]
    if not lines:
        raise ParseError("export is empty")

    header_no, header = lines[0]
    if [c.strip() for c in _split_row(header, f"line {header_no}")] != COLUMNS:
        raise ParseError(f"line {header_no}: header must be {', '.join(COLUMNS)}")

    patterns: List[Pattern] = []
    seen = set()
    for number, line in lines[1:]:
        if SEPARATOR.match(line):
            continue
        where = f"line {number}"
        cells = _split_row(line, where)
        if len(cells) < len(COLUMNS):
            raise ParseError(f"{where}: expected {len(COLUMNS)} columns, got {len(cells)}")
        # The name is free text and may contain '|'; the JSON columns cannot
        # (they hold only colors), so take those from the right.
        first, name, last = cells[0].strip(), "|".join(cells[1:-3]).strip(), cells[-3:]
        if not first.isdigit():
            raise ParseError(f"{where}: display_number must be a whole number, got {first!r}")
        display_number = int(first)
        where = f"line {number} (pattern #{display_number})"
        if display_number in seen:
            # display_number is per user, so a repeat means several accounts.
            raise ParseError(f"{where}: duplicate display_number; filter the export to one user")
        seen.add(display_number)

        palette, main, gap = (_load_json(t.strip(), c, where) for t, c in zip(last, COLUMNS[2:]))
        if not isinstance(palette, list) or not all(_is_color(c) for c in palette):
            raise ParseError(f"{where}: palette must be a list of colors or nulls")
        main = _check_grid(main, None, None, "grid_main", where)
        gap = _check_grid(gap, len(main) + 1, len(main[0]) + 1, "grid_gap", where)
        patterns.append(Pattern(display_number, name, palette, main, gap))

    if not patterns:
        raise ParseError("export has a header but no rows")
    return patterns


def load_export(path: Path = DEFAULT_EXPORT) -> List[Pattern]:
    return parse_export(Path(path).read_text(encoding="utf-8-sig"))


def main(argv: List[str]) -> int:
    try:
        patterns = load_export(Path(argv[1]) if len(argv) > 1 else DEFAULT_EXPORT)
    except (OSError, ParseError) as err:
        print(f"error: {err}", file=sys.stderr)
        return 1
    print(f"{'#':>3}  {'name':<22} {'N x len':>7}  {'strings':>7}  {'unpainted':>9}")
    for p in sorted(patterns, key=lambda p: p.display_number):
        size = f"{p.width} x {p.length}"
        print(f"{p.display_number:>3}  {p.name:<22} {size:>7}  {2 * p.width:>7}  {p.unpainted:>9}")
    print(f"{len(patterns)} patterns parsed")
    return 0


if __name__ == "__main__":
    sys.exit(main(sys.argv))
