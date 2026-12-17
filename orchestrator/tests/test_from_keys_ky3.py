"""KY3 (D246, D241; proto04_keys): *From keys* — the shot's keys in its range as picture nodes, the first the clip's start, each later one held
at its frame counted from the range's start; without the clay's depth *Picture to clip* on a model that holds pictures (LTX-2.3's beats),
with it *Clip from depth* on the scene's depth sequence; a key's picture in use, else its sketch (a sketch key), else its clay; the words of
each gap joined on either clip (D245)."""
from __future__ import annotations

from pathlib import Path

import pytest

from loom2.models import registry
from loom2.nodegraph import KINDS, Ctx
from loom2.nodegraph import starters
from loom2.nodegraph.kinds import join_gap_words
from loom2.story import ShotKey, ShotKeyPicture, ShotVersion

CTX = Ctx(root=Path("."), backend=None)


def _v(**kw) -> ShotVersion:
    keys = [ShotKey(frame=10, passes={"clay": "ast_c10"}), ShotKey(frame=66, passes={"clay": "ast_c66"}, picture="ast_d66",
                                                                        pictures=[ShotKeyPicture(asset_id="ast_d66")]),
            ShotKey(frame=121, passes={"clay": "ast_c121", "sketch": "ast_s121"}, source="sketch"),
            ShotKey(frame=200, passes={"clay": "ast_out"})]                                     # outside the range
    return ShotVersion(id="v1", stage_id="stg_1", camera_id="cam_1", range={"start": 10, "end": 130}, keys=keys, **kw)


def test_from_keys_beats():
    nodes = starters.build(None, CTX, _v(), "from_keys", "she rises and points")
    by = {n.id: n for n in nodes}
    assert [n.id for n in nodes] == ["key_10", "key_66", "key_121", "clip"] and starters.output_of(nodes) == "clip"
    assert [by[f"key_{f}"].props["asset_id"] for f in (10, 66, 121)] == ["ast_c10", "ast_d66", "ast_s121"]   # clay · drawn · its sketch
    clip = by["clip"]
    assert clip.kind == "picture_to_clip" and clip.inputs["start"].node == "key_10"
    assert {k: r.node for k, r in clip.inputs.items() if k.startswith("key:")} == {"key:56": "key_66", "key:111": "key_121"}   # from the range's start
    beats = [s.id for s in registry.video_specs() if s.recipes.i2v and s.recipes.beats and registry.offered(s, "full")]
    assert clip.props["model_id"] in beats and clip.props["frames"] == 121 and clip.props["fps"] == 24
    assert clip.props["prompt_text"] == "she rises and points"
    p = KINDS["picture_to_clip"].props.model_validate({**clip.props, "gap_words": ["she rises", "", "she points"]})
    r = KINDS["picture_to_clip"].recipe(p, {}, {"start": "ast_c10", "keys": {56: "ast_d66", 111: "ast_s121"}}, "full")
    assert r["beats"] == [{"frame": 56, "asset_id": "ast_d66", "strength": 1.0}, {"frame": 111, "asset_id": "ast_s121", "strength": 1.0}]
    assert r["prompt_text"] == join_gap_words("she rises and points", ["she rises", "", "she points"])


def test_from_keys_with_the_clays_depth(monkeypatch: pytest.MonkeyPatch):
    monkeypatch.setattr(starters, "_stage_entry", lambda ws, v: {"camera_id": "cam_1", "guides": {"depth": {"asset_id": "ast_depth"}}})
    nodes = starters.build(None, CTX, _v(), "from_keys_depth", "she rises")
    by = {n.id: n for n in nodes}
    assert [n.id for n in nodes] == ["key_10", "key_66", "key_121", "depth_sequence", "clip"]
    clip = by["clip"]
    assert clip.kind == "clip_from_depth" and clip.inputs["guide"].node == "depth_sequence" and clip.inputs["start"].node == "key_10"
    assert sorted(k for k in clip.inputs if k.startswith("key:")) == ["key:111", "key:56"]
    assert clip.props["prompt"] == "she rises"
    assert KINDS["clip_from_depth"].props.model_validate({**clip.props, "gap_words": ["a", "b"]}).gap_words == ["a", "b"]
    monkeypatch.setattr(starters, "_stage_entry", lambda ws, v: {"camera_id": "cam_1"})
    with pytest.raises(ValueError, match="no depth sequence"):
        starters.build(None, CTX, _v(), "from_keys_depth")


def test_from_keys_needs_a_key_on_the_first_frame():
    with pytest.raises(ValueError, match="no keys in its range"):
        starters.build(None, CTX, ShotVersion(id="v1", stage_id="stg_1", camera_id="cam_1", range={"start": 0, "end": 50}), "from_keys")
    v = _v()
    v.keys[0].frame = 12
    with pytest.raises(ValueError, match="the first key is at frame 12"):
        starters.build(None, CTX, v, "from_keys")
