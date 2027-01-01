"""S3b (D315, .docs/proto05/21): the models that follow a clay's movement — each what it can, with the settings it has; Wan Fun Control and Wan
Animate by the poses of several people, from the clip's first picture; clips made before ask for what they asked for."""
from __future__ import annotations

import json

import pytest
from test_board_movement_d304 import clay, draw, edit  # noqa: F401 (the fixture)
from test_board_shots_d304 import rig  # noqa: F401 (the fixture)
from test_board_ways_d304 import make, node, planned, shot, way  # noqa: F401 (the fixture)

from loom2.engine.graphs import CompileError, FieldError, build_i2v, i2v_params
from loom2.models import registry
from loom2.nodegraph import kinds
from loom2.nodegraph.model import Node
from loom2.recipes import I2V

FUN, ANIMATE, LTX, LTX25, WAN = "wan22-fun-control-high-fp8", "wan22-animate-fp8", "ltx23-distilled-fp8", "ltx25-distilled-bf16", "wan22-i2v-high-fp8"


class AllThere:
    def require(self, rid: str):
        return None, rid


def graph(**r) -> dict:
    rec = I2V.model_validate({"model_id": FUN, "start_asset": "a", "prompt_text": "they talk", "frames": 81, **r})
    return build_i2v(rec, AllThere(), 7, "out", "start.png", "end.png" if rec.end_asset else None, guide_name="clay.mp4" if rec.guide else None).graph  # type: ignore[arg-type]


def of(g: dict, cls: str) -> list[dict]:
    return [n["inputs"] for n in g.values() if n["class_type"] == cls]


def test_who_follows_what_and_who_comes_first():
    assert [s.id for s in registry.following_specs("pose")] == [FUN, ANIMATE, LTX, LTX25]
    assert [s.id for s in registry.following_specs("depth")] == [LTX, FUN]
    assert kinds.guided_spec(None, "full", "pose").id == FUN and kinds.guided_spec(None, "full").id == LTX
    with pytest.raises(ValueError, match="Animate does not follow the clay's depth: pick one that does"):
        kinds.guided_spec(ANIMATE, "full", "depth")
    assert FUN not in {s.id for s in registry.video_specs()}                                          # it is offered only where there is a drawing


def test_fun_control_reads_the_drawing_from_its_first_picture():
    g = graph(guide={"asset_id": "b", "kind": "pose"})
    [c] = of(g, "Wan22FunControlToVideo")
    assert c["length"] == 81 and (c["width"], c["height"]) == (832, 480) and "start_image" not in c
    assert g[c["ref_image"][0]]["class_type"] == "ImageScale" and g[g[c["control_video"][0]]["inputs"]["video"][0]]["inputs"]["file"] == "clay.mp4"
    assert [x["strength_model"] for x in of(g, "LoraLoaderModelOnly")] == [1.0, 1.0] and {x["shift"] for x in of(g, "ModelSamplingSD3")} == {8.0}
    own = graph(guide={"asset_id": "b", "kind": "pose"}, lora_high_strength=0.6, lora_low=False, steps=8, split=3, cfg=2.0, cfg_low=1.5, shift=5.0)
    assert [x["strength_model"] for x in of(own, "LoraLoaderModelOnly")] == [0.6]
    assert [(x["cfg"], x["start_at_step"], x["end_at_step"]) for x in of(own, "KSamplerAdvanced")] == [(2.0, 0, 3), (1.5, 3, 10000)]


def test_what_it_cannot_do_is_said():
    for r, what in (({}, "give it one"), ({"guide": {"asset_id": "b"}, "end_asset": "c"}, "no end picture"), ({"model_id": WAN, "guide": {"asset_id": "b"}}, "does not follow a clay's depth")):
        with pytest.raises(CompileError, match=what):
            graph(**r)
    for r in ({"model_id": LTX, "lora_high_strength": 0.5}, {"model_id": WAN, "turbo_strength": 0.5}):
        with pytest.raises(FieldError):
            i2v_params(I2V.model_validate({"start_asset": "a", **r}))


def test_wans_quick_lora_as_it_was_until_it_is_set():
    assert [x["strength_model"] for x in of(graph(model_id=WAN), "LoraLoaderModelOnly")] == [0.7, 1.0]
    assert [x["strength_model"] for x in of(graph(model_id=WAN, lora_high_strength=1.0, lora_low_strength=0.5), "LoraLoaderModelOnly")] == [1.0, 0.5]


def test_a_clip_made_before_keeps_its_fingerprint():
    was = {"prompt": "x", "model_id": LTX, "width": 1024, "height": 576, "seed": 3}
    assert not set(json.loads(kinds.props_key(Node(id="c", kind="clip_from_depth", props=was)))) & {*kinds.WAN_SETS, *kinds.ANIMATE_SETS, "loras"}
    assert not set(json.loads(kinds.props_key(Node(id="p", kind="picture_to_clip", props={"prompt_text": "x"})))) & {*kinds.STRENGTHS, "start_fit"}
    assert "lora_high_strength" in json.loads(kinds.props_key(Node(id="p", kind="picture_to_clip", props={"prompt_text": "x", "lora_high_strength": 0.5})))


def follows_poses(cl, gid: str, nid: str, **props) -> dict:
    def change(n):
        n["movement"]["props"] = {"sequence": "pose"}
        n[nid]["props"].update(props)
    edit(cl, gid, change)
    return planned(cl, gid)[nid]


def test_along_the_poses_it_holds_the_first_keyframe_and_gets_a_drawing_of_its_size(clay):  # noqa: F811
    gid, nid = way(clay, way="clay")
    p = follows_poses(clay, gid, nid, model_id=FUN, width=832, height=480, strength=0.4, cfg_low=1.5, turbo_strength=0.5)
    runs = p["runs"]
    assert (runs["frames"], runs["fps"], runs["width"], runs["height"]) == (49, 16, 832, 480) and p["held"] == []          # 3 s at the rate Wan was made for
    assert {k: runs["drawn"][k] for k in ("kind", "frames", "fps", "height")} == {"kind": "pose", "frames": 49, "fps": 16, "height": 480}
    film = draw(clay, clay.scene, runs, kind="pose")
    make(clay, nid, 1)
    r = clay.asked[0]
    assert r["guide"] == {"asset_id": film, "kind": "pose", "strength": 1.0}                           # it has no such strength: nothing else is recorded
    assert "beats" not in r and r["cfg_low"] == 1.5 and "turbo_strength" not in r and "start_fit" not in r
    large = follows_poses(clay, gid, nid, width=1280, height=720)["runs"]["drawn"]
    assert large["owed"] == "size" and large["height"] == 720


def test_animate_begins_with_the_whole_first_picture(clay):  # noqa: F811
    gid, nid = way(clay, way="clay")
    p = follows_poses(clay, gid, nid, model_id=ANIMATE, width=832, height=480, turbo_strength=0.8, cfg_low=1.5)
    draw(clay, clay.scene, p["runs"], kind="pose")
    make(clay, nid, 1)
    r = clay.asked[0]
    assert r["start_fit"] == "crop" and r["turbo_strength"] == 0.8 and "cfg_low" not in r
    g = graph(**{k: v for k, v in r.items() if k != "kind"})
    assert [x["strength_model"] for x in of(g, "LoraLoaderModelOnly")] == [0.8] and len(of(g, "WanAnimateToVideo")) == 1


def test_the_page_is_told_who_follows(clay):  # noqa: F811
    i2v = clay.get("/capabilities").json()["i2v"]
    assert {FUN, ANIMATE, LTX, LTX25} == set(i2v["along"]) and FUN not in i2v["models"]
    assert i2v["along"][FUN]["recipes"]["follows"] == {"pose": 0, "depth": 1} and i2v["along"][ANIMATE]["recipes"]["follows"] == {"pose": 1}
