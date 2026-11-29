"""Suggestion tests. All data here is SYNTHETIC."""
import json
import sys
import tempfile
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from model import solve  # noqa: E402
from parser import Pattern  # noqa: E402
from experiment import build, chevron_direction, circle_start, wave_direction  # noqa: E402
from suggest import (apply_threshold, cycle_from_runs, describe, detect_diagonal, detect_shape,  # noqa: E402
                     detect_stripes, generate, length_report, runs_of, simple_build, smallest_repaint,
                     stripe_cycle, suggest, uneven_suggestions, write_json)

A, B, C, D = "#111111", "#222222", "#333333", "#444444"      # made-up colors


def diagonal_pattern(colors, stripe_width, width, length, shift=1):
    main, gap = generate(stripe_cycle(colors, stripe_width, 0), shift, width, length)
    return Pattern(0, "synthetic stripes", list(colors), main, gap)


def valid_grid(data, entry):
    pattern = Pattern(0, "synthetic", data, entry["main"], entry["gap"])
    return solve(pattern).verdict == "valid"


class DetectionTests(unittest.TestCase):
    def test_formula_for_the_12_string_stripes(self):
        pattern = diagonal_pattern([A, B, C, D], 2, 6, 16)
        colors = [A, B, C, D]
        self.assertEqual(pattern.main[3][5], colors[((5 + 1 + 3) // 2) % 4])
        self.assertEqual(pattern.gap[6][16], colors[((16 + 6) // 2) % 4])

    def test_both_diagonal_directions(self):
        for shift in (1, -1):
            found = detect_diagonal(diagonal_pattern([A, B, C], 2, 4, 14, shift))
            self.assertEqual((found.shift, len(found.cycle)), (shift, 6))

    def test_not_a_diagonal_shift(self):
        pattern = diagonal_pattern([A, B], 2, 4, 12)
        pattern.main[2][3] = C
        self.assertIsNone(detect_diagonal(pattern))

    def test_stripes_with_a_cut_first_stripe(self):
        found = detect_stripes(stripe_cycle([A, B, C], 3, 1))
        self.assertEqual((found.colors, found.width, found.phase), ([A, B, C], 3, 1))
        self.assertIsNone(detect_stripes([A, A, A, B]))


class SuggestTests(unittest.TestCase):
    @classmethod
    def setUpClass(cls):
        # 12 strings, 4 colors x 2: the owner's stripe prediction says impossible.
        cls.data = suggest(diagonal_pattern([A, B, C, D], 2, 6, 16, -1), time_limit=2, check_lengths=False)

    def test_verdict_is_invalid(self):
        self.assertEqual(self.data["verdict"], "invalid")

    def test_string_counts_include_8_and_16_nearest_first(self):
        candidates = self.data["string_counts"]["candidates"]
        strings = [c["strings"] for c in candidates]
        self.assertIn(8, strings)
        self.assertIn(16, strings)
        self.assertNotIn(12, strings)
        self.assertEqual(strings, sorted(strings, key=lambda s: (abs(s - 12), s)))
        for c in candidates:
            self.assertTrue(valid_grid([A, B, C, D], c), c["strings"])

    def test_stripe_periods(self):
        candidates = self.data["stripe_periods"]["candidates"]
        found = {(c["colors"], c["stripe_width"]) for c in candidates}
        self.assertLessEqual({(4, 1), (3, 2), (6, 2), (3, 4), (12, 1)}, found)
        self.assertNotIn((4, 2), found)
        for c in candidates:
            self.assertEqual(12 % (c["colors"] * c["stripe_width"]), 0)
            self.assertTrue(valid_grid(c["palette"], c))

    def test_repaint_result_is_valid_and_lists_its_changes(self):
        repaint = self.data["repaint"]
        self.assertTrue(repaint["found"])
        self.assertLessEqual(repaint["at_least"], repaint["changes"])
        self.assertEqual(repaint["changes"], len(repaint["cells"]))
        self.assertTrue(valid_grid([A, B, C, D], repaint))

    def test_json_file_and_text(self):
        with tempfile.TemporaryDirectory() as folder:
            path = write_json(self.data, Path(folder))
            self.assertEqual(path.name, "suggest-0.json")
            self.assertEqual(json.loads(path.read_text()), self.data)
        self.assertIn("8 strings", describe(self.data))

    def test_one_knot_needs_one_repaint(self):
        pattern = Pattern(0, "synthetic", [A, B], [[A]], [[B, B], [B, B]])
        repaint = smallest_repaint(pattern, 2)
        self.assertEqual((repaint["changes"], repaint["timed_out"]), (1, False))
        self.assertEqual(repaint["cells"], [{"grid": "main", "row": 0, "col": 0, "old": A, "new": B}])

    def test_valid_pattern_gets_no_suggestions(self):
        data = suggest(diagonal_pattern([A, B], 2, 4, 8))
        self.assertEqual(data["verdict"], "valid")
        self.assertNotIn("repaint", data)

    def test_non_diagonal_pattern_skips_the_stripe_kinds(self):
        pattern = Pattern(0, "synthetic", [A, B], [[A]], [[B, B], [B, B]])
        data = suggest(pattern, time_limit=2, check_lengths=False)
        self.assertFalse(data["string_counts"]["applicable"])
        self.assertFalse(data["stripe_periods"]["applicable"])
        self.assertIn("skipped", describe(data))

    def test_repaint_threshold(self):
        base = {"found": True, "timed_out": False, "changes": 7, "total_cells": 202}
        for extra, offered in (({}, True), ({"timed_out": True}, False), ({"changes": 11, "total_cells": 500}, False),
                               ({"total_cells": 100}, False), ({"found": False}, False)):
            repaint = {**base, **extra}
            apply_threshold(repaint, 5.0, 10)
            self.assertEqual(repaint["offered"], offered, extra)


def stripes_length(width, boundary=None):
    """Length report for 4 colors x 2 stripes at another width."""
    maker = lambda length: generate(stripe_cycle([A, B, C, D], 2, 0), -1, width, length)
    return length_report(maker, width, 16, True, [A, B, C, D], 10, boundary)


class LengthLabelTests(unittest.TestCase):
    """Slow (about a minute): every length is solved."""

    def check_any_length(self, strings, tested):
        report = stripes_length(strings // 2)
        self.assertEqual((report["label"], report["test_length"], report["invalid_lengths"]),
                         ("valid at any length tested", tested, []))

    def test_8_16_and_24_strings_at_any_length(self):
        for strings, tested in ((8, 40), (16, 48), (24, 72)):
            self.check_any_length(strings, tested)

    # 18 and 20 strings were expected to be length-limited. They are not: the
    # solver finds checked builds that mix swaps and holds.
    def test_18_and_20_strings_are_also_valid_at_any_length(self):
        for strings, tested in ((18, 54), (20, 60)):
            self.check_any_length(strings, tested)

    def test_12_strings_is_limited_to_7_columns(self):
        report = stripes_length(6)
        self.assertEqual((report["label"], report["longest"]), ("valid up to 7 columns", 7))
        self.assertEqual(report["invalid_lengths"], list(range(8, 41)))

    def test_12_strings_under_strict_ends_is_limited_to_5_columns(self):
        report = stripes_length(6, ("member", "member"))
        self.assertEqual((report["label"], report["longest"]), ("valid up to 5 columns", 5))

    def test_14_strings_is_limited(self):
        report = stripes_length(7)
        self.assertTrue(report["label"].startswith("valid up to "))
        self.assertLess(report["longest"], report["test_length"])


def two_one(colors, width, length):
    """Stripes alternating 2 wide and 1 wide."""
    cycle = cycle_from_runs(list(colors), (2, 1) * (len(colors) // 2), 0)
    main, gap = generate(cycle, 1, width, length)
    return Pattern(0, "synthetic uneven", list(colors), main, gap)


class UnevenStripeTests(unittest.TestCase):
    def test_runs_go_round_the_repeat(self):
        colors, widths, start = runs_of([A, B, B, C, A, A])
        self.assertEqual((colors, widths), ([B, C, A], [2, 1, 3]))
        self.assertEqual(cycle_from_runs(colors, widths, start), [A, B, B, C, A, A])

    def test_smallest_width_changes_first_and_all_verified(self):
        pattern = two_one([A, B, C, D], 5, 16)
        self.assertEqual(solve(pattern).verdict, "invalid")
        result = uneven_suggestions(pattern, detect_shape(pattern), 5, check_lengths=False)
        candidates = result["candidates"]
        self.assertEqual(result["original"]["widths"], [2, 1, 2, 1])
        self.assertEqual(candidates[0]["total_change"], 1)
        self.assertIn([1, 1, 2, 1], [c["widths"] for c in candidates])
        changes = [c["total_change"] for c in candidates]
        self.assertEqual(changes, sorted(changes))
        for c in candidates:
            self.assertEqual(10 % c["repeat"], 0)
            self.assertEqual(sum(abs(a - b) for a, b in zip(c["widths"], [2, 1, 2, 1])), c["total_change"])
            self.assertTrue(valid_grid([A, B, C, D], c))


class ShapeTests(unittest.TestCase):
    def test_simulated_chevron(self):
        half = [A, A, B, B]
        main, gap = build(4, half + half[::-1], chevron_direction(4, "F", "F"), length=16)
        shape = detect_shape(Pattern(0, "synthetic", [A, B], main, gap))
        self.assertEqual((shape.kind, len(shape.cycle)), ("chevron", 4))
        self.assertTrue(simple_build(shape, main, gap))
        self.assertEqual(shape.grid(4, 16), (main, gap))

    def test_simulated_zigzag(self):
        # 2 colors, 3 wide, on 6 strings, switching every 3 columns.
        cycle = stripe_cycle([A, B], 3, 1)
        main, gap = build(3, circle_start(3, cycle), wave_direction(3, "F"), length=18)
        # the end columns of a simulated wave are only a convention
        main, gap = [r[1:-1] for r in main], [r[1:-1] for r in gap]
        shape = detect_shape(Pattern(0, "synthetic", [A, B], main, gap))
        self.assertEqual((shape.kind, shape.segment), ("zigzag", 3))
        self.assertEqual(shape.grid(3, 16), (main, gap))
        self.assertTrue(simple_build(shape, main, gap))

    def test_invalid_chevron_gets_verified_string_counts(self):
        shape_cycle = stripe_cycle([A, B, C, D], 2, 0)
        from experiment import chevron_x, design
        main, gap = design(5, shape_cycle, chevron_x(-1), 16)
        data = suggest(Pattern(0, "synthetic", [A, B, C, D], main, gap), time_limit=2, check_lengths=False)
        self.assertEqual((data["verdict"], data["shape"]["kind"]), ("invalid", "chevron"))
        candidates = data["string_counts"]["candidates"]
        eight_wide = next(c for c in candidates if c["width"] == 8)
        self.assertTrue(eight_wide["simple_build"])      # repeat 8 divides the half-width 8
        for c in candidates:
            self.assertTrue(valid_grid([A, B, C, D], c))


if __name__ == "__main__":
    unittest.main()
