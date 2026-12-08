"""K4e (D210, proto03 14): a final made before K4 opens as it is, and *Make it a graph* converts it in place — offered, never forced. A take's
final with two attempts at Detail (the first switched off, PO2a) and a Repair over everything below, a mask on the footage and an adjustment
layer by hand: made a graph, the composition file is the very same bytes; the steps are nodes of the version's Post graph (Detail holding
its two attempts as takes, the shown one picked; Repair over it), nothing re-run, nothing copied; the draft is still the footage layer.
Written again: the same layers, the edits kept. Asked for the draft graph's output: the footage layer goes, the draft's frames come in at the
bottom, the steps stay."""
from __future__ import annotations

import hashlib
import json
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

from loom2.clips import ClipStore
from loom2.finals import FinalStore, ProcessingLayer
from loom2.nodegraph import Ctx, run
from loom2.nodegraph.run import load_graph
from loom2.story import StoryStore
from loom2.workspace import Workspace

from test_k4d_compose import H, N, W, _app, _put, kinds  # noqa: F401 — the fixture: Paint frames, Tint


def _clip(ws: Workspace, tmp: Path):
    tmp.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(N):
        p = tmp / f"t{i}.png"
        Image.new("RGB", (W, H), (40, 10 * i, 120)).save(p)
        files.append(p)
    return ClipStore(ws).create(files, model_id="wan22_i2v", fps=16, prompt="she turns", start_asset_id="ast_start")


def _step(store: FinalStore, fid: str, pid: str, preset: str, made: str, level: int, job: str) -> None:
    d = store.processing_dir(fid, pid) / "frames"
    d.mkdir(parents=True)
    for i in range(N):
        Image.fromarray(np.full((H, W, 3), level, np.uint8)).save(d / f"{i:04d}.png")
    store.set_processing(fid, ProcessingLayer(id=pid, above="footage", preset=preset, strength=0.3, model_id="m", job_id=job, frames=N, made_at=made,
                                              signature="s"))


def _sha(p: Path) -> str:
    return hashlib.sha256(p.read_bytes()).hexdigest()


def test_make_it_a_graph(kinds, tmp_path: Path):  # noqa: F811
    root = tmp_path / "p"
    with TestClient(_app(tmp_path)) as cl:
        cl.headers["X-Loom-Token"] = cl.app.state.services.app.token
        assert cl.post("/project", json={"path": str(root), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(root)
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "c").id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        store = FinalStore(ws)
        _step(store, fid, "proc_footage", "detail", "2026-11-01T10:00:00+00:00", 70, "job_a")
        _step(store, fid, "proc_aaaa0001", "detail", "2026-11-01T11:00:00+00:00", 80, "job_b")
        _step(store, fid, "proc_aaaa0002", "repair", "2026-11-01T12:00:00+00:00", 90, "job_c")
        c = cl.post(f"/finals/{fid}/composition/sync").json()
        assert set(c["processing"]) == {"proc_footage", "proc_aaaa0001", "proc_aaaa0002"}
        foot = next(x["layer"] for x in c["layers"] if x["id"] == "footage")
        assert cl.post(f"/finals/{fid}/composition/command", json={"id": "layer.addMask", "params": {"layer": foot, "rect": [4, 4, 40, 40], "shape": "rect"}}).status_code == 200
        assert cl.post(f"/finals/{fid}/composition/layer", json={"kind": "adjustment"}).status_code == 200
        folder = root / "finals" / fid
        before = cl.get(f"/finals/{fid}/composition").json()
        sha = _sha(folder / "comp.ecproj")
        assert before["graph_id"] is None and before["graph_behind"] == []                              # opens as it is

        # ---- made a graph: the very same composition file; the steps nodes ----
        r = cl.post(f"/finals/{fid}/graph")
        assert r.status_code == 200, r.text
        got = r.json()
        fin, comp, gid = got["final"], got["composition"], got["graph_id"]
        assert _sha(folder / "comp.ecproj") == sha                                                    # every edit, every layer, the same pixels
        assert fin["from_graph"] == gid and fin["draft_kept"] is True and fin["processing"] == [] and fin["id"] == fid
        assert [(x["id"], x["kind"]) for x in fin["layers"]] == [("footage", "footage"), ("detail", "step"), ("repair", "step")]
        assert fin["layers"][1]["frames_from"] == f"finals/{fid}/processing/proc_aaaa0001/frames"      # the attempt shown, where it is
        assert comp["processing"] == {} and comp["graph_id"] == gid and comp["graph_behind"] == []
        kinds_ = {x["id"]: (x["kind"], x["layer"]) for x in comp["layers"]}
        assert kinds_["detail"] == ("step", before["processing"]["proc_aaaa0001"]) and kinds_["repair"] == ("step", before["processing"]["proc_aaaa0002"])
        assert kinds_["proc_footage"] == ("kept", before["processing"]["proc_footage"]) and kinds_["footage"][0] == "footage"
        g = load_graph(root, gid)
        assert [(n.id, n.kind, n.inputs.get("frames") and n.inputs["frames"].node) for n in g.nodes] == [("draft", "graph_output", None), ("detail", "video_pass", "draft"), ("repair", "video_pass", "detail")]
        assert g.output == "repair" and len(g.node("detail").takes) == 2 and g.node("detail").picked == 1 and g.node("repair").picked == 0
        assert g.node("detail").props == {"preset": "detail", "strength": 0.3}
        assert g.node("detail").takes[0].outputs["out"].paths[0] == f"finals/{fid}/processing/proc_footage/frames/0000.png"   # nothing copied
        assert not list((root / "graphs").rglob("*.png"))
        v = next(x for x in cl.get("/story/shots").json()["items"] if x["id"] == sid)["versions"][0]
        assert v["post_graph_id"] == gid and v["draft_graph_id"]
        assert any(s["why"] == "before it was made a graph" for s in cl.get(f"/finals/{fid}/composition/snapshots").json()["items"])
        assert "a graph's already" in cl.post(f"/finals/{fid}/graph").json()["detail"]
        # the sync (a pass landing elsewhere) leaves the steps alone: they are no processing records now
        c2 = cl.post(f"/finals/{fid}/composition/sync").json()
        assert {x["id"] for x in c2["layers"]} == {x["id"] for x in comp["layers"]}
        # make again needs the draft graph's output first
        assert "layers from before" in cl.post(f"/finals/{fid}/composition").json()["detail"]

        # ---- written again: the same layers, the edits kept ----
        url = f"/story/shots/{sid}/versions/v1"
        r = cl.post(f"{url}/post/compose")
        assert r.status_code == 200, r.text
        comp3 = r.json()["composition"]
        assert {x["id"]: (x["kind"], x["layer"]) for x in comp3["layers"]} == kinds_ and comp3["graph_behind"] == []
        proj = json.loads((folder / "comp.ecproj").read_text(encoding="utf-8"))
        cp = next(iter(proj["comps"].values()))
        assert next(x for x in cp["layers"] if x["id"] == foot)["masks"]
        assert (cp["width"], cp["height"]) == (W, H)

        # ---- the draft graph's output in the footage's place ----
        did = v["draft_graph_id"]
        d = _put(root, did, [{"id": "shot", "kind": "frames_paint", "props": {"level": 30}}], "shot")
        run(d, Ctx(root=root), log=lambda x: None)
        r = cl.post(f"{url}/post/compose", json={"rebase": True})
        assert r.status_code == 200, r.text
        fin4, comp4 = r.json()["final"], r.json()["composition"]
        assert fin4["draft_kept"] is False and [x["id"] for x in fin4["layers"]] == ["draft", "detail", "repair"]
        assert [x["id"] for x in comp4["layers"] if x["kind"] == "step"] == ["draft", "detail", "repair"] and not any(x["kind"] == "footage" for x in comp4["layers"])
        proj = json.loads((folder / "comp.ecproj").read_text(encoding="utf-8"))
        cp = next(iter(proj["comps"].values()))
        ids = [x["id"] for x in cp["layers"]]
        assert foot not in ids and ids[-1] == next(x["layer"] for x in comp4["layers"] if x["id"] == "draft")   # the draft at the bottom
        assert ids.index(kinds_["repair"][1]) < ids.index(kinds_["detail"][1]) < ids.index(ids[-1])


def test_a_step_s_settings_from_its_job():
    from loom2.post_graph import step_props
    rec = ProcessingLayer(id="p", above="x", preset="repair", strength=0.3, model_id="m", job_id="j", frames=9, made_at="t", signature="s")
    assert step_props(rec, {"recipe": {"strength": 0.45, "area": [1, 2, 30, 40], "prompt_text": "her coat"}, "seed": 7}) == \
        {"preset": "repair", "strength": 0.45, "area": [1.0, 2.0, 30.0, 40.0], "words": "her coat", "seed": 7}
    face = rec.model_copy(update={"preset": "face", "pick": [10.0, 5.0, 0.0], "ref_asset": "ast_1"})
    assert step_props(face, None) == {"preset": "face", "strength": 0.3, "pick": [10.0, 5.0, 0.0], "ref_asset": "ast_1"}
    lips = face.model_copy(update={"preset": "lipsync", "speaker": "prf_mara", "mouth": "model"})   # PO5c-2: a Lip-sync step becomes a node too
    assert step_props(lips, None) == {"preset": "lipsync", "strength": 0.3, "pick": [10.0, 5.0, 0.0], "ref_asset": "ast_1", "speaker": "prf_mara", "mouth": "model"}
