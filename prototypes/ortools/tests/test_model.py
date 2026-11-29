"""Model tests. All data here is SYNTHETIC.

Run from prototypes/ortools: python3 -m unittest discover -s tests
"""
import itertools
import sys
import unittest
from dataclasses import replace
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from checker import simulate  # noqa: E402
from lattice import build_lattice  # noqa: E402
from model import count_starts, solve  # noqa: E402
from parser import Pattern  # noqa: E402

P, C = "pink", "cyan"


def one_knot(inputs, own, outputs):
    """Main width 1, length 1: one knot between the two boundary columns."""
    gap = [[inputs[1], outputs[1]], [inputs[0], outputs[0]]]  # stored reversed
    return Pattern(0, "synthetic", [P, C], [[own]], gap)


def brute_force_starts(pattern):
    """Count valid start sequences by trying every start and every swap set."""
    knots = build_lattice(pattern).knots
    total = 0
    for start in itertools.product((P, C), repeat=2 * pattern.width):
        for bits in itertools.product((False, True), repeat=len(knots)):
            try:
                simulate(pattern, dict(zip(knots, bits)), list(start))
            except AssertionError:
                continue
            total += 1
            break
    return total


class OneKnotRegressionTests(unittest.TestCase):
    def check(self, pattern, verdict):
        for rules, prechecks in (("old", True), ("old", False), ("new", False)):
            result = solve(pattern, rules=rules, prechecks=prechecks)
            self.assertEqual(result.verdict, verdict, f"rules={rules} prechecks={prechecks}")

    def test_painted_color_must_be_an_input(self):  # V2 says valid
        self.check(one_knot((C, C), P, (C, C)), "invalid")

    def test_two_strings_must_leave_as_they_entered(self):  # V2 says valid
        self.check(one_knot((P, C), P, (P, P)), "invalid")

    def test_control_is_valid(self):
        self.check(one_knot((P, C), P, (C, P)), "valid")


def two_by_one(first, main, last):
    """Width 2, length 1 (4 strings). Columns are given by display position."""
    gap = [[first[p], last[p]] for p in (2, 1, 0)]
    return Pattern(0, "synthetic", [P, C], [[main[1]], [main[0]]], gap)


class NewRuleTests(unittest.TestCase):
    def test_first_column_diamond_only_needs_one_of_its_strings(self):
        # The middle diamond is pink, but one of its strings must be cyan. A build that
        # also matches it exists, so that build is the one returned.
        pattern = two_by_one((P, P, C), (P, C), (P, C, C))
        self.assertEqual(solve(pattern, rules="old").verdict, "invalid")
        result = solve(pattern)
        self.assertEqual(result.verdict, "valid")
        self.assertEqual((result.start[0], result.start[3]), (P, C))
        self.assertIn(P, result.start[1:3])

    def test_half_diamond_in_an_interior_column_is_binding(self):
        gap = [[C, P, C], [C, C, C]]  # width 1: one interior half-diamond painted pink
        pattern = Pattern(0, "synthetic", [P, C], [[C, C]], gap)
        self.assertEqual(solve(pattern, rules="old").verdict, "valid")
        self.assertEqual(solve(pattern).verdict, "invalid")

    def test_prechecks_are_off_by_default_and_unsound_if_forced(self):
        pattern = two_by_one((P, P, C), (P, C), (P, C, C))
        self.assertEqual(solve(pattern).verdict, "valid")
        self.assertEqual(solve(pattern, prechecks=True).verdict, "invalid")

    def test_counts_start_assignments(self):
        # One knot: half-diamonds fix both strings, so there is exactly one start.
        self.assertEqual(count_starts(one_knot((P, C), P, (C, P))).count, 1)
        # All pink. With any palette color allowed (as the brute force does), the
        # middle strings may also be cyan; with painted colors only there is one start.
        painted = two_by_one((P, P, P), (P, P), (P, P, P))
        self.assertEqual(count_starts(painted).count, 1)
        pattern = replace(painted, palette_mode="all")
        found = count_starts(pattern)
        self.assertEqual(found.how, "exact")
        self.assertEqual(found.count, brute_force_starts(pattern))
        self.assertEqual(count_starts(pattern, cap=1).how, "capped")


if __name__ == "__main__":
    unittest.main()
