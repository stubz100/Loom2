"""K4c-2 (D210, D208; proto03 14): Face as a node — A pass over frames on a person picked. Two jobs recorded on Followed (`fixtures/k4c2_face.json`:
Face over everything below on Nora, its read with the character's picture and its first head batch): the node's read recipe compiles to the
read graph that ran, and the head batch its finisher queues to the head graph that ran. On the fake engine the whole chain runs over a node's
frames — the read, the head batches each queued by the one before, the heads pasted back — the node following it to the end; no Final, the
work folder gone, the frames the node's."""
from __future__ import annotations

import asyncio
import json
import re
from pathlib import Path

import numpy as np
from PIL import Image
from pydantic import BaseModel

from loom2.engine.graphs import build_face_pass, build_take_pose, recipe_weights
from loom2.nodegraph import KINDS, Ctx, Graph, NodeKind, Value, run
from loom2.nodegraph import kinds as K
from loom2.recipes import parse_recipe
from loom2.roster import ROSTER_BY_ID, Roster

FX = json.loads((Path(__file__).parent / "fixtures" / "k4c2_face.json").read_text(encoding="utf-8"))
READ, HEAD = FX["job_84e831c7"], FX["job_eaf7c5ce"]


def _norm(g: dict) -> dict:
    s = re.sub(r"\b(ast|job|clp|take)_[0-9a-f]{8}\b", lambda m: f"{m.group(1)}_<id>", json.dumps(g, sort_keys=True))
    return json.loads(re.sub(r'"filename_prefix": "[^"]*"', '"filename_prefix": "<out>"', s))


def _roster(tmp: Path, recs: list) -> Roster:
    root = tmp / "models"
    for r in recs:
        for rid in [*recipe_weights(r), "sam3"]:
            e = ROSTER_BY_ID.get(rid)
            if e is not None:
                (root / e.folder).mkdir(parents=True, exist_ok=True)
                (root / e.folder / e.name).write_bytes(b"x" * 16)
    return Roster(root, variant="full").scan()


def _node_read() -> dict:
    c, r = READ["compiled"], READ["recipe"]
    props = K.VideoPassProps.model_validate({"preset": "face", "pick": r["pick"], "ref_asset": r.get("ref_asset"), "seed": READ["seed"]})
    frames = Value(type="frames", paths=[f"x/{i:04d}.png" for i in range(c["frames"])], meta={"size": [c["width"], c["height"]], "rate": c["fps"]})
    return K.video_pass_recipe(props, {"frames": frames}, K._pass_placeholders(props, {"frames": frames}), "full")


def test_the_read_compiles_to_the_recorded_graph(tmp_path: Path):
    c = READ["compiled"]
    mine = parse_recipe(_node_read())
    theirs = parse_recipe(READ["recipe"])
    assert (mine.model_id, mine.pick, mine.ref_asset, mine.step.stage) == (theirs.model_id, theirs.pick, theirs.ref_asset, "read")
    i = {"stage": "read", "video": "in.mp4", "frames": c["frames"], "w": c["width"], "h": c["height"], "fps": c["fps"], "ref": "ref_src.png"}
    roster = _roster(tmp_path, [mine])
    g = build_take_pose(mine, roster, "p", i).graph
    assert g == build_take_pose(theirs, roster, "p", i).graph and _norm(g) == _norm(READ["prompt"])


def test_the_head_batch_queued_compiles_to_the_recorded_graph(tmp_path: Path):
    c = HEAD["compiled"]
    read = _node_read()
    nxt = parse_recipe({**read, "model_id": c["model_id"], "step": {"take_id": "take_node", "stage": "head", "k": 0}, "seeds": [HEAD["seed"]]})   # as _queue_face_step makes it
    theirs = parse_recipe({**HEAD["recipe"], "seeds": [HEAD["seed"]]})
    i = {"stage": "head", "k": 0, "of": c["of"], "pose": "pose_head.mp4", "ref": "ref_head.png", "face": None, "carry": [], "w": c["width"], "h": c["height"],
         "frames": c["frames"], "offset": c["offset"], "fps": c["fps"]}
    roster = _roster(tmp_path, [nxt])
    g = build_face_pass(nxt, roster, HEAD["seed"], "p", i, "full").graph
    assert g == build_face_pass(theirs, roster, HEAD["seed"], "p", i, "full").graph and _norm(g) == _norm(HEAD["prompt"])
    assert len(K.video_pass_recipes(K.VideoPassProps(preset="face", pick=[1, 1, 0]), {"frames": Value(type="frames", paths=[""] * 161, meta={"size": [64, 64]})},
                                    {"frames": [""] * 161, "rate": 16, "into": "x"})) == 1 + 3                  # the plan's cost: the read and three batches


class _None(BaseModel):
    pass


async def test_the_chain_runs_over_a_node_s_frames(tmp_path: Path, object_info: dict, monkeypatch):
    import test_lifecycle
    from test_compositions_ae1 import N, S
    from loom2.models import registry
    from loom2.nodegraph.backend import InProcessBackend
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        reader = next(s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector"))
        animate = registry.animate_specs()[0]
        for rids in (reader.weights(), [reader.roles.extra["detector"]], animate.weights(), ["sam3"]):
            for rid in rids:
                e = ROSTER_BY_ID[rid]
                (tmp_path / "models" / e.folder).mkdir(parents=True, exist_ok=True)
                (tmp_path / "models" / e.folder / e.name).write_bytes(b"x" * 16)
        src = rig.ws.path / "graphs" / "grf_face" / "src"
        src.mkdir(parents=True)
        for i in range(N):
            Image.fromarray(np.full((S, S, 3), 90 + i, np.uint8)).save(src / f"{i:04d}.png")
        frames = [f"graphs/grf_face/src/{i:04d}.png" for i in range(N)]
        make = lambda ctx, p, ins, here: ({"out": Value(type="frames", paths=frames, meta={"size": [S, S], "rate": 16})}, {})   # noqa: E731
        monkeypatch.setitem(KINDS, "frames_here", NodeKind("frames_here", "Frames", {}, {"out": "frames"}, _None, make=make))
        rig.queue.load()
        await rig.queue.start()
        g = Graph.model_validate({"id": "grf_face", "name": "face", "nodes": [
            {"id": "src", "kind": "frames_here"},
            {"id": "face", "kind": "video_pass", "props": {"preset": "face", "pick": [S * 0.3, S * 0.15, 1]}, "inputs": {"frames": {"node": "src"}}}]})
        be = InProcessBackend(rig.ws, rig.catalogue, rig.queue, asyncio.get_running_loop(), g.id, poll_s=0.05)
        rep = await asyncio.to_thread(run, g, Ctx(root=rig.ws.path, backend=be), lambda x: None, log=lambda s: None)
        made = next(r for r in rep if r["node"] == "face")
        assert made["state"] == "made" and len(made["job_ids"]) >= 2                                  # the read, then the head batch(es) it queued
        kinds = [rig.queue.jobs[j].recipe["step"]["stage"] for j in made["job_ids"]]
        assert kinds[0] == "read" and set(kinds[1:]) == {"head"}
        out = g.node("face").takes[-1].outputs["out"]
        assert len(out.paths) == N and all(p.startswith("graphs/grf_face/face/") for p in out.paths)
        with Image.open(rig.ws.path / out.paths[0]) as im:
            assert im.size == (S, S)
        here = rig.ws.path / out.paths[0]
        assert not (here.parent.parent / "work").exists()                                              # the work folder gone, the frames kept
        assert not list((rig.ws.path / "finals").glob("*/final.json"))                                 # no Final made or touched
    finally:
        await rig.close()
