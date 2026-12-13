"""D232 (proto01_rig 02 §11): the body fit's settings — kept on the version, the fit job runs with what it was queued with (the model and
the person box in its keypoints recipe; the sureness, the pull and the measures in the fit), a refit with what the version keeps; the
fit's report is kept beside the body. The defaults are what every fit before ran with."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.body import Body, dummy_ratios, fit_body, reference_ratios  # noqa: E402
from loom2.groups import GroupStore  # noqa: E402
from loom2.story import FitSettings, ProfileVersion, StoryStore, body_fit_origin, body_fit_recipe, fit_with  # noqa: E402

from fake_comfy import fake_person  # noqa: E402
from test_groups_d34 import _png  # noqa: E402
from test_lifecycle import Rig  # noqa: E402

RATIOS = {"head_neck": 0.167, "shoulders": 0.234, "torso": 0.334, "leg": 0.499, "arm": 0.344, "palm": 0.06}


def test_the_defaults_are_the_fit_before():
    person = fake_person(RATIOS)
    before = fit_body(reference_ratios(person), Body())
    assert fit_with(reference_ratios, person, Body(), None) == before == fit_with(reference_ratios, person, Body(), FitSettings())
    assert body_fit_recipe(ProfileVersion(id="v", group_id="g"), "ast") == {"kind": "keypoints", "asset_id": "ast", "boxes": True}


def test_the_switches_the_sureness_and_the_pull():
    person = fake_person(RATIOS)
    hands = Body(hands=1.3)
    kept, rep = fit_with(reference_ratios, person, hands, FitSettings(palm=False))           # the palm off: the hands keep their size
    assert kept.hands == 1.3 and "palm" not in rep
    fitted, rep = fit_with(reference_ratios, person, hands, FitSettings())
    assert fitted.hands != 1.3 and "palm" in rep
    sure = {k: v for k, v in person.items()}
    sure["hand_left_keypoints_2d"] = [x if i % 3 != 2 else 0.5 for i, x in enumerate(person["hand_left_keypoints_2d"])]
    sure["hand_right_keypoints_2d"] = sure["hand_left_keypoints_2d"]
    assert "palm" in reference_ratios(sure, conf=0.3) and "palm" not in reference_ratios(sure, conf=0.6)   # a point under the sureness is dropped
    want = Body(neck=1.8, legs=1.3)
    loose, _ = fit_body(dummy_ratios(want), Body(), pull=0.0)
    tight, _ = fit_body(dummy_ratios(want), Body(), pull=0.5)                                   # a strong pull keeps it nearer an adult's
    assert abs(tight.neck - 1.0) < abs(loose.neck - 1.0)
    with pytest.raises(ValueError):
        FitSettings(conf=0.99)


@pytest.mark.asyncio
async def test_the_job_and_the_refit_run_with_the_settings(tmp_path: Path, object_info: dict):
    rig = Rig(tmp_path, object_info)
    try:
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        st = StoryStore(rig.ws)
        ref = rig.catalogue.ingest_file(_png(tmp_path / "ref.png")).id
        p = st.create_profile("Ines", "character", groups, appearance="Ines")
        st.set_fit_settings(p.id, "v1", FitSettings(palm=False, boxes=False))
        v = st.profile(p.id).version("v1")
        assert v.fit == FitSettings(palm=False, boxes=False) and body_fit_recipe(v, ref)["boxes"] is False
        rig.fake.people = [fake_person(RATIOS)]
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit(body_fit_recipe(v, ref), origin=body_fit_origin(p.id, "v1", v.fit))[0]
        done = await rig.wait(job.id)
        assert done.status == "done", done.error
        assert done.recipe["boxes"] is False and "palm" not in done.result["fit"]                 # the read and the fit as queued
        v = st.profile(p.id).version("v1")
        assert v.body.hands == 1.0 and v.body_fit_report == done.result["fit"]                   # the hands kept; the report kept
    finally:
        await rig.close()
