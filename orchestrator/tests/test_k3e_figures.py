"""K3e (D210; proto03 13): Layered's figures as nodes. Two figures recorded on Followed (`fixtures/k3e_followed_figures.json`, fin_92d559c1:
Nora performed in her window, the man with the newspaper at the frame) — Animate figure rebuilt from their placed reference and pose sequence
gives each of their three batches' recipes as the queue parsed them (a later batch continuing the clip before it). The run: the batches one
after the other, each chained to the clip before, stitched to the frames owed, a windowed figure laid back into the frame. The plan: the sum
of the batches. The starter: a Layered version with a figure performed is Layered."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
from PIL import Image

from loom2.nodegraph import KINDS, Ctx, Graph, Value, plan
from loom2.nodegraph import kinds as K
from loom2.nodegraph.starters import starter_for
from loom2.recipes import parse_recipe
from loom2.story import ShotVersion

FX = json.loads((Path(__file__).parent / "fixtures" / "k3e_followed_figures.json").read_text(encoding="utf-8"))


class Assets:
    def asset_record(self, aid: str) -> dict:
        return {**FX["assets"][aid], "id": aid, "path": f"assets/{aid}.bin"}


CTX = Ctx(root=Path("."), backend=Assets())


def _value(kind: str, aid: str) -> Value:
    k = KINDS[kind]
    return k.make(CTX, k.props.model_validate({"asset_id": aid}), {}, Path("."))[0]["out"]


def _figure(lid: str) -> tuple[K.AnimateFigureProps, dict[str, Value]]:
    fig = FX["figures"][lid]
    p = K.AnimateFigureProps.model_validate({"prompt": fig["batches"][0]["recipe"]["prompt_text"], "seed": fig["seed"], "window": fig["window"] or None,
                                             "frame_size": [FX["final"]["size"]["w"], FX["final"]["size"]["h"]] if fig["window"] else None})
    return p, {"reference": _value("picture_asset", fig["reference"]), "guide": _value("sequence_asset", fig["guide"])}


def test_every_batch_is_the_recorded_one():
    for lid, fig in FX["figures"].items():
        p, ins = _figure(lid)
        prepared = K._figure_prepare(CTX, p, ins, Path("."))
        bs = K.figure_batches(p, ins["guide"])
        assert [b["frames"] for b in bs] == [b["recipe"]["frames"] for b in fig["batches"]], lid
        for k, (b, rec) in enumerate(zip(bs, fig["batches"])):
            prev = fig["batches"][k - 1]["clip_id"] if k else None                 # the clip the batch before made
            mine = K.figure_recipe(p, ins, prepared, "full", b, prev)
            assert parse_recipe(mine).model_dump() == parse_recipe(rec["recipe"]).model_dump(), (lid, k)
        assert len(K.animate_figure_recipes(p, ins, prepared)) == len(fig["batches"])


class Fake:
    """A backend that makes each batch a clip of grey frames and remembers what it was asked."""
    def __init__(self, root: Path) -> None:
        self.root, self.asked = root, []

    def asset_record(self, aid: str) -> dict:
        return Assets().asset_record(aid)

    def run_job(self, recipe: dict) -> dict:
        self.asked.append(recipe)
        cid = f"clp_b{len(self.asked)}"
        d = self.root / "clips" / cid
        d.mkdir(parents=True)
        for i in range(recipe["frames"]):
            Image.fromarray(np.full((recipe["height"], recipe["width"], 3), len(self.asked) * 40, np.uint8)).save(d / f"{i:04d}.png")
        return {"id": f"job_{len(self.asked)}", "seed": 7, "result": {"clip_id": cid}}


def test_the_run_chains_stitches_and_lays_the_window_back(tmp_path: Path, monkeypatch):
    fake = Fake(tmp_path)
    monkeypatch.setattr(K, "_clip_files", lambda ctx, cid: sorted((tmp_path / "clips" / cid).glob("*.png")))
    ctx = Ctx(root=tmp_path, backend=fake)
    p, ins = _figure("fig_7pe3mq4s")
    out, info = K._figure_perform(ctx, p, ins, tmp_path / "graphs" / "g" / "fig")
    assert [r["chain"]["clip_id"] for r in fake.asked] == [None, "clp_b1", "clp_b2"]     # each batch continues the one before
    assert len(out["out"].paths) == len(out["window"].paths) == FX["final"]["frames"]    # stitched: the carried frames dropped
    with Image.open(tmp_path / out["out"].paths[0]) as a, Image.open(tmp_path / out["window"].paths[0]) as b:
        assert a.size == (FX["final"]["size"]["w"], FX["final"]["size"]["h"]) and b.size == (480, 848)   # laid back into the frame
    assert info == {"job_ids": ["job_1", "job_2", "job_3"], "seed": 7} and out["out"].meta["clips"] == ["clp_b1", "clp_b2", "clp_b3"]


def test_the_plan_sums_the_batches():
    fig = FX["figures"]["fig_uzxq4e4m"]
    g = Graph.model_validate({"id": "grf_t", "name": "t", "nodes": [
        {"id": "ref", "kind": "picture_asset", "props": {"asset_id": fig["reference"]}},
        {"id": "pose", "kind": "sequence_asset", "props": {"asset_id": fig["guide"]}},
        {"id": "fig", "kind": "animate_figure", "props": {"prompt": "x"}, "inputs": {"reference": {"node": "ref"}, "guide": {"node": "pose"}}}]})
    ctx = Ctx(root=Path("."), backend=Assets(), estimate=lambda r: {"seconds": r["frames"] * 2.0, "vram_gb": 14.0, "source": "test"})
    cost = next(x for x in plan(g, ctx, costs=True) if x.node.id == "fig").cost
    assert cost == {"seconds": (77 + 77 + 17) * 2.0, "vram_gb": 14.0, "source": "test", "jobs": 3}


def test_a_layered_version_with_a_performed_final_is_layered():
    class F:
        layers = [type("L", (), {"kind": "figure", "status": "done", "reference_asset_id": "ast_a", "guide_asset_id": "ast_b", "batches": [{"job_id": "j"}]})()]
    assert starter_for("layered", ShotVersion(id="v1"), F()) == "layered" and starter_for(None, ShotVersion(id="v1"), F()) == "layered"
    assert starter_for("one_pass", ShotVersion(id="v1"), F()) == "one_pass" and starter_for("layered", ShotVersion(id="v1"), None) is None
