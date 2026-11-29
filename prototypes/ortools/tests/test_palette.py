"""--palette painted|all: strings may only be painted colors by default.

Data is SYNTHETIC, except the class marked "local export", which reads the
gitignored data/patterns-export.txt and is skipped when it is absent.
"""
import random
import subprocess
import sys
import unittest
from dataclasses import replace
from pathlib import Path

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE))
sys.path.insert(0, str(HERE.parent))

from explain import SMALLEST_NAME, explain  # noqa: E402
from lattice import BOUNDARY_DEFAULT, BOUNDARY_STRICT as STRICT, colors_only_in_ignored, is_complete  # noqa: E402
from model import count_starts, solve  # noqa: E402
from parser import DEFAULT_EXPORT, Pattern, load_export  # noqa: E402
from suggest import smallest_repaint  # noqa: E402
from test_boundary import random_pattern  # noqa: E402
from test_explain import CA, CB, CC, two_knot_pattern  # noqa: E402

UNUSED = "#0F0F0F"


def every(pattern, mode):
    return replace(pattern, palette_mode=mode)


def one_color():
    """One knot, everything pink, with a cyan palette color painted nowhere."""
    return Pattern(0, "synthetic one color", [CB, CA], [[CB]], [[CB, CB], [CB, CB]])


class PaletteTests(unittest.TestCase):
    def test_default_is_painted(self):
        pattern = one_color()
        self.assertEqual(pattern.palette_mode, "painted")
        self.assertEqual(pattern.string_palette(), [CB])
        self.assertEqual(every(pattern, "all").string_palette(), [CB, CA])
        with self.assertRaises(ValueError):
            every(pattern, "other").string_palette()

    def test_painted_colors_missing_from_the_palette_still_count(self):
        pattern = replace(one_color(), palette=[CA, None])
        self.assertEqual(pattern.string_palette(), [CB])
        self.assertEqual(solve(pattern).verdict, "valid")

    def test_fewer_starts_and_only_painted_strings(self):
        pattern = Pattern(0, "synthetic edges", [CB, CA, CC], [[CB], [CB]],
                          [[CB, CB], [CB, CB], [CB, CB]])
        painted, every_color = count_starts(pattern), count_starts(every(pattern, "all"))
        self.assertEqual((painted.count, painted.how), (1, "exact"))
        self.assertGreater(every_color.count, painted.count)
        self.assertEqual(set(solve(pattern).start), {CB})

    def test_verdicts_and_smallest_repaint_do_not_depend_on_it(self):
        """Small random patterns with an unpainted palette color, fixed seed."""
        rng = random.Random(20261130)
        seen = set()
        for i in range(600):
            pattern = random_pattern(rng, 2, rng.randint(1, 2), [CB, CA, CC])
            pattern = replace(pattern, palette=[CB, CA, CC, UNUSED])
            for boundary in (BOUNDARY_DEFAULT, STRICT):
                got = {m: solve(every(pattern, m), boundary=boundary, prefer_matching_ends=False).verdict
                       for m in ("painted", "all")}
                self.assertEqual(got["painted"], got["all"])
                seen.add(got["all"])
                if got["all"] == "invalid" and i % 10 == 0:
                    sizes = {m: smallest_repaint(every(pattern, m), 10, boundary)["changes"]
                             for m in ("painted", "all")}
                    self.assertEqual(sizes["painted"], sizes["all"])
        self.assertEqual(seen, {"valid", "invalid"})

    def test_a_color_only_in_ignored_cells_counts_and_is_reported(self):
        pattern = two_knot_pattern()
        pattern.gap[1][0] = UNUSED                     # a middle end diamond
        self.assertIn(UNUSED, pattern.string_palette())
        self.assertEqual(colors_only_in_ignored(pattern, BOUNDARY_DEFAULT), [UNUSED])
        self.assertEqual(colors_only_in_ignored(pattern, STRICT), [])

    def test_explain_keeps_a_repair_when_listing_runs_out_of_time(self):
        data = explain(two_knot_pattern(), budget=0, boundary=STRICT)
        self.assertTrue(data["repair_search"]["proven"])
        self.assertTrue(any(SMALLEST_NAME in r["names"] for r in data["repairs"]))


@unittest.skipUnless(DEFAULT_EXPORT.exists(), "local export not present")
class LocalExportPaletteTests(unittest.TestCase):
    """local export: all 26 saved patterns."""

    @classmethod
    def setUpClass(cls):
        cls.patterns = {p.display_number: p for p in load_export()}

    def test_verdicts_are_the_same(self):
        for number, pattern in self.patterns.items():
            if is_complete(pattern):
                with self.subTest(number=number):
                    self.assertEqual(solve(pattern, prefer_matching_ends=False).verdict,
                                     solve(every(pattern, "all"), prefer_matching_ends=False).verdict)

    def test_16_and_21_have_fewer_starts(self):
        for number in (16, 21):
            with self.subTest(number=number):
                pattern = self.patterns[number]
                painted = count_starts(pattern)
                self.assertEqual((painted.count, painted.how), (1, "exact"))
                self.assertGreater(count_starts(every(pattern, "all")).count, painted.count)

    def test_command_line(self):
        for extra, words in (([], "painted colors only: 1"), (["--palette", "all"], "all palette colors: 7")):
            run = subprocess.run([sys.executable, "-B", str(HERE.parent / "solve.py"), "--starts", "21", *extra],
                                 capture_output=True, text=True, timeout=120)
            self.assertEqual(run.returncode, 0, run.stderr)
            self.assertIn(words, run.stdout)


if __name__ == "__main__":
    unittest.main()
