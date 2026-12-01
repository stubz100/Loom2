"""K4d (D210, proto03 14): the composition written from the Post graph. A step layer per node of the graph's chain, the draft at the bottom,
each showing its node's frames where the graph keeps them — nothing copied, the paths relative (`../../graphs/…`). Written again after the
Draft changed and was rendered: the same final, the edits kept, the draft's layer on the new frames, the steps above it said stale until
Post runs again; a step added comes in right above the one below it (the composition taking the output's size), a step gone takes its
layer with it."""
from __future__ import annotations

import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import BaseModel, Field

from loom2.api import create_app
from loom2.config import AppState
from loom2.nodegraph import KINDS, Ctx, Graph, NodeKind, Value, run, save_graph
from loom2.nodegraph.run import load_graph

FAKE = Path(__file__).parent / "fake_effectcraft.py"
N, W, H = 5, 160, 128


class _Paint(BaseModel):
    level: int = Field(60, ge=0, le=255)


class _Tint(BaseModel):
    add: int = 10
    grow: int = Field(1, ge=1, le=3)


def _frames(ctx: Ctx, here: Path, arrays: list[np.ndarray], rate: int = 16) -> Value:
    d = here / "out"
    d.mkdir(parents=True, exist_ok=True)
    paths = []
    for i, a in enumerate(arrays):
        Image.fromarray(a).save(d / f"{i:04d}.png")
        paths.append((d / f"{i:04d}.png").relative_to(ctx.root).as_posix())
    h, w = arrays[0].shape[:2]
    return Value(type="frames", paths=paths, meta={"rate": rate, "size": [w, h]})


def _paint(ctx, p, inputs, here):
    return {"out": _frames(ctx, here, [np.full((H, W, 3), p.level + i, np.uint8) for i in range(N)])}, {}


def _tint(ctx, p, inputs, here):
    src = [np.asarray(Image.open(Path(ctx.root) / x).convert("RGB")) for x in inputs["frames"].paths]
    out = [np.clip(a.astype(int) + p.add, 0, 255).astype(np.uint8).repeat(p.grow, 0).repeat(p.grow, 1) for a in src]
    return {"out": _frames(ctx, here, out, int(inputs["frames"].meta.get("rate") or 16))}, {}


@pytest.fixture
def kinds(monkeypatch):
    monkeypatch.setitem(KINDS, "frames_paint", NodeKind("frames_paint", "Paint frames", {}, {"out": "frames"}, _Paint, make=_paint))
    monkeypatch.setitem(KINDS, "tint", NodeKind("tint", "Tint", {"frames": "frames"}, {"out": "frames"}, _Tint, make=_tint))


def _app(tmp: Path):
    state = tmp / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp / "models"),
                                     "mounted_model_trees": [], "variant": "full", "effectcraft": {"cli": str(FAKE)}})
    return create_app(state)


def _put(root: Path, gid: str, nodes: list[dict], output: str) -> Graph:
    g = load_graph(root, gid)
    g = Graph.model_validate({**g.model_dump(mode="json"), "nodes": nodes, "output": output, "revision": g.revision + 1})
    save_graph(root, g)
    return g


def _footage(proj: dict) -> dict[int, str]:
    return {int(i): it["path"] for i, it in proj["items"].items() if it.get("type") == "Footage"}


def test_the_composition_follows_the_post_graph(kinds, tmp_path: Path):
    root = tmp_path / "p"
    with TestClient(_app(tmp_path)) as cl:
        cl.headers["X-Loom-Token"] = cl.app.state.services.app.token
        assert cl.post("/project", json={"path": str(root), "name": "p", "size_cap_gb": 10}).status_code == 200
        s = cl.post("/story/shots", json={"name": "Ferry"}).json()
        url = f"/story/shots/{s['id']}/versions/v1"
        assert "no Post graph" in cl.post(f"{url}/post/compose").json()["detail"]
        did = cl.post(f"{url}/draft", json={"starter": "empty"}).json()["versions"][0]["draft_graph_id"]
        d = _put(root, did, [{"id": "shot", "kind": "frames_paint", "props": {"level": 60}}], "shot")
        ctx = Ctx(root=root)
        run(d, ctx, log=lambda x: None)
        pid = cl.post(f"{url}/post", json={}).json()["versions"][0]["post_graph_id"]
        post = [{"id": "draft", "kind": "graph_output", "props": {"graph_id": did}},
                {"id": "grade", "kind": "tint", "props": {"add": 20}, "inputs": {"frames": {"node": "draft", "out": "frames"}}}]
        p = _put(root, pid, post, "grade")
        r = cl.post(f"{url}/post/compose")
        assert r.status_code == 422 and "not made yet" in r.json()["detail"]                       # a step never made: said
        run(p, ctx, log=lambda x: None)

        # ---- written: a step layer per node, the draft at the bottom, nothing copied ----
        r = cl.post(f"{url}/post/compose")
        assert r.status_code == 200, r.text
        fin, comp = r.json()["final"], r.json()["composition"]
        fid = fin["id"]
        assert fin["from_graph"] == pid and [(x["id"], x["kind"], x["state"]) for x in fin["layers"]] == [("draft", "step", "done"), ("grade", "step", "done")]
        assert (fin["frames"], fin["rate"], fin["size"]) == (N, 16, {"w": W, "h": H})
        assert all(x["frames_from"].startswith(("graphs/" + did, "graphs/" + pid)) for x in fin["layers"])
        assert fin["layers"][0]["frames_from"].startswith(f"graphs/{did}/shot/")                       # the draft's own frames
        assert [x["id"] for x in comp["layers"]] == ["draft", "grade"] and comp["graph_id"] == pid and comp["graph_behind"] == []
        folder = root / "finals" / fid
        assert not list(folder.rglob("*.png"))                                                        # nothing copied
        proj = json.loads((folder / "comp.ecproj").read_text(encoding="utf-8"))
        assert all(x.startswith("../../graphs/") for x in _footage(proj).values())                    # relative: the project moves as one
        cp = next(iter(proj["comps"].values()))
        assert [x["id"] for x in cp["layers"]] == [comp["layers"][1]["layer"], comp["layers"][0]["layer"]]   # the step over the draft
        assert cl.get(f"/finals/{fid}/owed").json()["items"] == []

        # ---- edited in the compositor ----
        grade = comp["layers"][1]["layer"]
        r = cl.post(f"/finals/{fid}/composition/command", json={"id": "layer.addMask", "params": {"layer": grade, "rect": [4, 4, 40, 40], "shape": "rect"}})
        assert r.status_code == 200, r.text

        # ---- the Draft changed and rendered: Post shows it behind; written again, the draft's layer on the new frames, the step stale ----
        d = _put(root, did, [{"id": "shot", "kind": "frames_paint", "props": {"level": 120}}], "shot")
        run(d, ctx, log=lambda x: None)
        assert set(cl.get(f"/finals/{fid}/composition").json()["graph_behind"]) == {"draft", "grade"}
        r = cl.post(f"{url}/post/compose")
        assert r.status_code == 200, r.text
        fin2, comp2 = r.json()["final"], r.json()["composition"]
        assert fin2["id"] == fid and fin2["draft_rev"] == 1                                         # the same final: one Post per version
        assert [(x["id"], x["state"]) for x in fin2["layers"]] == [("draft", "done"), ("grade", "stale")]
        assert fin2["layers"][0]["frames_from"] != fin["layers"][0]["frames_from"] and fin2["layers"][1]["frames_from"] == fin["layers"][1]["frames_from"]
        assert comp2["graph_behind"] == ["grade"] and comp2["revision"] > comp["revision"]
        proj = json.loads((folder / "comp.ecproj").read_text(encoding="utf-8"))
        cp = next(iter(proj["comps"].values()))
        assert next(x for x in cp["layers"] if x["id"] == grade)["masks"]                              # the edit kept
        assert any(fin2["layers"][0]["frames_from"] in x for x in _footage(proj).values())
        assert not list(folder.rglob("*.png")) and list((folder / "snapshots").glob("*/comp.ecproj"))

        # ---- Post run again: nothing behind, the edit still there ----
        p = load_graph(root, pid)
        run(p, ctx, log=lambda x: None)
        r = cl.post(f"{url}/post/compose")
        fin3, comp3 = r.json()["final"], r.json()["composition"]
        assert [x["state"] for x in fin3["layers"]] == ["done", "done"] and comp3["graph_behind"] == []
        assert [x["layer"] for x in comp3["layers"]] == [x["layer"] for x in comp["layers"]]            # the same engine layers, pointed again

        # ---- a step added on top, twice the size: the composition grows to it, the steps below scaled to cover ----
        post.append({"id": "big", "kind": "tint", "props": {"add": 5, "grow": 2}, "inputs": {"frames": {"node": "grade", "out": "out"}}})
        p = _put(root, pid, post, "big")
        run(p, ctx, log=lambda x: None)
        comp4 = cl.post(f"{url}/post/compose").json()["composition"]
        assert [x["id"] for x in comp4["layers"]] == ["draft", "grade", "big"] and comp4["size"] == {"w": 2 * W, "h": 2 * H}
        proj = json.loads((folder / "comp.ecproj").read_text(encoding="utf-8"))
        cp = next(iter(proj["comps"].values()))
        assert (cp["width"], cp["height"]) == (2 * W, 2 * H)
        big = comp4["layers"][2]["layer"]
        assert cp["layers"][0]["id"] == big                                                           # on top
        lay = {x["id"]: x for x in cp["layers"]}
        assert lay[grade]["scale"][:2] == [200.0, 200.0] and lay[big]["scale"][:2] == [100.0, 100.0]  # each covers the output's size
        assert lay[grade]["masks"]

        # ---- a step gone: its layer goes; the others keep theirs ----
        post = [post[0], {**post[2], "inputs": {"frames": {"node": "draft", "out": "frames"}}}]
        p = _put(root, pid, post, "big")
        run(p, ctx, log=lambda x: None)
        comp5 = cl.post(f"{url}/post/compose").json()["composition"]
        assert [x["id"] for x in comp5["layers"]] == ["draft", "big"]
        proj = json.loads((folder / "comp.ecproj").read_text(encoding="utf-8"))
        cp = next(iter(proj["comps"].values()))
        assert grade not in {x["id"] for x in cp["layers"]} and [x["id"] for x in cp["layers"]] == [big, comp["layers"][0]["layer"]]
        # the draft route on a graph's final: the same as composing again
        r = cl.post(f"/finals/{fid}/draft", json={})
        assert r.status_code == 200, r.text
        assert r.json()["final"]["id"] == fid and [x["id"] for x in r.json()["composition"]["layers"]] == ["draft", "big"]
        assert len([x for x in cl.get("/finals").json()["items"] if x.get("shot_id") == s["id"]]) == 1


def test_a_graph_final_is_checked():
    from loom2.finals import Final, check
    base = {"stage_id": "", "camera_id": "", "stage_revision": 0, "range": {"start": 0, "end": 0}, "size": {"w": W, "h": H}, "frames": N, "from_graph": "grf_x"}
    step = {"id": "a", "kind": "step", "name": "a", "method": "graph", "frames_from": "graphs/grf_x/a/out"}
    check(Final.model_validate({**base, "layers": [step]}))
    for bad in ("../outside", "C:/elsewhere", "/abs"):
        with pytest.raises(ValueError, match="inside the project"):
            check(Final.model_validate({**base, "layers": [{**step, "frames_from": bad}]}))
    with pytest.raises(ValueError, match="step layer per node"):
        check(Final.model_validate({**base, "layers": [{**step, "kind": "footage"}]}))
    with pytest.raises(ValueError, match="a graph's"):
        check(Final.model_validate({**base, "from_graph": None, "layers": [step]}))


def test_relative_paths_reach_the_project():
    from loom2.compositions import relativise
    import os
    root = Path(os.getcwd()) / "proj" / "finals" / "fin_1"
    text = json.dumps({"items": {"1": {"path": str(root / "footage" / "0000.png")}, "2": {"path": str(root.parent.parent / "graphs" / "g" / "0000.png")},
                                 "3": {"path": "D:/elsewhere/x.png"}}})
    got = json.loads(relativise(text, root, root.parent.parent))["items"]
    assert (got["1"]["path"], got["2"]["path"], got["3"]["path"]) == ("footage/0000.png", "../../graphs/g/0000.png", "D:/elsewhere/x.png")
    assert json.loads(relativise(text, root))["items"]["2"]["path"] == str(root.parent.parent / "graphs" / "g" / "0000.png")   # without: as before
