"""D305 (.docs/proto05/15-the-qwen-family.md): Qwen-Image-2.1 as a picture model — from words, with basis pictures and its fast LoRA. Its own text node reads words,
negative and pictures; its words call a picture <image1>; its RGBA is saved without the alpha; `full` only."""
from __future__ import annotations

import io
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from fake_comfy import FakeComfy
from loom2.api import create_app
from loom2.config import AppState
from loom2.edit_ai import RegionPlan, in_steps
from loom2.engine.contract import check_graph
from loom2.engine.graphs import CompileError, compile_recipe, effective_params, estimate_seconds, instruct_seconds, instruct_weights, name_pictures, painted_seconds, recipe_weights, refine_params, refined_seconds, serialize_prompt
from loom2.models import registry
from loom2.recipes import Clay, I2I, Inpaint, Instruct, Mention, RefImage, T2I, Upscale, inpaint_model_id
from loom2.roster import ROSTER_BY_ID
from test_graph_parity_d64 import _pin_review
from test_redo_d295 import done
from test_take_apart_d306 import ok, run

QWEN = next(s.id for s in registry.image_specs() if s.graph == "qwen21")
TWO = [RefImage(asset_id="a", note="Mara, the courier"), RefImage(asset_id="b", note="the shop")]
FILES = {"a": "a.png", "b": "b.png"}


@pytest.fixture(scope="module")
def roster(tmp_path_factory):
    return _pin_review().full_roster(tmp_path_factory.mktemp("roster"))


def _make(roster, object_info, **kw):
    c = compile_recipe(T2I(model_id=QWEN, **{"prompt_text": "Mara in the shop", **kw}), roster, object_info, 7, "loom2/t", ref_files=FILES)
    return c, [p for p in c.problems if "not in enum" not in p]                    # an uploaded picture's name is not in the fixture's folder


def test_from_words_alone(roster, object_info):
    c, wrong = _make(roster, object_info, width=1280, height=720)
    g = c.graph
    assert not wrong and g["5"]["class_type"] == "TextEncodeQwenImage21" and not [k for k in g["5"]["inputs"] if k.startswith("images")]
    ks = g["9"]["inputs"]
    assert (ks["steps"], ks["cfg"], ks["positive"], ks["negative"], ks["denoise"]) == (25, 1.0, ["5", 0], ["5", 1], 1.0)
    assert g["8"]["inputs"] == {"width": 1280, "height": 720, "batch_size": 1}
    assert g["11"]["inputs"]["images"] == ["18", 0] and g["18"]["class_type"] == "SplitImageWithAlpha"      # the alpha stays behind
    assert not {"CLIPTextEncode", "ConditioningZeroOut", "ReferenceLatent", "FluxGuidance"} & {n["class_type"] for n in g.values()}


def test_the_basis_pictures_go_through_its_own_node_and_are_called_by_its_names(roster, object_info):
    c, wrong = _make(roster, object_info, refs=TWO, turbo=True)
    i = c.graph["5"]["inputs"]
    assert not wrong and [c.graph[i[f"images.image_{n}"][0]]["inputs"]["image"] for n in (1, 2)] == ["a.png", "b.png"]
    assert i["resolution"] == 0                                                      # the pictures come at the size the author set (ref_max_px)
    assert i["prompt"] == c.serialized_prompt == "Mara in the shop. <image1> shows Mara, the courier. <image2> shows the shop."
    assert c.graph["9"]["inputs"]["steps"] == 8 and c.graph["4"]["inputs"]["strength_model"] == 1.0      # its fast LoRA
    with pytest.raises(CompileError, match="was not uploaded"):
        compile_recipe(T2I(model_id=QWEN, prompt_text="x", refs=[RefImage(asset_id="gone")]), roster, object_info, 7, "loom2/t", ref_files=FILES)


def test_one_text_serves_every_model():
    spec, dev = registry.get(QWEN), registry.get(registry.default_model("t2i"))
    say = lambda t, n=3: name_pictures(t, spec, n)  # noqa: E731
    assert say("Keep image 1's camera. Reference images 1–3, and images 1, 3.") == "Keep <image1>'s camera. <image1>, <image2>, <image3>, and <image1>, <image3>."
    assert say("an image 1.5 m wide, image 4 and image 12") == "an image 1.5 m wide, image 4 and image 12"      # not a picture it was given
    assert say("image 1", 0) == "image 1" and name_pictures("image 1", dev, 3) == "image 1"
    r = T2I(model_id=QWEN, prompt_mode="text", prompt_text="She stands as in image 2", refs=TWO)
    assert serialize_prompt(r)[0].startswith("She stands as in <image2>.")


def test_the_negative_counts_above_cfg_1(roster, object_info):
    for cfg, neg in ((None, ""), (3.0, "blurry")):
        c, _ = _make(roster, object_info, negative="blurry", cfg=cfg)
        assert c.graph["5"]["inputs"]["negative_prompt"] == neg and c.summary["negative_used"] is bool(neg)


def test_reading_the_pictures_takes_its_time():
    base = T2I(model_id=QWEN, prompt_text="x", width=1280, height=704)
    eight = base.model_copy(update={"refs": [RefImage(asset_id=str(i)) for i in range(8)]})
    alone, big, small = (estimate_seconds(r)["seconds"] for r in (base, eight, eight.model_copy(update={"ref_max_px": 512})))
    assert 28 <= alone <= 36 and 180 <= big <= 260 and small < big / 2                 # T6: 31 s, 197 s with eight pictures at 1024 pixels
    assert effective_params(eight)["max_refs"] == 10


def test_a_growing_list_may_be_empty_only_where_the_node_says_so(object_info):
    g = {"1": {"class_type": "TextEncodeQwenImage21", "inputs": {"clip": ["2", 0], "prompt": "x", "negative_prompt": "", "resolution": 0, "images.image_17": ["2", 0]}},
         "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3vl_8b_int8_convrot.safetensors", "type": "qwen_image"}}}
    assert check_graph(object_info, g) == ["1 (TextEncodeQwenImage21): input 'images.image_17' not accepted"]


def test_it_stays_out_of_what_it_was_not_built_for(roster, object_info):
    assert registry.get(QWEN).graph not in registry.FLUX_GRAPHS and registry.offered(registry.get(QWEN), "full") and not registry.offered(registry.get(QWEN), "open")
    with pytest.raises(CompileError, match="FLUX.2"):
        compile_recipe(Upscale(document_id="d", refine=True, refine_model_id=QWEN), roster, object_info, 1, "loom2/t", inputs={"image": "a.png", "w": 960, "h": 544, "tiles": [(0, 0, 512, 512)]})
    assert inpaint_model_id(Inpaint(document_id="d", model_id=QWEN, mode="remove")) != QWEN      # Remove and Fill-Match stay the distilled Kleins'


# ---- a marked part ----------------------------------------------------------------------------------------------------------------------------
MARKED = {"image": "src.png", "mask": "mask.png", "w": 1280, "h": 704}


def _paint(roster, object_info, **kw):
    r = Inpaint(document_id="d", model_id=QWEN, **{"mode": "fill", "prompt_text": "a tall clock", **kw})
    c = compile_recipe(r, roster, object_info, 7, "loom2/t", ref_files=FILES, inputs=MARKED)
    return c, [p for p in c.problems if "not in enum" not in p]


def test_a_marked_part_is_painted_while_its_control_model_holds_what_stands_around(roster, object_info):
    for mode in ("fill", "outpaint"):
        c, wrong = _paint(roster, object_info, mode=mode)
        g = c.graph
        held = g["25"]["inputs"]
        assert not wrong and g["25"]["class_type"] == "ZImageFunControlnet" and "image" not in held
        assert (held["inpaint_image"], held["mask"], held["strength"], held["end_percent"]) == (["100", 0], ["102", 0], 1.0, 1.0)
        assert g["10"]["inputs"]["model"] == ["25", 0] and g["10"]["inputs"]["steps"] == 25 and g["9"]["inputs"] == {"width": 1280, "height": 704, "batch_size": 1}
        assert g["13"]["inputs"]["destination"] == ["100", 0] and g["13"]["inputs"]["mask"] == ["102", 0] and g["99"]["inputs"]["images"] == ["13", 0]   # the rest pixel for pixel
        assert not [k for k in g["5"]["inputs"] if k.startswith("images")] and c.serialized_prompt == "a tall clock"      # nothing to read: half the time


def test_with_basis_pictures_it_reads_the_picture_first(roster, object_info):
    c, wrong = _paint(roster, object_info, prompt_text="the coat of image 2", refs=TWO)
    i = c.graph["5"]["inputs"]
    assert not wrong and i["images.image_1"] == ["100", 0] and [c.graph[i[f"images.image_{n}"][0]]["inputs"]["image"] for n in (2, 3)] == ["a.png", "b.png"]
    assert c.serialized_prompt == "the coat of <image2>" and c.summary["reads_picture"] and c.summary["refs"] == 2
    c, _ = _paint(roster, object_info, prompt_text="like the door in image 1")        # and where the words speak of the picture itself
    assert c.graph["5"]["inputs"]["images.image_1"] == ["100", 0] and c.serialized_prompt == "like the door in <image1>"


def test_every_setting_of_a_marked_part_reaches_the_graph(roster, object_info):
    c, wrong = _paint(roster, object_info, steps=30, guidance=2.5, negative="blurred", hold=0.7, hold_until=0.8, turbo=True, turbo_strength=0.6, shift=3.0, sampler="dpmpp_2m", scheduler="beta")
    g, ks = c.graph, c.graph["10"]["inputs"]
    assert not wrong and (ks["steps"], ks["cfg"], ks["sampler_name"], ks["scheduler"]) == (30, 2.5, "dpmpp_2m", "beta")
    assert (g["25"]["inputs"]["strength"], g["25"]["inputs"]["end_percent"], g["4"]["inputs"]["strength_model"], g["23"]["inputs"]["shift"]) == (0.7, 0.8, 0.6, 3.0)
    assert g["5"]["inputs"]["negative_prompt"] == "blurred"
    fast, _ = _paint(roster, object_info, turbo=True)
    assert fast.graph["10"]["inputs"]["steps"] == 8


def test_the_flux_models_paint_at_the_steps_and_guidance_that_were_set(roster, object_info):
    klein = registry.default_model("inpaint")
    go = lambda **kw: compile_recipe(Inpaint(document_id="d", model_id=klein, prompt_text="x", **kw), roster, object_info, 7, "loom2/t", inputs=MARKED)  # noqa: E731
    own, mine = go(), go(steps=11, guidance=5.5)
    assert mine.graph["12"]["inputs"]["steps"] == 11 and mine.graph["6"]["inputs"]["guidance"] == 5.5 and own.graph["12"]["inputs"]["steps"] != 11
    icm = go(mode="remove", steps=9, guidance=1.5)
    assert (icm.graph["11"]["inputs"]["steps"], icm.graph["11"]["inputs"]["cfg"]) == (9, 1.5)


def test_what_a_marked_part_needs_and_how_long_it_takes():
    r = Inpaint(document_id="d", model_id=QWEN, prompt_text="x")
    control = registry.get(QWEN).recipes.control
    assert control in recipe_weights(r) and registry.get(QWEN).sampling.turbo.lora not in recipe_weights(r)
    assert registry.get(QWEN).sampling.turbo.lora in recipe_weights(r.model_copy(update={"turbo": True})) and control not in recipe_weights(T2I(model_id=QWEN, prompt_text="x"))
    s = lambda **kw: painted_seconds(r.model_copy(update=kw), registry.get(QWEN))  # noqa: E731
    assert 50 <= s() <= 64 and s(turbo=True) < 25 and s(refs=TWO) > 2 * s()           # T6: 56 s; with pictures to read, more than twice as long


# ---- a change by words ------------------------------------------------------------------------------------------------------------------------
IMG = {"image": "src.png", "w": 1376, "h": 768}


# ---- a clay as a hold (D307) ------------------------------------------------------------------------------------------------------------------
def _held(roster, object_info, clay=None, **kw):
    return compile_recipe(T2I(model_id=QWEN, **{"prompt_text": "Mara in the shop", "clay": Clay(asset_id="c", way="held", **(clay or {"shows": "depth"})), **kw}), roster, object_info, 7,
                          "loom2/t", ref_files=FILES, inputs={"clay": "clay.png"})


def test_a_clay_holds_the_picture_by_its_depth_and_the_model_never_sees_it(roster, object_info):
    c = _held(roster, object_info, refs=TWO, turbo=True)
    g = c.graph
    assert not [p for p in c.problems if "not in enum" not in p]
    assert g["9"]["inputs"]["model"] == ["25", 0] and g["25"]["class_type"] == "ZImageFunControlnet" and g["25"]["inputs"]["model"] == ["4", 0]      # after its fast LoRA
    i = g["25"]["inputs"]
    assert (i["strength"], i["start_percent"], i["end_percent"], i["image"]) == (0.8, 0.0, 1.0, ["100", 0]) and "mask" not in i and g["100"]["inputs"]["image"] == "clay.png"
    assert g["9"]["inputs"]["denoise"] == 1.0 and g["8"]["class_type"] == "EmptyLatentImage"                                                        # a new picture, not a change of the clay
    assert c.serialized_prompt.startswith("Mara in the shop.") and c.serialized_prompt.count("<image") == 2                                          # nothing is said of it; the basis counts from 1
    assert g[g["5"]["inputs"]["images.image_1"][0]]["inputs"]["image"] == "a.png"


def test_every_setting_of_a_hold_reaches_the_graph(roster, object_info):
    g = _held(roster, object_info, {"shows": "pose", "hold": 0.45, "hold_until": 0.6}).graph
    assert (g["25"]["inputs"]["strength"], g["25"]["inputs"]["end_percent"], g["25"]["inputs"]["image"]) == (0.45, 0.6, ["100", 0])
    lines = _held(roster, object_info, {"shows": "lines"})
    assert lines.graph["25"]["inputs"]["image"] == ["101", 0] and lines.graph["101"] == {"class_type": "ImageInvert", "inputs": {"image": ["100", 0]}}   # drawn black on white, read white on black
    assert not [p for p in lines.problems if "not in enum" not in p]
    said = _held(roster, object_info, {"shows": "depth", "sentence": "Keep the camera."})
    assert said.serialized_prompt.startswith("Keep the camera.")                                                                                      # the author's own words still go first
    ep = effective_params(T2I(model_id=QWEN, prompt_text="x", clay=Clay(way="held", shows="pose", hold=0.45)), 5)
    assert (ep["clay"]["shows"], ep["clay"]["hold"], ep["clay"]["hold_until"]) == ("pose", 0.45, 1.0)


def test_a_hold_brings_its_control_model_and_its_time():
    control = registry.get(QWEN).recipes.control
    held = T2I(model_id=QWEN, prompt_text="x", width=1280, height=720, clay=Clay(way="held", shows="depth"))
    guide = held.model_copy(update={"clay": Clay()})
    assert control in recipe_weights(held) and control not in recipe_weights(guide)
    assert 40 <= estimate_seconds(held)["seconds"] <= 65                                                                                             # 52 s on the card
    old = {"model_id": QWEN, "wall_s": 20.0, "px": 1280 * 720, "steps": 25, "ref_load": 0.0}
    assert estimate_seconds(guide, [old, old])["source"].startswith("measured") and not estimate_seconds(held, [old, old])["source"].startswith("measured")
    assert estimate_seconds(held, [{**old, "held": True, "wall_s": 50.0}] * 2)["seconds"] == 50.0


def test_only_a_model_with_a_control_model_can_be_held():
    from loom2.clay_picture import cannot
    qwen, flux = registry.get(QWEN), registry.get(registry.hero_model())
    assert cannot(Clay(way="held", shows="depth"), qwen) is None and "no control model" in cannot(Clay(way="held", shows="depth"), flux)
    assert "depth, its poses or the lines" in cannot(Clay(way="held"), qwen) and "can only hold" in cannot(Clay(shows="depth"), qwen)


def _refine(roster, object_info, model=None, **kw):
    c = compile_recipe(I2I(document_id="d", model_id=model or QWEN, **{"prompt_text": "Mara in the shop", **kw}), roster, object_info, 7, "loom2/t", ref_files=FILES, inputs={"image": "i.png", "w": 1280, "h": 704})
    return c, [p for p in c.problems if "not in enum" not in p]


def test_a_refine_goes_on_from_the_picture(roster, object_info):
    c, problems = _refine(roster, object_info, strength=0.3)
    assert not problems and "7" not in c.graph                                                                   # its own node carries the negative
    assert c.graph["9"]["inputs"] | {"model": 0} == {"model": 0, "seed": 7, "steps": 25, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple", "positive": ["5", 0], "negative": ["5", 1],
                                                     "latent_image": ["8", 0], "denoise": 0.3}
    assert c.graph["99"]["inputs"]["images"] == ["12", 0] and c.graph["12"]["class_type"] == "SplitImageWithAlpha"
    assert not any(k.startswith("images.") for k in c.graph["5"]["inputs"]) and c.graph["5"]["inputs"]["negative_prompt"] == ""


def test_the_basis_pictures_of_a_refine_are_numbered_from_one(roster, object_info):
    c, problems = _refine(roster, object_info, prompt_text="the woman of image 1 in the shop of image 2", refs=TWO)
    assert not problems and c.graph["5"]["inputs"]["prompt"] == "the woman of <image1> in the shop of <image2>"
    assert [c.graph[c.graph["5"]["inputs"][f"images.image_{i}"][0]]["inputs"]["image"] for i in (1, 2)] == ["a.png", "b.png"]


def test_every_setting_of_a_refine_reaches_the_graph(roster, object_info):
    c, problems = _refine(roster, object_info, guidance=3.0, negative="fog", turbo=True, turbo_strength=0.7, sampler="dpmpp_2m", scheduler="beta")
    assert not problems and c.graph["5"]["inputs"]["negative_prompt"] == "fog" and c.graph["4"]["inputs"]["strength_model"] == 0.7
    ks = c.graph["9"]["inputs"]
    assert (ks["steps"], ks["cfg"], ks["sampler_name"], ks["scheduler"]) == (8, 3.0, "dpmpp_2m", "beta")
    assert c.summary["turbo"] and c.summary["cfg"] == 3.0
    with pytest.raises(CompileError, match="unknown sampler"):
        _refine(roster, object_info, sampler="nope")


def test_the_other_models_refine_at_what_was_set_and_as_before_without(roster, object_info):
    """D269: Refine's guidance, negative, sampler and scheduler were fixed."""
    for spec in (s for s in registry.image_specs() if s.recipes.i2i and s.graph != "qwen21"):
        flux = spec.graph in registry.FLUX_GRAPHS
        before, _ = _refine(roster, object_info, spec.id)
        c, problems = _refine(roster, object_info, spec.id, guidance=2.5, negative="fog", sampler="dpmpp_2m", scheduler="beta")
        assert not problems, spec.id
        assert (before.graph["9"]["inputs"]["cfg"], before.graph["9"]["inputs"]["steps"]) == (spec.sampling.cfg, spec.sampling.edit_steps or spec.sampling.steps)
        ks = c.graph["9"]["inputs"]
        assert (ks["sampler_name"], ks["scheduler"]) == ("dpmpp_2m", "beta") and (c.graph["6"]["inputs"]["guidance"] if flux else ks["cfg"]) == 2.5, spec.id
        zeroed = c.graph["7"]["class_type"] == "ConditioningZeroOut"
        assert zeroed == (spec.sampling.edit_negative == "zero_out") and (zeroed or c.graph["7"]["inputs"]["text"] == "fog"), spec.id
        assert not c.summary.get("turbo")


def test_what_a_refine_needs_and_how_long_it_takes():
    spec, plain = registry.get(QWEN), I2I(document_id="d", model_id=QWEN)
    assert spec.sampling.turbo.lora not in recipe_weights(plain) and spec.sampling.turbo.lora in recipe_weights(plain.model_copy(update={"turbo": True}))
    assert 30 <= refined_seconds(plain, spec) <= 45                                                              # T6: 29 to 36 s at 1280 x 720
    assert refined_seconds(plain.model_copy(update={"turbo": True}), spec) < 20 < 60 < refined_seconds(plain.model_copy(update={"refs": TWO}), spec)
    assert refine_params(plain, spec)["negative"] is None and refine_params(plain.model_copy(update={"guidance": 2.0}), spec)["negative"]


def test_a_clay_can_be_painted_over_with_it(roster, object_info):
    c = compile_recipe(T2I(model_id=QWEN, prompt_text="Mara in the shop", seeds=[1], clay=Clay(asset_id="c", way="over", strength=0.8)), roster, object_info, 7, "loom2/t", inputs={"clay": "clay.png"})
    ks = next(n["inputs"] for n in c.graph.values() if n["class_type"] == "KSampler")
    assert ks["denoise"] == 0.8 and c.graph[ks["latent_image"][0]]["class_type"] == "VAEEncode"


def _change(roster, object_info, **kw):
    c = compile_recipe(Instruct(document_id="d", model_id=QWEN, **{"prompt_text": "Take the pump out", **kw}), roster, object_info, 7, "loom2/t", ref_files=FILES, inputs=IMG)
    return c, [p for p in c.problems if "not in enum" not in p]


def test_a_change_by_words_starts_from_the_picture_at_its_own_size(roster, object_info):
    c, wrong = _change(roster, object_info)
    g = c.graph
    i, ks = g["5"]["inputs"], g["10"]["inputs"]
    assert not wrong and g[i["images.image_1"][0]]["inputs"]["image"] == "src.png" and i["prompt"] == "Take the pump out" and i["resolution"] == 0
    assert ks["latent_image"] == ["5", 2] and (ks["steps"], ks["cfg"], ks["denoise"]) == (25, 1.0, 1.0)      # the node's own latent: the picture's size
    assert g["99"]["inputs"]["images"] == ["12", 0] and g["12"]["class_type"] == "SplitImageWithAlpha"
    assert not {"LoraLoaderModelOnly", "ModelSamplingAuraFlow"} & {n["class_type"] for n in g.values()}


def test_its_basis_pictures_follow_the_picture_itself(roster, object_info):
    refs = [r.model_copy(update={"mention": "grp_m"}) if r.asset_id == "a" else r for r in TWO]
    c, wrong = _change(roster, object_info, prompt_text="@Mara wears the coat of image 3", refs=refs, mentions=[Mention(group_id="grp_m", name="Mara")])
    i = c.graph["5"]["inputs"]
    assert not wrong and [c.graph[i[f"images.image_{n}"][0]]["inputs"]["image"] for n in (1, 2, 3)] == ["src.png", "a.png", "b.png"]
    assert c.serialized_prompt == c.summary["instruction"] == "Mara wears the coat of <image3>. <image2> shows Mara, the courier."
    many, _ = _change(roster, object_info, refs=[RefImage(asset_id="a")] * 12)
    assert (many.summary["refs"], many.summary["max_refs"], many.summary["refs_dropped"]) == (9, 9, 3)      # ten in all, the picture itself among them


def test_every_setting_of_a_change_reaches_the_graph(roster, object_info):
    c, wrong = _change(roster, object_info, turbo=True, turbo_strength=0.8, cfg=2.5, negative="blurry", shift=2.0, sampler="res_multistep", scheduler="beta", te_device="cpu")
    g = c.graph
    ks = g["10"]["inputs"]
    assert not wrong and (ks["steps"], ks["cfg"], ks["sampler_name"], ks["scheduler"]) == (8, 2.5, "res_multistep", "beta")
    assert g["4"]["inputs"]["strength_model"] == 0.8 and g["23"]["inputs"]["shift"] == 2.0 and g["5"]["inputs"]["negative_prompt"] == "blurry" and g["2"]["inputs"]["device"] == "cpu"
    old = registry.default_model("instruct")                                         # and 2509's, which ran at fixed values until now
    o = compile_recipe(Instruct(document_id="d", model_id=old, prompt_text="dusk", steps=6, cfg=2.0, negative="fog", shift=2.2, sampler="res_multistep", scheduler="beta"), roster, object_info, 7, "loom2/t", inputs=IMG).graph
    ks = o["10"]["inputs"]
    assert (ks["steps"], ks["cfg"], ks["sampler_name"], ks["scheduler"], o["5"]["inputs"]["shift"], o["8"]["inputs"]["prompt"]) == (6, 2.0, "res_multistep", "beta", 2.2, "fog")
    with pytest.raises(CompileError, match="unknown sampler"):
        _change(roster, object_info, sampler="nope")


def test_the_time_of_a_change():
    spec, old = registry.get(QWEN), registry.get(registry.default_model("instruct"))
    s = lambda **kw: instruct_seconds(Instruct(document_id="d", model_id=QWEN, prompt_text="x", **kw), spec)  # noqa: E731
    assert 60 <= s() <= 76 and s(turbo=True) < s() - 20 and s(refs=TWO) > s() + 30 and s(max_pixels=2_097_152) > 1.7 * s()      # T6: 68 s
    assert instruct_seconds(Instruct(document_id="d", model_id=old.id, prompt_text="x"), old) == 32.0


def test_the_engine_gets_sides_of_32():
    p = in_steps(RegionPlan(3, 4, 1280, 720, 1.0, 1280, 720), 32)
    assert (p.ew, p.eh, p.x, p.y, p.w, p.h) == (1280, 704, 3, 4, 1280, 720) and in_steps(RegionPlan(0, 0, 9, 9, 1.0, 16, 16), 32).ew == 32
    half = in_steps(RegionPlan(0, 0, 2560, 720, 0.5, 1280, 368), 32)
    assert (half.ew, half.eh) == (1280, 352)                                         # from the picture's own shape, not from what 16 made of it


# ---- the whole way ----------------------------------------------------------------------------------------------------------------------------
@pytest.fixture
def rig(tmp_path: Path, object_info: dict):
    state = tmp_path / "state"
    fake = FakeComfy(object_info, state / "engine_out")
    port = fake.start()
    for rid in [*instruct_weights(registry.get(QWEN), True), registry.get(QWEN).recipes.control]:
        p = tmp_path / "models" / ROSTER_BY_ID[rid].folder / ROSTER_BY_ID[rid].name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x" * 16)
    AppState(state).update_settings({"engine": {"port": port, "health_timeout_s": 5, "stall_timeout_s": 5}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app) as cl:
        ok(cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}))
        cl.svc, cl.fake = app.state.services, fake                                    # type: ignore[attr-defined]
        Image.effect_noise((640, 360), 80).convert("RGB").save(tmp_path / "p.png")
        cl.picture = cl.svc.catalogue.ingest_file(tmp_path / "p.png", kind="image", suite="generate").id   # type: ignore[attr-defined]
        try:
            yield cl
        finally:
            fake.stop()


def _run(cl, did, status="done", **fields):
    return run(cl, did, status, **{"kind": "instruct", "model_id": QWEN, "prompt_text": "Take the pump out", "seeds": [1], **fields})


def _sent(cl) -> list[Image.Image]:
    """The pictures the last graph was given, in the order its text node names them."""
    g = cl.fake.prompts[-1]["graph"]
    i = next(n["inputs"] for n in g.values() if n["class_type"] == "TextEncodeQwenImage21")
    return [Image.open(io.BytesIO(cl.fake.uploaded(g[i[k][0]]["inputs"]["image"])[-1])) for k in sorted(x for x in i if x.startswith("images."))]


def test_the_whole_picture_or_only_what_is_selected(rig):
    did = ok(rig.post("/documents", json={"from_asset": rig.picture}))["id"]
    _run(rig, did, refs=[{"asset_id": rig.picture}], ref_max_px=512)
    source, basis = _sent(rig)
    assert source.size == (640, 352) and basis.size == (512, 288)                    # sides of 32; the basis at the size the author set
    whole = ok(rig.get(f"/documents/{did}"))["layers"][0]["children"][0]
    assert (whole["x"], whole["y"], whole["w"], whole["h"], bool(whole.get("mask"))) == (0, 0, 640, 360, False)
    [bad] = _run(rig, did, "failed", source="selection")
    assert "needs a selection" in bad.error
    sel = np.zeros((360, 640), np.uint8)
    sel[100:200, 200:300] = 255
    ok(rig.put(f"/documents/{did}/selection?w=640&h=360", content=sel.tobytes()))
    _run(rig, did, source="selection", margin_pct=50, feather=4)
    [source] = _sent(rig)
    assert source.width == source.height == 1024                                     # the part and what is around it, enlarged to be painted
    part = ok(rig.get(f"/documents/{did}"))["layers"][0]["children"][0]
    assert part["mask"] and 100 <= part["w"] <= 240 and part["x"] >= 100              # it lies where it was cut, its soft edge a mask


def test_a_marked_part_lands_where_it_was_marked(rig):
    did = ok(rig.post("/documents", json={"from_asset": rig.picture}))["id"]
    sel = np.zeros((360, 640), np.uint8)
    sel[100:200, 200:330] = 255
    ok(rig.put(f"/documents/{did}/selection?w=640&h=360", content=sel.tobytes()))
    _run(rig, did, kind="inpaint", mode="fill", refs=[{"asset_id": rig.picture}])
    source, _ = _sent(rig)
    assert source.width % 32 == source.height % 32 == 0
    part = ok(rig.get(f"/documents/{did}"))["layers"][0]["children"][0]
    assert part["mask"] and part["x"] <= 200 and part["x"] + part["w"] >= 330 and part["w"] < 640
    _run(rig, did, kind="inpaint", mode="outpaint", outpaint={"right": 160})
    size = lambda x: tuple(x["inputs"][k] for k in ("width", "height"))  # noqa: E731
    lat = next(n for n in rig.fake.prompts[-1]["graph"].values() if n["class_type"] == "EmptyLatentImage")
    assert size(lat) == (800, 352)
    doc = ok(rig.get(f"/documents/{did}"))
    assert doc["w"] == 800


def test_a_refine_goes_on_from_the_picture_at_sides_the_model_takes(rig):
    did = ok(rig.post("/documents", json={"from_asset": rig.picture}))["id"]
    sel = np.zeros((360, 640), np.uint8)
    sel[100:200, 200:300] = 255
    ok(rig.put(f"/documents/{did}/selection?w=640&h=360", content=sel.tobytes()))
    for source in ("visible", "active", "selection"):
        _run(rig, did, kind="i2i", source=source, strength=0.3, prompt_text="dusk", **({"layer_id": ok(rig.get(f"/documents/{did}"))["layers"][-1]["id"]} if source == "active" else {}))
        g = rig.fake.prompts[-1]["graph"]
        got = Image.open(io.BytesIO(rig.fake.uploaded(next(n for n in g.values() if n["class_type"] == "LoadImage")["inputs"]["image"])[-1])).size
        assert got[0] % 32 == got[1] % 32 == 0 and (source == "selection" or got == (640, 352)), (source, got)


def test_a_picture_made_with_the_very_seed_is_named_before_the_next_one_burns(rig):
    base = {"kind": "t2i", "model_id": QWEN, "prompt_mode": "text", "prompt_text": "dusk", "width": 512, "height": 512, "seeds": [77]}
    [job] = done(rig, ok(rig.post("/jobs", json={"recipe": base}))["jobs"])
    mine = job.result["asset_ids"][0]
    said = lambda r: ok(rig.post("/recipes/preview", json={"recipe": r})).get("same_seed")  # noqa: E731
    refs = [{"asset_id": rig.picture}, {"asset_id": mine}]
    assert said({**base, "refs": refs}) == [2]                                       # what it goes on from, as the words call it
    assert said(base) == said({**base, "refs": refs, "seeds": [78]}) == said({**base, "refs": refs, "seeds": [0]}) == []             # 0: taken at random
    assert said({**base, "refs": refs, "model_id": registry.default_model("inpaint")}) is None                                      # another model does not mind
    assert said({**base, "refs": refs, "width": 768}) == [] and said({**base, "refs": refs, "height": 528}) == [2]                   # another size is another noise; less than a step is not
    did = ok(rig.post("/documents", json={"from_asset": mine}))["id"]
    doc = {"document_id": did, "model_id": QWEN, "prompt_text": "night", "seeds": [77]}
    assert said({"kind": "i2i", "strength": 0.3, **doc}) == [0] and said({"kind": "instruct", **doc, "refs": refs}) == [0, 3] and said({"kind": "instruct", **doc, "seeds": [5]}) == []
    assert said({"kind": "instruct", **doc, "document_id": "doc_gone"}) == []


def test_the_clay_that_holds_a_picture_goes_at_the_pictures_size_and_stays_in_its_record(rig):
    r = {"kind": "t2i", "model_id": QWEN, "prompt_mode": "text", "prompt_text": "dusk", "width": 512, "height": 512, "seeds": [3], "turbo": True,
         "clay": {"asset_id": rig.picture, "way": "held", "shows": "pose", "hold": 0.6}}
    pv = ok(rig.post("/recipes/preview", json={"recipe": r}))
    assert (pv["clay"]["way"], pv["clay"]["shows"], pv["clay"]["hold"], pv["clay"]["told"]) == ("held", "pose", 0.6, "") and pv["refs"] == 0
    [job] = done(rig, ok(rig.post("/jobs", json={"recipe": r}))["jobs"])
    g = rig.fake.prompts[-1]["graph"]
    assert Image.open(io.BytesIO(rig.fake.uploaded(g["100"]["inputs"]["image"])[-1])).size == (512, 512)
    made = rig.svc.catalogue.get(job.result["asset_ids"][0])
    assert made.parents == [rig.picture] and made.params["clay"]["shows"] == "pose" and made.params["clay"]["hold"] == 0.6
    for clay, why in (({"way": "held"}, "depth, its poses"), ({"way": "guide", "shows": "depth"}, "can only hold")):
        assert why in rig.post("/jobs", json={"recipe": {**r, "clay": {"asset_id": rig.picture, **clay}}}).text


def test_the_screens_are_told_of_every_setting_of_a_clay(rig):
    """A form that asks for one that is not listed shows nothing at all (found in the browser, 2026-12-31)."""
    said = {k for k, f in Clay.model_fields.items() if (f.json_schema_extra or {}).get("loom", {}).get("label")}
    assert {"hold", "hold_until", "way"} <= said == {x["key"] for x in ok(rig.get("/capabilities"))["params"]["clay"]}


def test_the_screens_are_offered_both_models(rig):
    caps = ok(rig.get("/capabilities"))
    mine = caps["instruct"]["models"][QWEN]
    assert caps["instruct"]["default"] == registry.default_model("instruct") != QWEN and mine["health"] in ("present", "verified") and mine["max_refs"] == 9 and mine["turbo"]
    paints = caps["inpaint"]["models"]
    assert paints[QWEN]["held"] and paints[QWEN]["modes"]["fill"]["steps"] == 25 and paints[QWEN]["turbo_steps"] == 8 and set(paints[QWEN]["modes"]) == {"fill", "outpaint"}
    klein = paints[registry.default_model("inpaint")]
    assert not klein["held"] and {"fill", "remove"} <= set(klein["modes"]) and klein["modes"]["fill"]["steps"] and klein["modes"]["fill"].get("sampler") is None
    pv = ok(rig.post("/recipes/preview", json={"recipe": {"kind": "inpaint", "model_id": QWEN, "document_id": "d", "prompt_text": "dusk", "steps": 12}}))
    assert pv["params"]["steps"] == 12 and pv["params"]["max_refs"] == 9 and pv["params"]["hold"] == 1.0
    pv = ok(rig.post("/recipes/preview", json={"recipe": {"kind": "instruct", "model_id": QWEN, "document_id": "d", "prompt_text": "dusk", "turbo": True}}))
    assert pv["params"]["steps"] == 8 and pv["params"]["max_refs"] == 9
