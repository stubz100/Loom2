"""K5d (proto03 15, D212): the sketch pass and its reader. A picture that says it is a sketch pass (its record's `pass`) is read by Redraw as
E81 read it — the compiled job equals E81's Klein job for the same picture; a clay pass still goes the Stage shot's way; the still it makes
is no longer a pass; another model is refused by name; the *From a sketch* starter wires the sketch pass → Redraw → Picture to clip."""
from __future__ import annotations

import importlib.util
import sys
from pathlib import Path

import pytest

from loom2.engine import graphs
from loom2.nodegraph import KINDS, Ctx, Value
from loom2.nodegraph import starters
from loom2.recipes import STAGE_PASSES, parse_recipe, stage_models
from loom2.story import ShotVersion
from test_edit_refs_d152 import _roster

REPO = Path(__file__).resolve().parents[2]
SKETCH = {"id": "ast_sketch", "kind": "image", "w": 848, "h": 480, "path": "sketch.png",
          "params": {"stage_id": "stg_board", "camera_id": "cam_1", "pass": "sketch", "size": {"w": 848, "h": 480}}}
CLAY = {**SKETCH, "id": "ast_clay", "params": {**SKETCH["params"], "pass": "clay"}}


class Assets:
    def asset_record(self, aid: str) -> dict:
        return {"ast_sketch": SKETCH, "ast_clay": CLAY}[aid]

    def import_file(self, path: Path) -> dict:
        raise AssertionError("a Bin asset is not imported again")


CTX = Ctx(root=Path("."), backend=Assets())


def _e81():
    sys.path.insert(0, str(REPO / "engine" / "spikes"))
    spec = importlib.util.spec_from_file_location("e81_scribble", REPO / "engine" / "spikes" / "e81_scribble.py")
    mod = importlib.util.module_from_spec(spec)
    assert spec.loader is not None
    spec.loader.exec_module(mod)
    return mod


def _pic(aid: str) -> Value:
    k = KINDS["picture_asset"]
    return k.make(CTX, k.props.model_validate({"asset_id": aid}), {}, Path("."))[0]["out"]


def _redraw(props: dict, aid: str) -> dict:
    k = KINDS["redraw"]
    p = k.props.model_validate(props)
    ins = {"picture": _pic(aid)}
    return k.recipe(p, ins, k.prepare(CTX, p, ins, Path(".")), "full")


def test_redraw_reads_a_sketch_pass_as_e81_did(object_info: dict):
    e81 = _e81()
    words = e81.WORDS["board"]
    theirs = e81.reader_recipe("klein", "ast_sketch", words, 1)
    assert _pic("ast_sketch").meta["pass"] == "sketch"                                   # the picture says what it is
    mine = _redraw({"prompt": words, "width": e81.W, "height": e81.H, "seed": 1}, "ast_sketch")
    assert parse_recipe(mine).model_dump() == parse_recipe(theirs).model_dump()            # the same recipe as the queue parses it
    roster = _roster()
    a = graphs.compile_recipe(parse_recipe(mine), roster, object_info, 1, "loom2/t", ref_files={"ast_sketch": "sketch.png"})
    b = graphs.compile_recipe(parse_recipe(theirs), roster, object_info, 1, "loom2/t", ref_files={"ast_sketch": "sketch.png"})
    assert a.graph == b.graph and a.serialized_prompt == b.serialized_prompt                # the compiled job: E81's Klein job
    assert a.serialized_prompt.startswith(graphs.STAGE_SKETCH_LEAD) and graphs.STAGE_SKETCH_LEAD == e81.LEAD


def test_a_clay_pass_is_still_a_stage_shot_and_other_readers_are_refused():
    clay = _redraw({"prompt": "a street"}, "ast_clay")
    assert clay["kind"] == "stage_shot" and clay["passes"] == {"clay": "ast_clay"}
    sk = _redraw({"prompt": ""}, "ast_sketch")                                            # no words: the lead alone, the still's size
    assert (sk["prompt_text"], sk["width"], sk["height"]) == (graphs.STAGE_SKETCH_LEAD, 1280, 720)
    deck = _redraw({"prompt": "x", "refs": [{"asset_id": "ast_hero", "note": "the hero"}]}, "ast_sketch")
    assert [r["asset_id"] for r in deck["refs"]] == ["ast_sketch", "ast_hero"]             # image 1 the sketch, the deck after it
    other = next(s.id for s in stage_models("clay") if s.id != deck["model_id"])
    with pytest.raises(ValueError, match="D212"):
        _redraw({"prompt": "x", "model_id": other}, "ast_sketch")
    for clay_only in ({"people": "none"}, {"mentions": [{"figure": "obj_1", "profile_id": "prf_1"}]}):   # T8: a setting the job would not run is named
        with pytest.raises(ValueError, match="read as drawn"):
            _redraw({"prompt": "x", **clay_only}, "ast_sketch")
    k = KINDS["redraw"]
    p = k.props.model_validate({"prompt": "x"})
    out, _ = k.land(Ctx(root=Path("."), backend=None), p, {"picture": _pic("ast_sketch")}, {"result": {"asset_ids": ["ast_made"]}, "seed": 7}, Path("."))
    assert "pass" not in out["out"].meta and out["out"].meta["stage_id"] == "stg_board"   # the still is no longer a pass: a Redraw after it reads it as a still


def test_the_sketch_is_a_pass_and_a_scene_pass():
    assert "sketch" in STAGE_PASSES
    assert KINDS["scene_pass"].props.model_validate({"final_id": "fin_x", "layer": "plate", "pass": "sketch"}).name == "sketch"


def test_from_a_sketch(monkeypatch: pytest.MonkeyPatch):
    v = ShotVersion(id="v1", stage_id="stg_board", camera_id="cam_1", words="three people walk towards the camera")
    monkeypatch.setattr(starters, "_stage_entry", lambda ws, v: {"camera_id": "cam_1", "assets": {"clay": "ast_clay", "sketch": "ast_sketch"}})
    nodes = starters.build(None, CTX, v, "from_sketch", v.words)              # the route passes the version's words
    by = {n.id: n for n in nodes}
    assert [n.id for n in nodes] == ["sketch_pass", "still", "clip"] and starters.output_of(nodes) == "clip"
    assert by["sketch_pass"].props == {"asset_id": "ast_sketch"} and by["still"].inputs["picture"].node == "sketch_pass"
    assert by["still"].props["prompt"] == v.words and by["clip"].inputs["start"].node == "still" and by["clip"].props["prompt_text"] == v.words
    assert _redraw(by["still"].props, "ast_sketch")["kind"] == "t2i"
    monkeypatch.setattr(starters, "_stage_entry", lambda ws, v: {"camera_id": "cam_1", "assets": {"clay": "ast_clay"}})
    with pytest.raises(ValueError, match="no sketch pass"):
        starters.build(None, CTX, v, "from_sketch")
