"""KY6 (D278, E91): H3 as *From keys*' third model — every later key a MiniMaxH3AddGuide at its frame, chained on the conditioning and without a
strength; the clip long enough for its last key; what the clip runs at, and what the model does not use, said in the plan; LTX still the default."""
from __future__ import annotations

from pathlib import Path

import pytest

from loom2.engine.graphs import CompileError, compile_recipe
from loom2.models import registry
from loom2.nodegraph import KINDS, Ctx, Value, starters
from loom2.nodegraph.compile import plan
from loom2.nodegraph.kinds import clip_frames, clip_told
from loom2.nodegraph.model import Graph, Node, Ref
from loom2.recipes import I2V, Beat
from test_from_keys_ky3 import _v
from test_graph_parity_d64 import _pin_review

H3 = next(s.id for s in registry.video_specs() if s.graph == "minimax_h3")
LTX = next(s.id for s in registry.video_specs() if s.graph == "ltx23")
WAN = registry.default_model("i2v")
START, K1, K2 = "alley-rain_s20261004.png", "captain-cabin_s20261004.png", "alley-rain_s20261004.png"
CLIP = KINDS["picture_to_clip"]


@pytest.fixture(scope="module")
def roster(tmp_path_factory):
    return _pin_review().full_roster(tmp_path_factory.mktemp("roster"))


def _guides(c) -> list[dict]:
    return [c.graph[k]["inputs"] for k in sorted(c.graph) if c.graph[k]["class_type"] == "MiniMaxH3AddGuide"]


def _props(**kw):
    return CLIP.props.model_validate({"model_id": H3, "prompt_text": "she rises", "frames": 124, "fps": 24, "width": 1024, "height": 576, **kw})


def _recipe(p, keys: dict[int, str], **prepared) -> dict:
    return CLIP.recipe(p, {}, {"start": "a", "end": None, "keys": keys, **prepared}, "full")


def test_each_later_key_is_a_guide_at_its_frame(roster, object_info):
    r = I2V(model_id=H3, start_asset="a", prompt_text="she rises", frames=124, fps=24, width=1024, height=576,
            beats=[Beat(frame=56, asset_id="k1", strength=0.4), Beat(frame=112, asset_id="k2")])
    c = compile_recipe(r, roster, object_info, 7, "x", inputs={"start": START, "beats": {"k1": K1, "k2": K2}})
    assert c.problems == [], c.problems                                          # every node and input is the pinned engine's
    first, second = _guides(c)
    assert (first["frame_idx"], second["frame_idx"]) == (56, 112)
    assert first["positive"] == ["7", 0] and c.graph[second["positive"][0]]["inputs"] is first   # chained: one adds to the other
    assert first["latent"] == second["latent"] == ["7", 1] and "strength" not in first
    guider = next(n for n in c.graph.values() if n["class_type"] == "BasicGuider")
    assert c.graph[guider["inputs"]["conditioning"][0]]["inputs"] is second
    for g in (first, second):                                                    # cut to the clip's shape, as the start is
        scale = c.graph[g["image"][0]]
        assert scale["class_type"] == "ImageScale" and (scale["inputs"]["width"], scale["inputs"]["height"], scale["inputs"]["crop"]) == (1024, 576, "center")


def test_an_end_picture_beside_keys_is_the_last_guide(roster, object_info):
    r = I2V(model_id=H3, start_asset="a", end_asset="b", frames=124, fps=24, width=864, height=480, beats=[Beat(frame=56, asset_id="k1")])
    c = compile_recipe(r, roster, object_info, 7, "x", inputs={"start": START, "end": K2, "beats": {"k1": K1}})
    assert c.problems == [] and [g["frame_idx"] for g in _guides(c)] == [56, 123]
    assert "last_frame" not in next(n for n in c.graph.values() if n["class_type"] == "MiniMaxH3ImageToVideo")["inputs"]
    alone = compile_recipe(r.model_copy(update={"beats": []}), roster, object_info, 7, "x", inputs={"start": START, "end": K2})
    assert not _guides(alone) and "last_frame" in next(n for n in alone.graph.values() if n["class_type"] == "MiniMaxH3ImageToVideo")["inputs"]   # as E64 measured it
    with pytest.raises(CompileError, match="was not uploaded"):
        compile_recipe(r, roster, object_info, 7, "x", inputs={"start": START, "end": K2})


def test_the_clip_reaches_its_last_key():
    """A 121-frame shot on H3 would snap down to 107 and pull the key at 120 onto frame 106."""
    assert clip_frames(_props(frames=121), [56, 120]) == 124
    assert clip_frames(_props(frames=121), [56, 100]) == 121                     # snapped down to 107 as before: no key is cut off
    assert clip_frames(_props(frames=124), [123]) == 124 and clip_frames(_props(frames=121), []) == 121
    assert clip_frames(_props(frames=257), [250]) == 257                          # the next length is past the longest a clip may ask
    assert clip_frames(_props(model_id=LTX, frames=121), [120]) == 121 and clip_frames(_props(model_id=LTX, frames=120), [119]) == 121
    r = _recipe(_props(frames=121), {56: "k1", 120: "k2"}, strengths={56: 0.4})
    assert r["frames"] == 124 and r["beats"] == [{"frame": 56, "asset_id": "k1", "strength": 1.0}, {"frame": 120, "asset_id": "k2", "strength": 1.0}]
    ltx = _recipe(_props(model_id=LTX, frames=121, key_strength=0.8), {56: "k1", 120: "k2"}, strengths={56: 0.4})
    assert [b["strength"] for b in ltx["beats"]] == [0.4, 0.8]                    # LTX: each key's own, else the node's (D252)


def test_the_plan_says_what_runs():
    p = _props(frames=121, fps=25, width=1000, height=576)
    said = clip_told(p, _recipe(p, {120: "k"}))
    assert said["runs"] == {"model": "H3", "width": 992, "height": 576, "frames": 124, "fps": 24, "seconds": 5.17, "steps": 8}
    assert [n.split(" (")[0] for n in said["notes"][:3]] == ["124 frames", "24 fps", "992×576"] and "strengths are not used" in said["notes"][3] and len(said["notes"]) == 4
    long = _props(frames=243)
    assert any("jumps" in n for n in clip_told(long, _recipe(long, {200: "k"}))["notes"])
    plain = _props()
    assert clip_told(plain, _recipe(plain, {}))["notes"] == []                    # nothing differs from what was asked: nothing said
    with pytest.raises(ValueError, match="pixels on this card"):
        clip_told(_props(width=1280, height=720), _recipe(_props(width=1280, height=720), {}))
    wan = _props(model_id=WAN, frames=81, fps=16, width=832, height=480)
    with pytest.raises(ValueError, match=r"holds no pictures at frames.*LTX.*H3"):
        clip_told(wan, _recipe(wan, {40: "k"}))


def test_the_plan_of_a_graph(monkeypatch: pytest.MonkeyPatch):
    """The plan carries it to Draft; a clip the model refuses says why and is not estimated."""
    keys = Value(type="keys", meta={"keys": [{"frame": 0, "asset_id": "ast_0", "source": "shot"}, {"frame": 120, "asset_id": "ast_1", "source": "shot", "strength": 0.4}]})
    kind = KINDS["shot_keys"]
    monkeypatch.setitem(KINDS, "shot_keys", type(kind)(**{**kind.__dict__, "dry": lambda ctx, p, i: {"out": keys}, "salt": lambda ctx, p: "s"}))
    asked: list[dict] = []
    ctx = Ctx(root=Path("."), backend=None, estimate=lambda r: asked.append(r) or {"seconds": 240.0, "vram_gb": 10.0})

    def told(**props):
        g = Graph(id="grf_1", name="g", nodes=[Node(id="keys", kind="shot_keys"),
                                               Node(id="clip", kind="picture_to_clip", props={"frames": 121, "fps": 24, "width": 1024, "height": 576, **props}, inputs={"keys": Ref(node="keys")})])
        return next(x for x in plan(g, ctx, costs=True) if x.node.id == "clip")
    h3 = told(model_id=H3)
    assert h3.extra["runs"]["frames"] == 124 and h3.extra["held"] == [120] and h3.cost["seconds"] == 240.0 and h3.why is None
    assert asked[-1]["frames"] == 124 and asked[-1]["beats"] == [{"frame": 120, "asset_id": "ast_plan", "strength": 1.0}]
    n = len(asked)
    big = told(model_id=H3, width=1280, height=720)
    assert "pixels on this card" in big.why and big.cost is None and len(asked) == n


def test_from_keys_starts_on_ltx(monkeypatch: pytest.MonkeyPatch):
    """D193: H3 waits for a licence confirmation — it is picked on the node, never what *From keys* starts with; a form kept on H3 keeps it."""
    clip = next(n for n in starters.build(None, Ctx(root=Path("."), backend=None), _v(), "from_keys", "w") if n.id == "clip")
    assert clip.props["model_id"] == LTX
    monkeypatch.setattr(starters, "_kept_i2v", lambda settings, words: {"prompt_text": "w", "model_id": H3})
    clip = next(n for n in starters.build(None, Ctx(root=Path("."), backend=None), _v(), "from_keys", "w") if n.id == "clip")
    assert clip.props["model_id"] == H3
