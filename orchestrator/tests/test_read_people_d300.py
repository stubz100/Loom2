"""proto05 wave 3, 3b (D300): the people of a picture read as bodies — the job, what is kept with the picture, and the clay that begins from it.
The reading in fixtures/people_read.json is a real one."""
from __future__ import annotations

import json
import math
from pathlib import Path

import numpy as np
import pytest

from fake_comfy import people_glb
from test_redo_d295 import cast_of, done, ok, outline, rig  # noqa: F401

from loom2.cast import CastStore
from loom2.engine import graphs
from loom2.engine.contract import check_graph
from loom2.people import BONES, box_in, fov_of, skeletons
from loom2.recipes import ReadPeople
from loom2.roster import Roster
from loom2.stages import StageStore
from loom2.story import StoryStore

READ = json.loads((Path(__file__).resolve().parent / "fixtures" / "people_read.json").read_text(encoding="utf-8"))


@pytest.fixture
def body(rig):  # noqa: F811
    p = rig.tmp / "models" / "detection" / "sam_3d_body_dinov3_int8_convrot.safetensors"
    p.parent.mkdir(parents=True)
    p.write_bytes(b"x" * 16)
    return rig


def read(cl, picture, status="done", **how):
    return done(cl, ok(cl.post("/jobs", json={"recipe": {"kind": "read_people", "picture": picture, **how}}))["jobs"], status)[0]


def same(a, b, off=2e-3):
    """Where a bone is and how it is turned; a turn and its negative are the same."""
    return np.allclose(a[:3], b[:3], atol=off) and min(np.abs(np.array(a[3:]) - b[3:]).max(), np.abs(np.array(a[3:]) + b[3:]).max()) < off


def test_a_reading_is_the_bones_at_rest_and_of_each_person_as_they_are():
    rest, people = skeletons(people_glb(READ))
    assert set(rest) == set(BONES) and all(same(rest[k], READ["rest"][k]) for k in BONES)
    assert len(people) == 3 and all(same(p[k], w["now"][k]) for p, w in zip(people, READ["people"]) for k in BONES)
    for bad in (b"PK\x03\x04" + b"\0" * 40, b"glTF"):
        with pytest.raises(ValueError, match="not a GLB"):
            skeletons(bad)


def test_somebody_is_where_their_bones_are_in_the_picture():
    f = READ["lens_mm"] / 36
    for p in READ["people"]:
        assert np.allclose(box_in(p["now"], f, 16 / 9), p["box"], atol=2e-3)
    behind = {k: [*v[:2], 0.5, *v[3:]] for k, v in READ["people"][0]["now"].items()}
    assert box_in(behind, f, 16 / 9) is None


def test_the_lens_is_the_pictures_angle():
    assert fov_of(36.0, 1600, 900) == pytest.approx(math.degrees(2 * math.atan(9 / 32)))
    assert fov_of(None, 1600, 900) == pytest.approx(math.degrees(2 * math.atan(450 / math.hypot(1600, 900))))       # the model's own guess


def test_the_graph_is_the_engines_own(tmp_path, object_info):
    for rel in ("sam3/sam3.pt", "detection/sam_3d_body_dinov3_int8_convrot.safetensors"):
        p = tmp_path / "models" / rel
        p.parent.mkdir(parents=True)
        p.write_bytes(b"x" * 16)
    roster = Roster(tmp_path / "models").scan()
    c = graphs.build_read_people(ReadPeople(picture="a", words="child", most=3, threshold=0.4, hands=False), roster, "a.png", 33.0)
    assert not [x for x in check_graph(object_info, c.graph) if "sam3.pt" not in x and "a.png" not in x]
    assert c.graph["2"]["inputs"]["text"] == "child:3" and c.graph["5"]["inputs"]["threshold"] == 0.4 and c.graph["6"]["inputs"]["fov"] == 33.0 and c.graph["6"]["inputs"]["run_hand_refinement"] is False
    c.graph["7"]["inputs"]["format.mesh_style.bone_vis.bone_vis_color"] = "pink"                                     # a setting inside a setting inside a setting is checked too
    c.graph["7"]["inputs"]["format.mesh_style.bone_vis.size"] = 1
    said = " ".join(check_graph(object_info, c.graph))
    assert "bone_vis_color'='pink' not in enum" in said and "bone_vis.size' not accepted" in said


def test_a_picture_is_read_once_and_the_reading_stays_with_it(body):
    pic = body.picture()
    assert ok(body.get(f"/cast/pictures/{pic}"))["read"] is None
    job = read(body, pic, lens_mm=28.0)
    r = ok(body.get(f"/cast/pictures/{pic}"))["read"]
    assert job.result["read"] == 3 and len(r["people"]) == 3 and r["lens_mm"] == pytest.approx(28.0) and r["model_id"] == job.recipe["model_id"]
    assert np.allclose(r["people"][0]["box"], READ["people"][0]["box"], atol=3e-3)                                    # the same lens, the same shape: where they were
    assert not list((body.tmp / "state" / "engine_out").rglob("*.glb"))                                               # the large file is gone
    assert not [a for a in ok(body.get("/assets"))["items"] if a["kind"] == "mesh"]                                    # … and is not in the Bin
    read(body, pic)                                                                                                   # again, with the model's own guess of the lens
    assert ok(body.get(f"/cast/pictures/{pic}"))["read"]["lens_mm"] == pytest.approx(math.hypot(16, 9) / 16 * 36, abs=0.02)


def test_nobody_in_it_is_said_in_plain_words(body):
    body.fake.behaviour, body.fake.says = "error", "build_glb_skeletal: no valid tracks in pose_data"
    pic = body.picture()
    assert "nobody was found in the picture for “horse”" in read(body, pic, "failed", words="horse").error
    assert ok(body.get(f"/cast/pictures/{pic}"))["read"] is None


def _start(**p):
    return {"kind": "read", "pos": [0, 1.6, 2.5], "target": [0, 1.1, 0], "lens_mm": 28, "people": [{"member": None, "pos": [0.8, 0, 0.1], "yaw": -57, "joints": {"spine": [4, 0, 0]}, "extra": {"r_ankle": [3, 0, 0]}, "ground": 0.01}], **p}


def test_the_clay_begins_with_everybody_in_their_pose(body):
    p, _, pics, kids = cast_of(body, n=1)
    mara = {**_start()["people"][0], "member": p["id"], "pos": [-0.9, 0, -0.1], "yaw": 60, "size": 0.9}
    r = ok(body.post(f"/board/keyframes/{kids[0]}/clay", json={"start": _start(people=[mara, _start()["people"][0]])}))
    st = StageStore(body.svc.ws).get(r["arrangement"])
    assert [(o.name, o.profile_id, o.transform.pos, o.transform.rot[1]) for o in st.objects] == [("Mara", p["id"], [-0.9, 0, -0.1], 60), ("Person 2", None, [0.8, 0, 0.1], -57)]
    assert [o.transform.scale for o in st.objects] == [[0.9] * 3, [1.0] * 3]
    assert st.objects[0].pose.joints == {"spine": [4, 0, 0]} and st.objects[0].pose.extra == {"r_ankle": [3, 0, 0]} and st.objects[0].pose.ground == 0.01
    assert (st.cameras[0].pos, st.cameras[0].target, st.cameras[0].focal_mm) == ([0, 1.6, 2.5], [0, 1.1, 0], 28) and st.purpose == "keyframe" and r["begun"] == {"guessed": [], "left_out": []}
    assert body.post(f"/board/keyframes/{kids[0]}/clay", json={"start": _start(people=[{**mara, "member": "prf_nobody"}])}).status_code == 404
    assert body.post(f"/board/keyframes/{kids[0]}/clay", json={"start": _start(people=[])}).status_code == 422
    assert body.post(f"/board/keyframes/{kids[0]}/clay", json={"start": _start(people=[{**mara, "joints": {"spine": [1, 2]}}])}).status_code == 422


def test_a_thing_stands_where_its_outline_is_for_that_camera(body):
    p, _, pics, kids = cast_of(body, n=1)
    lamp = ok(body.post("/story/profiles", json={"name": "Lamp", "cls": "prop"}))
    store = CastStore(body.svc.ws)
    store.say(body.svc.catalogue.get(pics[0]), lamp["id"], "v1", outline((200, 100, 220, 140)))
    begun = ok(body.post(f"/board/keyframes/{kids[0]}/clay", json={"start": _start()}))["begun"]
    assert begun["left_out"] == [{"name": "Lamp", "why": "model"}]                                                    # nothing of it can stand there yet
    StoryStore(body.svc.ws).set_model(lamp["id"], "v1", body.picture(), None)
    ok(body.patch(f"/story/profiles/{lamp['id']}", json={"versions": [{"id": "v1", "height_m": 0.5}]}))

    def lamp_at(**cam):
        st = StageStore(body.svc.ws).get(ok(body.post(f"/board/keyframes/{kids[0]}/clay", json={"start": _start(**cam)}))["arrangement"])
        return st.objects[-1], np.array(st.cameras[0].pos)
    o, eye = lamp_at()
    assert o.name == "Lamp" and o.transform.pos[0] > 0.1 and o.transform.pos[2] < eye[2]                             # right of the middle, before the camera
    turned, eye2 = lamp_at(pos=[2.5, 1.6, 0])                                                                         # the same camera from the side: the lamp goes round with it
    assert np.allclose([-turned.transform.pos[2], turned.transform.pos[0] - eye2[0]], [o.transform.pos[0], o.transform.pos[2] - eye[2]], atol=5e-3)
