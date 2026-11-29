"""K0 (D210; proto03 07): the node graph — validation, order, fingerprints and staleness, the CPU nodes' maths, the runner keeping what is
made, and the parity of E77's graph with the five jobs the product queued for E77 (engine/spikes/k0/e77_jobs.json, recorded from the run)."""
from __future__ import annotations

import dataclasses
import json
import re
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

from loom2.nodegraph import KINDS, Ctx, Graph, Value, plan, run, validate
from loom2.nodegraph.kinds import clip_from_depth_recipe, guided_size, matte_recipe, props_of, redraw_recipe, still_size
from loom2.recipes import parse_recipe

ROOT = Path(__file__).resolve().parents[2]
K0 = ROOT / "engine" / "spikes" / "k0"


def _graph() -> Graph:
    return Graph.model_validate(json.loads((K0 / "e77.graph.json").read_text(encoding="utf-8")))


def _jobs() -> dict:
    return json.loads((K0 / "e77_jobs.json").read_text(encoding="utf-8"))["jobs"]


@pytest.fixture
def no_files(monkeypatch):
    """A scene pass's fingerprint reads its files; here a fixed salt stands in."""
    monkeypatch.setitem(KINDS, "scene_pass", dataclasses.replace(KINDS["scene_pass"], salt=lambda ctx, p: f"{p.final_id}/{p.layer}/{p.name}"))


def _normal(recipe: dict, seed: int | None = None) -> dict:
    r = dict(recipe)
    if seed is not None and r.get("seeds") == [0]:
        r["seeds"] = [seed]                                     # the queue drew this seed for a 0; the graph names it
    return parse_recipe(r).model_dump()


# ---- parity with E77 -----------------------------------------------------------------------------------------------------------------

SCENE = {"final_id": "fin_2b814db7", "stage_id": "stg_387698e9", "camera_id": "cam_ac0ab098", "rate": 16, "size": [848, 480]}


def test_e77_graph_is_valid():
    assert validate(_graph()) == []


@pytest.mark.parametrize("node, frame", [("still0", 0), ("still80", 80), ("still160", 160)])
def test_redraw_parity_with_e77(node, frame):
    rec = _jobs()[node]
    n = _graph().node(node)
    picture = Value(type="picture", paths=[f"finals/fin_2b814db7/plate/clay/{frame:04d}.png"], meta={**SCENE, "frame": frame})
    mine = redraw_recipe(props_of(n), {"picture": picture}, {"picture": rec["recipe"]["passes"]["clay"]})
    assert _normal(mine) == _normal(rec["recipe"], rec["seed"])


def test_clip_parity_with_e77():
    j = _jobs()
    rec = j["clip"]
    guide = Value(type="frames", paths=[f"finals/fin_2b814db7/plate/depth/{i:04d}.png" for i in range(161)], meta=SCENE)
    prepared = {"start": j["still0"]["outputs"]["asset_ids"][0], "guide": rec["recipe"]["guide"]["asset_id"],
                "keys": {80: j["still80"]["outputs"]["asset_ids"][0], 160: j["still160"]["outputs"]["asset_ids"][0]}}
    start = Value(type="picture", asset_id=prepared["start"])
    mine = clip_from_depth_recipe(props_of(_graph().node("clip")), {"start": start, "guide": guide}, prepared)
    assert _normal(mine) == _normal(rec["recipe"], rec["seed"])


def test_matte_parity_with_e77():
    rec = _jobs()["matte"]
    clip = Value(type="clip", clip_id=rec["recipe"]["clip_id"])
    assert _normal(matte_recipe(props_of(_graph().node("matte")), {"clip": clip}, {})) == _normal(rec["recipe"])


def test_sizes_match_the_product():
    from loom2.finals import plate_path_size

    class F:
        size = {"w": 0, "h": 0}
    for w, h in [(848, 480), (480, 848), (1280, 720), (1920, 1080), (720, 1280)]:
        F.size = {"w": w, "h": h}
        assert guided_size(w, h, 576, 64) == plate_path_size(F, 576, 64)
    assert still_size(848, 480) == (1280, 720)                  # the route's 720 on the short side for a 16:9 format
    assert still_size(1080, 1920) == (720, 1280)


# ---- validation, order, staleness -----------------------------------------------------------------------------------------------------

def test_validate_names_the_faults():
    g = _graph()
    g.node("still0").inputs["picture"].node = "region"              # a mask into a picture input
    g.node("matte").inputs = {}                                     # its clip not connected
    g.node("over").inputs["glow"] = g.node("over").inputs["bg"]     # no such input
    g.node("f0").props["index"] = -1                                # a bad property
    faults = " | ".join(validate(g))
    assert "still0.picture: wants picture, region.out gives mask" in faults
    assert "matte: its input 'clip' is not connected" in faults
    assert "Over has no input 'glow'" in faults
    assert "f0: index" in faults


def test_a_loop_is_refused():
    g = _graph()
    g.node("clay").inputs["x"] = g.node("f0").inputs["frames"]      # scene_pass has no inputs at all
    assert any("no input 'x'" in f for f in validate(g))
    g = _graph()
    g.node("f0").inputs["frames"].node = "still0"                   # f0 → still0 → f0
    g.node("f0").inputs["frames"].out = "out"
    assert any("a loop" in f or "wants frames" in f for f in validate(g))


def _all_done(g: Graph, ctx: Ctx) -> None:
    from loom2.nodegraph import Take
    for p in plan(g, ctx):
        p.node.takes.append(Take(fingerprint=p.fingerprint, outputs={}, at="t"))


def test_stale_spreads_down_and_only_down(no_files, tmp_path):
    g, ctx = _graph(), Ctx(root=tmp_path)
    assert {p.state for p in plan(g, ctx)} == {"owed"}
    _all_done(g, ctx)
    assert {p.state for p in plan(g, ctx)} == {"done"}
    g.node("matte").props["threshold"] = 0.3
    stale = {p.node.id for p in plan(g, ctx) if p.state == "stale"}
    assert stale == {"matte", "over"}
    g.node("matte").props["threshold"] = 0.4                        # back as it was: the first takes match again
    assert {p.state for p in plan(g, ctx)} == {"done"}
    g.node("still80").props["seed"] = 78
    stale = {p.node.id for p in plan(g, ctx) if p.state == "stale"}
    assert stale == {"still80", "clip", "matte", "over"}


def test_a_default_written_or_left_out_fingerprints_alike(no_files, tmp_path):
    a, b = _graph(), _graph()
    b.node("matte").props = {}                                      # mode subject, text person, threshold 0.4 are the defaults
    pa = {p.node.id: p.fingerprint for p in plan(a, Ctx(root=tmp_path))}
    pb = {p.node.id: p.fingerprint for p in plan(b, Ctx(root=tmp_path))}
    assert pa == pb


# ---- the runner -----------------------------------------------------------------------------------------------------------------------

def _png(p: Path, arr: np.ndarray, mode: str) -> None:
    p.parent.mkdir(parents=True, exist_ok=True)
    Image.fromarray(arr.astype(np.uint8), mode).save(p)


class FakeBackend:
    def __init__(self, root: Path):
        self.root, self.jobs = root, []

    def import_file(self, path: Path) -> dict:
        return {"id": f"ast_in{len(self.jobs)}"}

    def run_job(self, recipe: dict) -> dict:
        self.jobs.append(recipe)
        _png(self.root / "assets" / f"ast_out{len(self.jobs)}.png", np.zeros((4, 4, 3)), "RGB")
        return {"id": f"job_{len(self.jobs)}", "seed": recipe["seeds"][0] or 99, "recipe": recipe,
                "result": {"asset_ids": [f"ast_out{len(self.jobs)}"]}}

    def asset_path(self, asset_id: str) -> Path:
        return self.root / "assets" / f"{asset_id}.png"


def test_run_makes_the_owed_then_keeps_them(no_files, monkeypatch, tmp_path):
    from loom2.nodegraph.kinds import Value as V
    frames = [f"pass/{i:04d}.png" for i in range(3)]
    for f in frames:
        _png(tmp_path / f, np.zeros((4, 4)), "L")
    monkeypatch.setitem(KINDS, "scene_pass", dataclasses.replace(
        KINDS["scene_pass"], make=lambda ctx, p, i, here: ({"out": V(type="frames", paths=frames, meta=SCENE)}, {})))
    g = Graph.model_validate({"id": "grf_t", "name": "t", "nodes": [
        {"id": "clay", "kind": "scene_pass", "props": {"final_id": "fin_x", "layer": "l", "pass": "clay"}},
        {"id": "f1", "kind": "frame", "props": {"index": 1}, "inputs": {"frames": {"node": "clay"}}},
        {"id": "still", "kind": "redraw", "props": {"prompt": "a still", "seed": 5}, "inputs": {"picture": {"node": "f1"}}}]})
    saved = []
    be = FakeBackend(tmp_path)
    ctx = Ctx(root=tmp_path, backend=be)
    rep = run(g, ctx, save=lambda x: saved.append(1), log=lambda s: None)
    assert [r["state"] for r in rep] == ["made", "made", "made"] and len(be.jobs) == 1 and len(saved) == 3
    assert be.jobs[0]["passes"] == {"clay": "ast_in0"} and be.jobs[0]["width"] == 1280      # the frame imported, the still's size
    assert g.node("still").takes[0].outputs["out"].asset_id == "ast_out1" and g.node("still").takes[0].seed == 5
    rep = run(g, ctx, save=lambda x: saved.append(1), log=lambda s: None)
    assert [r["state"] for r in rep] == ["kept"] * 3 and len(be.jobs) == 1                    # nothing runs twice
    g.node("still").props["seed"] = 6
    rep = run(g, ctx, save=lambda x: None, log=lambda s: None)
    assert [r["state"] for r in rep] == ["kept", "kept", "made"] and len(be.jobs) == 2
    assert len(g.node("still").takes) == 2                                                     # the first take is kept


def test_run_without_the_gpu_leaves_the_gpu_nodes_owed(no_files, monkeypatch, tmp_path):
    from loom2.nodegraph.kinds import Value as V
    paths = [f"p/{k:04d}.png" for k in range(161)]
    for p in paths:
        _png(tmp_path / p, np.zeros((2, 2)), "L")
    monkeypatch.setitem(KINDS, "scene_pass", dataclasses.replace(
        KINDS["scene_pass"], make=lambda ctx, p, i, here: ({"out": V(type="frames", paths=paths, meta=SCENE)}, {})))
    g = _graph()
    rep = {r["node"]: r["state"] for r in run(g, Ctx(root=tmp_path), save=lambda x: None, gpu=False, log=lambda s: None)}
    assert rep["still0"] == "owed" and rep["clip"] == "waits" and rep["over"] == "waits" and rep["f0"] == "made"


def test_mask_and_over_maths(tmp_path):
    """Over: the matte (bilinear to the base's size) kept inside the region, softened, the top resized to the base (LANCZOS) — E77's
    compose rule, in general words."""
    from loom2.final_assembly import soft
    root = tmp_path
    depth = np.zeros((20, 30)); depth[8:12, 10:14] = 3                # something a few levels in front of the background's 0
    _png(root / "d/0000.png", depth, "L")
    matte = np.zeros((10, 15)); matte[2:8, 3:12] = 255
    _png(root / "m/0000.png", matte, "L")
    _png(root / "bg/0000.png", np.full((20, 30, 3), 10), "RGB")
    _png(root / "fg/0000.png", np.full((40, 60, 3), 200), "RGB")
    ctx = Ctx(root=root)
    v = lambda t, d: Value(type=t, paths=[f"{d}/0000.png"])
    mask, _ = KINDS["mask_from_depth"].make(ctx, KINDS["mask_from_depth"].props(grow=2), {"depth": v("frames", "d")}, root / "w1")
    region = np.asarray(Image.open(root / mask["out"].paths[0]))
    assert region.sum() // 255 == 8 * 8                               # the 4 × 4 grown by 2 on each side
    out, _ = KINDS["over"].make(ctx, KINDS["over"].props(soft=0.8), {"fg": v("frames", "fg"), "bg": v("frames", "bg"),
                                                                     "matte": v("mask", "m"), "region": mask["out"]}, root / "w2")
    cm = np.asarray(Image.open(root / "m/0000.png").convert("L").resize((30, 20), Image.BILINEAR), np.float32) / 255
    a = soft(cm * (region > 127), 0.8)
    want = np.clip(10 * (1 - a) + 200 * a + 0.5, 0, 255).astype(np.uint8)
    got = np.asarray(Image.open(root / out["out"].paths[0]))
    assert np.array_equal(got[..., 0], want)
    cut = np.asarray(Image.open(root / out["cut"].paths[0]))
    assert cut.shape == (20, 30, 4) and np.array_equal(cut[..., 3], np.clip(a * 255 + 0.5, 0, 255).astype(np.uint8))


# ---- G7 ------------------------------------------------------------------------------------------------------------------------------

def test_no_task_is_named_in_the_package():
    src = ROOT / "orchestrator" / "loom2" / "nodegraph"
    words = re.compile(r"\b(crowds?|walkers?|walks?|streets?|kerbs?|passers?-by)\b", re.I)
    for p in src.glob("*.py"):
        hits = [m.group(0) for m in words.finditer(p.read_text(encoding="utf-8"))]
        assert not hits, f"{p.name} names a task: {hits} (G7 — a task is a graph, not code)"
