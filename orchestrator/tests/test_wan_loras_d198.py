"""D198: image to video's LoRA slots on Wan 2.2 — each slot joins the expert it names (high, low, both; none = both) after the preset's
Lightning LoRA on that expert; the summary records them with their expert; the other video graphs refuse a slot (T8: never ignored);
an expert on a one-model job is refused at submission; GET /capabilities says which video models take slots."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import loras as L  # noqa: E402
from loom2.engine import graphs  # noqa: E402
from loom2.recipes import I2V, LoraRef, T2I  # noqa: E402

from fake_comfy import list_loras  # noqa: E402
from test_animate_m6 import START, _nodes, _roster  # noqa: E402


def _files(root: Path) -> None:
    for rel in ("loras/d198/phys-high.safetensors", "loras/d198/phys-low.safetensors", "loras/style.safetensors"):
        p = root / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x" * 16)


def test_wan_slots_join_their_experts_after_lightning(tmp_path: Path, object_info: dict):
    roster = _roster(tmp_path)
    _files(roster.models_root)
    roster.scan()
    oi = json.loads(json.dumps(object_info))
    list_loras(oi, roster.models_root)
    slots = [LoraRef(model_id="file:d198/phys-high.safetensors", strength=0.8, expert="high"), LoraRef(model_id="file:d198/phys-low.safetensors", expert="low"),
             LoraRef(model_id="file:style.safetensors", strength=0.5)]
    r = I2V(start_asset="a", prompt_text="she turns", loras=slots)
    L.check_recipe_loras(roster, r)                                                           # file LoRAs fit any model (their family is not declared)
    c = graphs.compile_recipe(r, roster, oi, 7, "loom2/j1", inputs={"start": START})
    assert not c.problems, c.problems
    hi, lo = _nodes(c, "KSamplerAdvanced")

    def chain(link: list, graph: dict | None = None) -> list[str]:                                                      # the LoRA names from the sampler's model back to the UNET
        g = graph or c.graph
        out = []
        node = g[link[0]]
        while node["class_type"] != "UNETLoader":
            if node["class_type"] == "LoraLoaderModelOnly":
                out.append(node["inputs"]["lora_name"].replace("\\", "/"))
            node = g[node["inputs"]["model"][0]]
        return out[::-1]

    assert chain(hi["inputs"]["model"])[1:] == ["d198/phys-high.safetensors", "style.safetensors"]      # after Lightning high, then the shared one
    assert chain(lo["inputs"]["model"])[1:] == ["d198/phys-low.safetensors", "style.safetensors"]
    assert "Lightning" in chain(hi["inputs"]["model"])[0]
    assert [(x["lora_name"], x["expert"]) for x in c.summary["loras"]] == [("d198/phys-high.safetensors", "high"), ("d198/phys-low.safetensors", "low"), ("style.safetensors", "both")]
    assert c.summary["label"].endswith("· 3 LoRA")
    # B13's switches still own Lightning: off on the low expert, the slot stays
    c2 = graphs.compile_recipe(r.model_copy(update={"lora_low": False}), roster, oi, 7, "loom2/j2", inputs={"start": START})
    assert chain(_nodes(c2, "KSamplerAdvanced")[1]["inputs"]["model"], c2.graph) == ["d198/phys-low.safetensors", "style.safetensors"]


def test_the_other_video_graphs_and_one_model_jobs_refuse(tmp_path: Path):
    roster = _roster(tmp_path)
    _files(roster.models_root)
    roster.scan()
    slot = [LoraRef(model_id="file:style.safetensors")]
    with pytest.raises(graphs.CompileError, match="takes no LoRA slot"):
        graphs.i2v_params(I2V(start_asset="a", model_id="ltx23-distilled-fp8", frames=121, fps=24, width=1024, height=576, loras=slot))
    with pytest.raises(ValueError, match="expert"):
        L.check_recipe_loras(roster, T2I(prompt_text="x", model_id="klein-4b", loras=[LoraRef(model_id="file:style.safetensors", expert="high")]))
