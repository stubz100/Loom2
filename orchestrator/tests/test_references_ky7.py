"""KY7 (D278, E91): Clip from references — a clip of who and what up to nine pictures show, named in its words, on MiniMax H3's reference model and
no start picture: the engine's own graph, the words the model reads, what it refuses, and the clip it leaves."""
from __future__ import annotations

import pytest

from loom2.engine.graphs import CompileError, FieldError, compile_recipe, estimate_i2v_seconds, i2v_params
from loom2.models import registry
import loom2.nodegraph.kinds as K
from loom2.nodegraph import KINDS, Ctx, starters
from loom2.nodegraph.compile import plan
from loom2.nodegraph.kinds import reference_words
from loom2.nodegraph.model import Graph, Node
from loom2.recipes import I2V, Beat, ClipReference
from test_from_keys_ky3 import _v
from test_graph_parity_d64 import _pin_review

REF = registry.reference_specs()[0].id
H3 = next(s.id for s in registry.video_specs() if s.graph == "minimax_h3")
WAN = registry.default_model("i2v")
KIND = KINDS["clip_from_references"]
A, B = "alley-rain_s20261004.png", "captain-cabin_s20261004.png"


@pytest.fixture(scope="module")
def roster(tmp_path_factory):
    return _pin_review().full_roster(tmp_path_factory.mktemp("roster"))


def _props(**kw):
    return KIND.props.model_validate({"pictures": [{"asset_id": "a", "name": "the woman"}, {"asset_id": "b", "name": "the bookshop"}], "prompt_text": "She reads by the window", **kw})


def _clip(**kw) -> I2V:
    return I2V(**{"model_id": REF, "references": [ClipReference(asset_id="a"), ClipReference(asset_id="b")], "prompt_text": "w", "frames": 124, "fps": 24, "width": 864, "height": 480, **kw})


def _one(c, cls: str) -> dict:
    return next(n for n in c.graph.values() if n["class_type"] == cls)["inputs"]


def test_the_graph_is_the_reference_nodes(roster, object_info):
    c = compile_recipe(_clip(), roster, object_info, 7, "x", inputs={"start": "", "references": [A, B]})
    assert c.problems == [], c.problems                                          # every node and input is the pinned engine's
    n = _one(c, "MiniMaxH3ReferenceToVideo")
    assert [c.graph[n[f"ref_images.ref_image_{i}"][0]]["inputs"]["image"] for i in (0, 1)] == [A, B]     # in the order the words count them
    assert (n["width"], n["height"], n["length"], n["ref_image_size"], n["prompt"]) == (864, 480, 124, "match", "w")
    kinds = [x["class_type"] for x in c.graph.values()]
    assert "MiniMaxH3ImageToVideo" not in kinds and "ImageScale" not in kinds     # no start frame; no picture is cropped
    assert "ref2va" in _one(c, "UNETLoader")["unet_name"] and "ref2v" in _one(c, "LoraLoaderModelOnly")["lora_name"]
    assert _one(c, "BasicScheduler")["steps"] == 4 and "SaveAudio" in kinds


def test_its_settings_reach_the_graph(roster, object_info):
    up = {"start": "", "references": [A, B]}
    c = compile_recipe(_clip(reference_size="max", turbo_strength=0.6, steps=6), roster, object_info, 7, "x", inputs=up)
    assert _one(c, "MiniMaxH3ReferenceToVideo")["ref_image_size"] == "max" and _one(c, "LoraLoaderModelOnly")["strength_model"] == 0.6 and _one(c, "BasicScheduler")["steps"] == 6
    off = compile_recipe(_clip(turbo_strength=0, steps=20), roster, object_info, 7, "x", inputs=up)
    assert off.problems == [] and not any(n["class_type"] == "LoraLoaderModelOnly" for n in off.graph.values())   # 0 leaves the LoRA out
    assert i2v_params(_clip(turbo_strength=0))["turbo"] is False


def test_what_does_not_go_together_is_refused(roster, object_info):
    with pytest.raises(ValueError, match="picture to start on, or reference pictures"):
        I2V(model_id=H3)
    for kw in ({"start_asset": "s"}, {"end_asset": "e"}, {"beats": [Beat(frame=9, asset_id="k")]}):
        with pytest.raises(CompileError, match="reference pictures alone"):
            compile_recipe(_clip(**kw), roster, object_info, 7, "x", inputs={"start": A, "references": [A, B]})
    with pytest.raises(CompileError, match="takes no reference pictures"):
        compile_recipe(_clip(model_id=H3, start_asset="s"), roster, object_info, 7, "x", inputs={"start": A, "references": [A, B]})
    with pytest.raises(CompileError, match="were not uploaded"):
        compile_recipe(_clip(), roster, object_info, 7, "x", inputs={"start": "", "references": [A]})
    with pytest.raises(FieldError, match="no turbo LoRA"):
        i2v_params(I2V(model_id=WAN, start_asset="s", turbo_strength=0.5))
    with pytest.raises(ValueError):
        _clip(references=[ClipReference(asset_id=str(i)) for i in range(10)])     # nine at most


def test_the_model_is_not_one_of_picture_to_clips():
    assert REF not in {s.id for s in registry.video_specs()}
    fields = KINDS["picture_to_clip"].props.model_fields
    assert not {"references", "reference_size", "turbo_strength"} & set(fields)   # and its nodes keep their fingerprints


def test_the_words_the_model_reads():
    pics = _props().pictures
    assert reference_words("She reads", pics) == ("<Picture 1> shows the woman. <Picture 2> shows the bookshop. She reads", [])
    assert reference_words("The woman from < picture 1 > reads", pics)[0] == "<Picture 2> shows the bookshop. The woman from <Picture 1> reads"   # called: not told twice
    blank = _props(pictures=[{"asset_id": "a"}]).pictures
    text, notes = reference_words("She reads", blank)
    assert text == "She reads" and len(notes) == 1 and notes[0].startswith("picture 1 has no name")
    with pytest.raises(ValueError, match="call <Picture 3>, there are 2 pictures"):
        reference_words("<Picture 3> waves", pics)


def test_the_node_makes_the_recipe_and_says_what_runs():
    p = _props(frames=120, width=1000, height=576, seed=7)
    r = KIND.recipe(p, {}, {}, "full")
    assert I2V.model_validate(r).references[1].name == "the bookshop" and (r["model_id"], r["fps"], r["seeds"], r["frames"]) == (REF, 24, [7], 120)
    said = KIND.told(p, r)
    assert said["runs"] == {"model": "H3 references", "width": 992, "height": 576, "frames": 107, "fps": 24, "seconds": 4.46, "steps": 4,
                            "words": "<Picture 1> shows the woman. <Picture 2> shows the bookshop. She reads by the window"}
    assert [n.split(" (")[0] for n in said["notes"]] == ["107 frames", "992×576"]
    assert any("steps are few" in n for n in KIND.told(_props(turbo_strength=0), KIND.recipe(_props(turbo_strength=0), {}, {}, "full"))["notes"])
    with pytest.raises(ValueError, match="pick the pictures"):
        KIND.recipe(_props(pictures=[]), {}, {}, "full")
    with pytest.raises(ValueError, match="no model in this build"):
        KIND.recipe(p, {}, {}, "open")                                          # D26: H3 is not in the open build
    assert estimate_i2v_seconds(I2V.model_validate(KIND.recipe(_props(), {}, {}, "full")))["seconds"] == 96.0   # E91


def test_a_clip_is_handed_on_at_the_rate_and_size_it_was_made(tmp_path, monkeypatch):
    """Found here, pushed with KY6: the next node was told the rate and size asked (25 fps), H3 runs at its own (24)."""
    monkeypatch.setattr(K, "_clip_made", lambda ctx, cid: ([tmp_path / "clips" / cid / "0000.png"], 24, [992, 576]))
    job = {"id": "job_1", "seed": 7, "recipe": {"fps": 25, "width": 1000, "height": 576}, "result": {"clip_id": "clp_1", "asset_ids": ["ast_1"]}}
    for name in ("clip_from_references", "picture_to_clip"):
        out, _ = KINDS[name].land(Ctx(root=tmp_path), None, {}, job, tmp_path)
        assert (out["out"].meta["rate"], out["out"].meta["size"], out["out"].clip_id) == (24, [992, 576], "clp_1"), name


def test_the_starter_and_its_plan(tmp_path):
    ctx = Ctx(root=tmp_path, estimate=lambda r: {"seconds": 96.0})
    (node,) = starters.build(None, ctx, _v(), "from_references", "She reads by the window")
    assert (node.id, node.kind, node.props) == ("clip", "clip_from_references", {"prompt_text": "She reads by the window"})
    (one,) = plan(Graph(id="grf_r", name="r", nodes=[node]), ctx, costs=True)
    assert "pick the pictures" in one.why and one.cost is None                    # nothing to run yet, and why
    full = Node(id="clip", kind="clip_from_references", props={"pictures": [{"asset_id": "a", "name": "the woman"}], "prompt_text": "She reads"})
    (two,) = plan(Graph(id="grf_r", name="r", nodes=[full]), ctx, costs=True)
    assert two.extra["runs"]["words"] == "<Picture 1> shows the woman. She reads" and two.cost["seconds"] == 96.0
