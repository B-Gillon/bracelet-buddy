"""Tests for solve.py --explain under the strict boundary (member/member), where
these patterns are invalid. All data here is SYNTHETIC."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from explain import (cell_of, color_needs, conflict_cells, describe, explain, repainted, row_repeat,  # noqa: E402
                     still_infeasible, write_files)
from lattice import BOUNDARY_STRICT as STRICT  # noqa: E402
from model import solve  # noqa: E402
from parser import Pattern  # noqa: E402

CA, CB, CC = "#123456", "#654321", "#ABCDEF"      # made-up colors


def two_knot_pattern():
    """Made-up grid, 6 strings x 8: two end cells that can each match, but not
    in the same build."""
    main = [[CB] * 8, [CB] * 8, [CB, CA] * 4]
    gap = [[CB] * 9, [CC] + [CB] * 7 + [CA], [CA] + [CA, CB] * 4, [CC] * 9]
    return Pattern(0, "synthetic two knots", [CA, CB, CC], main, gap)


def change(entry):
    return [(c["grid"], c["row"], c["col"], c["new"]) for c in entry["cells"]]


class RepeatTests(unittest.TestCase):
    def test_two_odd_ends(self):
        self.assertEqual(row_repeat([CA] + [CB] * 11 + [CC]), (1, [CB] * 13))

    def test_alternating(self):
        period, predicted = row_repeat([CA, CB, CA, CC, CA, CB, CA, CB])
        self.assertEqual((period, predicted[3]), (2, CB))

    def test_three_odd_cells_is_not_a_repeat_of_one(self):
        self.assertNotEqual(row_repeat([CA, CB, CA, CA, CC, CA, CA, CC])[0], 1)

    def test_no_repeat(self):
        self.assertEqual(row_repeat([CA, CA, CB, CB, CC, CC]), (None, None))


class ExplainTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        cls.pattern = two_knot_pattern()
        cls.data = explain(cls.pattern, time_limit=10, budget=20, boundary=STRICT)

    def test_top_repairs_are_the_two_middle_ends(self):
        top = [r for r in self.data["repairs"] if r["rank"] == 1]
        self.assertEqual([change(r) for r in top], [[("gap", 1, 0, CB)], [("gap", 1, 8, CB)]])
        self.assertTrue(all(r["restores_repeat"] and r["tied_with"] == 1 for r in top))

    def test_every_listed_repair_resolves_valid(self):
        self.assertTrue(self.data["repairs"])
        for repair in self.data["repairs"]:
            self.assertEqual(repair["check_verdict"], "valid")
            self.assertEqual(solve(repainted(self.pattern, repair["cells"]), boundary=STRICT).verdict, "valid")

    def test_list_matches_brute_force(self):
        """Every one-cell change, solved separately."""
        found = set()
        for name, grid in (("main", self.pattern.main), ("gap", self.pattern.gap)):
            for w, row in enumerate(grid):
                for col, old in enumerate(row):
                    for new in {CA, CB, CC} - {old}:
                        cell = {"grid": name, "row": w, "col": col, "new": new}
                        if solve(repainted(self.pattern, [cell]), boundary=STRICT).verdict == "valid":
                            found.add((name, w, col, new))
        self.assertEqual(self.data["repair_search"]["listing"], "complete")
        self.assertEqual({change(r)[0] for r in self.data["repairs"]}, found)

    def test_conflict_set_is_irreducible(self):
        conflict = self.data["conflict"]
        self.assertTrue(conflict["irreducible"])
        cells = {(c["grid"], c["row"], c["col"]) for c in conflict["cells"]}
        self.assertEqual(len(cells), conflict["size"])
        self.assertTrue(still_infeasible(self.pattern, cells, boundary=STRICT))
        for cell in cells:
            self.assertFalse(still_infeasible(self.pattern, cells - {cell}, boundary=STRICT))

    def test_every_repair_touches_the_conflict(self):
        cells = {(c["grid"], c["row"], c["col"]) for c in self.data["conflict"]["cells"]}
        for repair in self.data["repairs"]:
            self.assertTrue(cells & {c[:3] for c in change(repair)})

    def test_colors_needed(self):
        need = self.data["colors_needed"]
        self.assertEqual((need["sum"], need["strings"], need["proves_invalid"]), (6, 6, False))
        # Here the column counts alone prove the pattern invalid.
        from test_boundary import four_error_pattern
        need = color_needs(four_error_pattern(), STRICT)
        self.assertEqual((need["sum"], need["strings"], need["proves_invalid"]), (5, 4, True))

    def test_cap_keeps_restoring_repairs(self):
        data = explain(self.pattern, budget=20, max_repairs=2, boundary=STRICT)
        self.assertTrue(all(r["restores_repeat"] for r in data["repairs"]))
        self.assertEqual(data["repair_search"]["listing"], "more than 2 exist")

    def test_output(self):
        self.assertIn("ties with 1 other", describe(self.data))
        with tempfile.TemporaryDirectory() as folder:
            json_path, html_path = write_files(self.pattern, self.data, Path(folder))
            self.assertEqual(json.loads(json_path.read_text(encoding="utf-8"))["verdict"], "invalid")
            self.assertIn("Where the problem is: 7 cells", html_path.read_text(encoding="utf-8"))

    def test_valid_pattern_is_not_explained(self):
        fixed = repainted(self.pattern, self.data["repairs"][0]["cells"])
        self.assertEqual(explain(fixed, boundary=STRICT)["verdict"], "valid")


if __name__ == "__main__":
    unittest.main()
