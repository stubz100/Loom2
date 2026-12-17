"""D249 (KY3b): LTX-2.5 distilled as an image-to-video model — the LTX chain the product has (the start picture, every held picture an
LTXVAddGuide at its frame) on its own weights: one encoder (CLIPLoader, ltxv), its own video and audio VAEs, the transformer cast to fp8, its
fixed sigmas with Euler ancestral (E68e); its own step count only; no depth guide (LTX-2.3's IC-LoRA); offered as a model that holds pictures
(From keys can pick it); LTX-2.3's graph unchanged."""
from __future__ import annotations

from pathlib import Path

import pytest

from loom2.engine import graphs
from loom2.models import registry
from loom2.recipes import I2V, parse_recipe
from test_graph_parity_d64 import _pin_review

LTX25 = next(s for s in registry.video_specs() if s.graph == "ltx25")
LTX23 = next(s for s in registry.video_specs() if s.graph == "ltx23")


def _rec(model: str, **kw) -> I2V:
    return I2V(model_id=model, start_asset="ast_start", prompt_text="she rises and points", frames=113, fps=24, width=1024, height=576,
               beats=[{"frame": 56, "asset_id": "ast_k56", "strength": 1.0}, {"frame": 112, "asset_id": "ast_k112", "strength": 1.0}], **kw)


def test_ltx25_with_held_pictures(tmp_path: Path, object_info: dict):
    roster = _pin_review().full_roster(tmp_path)
    c = graphs.build_i2v(_rec(LTX25.id), roster, 7, "x", "start.png", beat_names={"ast_k56": "k56.png", "ast_k112": "k112.png"})
    by = {k: v for k, v in c.graph.items()}
    kinds = [v["class_type"] for v in by.values()]
    assert by["1"]["inputs"]["weight_dtype"] == "fp8_e4m3fn" and by["2"]["class_type"] == "CLIPLoader" and by["2"]["inputs"]["type"] == "ltxv"
    assert "DualCLIPLoader" not in kinds and "LTXVScheduler" not in kinds
    assert by["16"]["inputs"]["sampler_name"] == "euler_ancestral" and by["17"] == {"class_type": "ManualSigmas", "inputs": {"sigmas": LTX25.sampling.sigmas}}
    guides = [v for v in by.values() if v["class_type"] == "LTXVAddGuide"]
    assert [(g["inputs"]["frame_idx"], g["inputs"]["strength"]) for g in guides] == [(56, 1.0), (112, 1.0)]
    assert c.summary["steps"] == 8 and "schedule" in c.summary["label"]
    compiled = graphs.compile_recipe(parse_recipe(_rec(LTX25.id).model_dump()), roster, object_info, 7, "x",
                                     inputs={"start": "start.png", "beats": {"ast_k56": "k56.png", "ast_k112": "k112.png"}})
    assert compiled.graph["17"]["class_type"] == "ManualSigmas"                               # the pinned engine has every node and input


def test_its_schedule_is_its_own():
    with pytest.raises(graphs.FieldError, match="its own 8-step schedule"):
        graphs.i2v_params(_rec(LTX25.id, steps=12))
    with pytest.raises(graphs.FieldError, match="takes no shift"):
        graphs.i2v_params(_rec(LTX25.id, shift=3.0))
    assert graphs.i2v_params(_rec(LTX25.id, steps=8))["steps"] == 8
    with pytest.raises(graphs.CompileError, match="IC-LoRA"):
        graphs.build_i2v(_rec(LTX25.id, guide={"asset_id": "ast_g", "kind": "depth", "strength": 1.0}), None, 1, "x", "s.png", guide_name="g.mp4")   # type: ignore[arg-type]


def test_ltx23_unchanged_and_both_hold_pictures(tmp_path: Path):
    roster = _pin_review().full_roster(tmp_path)
    c = graphs.build_i2v(_rec(LTX23.id), roster, 7, "x", "start.png", beat_names={"ast_k56": "k56.png", "ast_k112": "k112.png"})
    assert c.graph["2"]["class_type"] == "DualCLIPLoader" and c.graph["17"]["class_type"] == "LTXVScheduler" and c.graph["16"]["inputs"]["sampler_name"] == "euler"
    assert c.graph["1"]["inputs"]["weight_dtype"] == "default"
    held = [s.id for s in registry.video_specs() if s.recipes.i2v and s.recipes.beats]
    assert LTX23.id in held and LTX25.id in held and held.index(LTX23.id) < held.index(LTX25.id)   # From keys keeps LTX-2.3 first
