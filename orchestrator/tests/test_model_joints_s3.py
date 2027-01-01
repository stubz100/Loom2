"""S3 (D316, D317, .docs/proto05/20): the joints read from a 3D model. Somebody whose joints are known is seen from every side the way SDPose would
say it; the joints come back where they were, whoever lies; what a hand has set stays; and a 3D body brings its skeleton when it was asked to."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import numpy as np
import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.body import FINGERS, Body, ModelSkeleton  # noqa: E402
from loom2.model_joints import BODY, FEET, HAND, TALL_CM, aims, found, gather, kept, place, recipe_for, views, whole_body  # noqa: E402
from loom2.recipes import JointsHow  # noqa: E402
from loom2.story import ProfileVersion, SkeletonSettings, StoryStore  # noqa: E402
from loom2.tools.model_views import GROUND, Model, View, axes, draw, read  # noqa: E402
from seen_person import person, sides  # noqa: E402


HOW = JointsHow()
NAMES = [*(n for n in BODY if n != "neck_mid"), *FEET, *(f"{s}_{n}" for s in "rl" for n in HAND if n != "palm")]


def test_the_joints_come_back_where_they_were():
    p, seen = person(), views(HOW, "body", None)
    got = found(gather(seen, sides(seen, p), HOW.sure), HOW)
    assert len(seen) == 32 and set(NAMES) <= set(got)
    for n in NAMES:
        assert got[n][0] == pytest.approx(p[n], abs=1e-4), n
    assert got["r_wrist"][2] == 32 and got["r_index2"][2] == 16                                            # the hands are read in the closer pictures alone
    joints, lost = whole_body(got)
    assert lost == [] and len(ModelSkeleton(of="m", how="model", joints={j: list(x) for j, x in joints.items()}, nose_y=0.92).joints) == 73
    assert joints["r_wrist"][0] < 0 < joints["l_wrist"][0] and joints["root"] == pytest.approx((joints["r_hip"] + joints["l_hip"]) / 2)
    assert joints["spine"][1] < joints["waist"][1] < joints["chest"][1] < joints["neck"][1] < joints["head"][1]
    assert joints["r_ankle"][1] > joints["r_ball"][1] and joints["r_ball"][2] > joints["r_ankle"][2]


def test_a_side_that_takes_the_left_for_the_right_pulls_nobody_along():
    p, seen = person(), views(HOW, "body", None)
    told = sides(seen, p)
    other = {n: n.replace("r_", "#").replace("l_", "r_").replace("#", "l_") if n[:2] in ("r_", "l_") else n for n in p}
    for k in (3, 8, 13, 20, 27):                                                                            # seen from behind, one is easily mistaken
        told[k] = sides([seen[k]], {other[n]: x for n, x in p.items()})[0]
    got = found(gather(seen, told, HOW.sure), HOW)
    for n in ("r_wrist", "l_wrist", "r_elbow", "l_ankle", "r_hip"):
        assert np.linalg.norm(got[n][0] - p[n]) * TALL_CM < 0.3, n
    assert got["r_wrist"][2] <= 28


def test_what_no_side_saw_is_the_other_sides_and_said():
    p, seen = person(), views(HOW, "body", None)
    hidden = lambda v, n: n.startswith("l_") and n[2:] in ("elbow", "wrist") or n.startswith("l_") and any(f in n for f in (*FINGERS, "palm"))
    joints, lost = whole_body(found(gather(seen, sides(seen, p, hidden), HOW.sure), HOW))
    mid = (p["r_hip"][0] + p["l_hip"][0]) / 2
    assert lost == ["l_elbow", "l_wrist", "l_hand"] and joints["l_wrist"] == pytest.approx([2 * mid - p["r_wrist"][0], *p["r_wrist"][1:]], abs=1e-4)
    assert not any(j.startswith("l_index") for j in joints) and "r_index1" in joints
    robe = lambda v, n: n[2:] in ("toe", "small", "heel")
    joints, lost = whole_body(found(gather(seen, sides(seen, p, robe), HOW.sure), HOW))
    assert lost == ["r_ball", "l_ball"] and joints["r_toe"][2] > joints["r_ankle"][2] > joints["r_heel"][2]
    with pytest.raises(ValueError, match="no person was found"):
        whole_body(found(gather(seen, [{"people": []}] * 32, HOW.sure), HOW))
    with pytest.raises(ValueError, match="neither knee was seen"):
        whole_body(found(gather(seen, sides(seen, p, lambda v, n: n.endswith("knee")), HOW.sure), HOW))


def test_the_pictures_hold_what_is_read_in_them():
    """Both hands and the hips stand whole in the pictures of the upper half; and a point at a picture's edge is not believed: a reader puts there what
    lies outside (the first reading on the card had the hips 6 to 9 cm too high by it)."""
    p, seen = person(), views(HOW, "body", None)
    for v in seen[HOW.around:]:
        r, u, _ = axes(v.yaw, v.pitch)
        for n in ("r_hip", "l_hip", "r_middle_tip", "l_middle_tip", "nose"):
            d = (np.array(p[n]) - np.array(v.at)) / v.span
            assert max(abs(d @ r), abs(d @ u)) < 0.45, (v.name, n)
    close = JointsHow(upper_shows=0.4)
    seen = views(close, "body", None)
    told = sides(seen, p)
    for fr in told[close.around:]:
        for q in fr["people"]:
            for key in ("pose_keypoints_2d", "hand_left_keypoints_2d", "hand_right_keypoints_2d"):
                q[key] = [x if i % 3 == 2 else min(1020.0, max(4.0, x)) for i, x in enumerate(q[key])]
    got = found(gather(seen, told, close.sure), close)
    assert got["r_hip"][0] == pytest.approx(p["r_hip"], abs=1e-4)


def test_a_place_needs_three_sides():
    a = [(np.array([1.0, 0, 0]), 0.1, 0.9), (np.array([0, 1.0, 0]), 0.5, 0.9)]
    assert place(a * 2, 0.02) is None


def test_the_hands_are_looked_at_from_close_up():
    p, seen = person(), views(HOW, "body", None)
    aim = aims(found(gather(seen, sides(seen, p), HOW.sure), HOW))
    close = views(HOW, "hands", aim)
    assert len(close) == 24 and {v.name[:6] for v in close} == {"hand_r", "hand_l"} and close[0].span == pytest.approx(HOW.hand_view_cm / TALL_CM)
    assert np.linalg.norm(np.array(aim["r"]) - p["r_middle1"]) < 0.05
    got = found(gather(close, sides(close, p), HOW.sure), HOW)
    assert got["l_pinky_tip"][0] == pytest.approx(p["l_pinky_tip"], abs=1e-4) and "r_wrist" not in got        # the body is not read there
    only = {k: v for k, v in found(gather(seen, sides(seen, p), HOW.sure), HOW).items() if "_palm" not in k and not any(f in k for f in FINGERS)}
    assert aims(only)["r"][1] < p["r_wrist"][1]                                                             # no fingers seen: past the wrist, the way the forearm goes


def skeleton(of: str = "m", by_hand: tuple[str, ...] = (), **move: list[float]) -> ModelSkeleton:
    seen = views(HOW, "body", None)
    joints, _ = whole_body(found(gather(seen, sides(seen, person()), HOW.sure), HOW))
    return ModelSkeleton(of=of, how="model", joints={**{j: [round(float(c), 5) for c in x] for j, x in joints.items()}, **move}, by_hand=list(by_hand), nose_y=0.92)


def test_what_a_hand_has_set_stays():
    now = skeleton(by_hand=("r_elbow", "r_index1"), r_elbow=[-0.5, 0.5, 0], r_index1=[-0.6, 0.4, 0])
    new = {j: np.array(x) for j, x in skeleton().joints.items()}
    again = kept(now, "m", new, over_hand=False)
    assert again.joints["r_elbow"] == [-0.5, 0.5, 0] and again.by_hand == ["r_elbow", "r_index1"]
    over = kept(now, "m", new, over_hand=True)
    assert over.by_hand == [] and over.joints["r_elbow"] == skeleton().joints["r_elbow"]
    hands = kept(now, "m", new, over_hand=True, only={"r_index1"})                                          # the hands alone, over what was set there
    assert hands.by_hand == ["r_elbow"] and hands.joints["r_index1"] == skeleton().joints["r_index1"]
    new["nose"] = np.array([0, 0.9, 0.1])
    assert kept(now, "m", new, False).nose_y == 0.92 and kept(now, "another", new, False).nose_y == 0.9      # the same model, the same size


def a_block(path: Path) -> None:
    """A model with a nose to tell its front by: a column, two thin arms, a small block in front of its top."""
    from loom2.panorama import glb_write
    box = np.array([[x, y, z] for x in (-1, 1) for y in (-1, 1) for z in (-1, 1)], float) / 2
    faces = np.array([[0, 1, 3], [0, 3, 2], [4, 6, 7], [4, 7, 5], [0, 4, 5], [0, 5, 1], [2, 3, 7], [2, 7, 6], [0, 2, 6], [0, 6, 4], [1, 5, 7], [1, 7, 3]])
    pos, idx = [], []
    for at, size in (((0, 2.0, 0), (0.6, 4.0, 0.4)), ((1.0, 2.6, 0), (1.4, 0.3, 0.3)), ((0, 3.6, 0.35), (0.2, 0.2, 0.3))):      # one arm: its left
        idx.append(faces + 8 * len(pos))
        pos.append(box * size + at)
    glb_write(path, np.concatenate(pos), np.zeros((24, 2)), np.concatenate(idx), None)


def test_a_model_is_drawn_where_it_stands(tmp_path: Path):
    a_block(tmp_path / "m.glb")
    m = read(tmp_path / "m.glb")
    assert m.height == pytest.approx(4.0) and m.tri[..., 1].min() == pytest.approx(0) and m.tri[..., 1].max() == pytest.approx(1)
    assert abs(m.tri[..., 0].min() + m.tri[..., 0].max()) < 1e-6                                             # its middle at 0
    on = lambda v: (draw(m, v, 200) != GROUND).any(2)
    front = on(View("f", 0, 0, (0, 0.5, 0), 1.25))
    rows, cols = np.nonzero(front)
    assert abs(rows.min() - 20) <= 1 and abs(rows.max() - 179) <= 1                                          # 1 of 1.25 is four fifths of the picture
    assert front[75, :].nonzero()[0].max() > front[150, :].nonzero()[0].max() + 50                   # the arm at its left is to the right, from the front
    behind = on(View("b", 180, 0, (0, 0.5, 0), 1.25))
    assert behind[75, :].nonzero()[0].min() < behind[150, :].nonzero()[0].min() - 50
    left = on(View("l", 90, 0, (0, 0.5, 0), 1.25))
    nose = int((0.5 - (0.9 - 0.5) / 1.25) * 200)
    assert left[nose, :].nonzero()[0].min() < left[150, :].nonzero()[0].min() - 5                             # from its left it looks to the left
    assert isinstance(m, Model)


def test_how_it_is_read_is_kept_and_used():
    v = ProfileVersion(id="v1", group_id="g", shell_asset_id="ast_m", skeleton_how=SkeletonSettings(around=24, near_hands=True, after_model=False))
    r = recipe_for(v)
    assert r["around"] == 24 and r["near_hands"] and r["asset_id"] == "ast_m" and r["aim"] is None and "after_model" not in r
    with pytest.raises(ValueError, match="after the body"):
        recipe_for(v, "hands")
    v.body = Body(skeleton=skeleton("ast_m"))
    assert set(recipe_for(v, "hands")["aim"]) == {"r", "l"}
    with pytest.raises(ValueError, match="no 3D model yet"):
        recipe_for(ProfileVersion(id="v2", group_id="g"))


def test_the_routes(tmp_path: Path):
    from test_skeleton_bench_cs2 import _client
    app, cl = _client(tmp_path)
    with cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10})
        who = cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}).json()
        url = f"/story/profiles/{who['id']}/versions/v1/skeleton"
        assert "no 3D model yet" in cl.post(f"{url}/read").json()["detail"]
        assert cl.put(url, json={"start": skeleton().model_dump()}).status_code == 422                        # the joints are set in a 3D model
        ws, cat, _ = app.state.services.require_project()
        a_block(tmp_path / "m.glb")
        mesh = cat.ingest_file(tmp_path / "m.glb", kind="mesh", move=True, suite="story")
        store = StoryStore(ws)
        store.set_shell(who["id"], "v1", mesh.id, None)
        # begun from the sizes, a joint pulled, and back: never read, so there is nothing to go back to
        v = cl.put(url, json={"start": {"how": "picture", "joints": skeleton().joints, "nose_y": 0.92}}).json()["versions"][0]
        assert v["body"]["skeleton"]["of"] == mesh.id and v["body"]["skeleton"]["how"] == "picture"
        v = cl.put(url, json={"move": {"r_elbow": [-0.3, 0.6, 0]}}).json()["versions"][0]
        assert v["body"]["skeleton"]["by_hand"] == ["r_elbow"] and v["body"]["skeleton"]["joints"]["r_elbow"] == [-0.3, 0.6, 0]
        r = cl.put(url, json={"back": ["r_elbow"]})
        assert r.status_code == 422 and "never read" in r.json()["detail"]
        assert cl.put(url, json={"move": {"r_wing": [0, 0, 0]}}).status_code == 422                            # no such joint
        # read: what a hand has set stays, and can go back to what was read
        joints = {j: np.array(x) for j, x in skeleton().joints.items()}
        store.set_model_joints(who["id"], "v1", mesh.id, joints, None, {"at": "1", "off_cm": {"r_elbow": 0.4}, "sides": {"r_elbow": 30}, "lost": []})
        s = cl.get(f"/story/profiles/{who['id']}").json()["versions"][0]["body"]["skeleton"]
        assert s["how"] == "model" and s["joints"]["r_elbow"] == [-0.3, 0.6, 0] and s["by_hand"] == ["r_elbow"]
        v = cl.put(url, json={"back": []}).json()["versions"][0]
        assert v["body"]["skeleton"]["by_hand"] == [] and v["body"]["skeleton"]["joints"]["r_elbow"] == skeleton().joints["r_elbow"] and v["skeleton_read"]["off_cm"]["r_elbow"] == 0.4
        # the settings, and the two readings as jobs of their own
        assert cl.put(f"{url}-settings", json={"around": 20, "after_model": False}).json()["versions"][0]["skeleton_how"]["around"] == 20
        for step in ("body", "hands"):
            r = cl.post(f"{url}/read?step={step}")
            assert r.status_code == 200, r.text
            job = next(j for j in cl.get("/jobs").json()["items"] if j["id"] == r.json()["job_id"])
            assert job["recipe"]["kind"] == "model_joints" and job["recipe"]["step"] == step and job["recipe"]["around"] == 20
            assert job["origin"]["surface"] == "model_joints" and job["origin"]["payload"] == {"version": "v1"} and bool(job["recipe"]["aim"]) is (step == "hands")
        # a fit of the sizes leaves the joints alone; taken out, they are gone, and once more changes nothing
        store.set_fitted_body(who["id"], "v1", Body.model_validate({**v["body"], "torso": 1.1}), "ast_ref", {}, None)
        assert cl.get(f"/story/profiles/{who['id']}").json()["versions"][0]["body"]["skeleton"] is not None
        assert cl.delete(url).json()["versions"][0]["body"]["skeleton"] is None and cl.delete(url).status_code == 200
        prop = cl.post("/story/profiles", json={"name": "Box", "cls": "prop"}).json()
        assert cl.post(f"/story/profiles/{prop['id']}/versions/v1/skeleton/read").status_code == 422           # a thing has none yet


@pytest.mark.parametrize("asked", [True, False])
async def test_a_3d_body_brings_its_skeleton_when_it_was_asked_to(tmp_path: Path, object_info: dict, monkeypatch, asked: bool):
    """The whole path: the 3D body is made, its sides are drawn, the reader answers, and the joints stand on the version; then the hands from close up."""
    import test_lifecycle
    from loom2.groups import GroupStore
    from loom2.story import shell_origin
    from PIL import Image
    from test_graph_parity_d64 import _pin_review
    monkeypatch.setattr(test_lifecycle, "_tree", lambda root: _pin_review().full_roster(root))
    a_block(tmp_path / "m.glb")
    rig = test_lifecycle.Rig(tmp_path, object_info)
    rig.fake.glb_for = lambda graph: (tmp_path / "m.glb").read_bytes()
    asked_for: list[int] = []

    def answer(graph: dict) -> list[dict]:
        job = next(j for j in rig.queue.jobs.values() if j.status == "running")
        seen = views(JointsHow.model_validate({k: x for k, x in job.recipe.items() if k in JointsHow.model_fields}), job.recipe["step"], job.recipe["aim"])
        asked_for.append(len(seen))
        return sides(seen, person())
    rig.fake.read_sides = answer
    try:
        Image.new("RGB", (96, 64), (120, 120, 120)).save(tmp_path / "mara.png")
        ref = rig.catalogue.ingest_file(tmp_path / "mara.png", kind="image", move=False, suite="story")
        store = StoryStore(rig.ws)
        who = store.create_profile("Mara", "character", GroupStore(rig.ws, rig.catalogue))
        store.set_skeleton_how(who.id, "v1", SkeletonSettings(around=8, upper=8, px=512, near_hands=True))
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "image_to_mesh", "asset_id": ref.id}, origin=shell_origin(who.id, who.current, ref.id, skeleton=asked))[0]
        j = await rig.wait(job.id, timeout=60)
        assert j.status == "done", (j.error, j.log_tail[-5:])
        v = store.profile(who.id).version()
        assert v.shell_asset_id == j.result["asset_ids"][0]
        if not asked:
            assert "next_job_id" not in j.result and v.body is None or v.body.skeleton is None
            return
        body = await rig.wait(j.result["next_job_id"], timeout=60)
        assert body.status == "done", (body.error, body.log_tail[-5:])
        hands = await rig.wait(body.result["next_job_id"], timeout=60)
        assert hands.status == "done", (hands.error, hands.log_tail[-5:])
        assert asked_for == [16, 24]
        v = store.profile(who.id).version()
        s, p = v.body.skeleton, person()
        assert s.of == v.shell_asset_id and s.how == "model" and len(s.joints) == 73 and s.by_hand == []
        for n in ("r_wrist", "l_wrist", "r_index_tip", "l_pinky1", "l_toe"):
            assert s.joints[n] == pytest.approx(p[n], abs=2e-4), n
        assert v.skeleton_read["of"] == s.of and v.skeleton_read["sides"]["r_index1"] == 12 and v.skeleton_read["lost"] == []
        assert json.loads(json.dumps(v.skeleton_read))["joints"]["nose"] == s.joints["nose"]
    finally:
        await rig.close()
