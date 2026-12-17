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
    assert [n.id for n in nodes] == ["keys", "clip"] and starters.output_of(nodes) == "clip"     # D250: one live node, no copies
    assert by["keys"].kind == "shot_keys" and by["keys"].props == {}
    clip = by["clip"]
    assert clip.kind == "picture_to_clip" and set(clip.inputs) == {"keys"} and clip.inputs["keys"].node == "keys"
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
    assert [n.id for n in nodes] == ["keys", "depth_sequence", "clip"]
    clip = by["clip"]
    assert clip.kind == "clip_from_depth" and clip.inputs["guide"].node == "depth_sequence" and clip.inputs["keys"].node == "keys" and "start" not in clip.inputs
    assert by["depth_sequence"].kind == "scene_sequence"                                       # D250 (KY4c): read live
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


def test_the_keys_merge_and_a_clip_starts_on_them():
    """D250: the keys sources merged (a shot key wins a frame a sketch key shares, said), a picture wired to a frame by hand over them; the
    start the key on frame 0; the recipe holds the later ones."""
    from loom2.nodegraph import Value
    from loom2.nodegraph.kinds import held_keys
    shot = Value(type="keys", meta={"keys": [{"frame": 0, "asset_id": "ast_k0", "source": "shot"}, {"frame": 56, "asset_id": "ast_k56", "source": "shot"}]})
    sketch = Value(type="keys", meta={"keys": [{"frame": 56, "asset_id": "ast_s56", "source": "sketch"}, {"frame": 90, "asset_id": "ast_s90", "source": "sketch"}]})
    hand = Value(type="picture", asset_id="ast_hand")
    held, notes = held_keys({"more_keys": sketch, "keys": shot, "key:90": hand})
    assert held == {0: "ast_k0", 56: "ast_k56", 90: "ast_hand"} and len(notes) == 1 and "frame 56: the shot key is held" in notes[0]
    k = KINDS["picture_to_clip"]
    p = k.props.model_validate({"frames": 113})
    prepared = {"start": held[0], "end": None, "keys": {f: a for f, a in held.items() if f > 0}}
    r = k.recipe(p, {}, prepared, "full")
    assert r["start_asset"] == "ast_k0" and [b["frame"] for b in r["beats"]] == [56, 90]
    from loom2.nodegraph.kinds import _start_of
    with pytest.raises(ValueError, match="wire a start picture, or keys with one on the first frame"):
        _start_of(None, {"keys": Value(type="keys", meta={"keys": [{"frame": 5, "asset_id": "a", "source": "shot"}]})}, {5: "a"})
