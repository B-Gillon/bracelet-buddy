"""Boundary experiment, --explain names and string display. All data is SYNTHETIC."""
import random
import subprocess
import sys
import tempfile
import unittest
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

from brute import valid as brute_valid  # noqa: E402
from checker import simulate  # noqa: E402
from explain import (REPEAT_NAME, SMALLEST_NAME, describe, explain, render as render_explanation,  # noqa: E402
                     repainted, whole_repeat_repair, predictions, cell_entry)
from lattice import BOUNDARY_DEFAULT, BOUNDARY_STRICT as STRICT, parse_boundary  # noqa: E402
from model import solve  # noqa: E402
from parser import Pattern  # noqa: E402
from test_explain import CA, CB, CC, change, two_knot_pattern  # noqa: E402
from visualize import render, string_ids, write_html  # noqa: E402

COMBOS = [("member", "member"), ("member", "none"), ("none", "member"), ("none", "none")]


def four_error_pattern():
    """Made-up grid, 4 strings x 8: as two_knot_pattern, but restoring the rows
    takes four cells."""
    main = [[CC] * 8, [CB] * 8]
    gap = [[CC] * 8 + [CA], [CC] + [CA] * 7 + [CB], [CA] + [CB] * 8]
    return Pattern(0, "synthetic four errors", [CA, CB, CC], main, gap)


def random_pattern(rng, n, length, colors):
    pick = lambda rows, cols: [[rng.choice(colors) for _ in range(cols)] for _ in range(rows)]
    return Pattern(0, "synthetic random", list(colors), pick(n, length), pick(n + 1, length + 1))


class BoundaryTests(unittest.TestCase):
    def test_parse(self):
        self.assertEqual(parse_boundary("first=member,last=none"), ("member", "none"))
        self.assertEqual(parse_boundary("last=member,first=member"), STRICT)
        self.assertEqual(parse_boundary("last=member"), ("none", "member"))
        for bad in ("first=maybe", "middle=none", "first=none,first=none", ""):
            with self.assertRaises(ValueError):
                parse_boundary(bad)

    def test_default_is_none_none(self):
        self.assertEqual(BOUNDARY_DEFAULT, ("none", "none"))
        for pattern in (two_knot_pattern(), four_error_pattern()):
            self.assertEqual(solve(pattern).verdict, "valid")
            self.assertEqual(solve(pattern, boundary=("none", "none")).verdict, "valid")
            self.assertEqual(solve(pattern, boundary=STRICT).verdict, "invalid")

    def test_the_two_pattern_cross_check(self):
        for pattern in (two_knot_pattern(), four_error_pattern()):
            got = [solve(pattern, boundary=c).verdict for c in COMBOS]
            self.assertEqual(got, ["invalid", "valid", "valid", "valid"])
            self.assertEqual(got, ["valid" if brute_valid(pattern, *c) else "invalid" for c in COMBOS])

    def test_none_never_turns_valid_into_invalid_and_matches_brute_force(self):
        rng = random.Random(20261129)
        seen = set()
        for _ in range(400):
            pattern = random_pattern(rng, 2, rng.randint(1, 2), [CB, CA])
            got = {c: solve(pattern, boundary=c).verdict == "valid" for c in COMBOS}
            for c in COMBOS:
                self.assertEqual(got[c], brute_valid(pattern, *c), (c, pattern.main, pattern.gap))
            for weaker, stronger in ((COMBOS[1], COMBOS[0]), (COMBOS[2], COMBOS[0]),
                                     (COMBOS[3], COMBOS[1]), (COMBOS[3], COMBOS[2])):
                self.assertTrue(got[weaker] or not got[stronger])
            seen.add(tuple(got.values()))
        self.assertGreater(len(seen), 2)        # the sample really tells the rules apart

    def test_edge_pieces_stay_exact(self):
        # One knot: the strings are fixed by the edge pieces of the first column,
        # so a different edge color in the last column is impossible either way.
        def one_knot(end_top, end_bottom):
            return Pattern(0, "synthetic edges", [CB, CA], [[CB]], [[CB, end_top], [CA, end_bottom]])

        self.assertEqual(solve(one_knot(CA, CB), boundary=("none", "none")).verdict, "valid")     # swap
        for combo in COMBOS:
            self.assertEqual(solve(one_knot(CA, CA), boundary=combo).verdict, "invalid")

    def test_checker_uses_the_option(self):
        pattern = two_knot_pattern()
        result = solve(pattern, boundary=("member", "none"))
        simulate(pattern, result.swaps, result.start, "new", ("member", "none"))
        with self.assertRaises(AssertionError):
            simulate(pattern, result.swaps, result.start, boundary=STRICT)

    def test_old_rules_reject_it(self):
        with self.assertRaises(ValueError):
            solve(two_knot_pattern(), rules="old", boundary=("none", "none"))

    def test_command_line_rejects_it_with_old_rules(self):
        run = subprocess.run([sys.executable, "-B", str(HERE.parent / "solve.py"), "--rules", "old",
                              "--boundary", "last=none", "14"], capture_output=True, text=True)
        self.assertEqual(run.returncode, 2)
        self.assertIn("only applies to the new rules", run.stderr)


class NameTests(unittest.TestCase):
    def test_two_tied_fixes_have_both_names(self):
        data = explain(two_knot_pattern(), budget=20, boundary=STRICT)
        top = [r for r in data["repairs"] if r["rank"] == 1]
        self.assertEqual([change(r) for r in top], [[("gap", 1, 0, CB)], [("gap", 1, 8, CB)]])
        self.assertTrue(all(r["names"] == [REPEAT_NAME, SMALLEST_NAME] for r in top))
        self.assertTrue(all(r["names"] == [SMALLEST_NAME] for r in data["repairs"][2:]))
        self.assertEqual({r["size"] for r in data["repairs"]}, {1})      # no extra 2-cell entry

    def test_four_cell_repeat_repair_comes_first(self):
        pattern = four_error_pattern()
        data = explain(pattern, budget=20, boundary=STRICT)
        first, rest = data["repairs"][0], data["repairs"][1:]
        self.assertEqual((first["rank"], first["size"], first["names"]), (1, 4, [REPEAT_NAME]))
        self.assertEqual(set(change(first)), {("gap", 1, 0, CA), ("gap", 2, 0, CB),
                                              ("gap", 0, 8, CC), ("gap", 1, 8, CA)})
        self.assertEqual(len(rest), 4)
        self.assertTrue(all(r["size"] == 1 and r["names"] == [SMALLEST_NAME] for r in rest))
        for repair in data["repairs"]:
            self.assertEqual(solve(repainted(pattern, repair["cells"]), boundary=STRICT).verdict, "valid")
        text = describe(data)
        self.assertIn("Smallest fixes listed: 4", text)
        self.assertLess(text.index(REPEAT_NAME), text.index(SMALLEST_NAME + ";"))
        self.assertIn(REPEAT_NAME, render_explanation(pattern, data))

    def test_invalid_repeat_repair_is_not_shown(self):
        pattern = two_knot_pattern()
        repeats = predictions(pattern)
        breaking = [{**cell_entry(pattern, ("main", 0, 0), repeats), "repeat_color": CC}]
        self.assertIsNone(whole_repeat_repair(pattern, repeats, breaking, 10, STRICT))
        self.assertIsNone(whole_repeat_repair(pattern, repeats, [], 10, STRICT))


class StringDisplayTests(unittest.TestCase):
    def test_start_and_end_strings_are_listed_one_by_one(self):
        pattern = repainted(two_knot_pattern(), [{"grid": "gap", "row": 1, "col": 0, "new": CB}])
        page = render(pattern)
        self.assertEqual(page.count('class="chip" data-end="start"'), 6)
        self.assertEqual(page.count('class="chip" data-end="end"'), 6)
        order = string_ids(pattern, solve(pattern).swaps)
        shown = [chunk.split("<b>")[1].split("</b>")[0] for chunk in page.split('data-end="end"')[1:]]
        self.assertEqual([int(n) for n in shown], order[-1])
        self.assertIn("<th>end strings</th>", page)
        self.assertIn("1. Painted pattern", page)
        self.assertIn('class="num s1"', page)       # the drawing keeps its numbers

    def test_experiment_page_has_its_own_file(self):
        with tempfile.TemporaryDirectory() as folder:
            path = write_html(two_knot_pattern(), out_dir=Path(folder), boundary=("member", "none"))
            self.assertEqual(path.name, "solution-0-first-member-last-none.html")
            self.assertIn("Non-default boundary: first=member, last=none", path.read_text(encoding="utf-8"))


if __name__ == "__main__":
    unittest.main()
