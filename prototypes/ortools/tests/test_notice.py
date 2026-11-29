"""The none/none default, the end-cell notice and the tie-break.

Data is SYNTHETIC, except the classes marked "local export", which read the
gitignored data/patterns-export.txt and are skipped when it is absent.
"""
import json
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
from explain import describe, end_notice, explain, notice_lines, write_files  # noqa: E402
from lattice import BOUNDARY_STRICT as STRICT, is_complete  # noqa: E402
from model import count_starts, solve  # noqa: E402
from parser import DEFAULT_EXPORT, load_export  # noqa: E402
from test_boundary import four_error_pattern, random_pattern  # noqa: E402
from test_explain import CA, CB, CC, change, two_knot_pattern  # noqa: E402
from visualize import render  # noqa: E402

SKIPPED = {8, 9, 10, 11, 12, 26}
STRICT_VALID = {1, 4, 6, 7, 16, 18, 21, 22, 23, 24}
STRICT_INVALID = {2, 3, 5, 13, 14, 15, 17, 19, 20, 25}
BOTH, SMALL, REPEAT = (["Breaks the repeating pattern", "Smallest fix"], ["Smallest fix"],
                       ["Breaks the repeating pattern"])
# Ranked repairs of the two made-up grids: (rank, names, changes).
TWO_KNOT_REPAIRS = [
    (1, BOTH, [("gap", 1, 0, CB)]),
    (1, BOTH, [("gap", 1, 8, CB)]),
    (3, SMALL, [("gap", 1, 0, CA)]),
    (3, SMALL, [("main", 2, 7, CB)]),
    (3, SMALL, [("main", 2, 7, CC)]),
    (3, SMALL, [("gap", 1, 8, CC)]),
]
FOUR_ERROR_REPAIRS = [
    (1, REPEAT, [("gap", 1, 0, CA), ("gap", 2, 0, CB), ("gap", 0, 8, CC), ("gap", 1, 8, CA)]),
    (2, SMALL, [("gap", 0, 0, CB)]),
    (2, SMALL, [("gap", 1, 0, CB)]),
    (2, SMALL, [("gap", 1, 8, CC)]),
    (2, SMALL, [("gap", 2, 8, CC)]),
]


def shape(repairs):
    """(rank, names, cell count) for each (rank, names, changes)."""
    return [(rank, names, len(changes)) for rank, names, changes in repairs]


def ranked(repairs):
    return [(r["rank"], r["names"], change(r)) for r in repairs]


class NoticeTests(unittest.TestCase):
    def test_notice_and_ranked_repairs(self):
        for pattern, expected in ((two_knot_pattern(), TWO_KNOT_REPAIRS),
                                  (four_error_pattern(), FOUR_ERROR_REPAIRS)):
            notice = end_notice(pattern, budget=20)
            self.assertTrue(notice["applies"])
            self.assertEqual(ranked(notice["repairs"]), expected)
            self.assertEqual(ranked(notice["repairs"]),
                             ranked(explain(pattern, budget=20, boundary=STRICT)["repairs"]))
            self.assertEqual([[(c["grid"], c["row"], c["col"]) for c in g] for g in notice["groups"]],
                             [[("gap", 1, 0), ("gap", 1, 8)]])
            self.assertEqual(notice["message"], "No build can match all of the painted end half-diamonds.")

    def test_outputs(self):
        pattern = two_knot_pattern()
        data = explain(pattern, budget=20)
        self.assertEqual((data["verdict"], data["notice"]["applies"], len(data["notice"]["repairs"])),
                         ("valid", True, 6))
        self.assertIn("valid, with a notice", describe(data))
        self.assertIn("NOTICE", describe(data))
        with tempfile.TemporaryDirectory() as folder:
            json_path, html_path = write_files(pattern, data, Path(folder))
            self.assertTrue(json.loads(json_path.read_text(encoding="utf-8"))["notice"]["applies"])
            self.assertIn("VALID, WITH A NOTICE", html_path.read_text(encoding="utf-8"))
        page = render(pattern)
        self.assertIn("VALID, WITH A NOTICE", page)
        self.assertIn("Repairs that let every end half-diamond match", page)

    def test_no_notice_when_ends_can_match_or_rules_are_strict(self):
        fixed = two_knot_pattern()
        fixed.gap[1][0] = CB
        data = explain(fixed)
        self.assertEqual((data["verdict"], data["notice"]["applies"], data["notice"]["repairs"]), ("valid", False, []))
        self.assertEqual(notice_lines(data["notice"]), [])
        self.assertNotIn("NOTICE", render(fixed))
        self.assertFalse(end_notice(two_knot_pattern(), STRICT)["applies"])

    def test_verdicts_tie_break_and_notices_match_brute_force(self):
        """Small random patterns, fixed seed."""
        rng = random.Random(20261129)
        seen = {"matched": 0, "notice": 0, "invalid": 0, "single": 0}
        for _ in range(1500):
            pattern = random_pattern(rng, 2, rng.randint(1, 2), [CB, CA, CC])
            loose, strict = brute_valid(pattern, "none", "none"), brute_valid(pattern, "member", "member")
            result = solve(pattern)
            self.assertEqual(result.verdict == "valid", loose)
            self.assertEqual(result.verdict, solve(pattern, prefer_matching_ends=False).verdict)
            if strict:      # the shown build must match the end cells
                simulate(pattern, result.swaps, result.start, boundary=STRICT)
                seen["matched"] += 1
            elif not loose:
                seen["invalid"] += 1
            elif seen["notice"] < 25:
                notice = end_notice(pattern, time_limit=5, budget=5, max_repairs=3)
                self.assertTrue(notice["applies"])
                seen["notice"] += 1
                if all(len(g) == 1 for g in notice["groups"]):
                    self.assertIn("can't match any string there in any build", notice["message"])
                    seen["single"] += 1
        self.assertTrue(all(seen.values()), seen)

    def test_start_counts_follow_the_boundary(self):
        pattern = two_knot_pattern()
        self.assertGreater(count_starts(pattern).count, 0)
        self.assertEqual(count_starts(pattern, boundary=STRICT).count, 0)


@unittest.skipUnless(DEFAULT_EXPORT.exists(), "local export not present")
class LocalExportTests(unittest.TestCase):
    """local export: all 26 saved patterns."""

    @classmethod
    def setUpClass(cls):
        cls.patterns = {p.display_number: p for p in load_export()}
        cls.complete = {n: p for n, p in cls.patterns.items() if is_complete(p)}

    def test_which_patterns_are_complete(self):
        self.assertEqual(set(self.patterns) - set(self.complete), SKIPPED)
        self.assertEqual(set(self.complete), STRICT_VALID | STRICT_INVALID)

    def test_strict_reproduces_the_earlier_verdicts(self):
        got = {n: solve(p, boundary=STRICT).verdict for n, p in self.complete.items()}
        self.assertEqual(got, {n: "valid" if n in STRICT_VALID else "invalid" for n in self.complete})

    def test_only_14_and_15_changed_and_only_they_have_a_notice(self):
        default = {n: solve(p).verdict for n, p in self.complete.items()}
        self.assertEqual({n for n, v in default.items() if v == "valid"}, STRICT_VALID | {14, 15})
        noticed = {n for n, p in self.complete.items()
                   if default[n] == "valid" and end_notice(p, budget=20)["applies"]}
        self.assertEqual(noticed, {14, 15})

    def test_saved_notice_repairs(self):
        for number, expected in ((14, TWO_KNOT_REPAIRS), (15, FOUR_ERROR_REPAIRS)):
            self.assertEqual(shape(ranked(end_notice(self.patterns[number], budget=20)["repairs"])), shape(expected))

    def test_command_line_accepts_boundary(self):
        """--suggest and --explain write to out/, as normal use does."""
        strict = ["--boundary", "first=member,last=member"]
        for args, word in ((["--starts", "14"], "NOTICE"), (["--starts", "14", *strict], "invalid"),
                           (["--suggest", "14"], "NOTICE"), (["--explain", "14", *strict], "invalid"),
                           (["--explain", "14"], "NOTICE")):      # last, so out/ ends in the default state
            with self.subTest(args=args):
                run = subprocess.run([sys.executable, "-B", str(HERE.parent / "solve.py"), *args],
                                     capture_output=True, text=True, timeout=120)
                self.assertEqual(run.returncode, 0, run.stderr)
                self.assertIn(word, run.stdout)


if __name__ == "__main__":
    unittest.main()
