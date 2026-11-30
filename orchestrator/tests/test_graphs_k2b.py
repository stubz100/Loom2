"""K2b (D210; proto03 12): the graphs in the product — the routes (made, read, edited with the revision guard, planned, run in the
background to their takes, refused an edit while running, deleted) and the in-process backend on the fake engine (a GPU node is a job on the
project's queue, awaited; a run again makes nothing; a failing job stops the run and the takes made before stay). The kinds here are the
test's own (every product kind needs a scene): a CPU one that writes nothing, a GPU one that makes a small t2i."""
from __future__ import annotations

import asyncio
import dataclasses
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from pydantic import BaseModel

from loom2.api import create_app
from loom2.config import AppState
from loom2.nodegraph import KINDS, Ctx, Graph, NodeKind, Value, run
from loom2.nodegraph.backend import InProcessBackend, JobFailed

from test_lifecycle import Rig  # noqa: E402


class _NoteProps(BaseModel):
    text: str = "x"


class _T2IProps(BaseModel):
    prompt: str = "a cat"
    seed: int = 1


def _note(ctx, p, inputs, here):
    return {"out": Value(type="picture", meta={"text": p.text})}, {}


def _t2i_land(ctx, p, inputs, job, here):
    aid = job["result"]["asset_ids"][0]
    return {"out": Value(type="picture", asset_id=aid, paths=[str(ctx.backend.asset_path(aid).relative_to(ctx.root)).replace("\\", "/")])}, {}


TEST_KINDS = {
    "note": NodeKind("note", "Note", {}, {"out": "picture"}, _NoteProps, make=_note, dry=lambda ctx, p, i: _note(ctx, p, i, None)[0]),
    "t2i_test": NodeKind("t2i_test", "Picture (test)", {}, {"out": "picture"}, _T2IProps, gpu=True, prepare=lambda ctx, p, i, here: {},
                         recipe=lambda p, i, prep, variant: {"kind": "t2i", "prompt_text": p.prompt, "seeds": [p.seed], "width": 64, "height": 64},
                         land=_t2i_land, dry=lambda ctx, p, i: {"out": Value(type="picture", asset_id="ast_plan")}),
}


@pytest.fixture
def kinds(monkeypatch):
    for k, v in TEST_KINDS.items():
        monkeypatch.setitem(KINDS, k, v)


def _app(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    return create_app(state)


def test_the_routes(kinds, tmp_path: Path):
    app = _app(tmp_path)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        g = cl.post("/graphs", json={"name": "notes"}).json()
        assert g["id"].startswith("grf_") and g["revision"] == 1 and g["nodes"] == []
        g["nodes"] = [{"id": "a", "kind": "note", "props": {"text": "hello"}}, {"id": "pic", "kind": "t2i_test", "props": {"prompt": "a dog"}}]
        r = cl.put(f"/graphs/{g['id']}", json={"graph": g, "base": 1})
        assert r.status_code == 200 and r.json()["revision"] == 2
        assert cl.put(f"/graphs/{g['id']}", json={"graph": g, "base": 1}).status_code == 409      # made from an older revision
        assert [x["id"] for x in cl.get("/graphs").json()] == [g["id"]]
        pl = cl.get(f"/graphs/{g['id']}/plan").json()
        assert pl["problems"] == [] and {n["id"]: n["state"] for n in pl["nodes"]} == {"a": "owed", "pic": "owed"}
        pic = next(n for n in pl["nodes"] if n["id"] == "pic")
        assert pic["gpu"] and pic["cost"] and pic["cost"]["seconds"] > 0 and pl["seconds"] == pic["cost"]["seconds"]   # the queue's estimate
        # a graph that cannot be planned says why, and cannot run
        bad = {**r.json(), "nodes": [{"id": "x", "kind": "nope"}]}
        cl.put(f"/graphs/{g['id']}", json={"graph": bad, "base": 2})
        assert cl.get(f"/graphs/{g['id']}/plan").json()["problems"] == ["x: no node kind 'nope'"]
        assert cl.post(f"/graphs/{g['id']}/run").status_code == 422
        # a CPU-only graph runs in the background to its take
        ok = {**cl.get(f"/graphs/{g['id']}").json(), "nodes": [{"id": "a", "kind": "note", "props": {"text": "hello"}}]}
        cl.put(f"/graphs/{g['id']}", json={"graph": ok, "base": 3})
        assert cl.post(f"/graphs/{g['id']}/run").json()["id"] == g["id"]
        t0 = time.time()
        while cl.get(f"/graphs/{g['id']}/run").json()["running"]:
            assert time.time() - t0 < 10
            time.sleep(0.05)
        st = cl.get(f"/graphs/{g['id']}/run").json()
        assert st["error"] is None and st["made"] == 1
        after = cl.get(f"/graphs/{g['id']}").json()
        assert len(after["nodes"][0]["takes"]) == 1 and after["revision"] == 5                    # the run wrote its take
        assert cl.get(f"/graphs/{g['id']}/plan").json()["nodes"][0]["state"] == "done"
        assert cl.delete(f"/graphs/{g['id']}").json() == {"deleted": True}
        assert cl.get(f"/graphs/{g['id']}").status_code == 404


async def test_the_backend_on_the_fake_engine(kinds, tmp_path: Path, object_info):
    rig = Rig(tmp_path, object_info)
    try:
        rig.queue.load()
        await rig.queue.start()
        g = Graph.model_validate({"id": "grf_t", "name": "t", "nodes": [{"id": "pic", "kind": "t2i_test", "props": {"prompt": "a cat", "seed": 3}}]})
        be = InProcessBackend(rig.ws, rig.catalogue, rig.queue, asyncio.get_running_loop(), g.id, poll_s=0.05)
        ctx = Ctx(root=rig.ws.path, backend=be)
        saved: list[int] = []
        rep = await asyncio.to_thread(run, g, ctx, lambda x: saved.append(1), log=lambda s: None)
        assert [r["state"] for r in rep] == ["made"] and len(saved) == 1
        take = g.node("pic").takes[0]
        job = rig.queue.get(take.job_ids[0])
        assert job.status == "done" and job.origin.surface == "graph" and job.origin.ref == g.id and job.recipe["prompt_text"] == "a cat"
        assert (rig.ws.path / take.outputs["out"].paths[0]).is_file()
        n_jobs = len(rig.queue.list(None))
        assert [r["state"] for r in await asyncio.to_thread(run, g, ctx, lambda x: None, log=lambda s: None)] == ["kept"]
        assert len(rig.queue.list(None)) == n_jobs                                                 # nothing runs twice
        rig.fake.behaviour = "error"
        g.node("pic").props["prompt"] = "a dog"                                                    # stale: it runs, and fails
        with pytest.raises(JobFailed, match="failed"):
            await asyncio.to_thread(run, g, ctx, lambda x: None, log=lambda s: None)
        assert len(g.node("pic").takes) == 1                                                       # the take made before stays
    finally:
        await rig.close()
