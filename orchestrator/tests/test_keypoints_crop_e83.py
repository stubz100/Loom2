"""E83 (D228; proto01_rig 01 FD4): a part of a picture read closer — the keypoints recipe's `crop` (x, y, w, h in the picture's pixels):
the part cut out (what falls off the picture filled with its plain ground) and sized up before SDPose reads it, the points back in the
whole picture's pixels on the job's result; with the shrunk read (inset) too."""
from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.hands import uncrop  # noqa: E402


def person(hand: list[list[float]]) -> dict:
    return {"pose_keypoints_2d": [0.0] * 54, "hand_right_keypoints_2d": [v for q in hand for v in q], "hand_left_keypoints_2d": [], "foot_keypoints_2d": []}


def test_points_read_on_a_crop_come_back_in_the_pictures_pixels():
    back = uncrop([person([[384.0, 384.0, 0.9], [0.0, 768.0, 0.8]])], [768, 768], [100, 200, 150, 150])[0]["hand_right_keypoints_2d"]
    assert back == pytest.approx([175.0, 275.0, 0.9, 100.0, 350.0, 0.8])
    wide = uncrop([person([[832.0, 480.0, 1.0]])], [832, 480], [10, 20, 208, 120])[0]["hand_right_keypoints_2d"]   # a canvas of its own shape
    assert wide == pytest.approx([218.0, 140.0, 1.0])


def test_the_crop_is_cut_out_and_sized_up_its_outside_filled_with_the_ground(tmp_path: Path):
    from loom2.engine.pipeline import KEYPOINTS_CROP, crop_image
    src = tmp_path / "apose.png"
    im = Image.new("RGB", (400, 300), (200, 200, 200))
    im.paste((250, 180, 150), (20, 30, 60, 70))                                   # a "hand" near the top-left corner
    im.save(src)
    q = SimpleNamespace(ws=SimpleNamespace(temp_dir=tmp_path / "tmp"))
    out = crop_image(q, src, [-20, 10, 100, 100], "kp-a")                         # the box runs off the picture's left edge
    with Image.open(out) as c:
        assert c.size == (KEYPOINTS_CROP, KEYPOINTS_CROP)
        k = KEYPOINTS_CROP / 100
        assert c.getpixel((round(5 * k), round(50 * k))) == (200, 200, 200)       # off the picture: its ground
        assert c.getpixel((round(60 * k), round(40 * k))) == pytest.approx((250, 180, 150), abs=3)   # the hand, (40, 50) in the picture


@pytest.mark.asyncio
async def test_a_keypoints_job_with_a_crop_reads_that_part_and_returns_the_whole_pictures_points(tmp_path: Path, object_info: dict):
    from test_groups_d34 import _png
    from test_lifecycle import Rig
    rig = Rig(tmp_path, object_info)
    try:
        pic = rig.catalogue.ingest_file(_png(tmp_path / "apose.png")).id
        rig.fake.people = [person([[416.0, 240.0, 0.95]] * 21)]                 # the fake answers on its 832 × 480 canvas: the crop's middle
        await rig.queue.start()
        for inset in (1.0, 0.3):
            job = rig.queue.submit({"kind": "keypoints", "asset_id": pic, "boxes": False, "inset": inset, "crop": [40, 60, 80, 80]})[0]
            done = await rig.wait(job.id)
            assert done.status == "done", done.error
            hand = done.result["people"][0]["hand_right_keypoints_2d"]
            assert hand[:2] == pytest.approx([80.0, 100.0], abs=0.2), inset     # the crop's middle, in the picture's pixels (the shrunk read rounds its canvas)
            assert done.result["crop"] == [40, 60, 80, 80]
            assert any("read closer" in line for line in done.log_tail)
    finally:
        await rig.close()


def test_the_crop_is_a_box_of_four():
    from pydantic import ValidationError
    from loom2.recipes import Keypoints
    assert Keypoints(asset_id="a").crop is None
    assert Keypoints(asset_id="a", crop=[1, 2, 3, 4]).crop == [1, 2, 3, 4]
    with pytest.raises(ValidationError):
        Keypoints(asset_id="a", crop=[1, 2, 3])
