"""K2a / K2c (D210; proto03 12): groups and the plan's costs. A group's nodes are the record's (their takes kept on them), a node keeps its
fingerprint when it moves into a group, a change inside a group marks exactly what reads it, groups nest, a structural fault is named;
the plan carries what each node will give forward (no file made) and asks the queue's estimate for each GPU node not done."""
from __future__ import annotations

import dataclasses
import json
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from loom2.nodegraph import KINDS, Ctx, Graph, Value, fingerprints, plan, run, validate
from loom2.nodegraph.compile import flatten

ROOT = Path(__file__).resolve().parents[2]
SCENE = {"final_id": "fin_2b814db7", "stage_id": "stg_387698e9", "camera_id": "cam_ac0ab098", "rate": 16, "size": [848, 480]}


def _e77() -> Graph:
    return Graph.model_validate(json.loads((ROOT / "engine" / "spikes" / "k0" / "e77.graph.json").read_text(encoding="utf-8")))


@pytest.fixture
def passes(monkeypatch, tmp_path):
    """Scene passes without a project: 161 small frames, a fixed salt."""
    paths = [f"p/{i:04d}.png" for i in range(161)]
    for p in paths:
        (tmp_path / p).parent.mkdir(parents=True, exist_ok=True)
        Image.fromarray(np.zeros((2, 2), np.uint8), "L").save(tmp_path / p)
    make = lambda ctx, p, i, here: ({"out": Value(type="frames", paths=paths, meta=SCENE)}, {})
    monkeypatch.setitem(KINDS, "scene_pass", dataclasses.replace(KINDS["scene_pass"], salt=lambda ctx, p: f"{p.final_id}/{p.layer}/{p.name}",
                                                                 make=make, dry=lambda ctx, p, i: make(ctx, p, i, None)[0]))
    return tmp_path


def _grouped() -> Graph:
    """E77 with its cut-out (matte, region, over) packed into a group `cutout`: three ports in, two out."""
    g = _e77().model_dump()
    inner_ids = {"matte", "region", "over"}
    inner = [n for n in g["nodes"] if n["id"] in inner_ids]
    for n in inner:
        for k, r in n["inputs"].items():
            if r["node"] not in inner_ids:
                n["inputs"][k] = {"node": "in", "out": {"clip": "clip", "depth": "depth", "street": "bg"}[r["node"]]}
    group = {"id": "cutout", "kind": "group", "props": {}, "inputs": {"clip": {"node": "clip"}, "depth": {"node": "depth"}, "bg": {"node": "street"}},
             "graph": {"id": "grf_cutout", "name": "the cut-out", "nodes": [
                 {"id": "in", "kind": "group_input", "props": {"ports": {"clip": "clip", "depth": "frames", "bg": "frames"}}},
                 *inner,
                 {"id": "out", "kind": "group_output", "inputs": {"out": {"node": "over", "out": "out"}, "cut": {"node": "over", "out": "cut"}}}]}}
    g["nodes"] = [n for n in g["nodes"] if n["id"] not in inner_ids] + [group]
    return Graph.model_validate(g)


def test_a_group_validates_and_flattens(passes):
    g = _grouped()
    assert validate(g) == []
    flat = {n.id for n in flatten(g).nodes}
    assert {"cutout/matte", "cutout/region", "cutout/over", "clip", "still0"} <= flat and "cutout" not in flat and "cutout/in" not in flat
    over = next(n for n in flatten(g).nodes if n.id == "cutout/over")
    assert {k: r.node for k, r in over.inputs.items()} == {"fg": "clip", "bg": "street", "matte": "cutout/matte", "region": "cutout/region"}


def test_moving_into_a_group_keeps_the_fingerprints(passes):
    ctx = Ctx(root=passes)
    plain, grouped = fingerprints(_e77(), ctx), fingerprints(_grouped(), ctx)
    for nid in ("matte", "region", "over"):
        assert grouped[f"cutout/{nid}"] == plain[nid]                       # the takes made before the move still match
    assert {k: v for k, v in grouped.items() if "/" not in k} == {k: v for k, v in plain.items() if k not in ("matte", "region", "over")}


def _all_done(g: Graph, ctx: Ctx) -> None:
    from loom2.nodegraph import Take
    for p in plan(g, ctx):
        p.node.takes.append(Take(fingerprint=p.fingerprint, outputs={}, at="t"))


def test_a_change_inside_a_group_marks_what_reads_it(passes):
    g, ctx = _grouped(), Ctx(root=passes)
    _all_done(g, ctx)
    inner = g.node("cutout").graph
    assert all(len(n.takes) == 1 for n in inner.nodes if n.kind not in ("group_input", "group_output"))   # the takes are the record's
    inner.node("matte").props["threshold"] = 0.3
    assert {p.node.id for p in plan(g, ctx) if p.state == "stale"} == {"cutout/matte", "cutout/over"}
    inner.node("matte").props["threshold"] = 0.4
    g.node("still80").props["seed"] = 78                                    # upstream of the group: through it
    assert {p.node.id for p in plan(g, ctx) if p.state == "stale"} == {"still80", "clip", "cutout/matte", "cutout/over"}


class FakeBackend:
    def __init__(self, root: Path):
        self.root, self.jobs = root, []

    def import_file(self, path: Path) -> dict:
        return {"id": "ast_in"}

    def run_job(self, recipe: dict) -> dict:
        self.jobs.append(recipe)
        (self.root / "assets").mkdir(exist_ok=True)
        Image.fromarray(np.zeros((4, 4, 3), np.uint8), "RGB").save(self.root / "assets" / f"ast_o{len(self.jobs)}.png")
        return {"id": f"job_{len(self.jobs)}", "seed": recipe["seeds"][0] or 1, "recipe": recipe, "result": {"asset_ids": [f"ast_o{len(self.jobs)}"]}}

    def asset_path(self, aid: str) -> Path:
        return self.root / "assets" / f"{aid}.png"


def _nested() -> Graph:
    """A scene pass outside; inside a group, another group whose inside picks a frame and redraws it."""
    still = {"id": "deep", "kind": "group", "inputs": {"frames": {"node": "in", "out": "frames"}}, "graph": {"id": "grf_deep", "name": "deep", "nodes": [
        {"id": "in", "kind": "group_input", "props": {"ports": {"frames": "frames"}}},
        {"id": "f1", "kind": "frame", "props": {"index": 1}, "inputs": {"frames": {"node": "in", "out": "frames"}}},
        {"id": "still", "kind": "redraw", "props": {"prompt": "a still", "seed": 5}, "inputs": {"picture": {"node": "f1"}}},
        {"id": "out", "kind": "group_output", "inputs": {"still": {"node": "still"}}}]}}
    return Graph.model_validate({"id": "grf_n", "name": "n", "nodes": [
        {"id": "clay", "kind": "scene_pass", "props": {"final_id": "fin_x", "layer": "l", "pass": "clay"}},
        {"id": "outer", "kind": "group", "inputs": {"frames": {"node": "clay"}}, "graph": {"id": "grf_outer", "name": "outer", "nodes": [
            {"id": "in", "kind": "group_input", "props": {"ports": {"frames": "frames"}}}, still,
            {"id": "out", "kind": "group_output", "inputs": {"picture": {"node": "deep", "out": "still"}}}]}},
        {"id": "again", "kind": "redraw", "props": {"prompt": "again", "seed": 6}, "inputs": {"picture": {"node": "outer", "out": "picture"}}}]})


def test_groups_nest_and_a_run_keeps_the_takes_on_the_inside(passes):
    g = _nested()
    assert validate(g) == []
    be = FakeBackend(passes)
    rep = run(g, Ctx(root=passes, backend=be), save=lambda x: None, log=lambda s: None)
    assert [r["node"] for r in rep] == ["clay", "outer/deep/f1", "outer/deep/still", "again"] and len(be.jobs) == 2
    inner = g.node("outer").graph.node("deep").graph.node("still")
    assert len(inner.takes) == 1 and inner.takes[0].outputs["out"].asset_id == "ast_o1"
    assert be.jobs[1]["passes"] == {"clay": "ast_o1"}                        # what the group gave is what the outside read
    assert [r["state"] for r in run(g, Ctx(root=passes, backend=be), save=lambda x: None, log=lambda s: None)] == ["kept"] * 4


def test_structural_faults_are_named():
    g = _nested().model_dump()
    g["nodes"][1]["inputs"]["nope"] = {"node": "clay"}                       # a port the group does not declare
    g["nodes"][2]["inputs"]["picture"]["out"] = "missing"                    # an output the group does not give
    faults = " | ".join(validate(Graph.model_validate(g)))
    assert "outer: the group has no input port 'nope'" in faults and "again.picture: the group outer gives no 'missing'" in faults
    g2 = _nested().model_dump()
    g2["nodes"][1]["graph"] = None
    assert validate(Graph.model_validate(g2)) == ["outer: a group holds a graph"]


def test_the_plan_says_each_gpu_node_s_cost(passes):
    seen: list[dict] = []
    ctx = Ctx(root=passes, estimate=lambda r: (seen.append(r), {"seconds": {"stage_shot": 10, "i2v": 260, "matte_sequence": 75}[r["kind"]], "vram_gb": 9})[1])
    pl = {p.node.id: p for p in plan(_e77(), ctx, costs=True)}
    assert {k: p.cost["seconds"] for k, p in pl.items() if p.cost} == {"still0": 10, "still80": 10, "still160": 10, "clip": 260, "matte": 75}
    clip = next(r for r in seen if r["kind"] == "i2v")
    assert (clip["frames"], clip["width"], clip["height"], [b["frame"] for b in clip["beats"]]) == (161, 1024, 576, [80, 160])   # carried forward, dry
    assert not (passes / "graphs").exists()                                   # a plan makes no file
    assert pl["over"].cost is None and pl["over"].why is None                 # a CPU node costs nothing here


def test_a_done_node_costs_nothing_and_an_unknown_input_says_why(passes):
    ctx = Ctx(root=passes, estimate=lambda r: {"seconds": 1, "vram_gb": 1})
    g = _e77()
    _all_done(g, ctx)
    assert all(p.cost is None for p in plan(g, ctx, costs=True))
    assert next(p for p in plan(_e77(), Ctx(root=passes), costs=True) if p.node.id == "still0").why == "no estimate here"
