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
    assert body_fit_recipe(ProfileVersion(id="v", group_id="g"), "ast") == {"kind": "keypoints", "asset_id": "ast", "boxes": True, "box_threshold": 0.4, "max_people": 6}


def test_the_switches_the_sureness_and_the_pull():
    person = fake_person(RATIOS)
    hands = Body(hands=1.3)
    kept, rep = fit_with(reference_ratios, person, hands, FitSettings(w_palm=0))           # the palm off: the hands keep their size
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
        st.set_fit_settings(p.id, "v1", FitSettings(w_palm=0, boxes=False))
        v = st.profile(p.id).version("v1")
        assert v.fit == FitSettings(w_palm=0, boxes=False) and body_fit_recipe(v, ref)["boxes"] is False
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


def test_d233_the_rack_reaches_the_calculation(tmp_path: Path, object_info: dict):
    """D233 (proto01_rig 02 §12): every value of the calculation is the settings' — the defaults body.py's constants; D232's switches read
    as weights; a weight, the figure's calibration, a limit, the solver, the checks, the sole and the person box each change what runs."""
    from loom2 import body as B
    from loom2.engine import graphs
    from loom2.recipes import Keypoints
    from test_graph_parity_d64 import _pin_review
    d, c = FitSettings(), FitSettings().calc()
    assert (c.palm_per_leg, c.toes_per_leg, c.ears_per_head, c.pull, c.arms_close, c.t_pose_deg, c.several_share, c.sole_max) == \
        (B.PALM_PER_LEG, B.TOES_PER_LEG, B.EARS_PER_HEAD, B.PULL, B.ARMS_CLOSE, B.T_POSE_DEG, B.SEVERAL_SHARE, B.SOLE_MAX)
    assert c.homes == B.DEFAULTS and {k: v for k, v in c.limits.items()} == B.HUMAN_LIMITS and c.weights == {m: 1.0 for m in c.weights}
    assert d.model_dump() == FitSettings.model_validate({"head": True, "palm": True}).model_dump()       # D232's switches, on: the defaults
    old = FitSettings.model_validate({"palm": False, "head": False, "toes": True})
    assert (old.w_palm, old.w_head, old.w_toes) == (0.0, 0.0, 1.0)
    person = fake_person(RATIOS)
    base, _ = fit_with(reference_ratios, person, Body(), d)
    heavy, rep = fit_with(reference_ratios, person, Body(), FitSettings(w_torso=0))
    assert "torso" not in rep and heavy != base
    big, _ = fit_with(reference_ratios, person, Body(), FitSettings(palm_per_leg=0.147 / 2))          # the figure's palm halved: the hands double
    assert big.hands == pytest.approx(min(base.hands * 2, Body.model_fields["hands"].metadata[1].le), rel=0.05)
    capped, _ = fit_with(reference_ratios, person, Body(), FitSettings(legs_max=0.8, legs_min=0.5))
    assert capped.legs <= 0.8 + 1e-6
    one, _ = fit_with(reference_ratios, person, Body(), FitSettings(iterations=10, max_step=0.02))     # ten small steps: not there yet
    assert one != base
    arms_in = {**person, "pose_keypoints_2d": list(person["pose_keypoints_2d"])}
    pk = arms_in["pose_keypoints_2d"]
    pk[4 * 3], pk[7 * 3] = pk[8 * 3] + 1.0, pk[11 * 3] - 1.0                                          # the wrists on the hips
    assert B.stance_note(arms_in, d.calc()) == "arms_close" and B.stance_note(arms_in, FitSettings(arms_close=0).calc()) is None
    two = [person, person]
    assert B.figures_in(two, d.calc()) == 2 and B.figures_in([person, {**person, "pose_keypoints_2d": [x * (0.6 if i % 3 == 2 else 1) for i, x in enumerate(person["pose_keypoints_2d"])]}], FitSettings(several_share=0.9).calc()) == 1
    box = [0, 0, 100, 2000, 0, 2000]
    pts = {"canvas": [1000, 2000], "pose": [[500, 100, 1]] + [[500, 1000, 1]] * 9 + [[480, 1800, 1], [0, 0, 0], [0, 0, 0], [520, 1800, 1]]}
    assert B.sole_of(pts, box, Body(), d.calc()) > 0 and B.sole_of(pts, box, Body(), FitSettings(sole=False).calc()) == 0.0
    assert B.sole_of(pts, box, Body(), FitSettings(sole_max=0.01).calc()) <= 0.01
    roster = _pin_review().full_roster(tmp_path)
    g = graphs.compile_recipe(Keypoints(asset_id="a", box_threshold=0.25, max_people=2), roster, object_info, 0, "loom2/j", inputs={"image": "0000.png"}).graph
    det = next(n for n in g.values() if n["class_type"] == "RTDETR_detect")["inputs"]
    assert (det["threshold"], det["max_detections"]) == (0.25, 2)
