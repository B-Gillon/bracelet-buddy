"""Parser tests. All data here is SYNTHETIC.

Run from prototypes/ortools: python3 -m unittest discover -s tests
"""
import json
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from parser import ParseError, parse_export  # noqa: E402

HEADER = "| display_number | name | palette | grid_main | grid_gap |\n| --- | --- | --- | --- | --- |\n"
MAIN = [["pink", None]]                                   # N=1, length 2
GAP = [["pink", "cyan", "cyan"], ["cyan", "pink", None]]  # [2][3]


def row(number=1, name="synthetic", palette=("pink", "cyan", None), main=MAIN, gap=GAP):
    return f"| {number}  | {name}  | {json.dumps(list(palette))} | {json.dumps(main)} | {json.dumps(gap)} |\n"


class ParserTests(unittest.TestCase):
    def test_parses_a_row(self):
        (p,) = parse_export(HEADER + row(number=7))
        self.assertEqual((p.display_number, p.name, p.width, p.length), (7, "synthetic", 1, 2))
        self.assertEqual((p.main, p.gap), (MAIN, GAP))
        self.assertEqual(p.palette, ["pink", "cyan", None])
        self.assertEqual(p.unpainted, 2)

    def test_accepts_bom_crlf_blank_lines_and_pipe_in_name(self):
        text = "﻿" + (HEADER + row(name="a|b") + "\n").replace("\n", "\r\n")
        self.assertEqual(parse_export(text)[0].name, "a|b")

    def assert_rejected(self, text, message):
        with self.assertRaisesRegex(ParseError, message):
            parse_export(text)

    def test_rejects_bad_input(self):
        self.assert_rejected("", "empty")
        self.assert_rejected(HEADER, "no rows")
        self.assert_rejected("| a | b |\n", "header")
        self.assert_rejected(HEADER + "(26 rows)\n", "not a table row")
        self.assert_rejected(HEADER + row()[:40] + "\n", "not a table row")
        self.assert_rejected(HEADER + row() + row(), "duplicate")
        self.assert_rejected(HEADER + row(number="x"), "whole number")
        self.assert_rejected(HEADER + row(gap=GAP[:1]), r"grid_gap must be \[2\]\[3\]")
        self.assert_rejected(HEADER + row(main=[["pink", None], ["pink"]]), "grid_main must be")
        self.assert_rejected(HEADER + row(main=[["pink", 3]]), "color string or null")
        self.assert_rejected(HEADER + "| 1 | n | [] | [[ | [] |\n", "not valid JSON")


if __name__ == "__main__":
    unittest.main()
