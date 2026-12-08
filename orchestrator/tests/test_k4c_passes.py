"""K4c (D210, D206, D207; proto03 14): Post's steps as a node — A pass over frames. Three jobs recorded on Followed (`fixtures/k4c_post_passes.json`:
Creative on the plate's frames, Detail over everything below at the grown size, Repair of an area over everything below): the node's recipe
compiles to the very ComfyUI graph the recorded job ran, given the same uploads. The engine runs a pass over a node's frames on the fake engine —
no Final — and leaves the result for the node; the node takes it; its settings are Passes' own declarations (Face since K4c-2, Lip-sync since PO5c-2)."""
from __future__ import annotations

import json
import re
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from loom2.engine.graphs import build_layer_pass, recipe_weights
from loom2.nodegraph import KINDS, Value
from loom2.nodegraph import kinds as K
from loom2.params import declare
from loom2.recipes import LayerPass, parse_recipe
from loom2.roster import ROSTER_BY_ID, Roster

FX = json.loads((Path(__file__).parent / "fixtures" / "k4c_post_passes.json").read_text(encoding="utf-8"))


def _roster(tmp: Path, recs: list) -> Roster:
    root = tmp / "models"
    for r in recs:
        for rid in recipe_weights(r):
            e = ROSTER_BY_ID.get(rid)
            if e is not None:
                (root / e.folder).mkdir(parents=True, exist_ok=True)
                (root / e.folder / e.name).write_bytes(b"x" * 16)
    return Roster(root, variant="full").scan()


def _norm(g: dict) -> dict:
    s = re.sub(r"\b(ast|job|clp)_[0-9a-f]{8}\b", lambda m: f"{m.group(1)}_<id>", json.dumps(g, sort_keys=True))
    return json.loads(re.sub(r'"filename_prefix": "[^"]*"', '"filename_prefix": "<out>"', s))


def _inputs(jid: str) -> dict:
    c = FX[jid]["compiled"]
    if c["preset"] == "creative":
        return {"video": "in.mp4", "first": "0000.png", "depth": "depth.mp4", "w": c["width"], "h": c["height"], "frames": c["frames"], "fps": c["fps"], "pad": c["pad"]}
    if c["preset"] == "detail":
        return {"video": "in.mp4", "w": c["width"], "h": c["height"], "frames": c["frames"], "fps": c["fps"], "keep": c["keep"]}
    return {"video": "ctl.mp4", "mask": "mask.png", "zero": "zero.png", "w": c["width"], "h": c["height"], "frames": c["frames"], "fps": c["fps"], "keep": c["keep"],
            "pieces": c["pieces"], "post_w": c["post"][0], "post_h": c["post"][1]}


def _node_recipe(jid: str) -> dict:
    rec, c = FX[jid]["recipe"], FX[jid]["compiled"]
    n = c["frames"] if c["preset"] != "detail" else c["keep"]
    size = [c["post"][0], c["post"][1]] if c["preset"] == "repair" else [c["width"] - c["pad"][0], c["height"] - c["pad"][1]]
    props = K.VideoPassProps.model_validate({"preset": rec["preset"], "strength": rec["strength"], "seed": FX[jid]["seed"], **({"area": rec["area"]} if rec.get("area") else {}),
                                             **({"words": rec["prompt_text"]} if rec.get("prompt_text") else {})})
    frames = Value(type="frames", paths=[f"x/{i:04d}.png" for i in range(n)], meta={"size": size, "rate": c["fps"]})
    ins = {"frames": frames, **({"depth": Value(type="frames", paths=[f"d/{i:04d}.png" for i in range(n)], meta={})} if rec["preset"] == "creative" else {})}
    return K.video_pass_recipe(props, ins, K._pass_placeholders(props, ins), "full")


@pytest.mark.parametrize("jid", list(FX))
def test_the_node_compiles_to_the_recorded_graph(jid: str, tmp_path: Path):
    rec = FX[jid]
    mine = parse_recipe(_node_recipe(jid))
    theirs = parse_recipe({**rec["recipe"], "seeds": [rec["seed"]]})
    assert (mine.preset, mine.model_id, mine.strength, mine.area, mine.prompt_text) == (theirs.preset, theirs.model_id, theirs.strength, theirs.area, theirs.prompt_text)
    roster = _roster(tmp_path, [mine])
    g_mine = build_layer_pass(mine, roster, rec["seed"], "p", _inputs(jid)).graph
    g_theirs = build_layer_pass(theirs, roster, rec["seed"], "p", _inputs(jid)).graph
    assert g_mine == g_theirs                                                        # the node's job and Post's: one graph
    assert _norm(g_mine) == _norm(rec["prompt"])                                      # … the one the recorded job ran


def test_its_settings_are_passes_own():
    d = {x.key: x for x in declare("node.video_pass")}
    p = {x.key: x for x in declare("pass")}
    assert [o.value for o in d["preset"].options] == ["cleanup", "creative", "face", "detail", "repair", "lipsync"]   # K4c-2: Face; PO5c-2: Lip-sync
    assert all((d[k].label, d[k].help) == (p[k].label, p[k].help) for k in ("preset", "strength", "area", "words", "pick", "ref_asset", "mouth"))
    assert d["speaker"].label == "the lines of" and "Clay" in (d["speaker"].help or "") and "not followed" in (d["speaker"].help or "")   # PO5c-2: its own help


def test_a_pass_over_frames_needs_them_and_creative_its_depth():
    base = {"kind": "layer_pass", "preset": "cleanup", "model_id": "m", "frames": ["a.png"], "rate": 16, "into": "graphs/grf_g/n/out"}
    with pytest.raises(ValueError, match="inside the project"):
        LayerPass.model_validate({**base, "into": "graphs/../../x"})
    assert LayerPass.model_validate(base).final_id == ""
    with pytest.raises(ValueError, match="final's layer"):
        LayerPass.model_validate({"kind": "layer_pass", "preset": "cleanup", "model_id": "m"})
    with pytest.raises(ValueError, match="depth"):
        LayerPass.model_validate({**base, "preset": "creative"})
    with pytest.raises(ValueError, match="person picked"):
        LayerPass.model_validate({**base, "preset": "face", "scope": "below", "step": {"take_id": "t", "stage": "read", "k": 0}})
    with pytest.raises(ValueError, match="person picked"):   # PO5c (D218): Lip-sync over frames is on a person picked, as Face
        LayerPass.model_validate({**base, "preset": "lipsync", "step": {"take_id": "t", "stage": "head", "k": 0}})


async def test_the_engine_runs_a_pass_over_frames(tmp_path: Path, object_info: dict):
    """Clean up over 9 frames of a node, on the fake engine: the result beside the job, no Final; the node takes it."""
    import test_lifecycle
    from loom2.models import registry
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        rig.queue.load()
        await rig.queue.start()
        spec = next(s for s in registry.video_specs() if s.graph == "wan22")
        from loom2.roster import ROSTER_BY_ID as R
        for rid in spec.weights():
            e = R[rid]
            (tmp_path / "models" / e.folder).mkdir(parents=True, exist_ok=True)
            (tmp_path / "models" / e.folder / e.name).write_bytes(b"x" * 16)
        src = rig.ws.path / "graphs" / "g" / "src"
        src.mkdir(parents=True)
        for i in range(9):
            Image.fromarray(np.full((48, 80, 3), 30 + i, np.uint8)).save(src / f"{i:04d}.png")
        paths = [f"graphs/g/src/{i:04d}.png" for i in range(9)]
        job = rig.queue.submit({"kind": "layer_pass", "preset": "cleanup", "strength": 0.1, "model_id": spec.id, "frames": paths, "rate": 16, "into": "graphs/grf_g/pass/out"})[0]
        j = await rig.wait(job.id, timeout=120)
        assert j.status == "done", (j.error, j.log_tail[-5:])
        assert len(j.result["frames"]) == 9 and j.result["size"] == [80, 48]
        assert all((rig.ws.path / p).is_file() for p in j.result["frames"]) and j.result["frames"][0] == "graphs/grf_g/pass/out/0000.png"
        assert not list((rig.ws.path / "finals").glob("*/final.json"))                                    # no Final made or touched
        from loom2.nodegraph import Ctx
        ctx = Ctx(root=rig.ws.path)
        props = K.VideoPassProps(preset="cleanup")
        out, _ = KINDS["video_pass"].land(ctx, props, {"frames": Value(type="frames", paths=paths, meta={"rate": 16})}, j.model_dump(), rig.ws.path / "graphs" / "g" / "pass")
        assert len(out["out"].paths) == 9 and out["out"].meta["size"] == [80, 48] and out["out"].paths[0].startswith("graphs/grf_g/pass/out/")
    finally:
        await rig.close()
