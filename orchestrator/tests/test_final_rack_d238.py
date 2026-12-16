"""D238 (.docs/racks 00 §5): the final's and Post's calculation in racks — the plate's anchors, the figure's window, the matte's check, the
face passes' head and the word aligner each read their settings; the defaults are the constants they replace."""
from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import finals as F, heads as H  # noqa: E402
from loom2.finals import MatteSettings, PerformSettings, PlateRun  # noqa: E402
from loom2.frames_bench import ALIGN_BIAS_S, words_on_frames  # noqa: E402
from loom2.params import declare  # noqa: E402
from loom2.recipes import parse_recipe  # noqa: E402
from loom2.routes.finals import PASS_HEAD, PassBody  # noqa: E402


def test_the_defaults_are_the_constants():
    pr, pe, ma, pb = PlateRun(), PerformSettings(), MatteSettings(), PassBody()
    assert (pr.beat_seconds, pr.key_fill_min, pr.key_bad, pr.heal_left, pr.seen_cos, pr.graze_cos, pr.magnified, pr.stack) == (F.BEAT_SECONDS, F.KEY_FILL_MIN, 0.08, 0.005, 0.05, 0.34, 2.0, 3)
    assert (pe.window_smooth, pe.window_top, pe.window_bottom, pe.window_margin) == (F.WINDOW_SMOOTH, F.WINDOW_TOP, F.WINDOW_BOTTOM, F.WINDOW_MARGIN)
    assert (ma.stray_cover, ma.stray_ratio) == (F.STRAY_COVER, F.STRAY_RATIO)
    assert [getattr(pb, k) for k in PASS_HEAD] == [H.SMOOTH, 0.3, H.MIN_SIDE, H.GROW, H.SOFT, H.EDGE, H.BELOW_GROW, H.BELOW_SOFT]
    assert parse_recipe({"kind": "frames_words", "session_id": "frs_0123abcd", "layer": 0}).bias_ms / 1000 == ALIGN_BIAS_S
    for n in ("plate_run", "perform", "matte", "pass", "frames_words"):
        assert all(x.declared for x in declare(n) if x.role == "setting"), n


def test_the_beats_and_the_window_follow_the_rack():
    f = SimpleNamespace(frames=24 * 20, rate=24)
    assert F.plate_beats_wanted(f) == F.plate_beats_wanted(f, PlateRun())
    assert len(F.plate_beats_wanted(f, PlateRun(beat_seconds=2.0))) > len(F.plate_beats_wanted(f))
    kps = [[[100 + i, 50, 1]] + [[100 + i + (j % 3) * 10, 50 + j * 20, 1] for j in range(1, 18)] for i in range(12)]
    a, b = F.figure_windows(kps, 12), F.figure_windows(kps, 12, PerformSettings(window_margin=2.0))
    assert a == F.figure_windows(kps, 12, PerformSettings()) and a[0][2] != b[0][2]      # more room: a smaller scale


def test_the_head_and_the_words_follow_the_rack():
    kps = [[[200, 100, 1], [200, 160, 1]] + [[0, 0, 0]] * 12 + [[190, 95, 1], [210, 95, 1], [180, 100, 1], [220, 100, 1]] for _ in range(5)]
    base = H.head_boxes(kps, 5, 640, 480)
    assert base == H.head_boxes(kps, 5, 640, 480, head={k: getattr(PassBody(), k) for k in PASS_HEAD})
    assert H.head_boxes(kps, 5, 640, 480, head={"head_min_px": 300})[0][2] == 300
    alpha = np.zeros((64, 64), np.float32); alpha[16:48, 16:48] = 1.0
    assert not np.array_equal(H.paste_mask(alpha, None), H.paste_mask(alpha, None, 0.2, 0.04))
    words = [{"w": "hi", "start": 1.0, "end": 1.5}]
    line = {"start": 0.0, "in": 0.0, "out": 4.0}
    a, b = words_on_frames(words, line, 24, 100), words_on_frames(words, line, 24, 100, 0.0)
    assert a[0].f0 == round((1.0 - ALIGN_BIAS_S) * 24) and b[0].f0 == 24              # the bias taken out by the rack's value
