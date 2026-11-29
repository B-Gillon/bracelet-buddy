"""Visualizer tests. All data here is SYNTHETIC."""
import re
import sys
import unittest
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))

from parser import Pattern  # noqa: E402
from visualize import View, grid_svg, render  # noqa: E402

A, B = "#654321", "#ABCDEF"      # made-up colors
# 2 x 1, every start string A except one B; end column the same: valid.
VALID = Pattern(1, "synthetic <valid>", [A, B], [[B], [A]], [[B, B], [A, A], [A, A]])
INVALID = Pattern(2, "synthetic invalid", [A, B], [[A], [A]], [[A, B], [A, B], [A, B]])


def centers(svg):
    found = {}
    for cell, points in re.findall(r'data-cell="([^"]+)" points="([^"]+)"', svg):
        xy = [tuple(map(float, p.split(","))) for p in points.split()]
        found[cell] = (xy[0][0], xy[1][1])
    return found


class VisualizerTests(unittest.TestCase):
    def test_orientation_matches_build_screen(self):
        flat = centers(grid_svg(VALID, View(VALID, 40, vertical=False)))
        self.assertEqual(flat["main-0-0"], (20, 20))    # width index 0 on top
        self.assertEqual(flat["main-1-0"], (20, 60))
        self.assertEqual(flat["gap-0-1"], (40, 0))
        upright = centers(grid_svg(VALID, View(VALID, 40, vertical=True)))
        self.assertEqual(upright["main-1-0"], (20, 20))  # highest index on the left
        self.assertEqual(upright["main-0-0"], (60, 20))

    def test_valid_page_has_numbered_strings_and_no_external_links(self):
        page = render(VALID)
        self.assertIn("VALID (CP-SAT", page)
        # each number: start and end, in both orientations
        for n in range(1, 5):
            self.assertEqual(page.count(f'class="num s{n}"'), 4)
        self.assertNotRegex(page, r"https?://|<link|src=")
        self.assertNotIn("<valid>", page)

    def test_invalid_page_has_reason_and_no_strings(self):
        page = render(INVALID, rules="old")
        self.assertIn("INFEASIBLE", page)
        self.assertIn("color-count pre-check fired", page)
        self.assertNotIn('class="num', page)
        self.assertNotIn('class="seg', page)


if __name__ == "__main__":
    unittest.main()
