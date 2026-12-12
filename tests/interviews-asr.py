"""Boundary regressions using the installed speech environment. No downloads."""
from pathlib import Path
import runpy
import unittest
from unittest.mock import patch

import numpy as np

worker = runpy.run_path(str(Path(__file__).resolve().parents[1] / "scripts/interviews-asr.py"))
RATE = worker["RATE"]
Turn = worker["Turn"]
refine = worker["refine_turns"]


class TurnChecks(unittest.TestCase):
    def test_single_speaker_hint_keeps_native_overlap(self):
        raw = [Turn(0, 3 * RATE, 1), Turn(2 * RATE, 4 * RATE, 2)]
        refined = list(refine(np.zeros(4 * RATE), None, 1, raw))
        self.assertEqual([t.voice for t in refined], [0, 0])
        self.assertEqual([t.overlap for t in refined], [True, True])

    def test_regrouping_cannot_erase_original_overlap(self):
        raw = [Turn(0, 3 * RATE, 1), Turn(2 * RATE, 4 * RATE, 2),
               Turn(5 * RATE, 6 * RATE, 3)]

        def regroup(parts, *_):
            parts[0].voice = parts[1].voice = 0
            parts[2].voice = 1
            return True

        with patch.dict(refine.__globals__, voice_groups=regroup):
            refined = list(refine(np.zeros(6 * RATE), None, 2, raw))
        self.assertEqual([t.overlap for t in refined], [True, True, False])

    def test_long_turn_marks_only_the_decoded_fragment_that_overlaps(self):
        raw = [Turn(0, 31 * RATE, 1), Turn(19 * RATE, 22 * RATE, 2)]
        refined = list(refine(np.zeros(31 * RATE), None, 0, raw))
        self.assertEqual([(t.start // RATE, t.end // RATE, t.overlap) for t in refined],
                         [(0, 18, False), (18, 31, True), (19, 22, True)])

    def test_touching_boundaries_and_harmless_jitter_are_not_overlap(self):
        raw = [Turn(0, RATE, 1), Turn(RATE, 2 * RATE, 2),
               Turn(2 * RATE - 100, 3 * RATE, 1)]
        self.assertEqual(list(worker["overlap_ranges"](raw)), [])


if __name__ == "__main__":
    unittest.main()
