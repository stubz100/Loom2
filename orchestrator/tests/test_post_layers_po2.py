"""PO2 (D204, proto02 08 §7.4): Post's layers — b) a layer by hand (an adjustment layer, a solid, a still from the Bin, a duplicate) right
above the picked layer, kept when the draft is brought in again; c) the compare frame (the picture without the picked layers); d) a
snapshot of the composition before every rebuild, listed and restored."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

FAKE = Path(__file__).parent / "fake_effectcraft.py"


def _clip(ws: Workspace, tmp: Path, frames: int, tint: int):
    tmp.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(frames):
        p = tmp / f"f{tint}_{i}.png"
        Image.new("RGB", (160, 128), (tint, 10 * i, 120)).save(p)
        files.append(p)
    return ClipStore(ws).create(files, model_id="wan22_i2v", fps=16, prompt="she turns", start_asset_id="ast_start")


def _post(tmp_path: Path):
    """A shot's Post from a take, its composition made; the client, the final's id, the workspace, the shot."""
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    app = create_app(state)
    return app


def _stack(tmp_path: Path, fid: str) -> list[dict]:
    proj = json.loads((tmp_path / "p" / "finals" / fid / "comp.ecproj").read_text(encoding="utf-8"))
    return next(iter(proj["comps"].values()))["layers"]


def test_layers_by_hand(tmp_path: Path):
    app = _post(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st = StoryStore(ws)
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 4, 10).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        c0 = cl.post(f"/finals/{fid}/composition").json()
        foot = c0["layers"][0]["layer"]
        url = f"/finals/{fid}/composition/layer"
        # an adjustment layer above the footage; a solid on top (no point named); a duplicate of the footage
        r = cl.post(url, json={"kind": "adjustment", "above": foot})
        assert r.status_code == 200, r.text
        adj = r.json()["result"]
        assert r.json()["composition"]["revision"] == c0["revision"] + 1
        r = cl.post(url, json={"kind": "solid", "color": "#102030", "name": "Night"})
        assert r.status_code == 200, r.text
        solid = r.json()["result"]
        dup = cl.post(url, json={"kind": "duplicate", "layer": foot}).json()["result"]
        # a still of the Bin, copied beside the composition, right above the adjustment layer
        pic = tmp_path / "pic.png"
        Image.new("RGB", (64, 64), (255, 0, 0)).save(pic)
        asset = app.state.services.catalogue.ingest_file(pic, move=False, prompt_text="a red card")
        r = cl.post(url, json={"kind": "still", "asset_id": asset.id, "above": adj})
        assert r.status_code == 200, r.text
        still = r.json()["result"]
        assert (tmp_path / "p" / "finals" / fid / "added" / f"{asset.id}.png").is_file()
        layers = _stack(tmp_path, fid)
        order = [l["id"] for l in layers]
        assert order[0] == solid and order.index(still) < order.index(adj) < order.index(foot) and order.index(dup) < order.index(foot)
        by = {l["id"]: l for l in layers}
        assert by[adj]["switches"]["adjustment"] is True and by[solid]["name"] == "Night" and by[still]["name"] == "a red card"
        proj = json.loads((tmp_path / "p" / "finals" / fid / "comp.ecproj").read_text(encoding="utf-8"))
        assert any(it.get("path") == f"added/{asset.id}.png" for it in proj["items"].values())          # relative: the project moves as one
        # refusals: a picture that is not one, a layer that is not there, a solid's colour
        assert cl.post(url, json={"kind": "clip", "asset_id": asset.id}).status_code == 422
        assert cl.post(url, json={"kind": "adjustment", "above": 9999}).status_code == 404
        assert cl.post(url, json={"kind": "duplicate", "layer": 9999}).status_code == 404
        assert cl.post(url, json={"kind": "solid", "color": "red"}).status_code == 422
        # a new draft brought in: the hand layers stay as they are
        st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / "b", 6, 90).id, use=True)
        assert cl.post(f"/finals/{fid}/draft", json={}).status_code == 200
        after = {l["id"] for l in _stack(tmp_path, fid)}
        assert {adj, solid, dup, still} <= after


def test_the_compare_frame(tmp_path: Path):
    """PO2c (S4): the frame without the picked layers — their video off for that frame only, then undone: nothing saved, the revision and
    the switches as they were; a layer that is not there is refused."""
    app = _post(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 4, 10).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        cl.post(f"/finals/{fid}/composition")
        adj = cl.post(f"/finals/{fid}/composition/layer", json={"kind": "adjustment"}).json()
        lid, rev = adj["result"], adj["composition"]["revision"]
        url = f"/finals/{fid}/composition/frame"
        plain = cl.get(url, params={"t": 0, "side": 64}).content
        other = cl.get(url, params={"t": 0, "side": 64, "without": [lid]})
        assert other.status_code == 200 and other.headers["content-type"] == "image/png" and other.content != plain
        assert cl.get(url, params={"t": 0, "side": 64}).content == plain                                   # undone: the picture as it was
        assert cl.get(f"/finals/{fid}/composition").json()["revision"] == rev
        assert next(l for l in _stack(tmp_path, fid) if l["id"] == lid)["switches"]["video"] is True
        assert cl.get(url, params={"t": 0, "without": [9999]}).status_code == 404


def test_snapshots(tmp_path: Path):
    """PO2d (S5): a snapshot before every rebuild (a new draft brought in, the composition made again) and when asked; listed newest first;
    restoring brings the layers back as they were kept — the one there now kept first, the revision moving on."""
    app = _post(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st = StoryStore(ws)
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 4, 10).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        url = f"/finals/{fid}/composition/snapshots"
        assert cl.post(url).status_code == 409                                                             # nothing to keep yet
        cl.post(f"/finals/{fid}/composition")
        assert cl.get(url).json()["items"] == []                                                           # the first making keeps none
        adj = cl.post(f"/finals/{fid}/composition/layer", json={"kind": "adjustment"}).json()["result"]
        kept = cl.post(url)
        assert kept.status_code == 200 and kept.json()["why"] == "kept by hand" and kept.json()["layers"] == 2
        # a new draft brought in: kept before; the composition made again: kept before (the adjustment layer in it), then gone
        st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / "b", 6, 90).id, use=True)
        assert cl.post(f"/finals/{fid}/draft", json={}).status_code == 200
        rev = cl.post(f"/finals/{fid}/composition").json()["revision"]
        assert adj not in {l["id"] for l in _stack(tmp_path, fid)}
        items = cl.get(url).json()["items"]
        assert [s["why"] for s in items] == ["before making the composition again", "before the new draft came in", "kept by hand"]
        # restored: the adjustment layer back; the one there now kept first; the revision moved on
        r = cl.post(f"{url}/{items[0]['id']}/restore")
        assert r.status_code == 200, r.text
        assert r.json()["revision"] > rev and adj in {l["id"] for l in _stack(tmp_path, fid)}
        after = cl.get(url).json()["items"]
        assert len(after) == 4 and after[0]["why"] == "before restoring an earlier one"
        assert cl.get(f"/finals/{fid}/composition/frame", params={"t": 0, "side": 64}).status_code == 200    # the session reads the restored project
        assert cl.post(f"{url}/nope/restore").status_code == 404
        # a snapshot from before the new draft: its edits back, the draft's length as it is now (6 frames, not the old 4)
        early = next(x for x in after if x["why"] == "before the new draft came in")
        assert cl.post(f"{url}/{early['id']}/restore").status_code == 200
        proj = json.loads((tmp_path / "p" / "finals" / fid / "comp.ecproj").read_text(encoding="utf-8"))
        comp = next(iter(proj["comps"].values()))
        foot = next(l for l in comp["layers"] if l["name"] != "Adjustment Layer 1")
        assert comp["duration"] == 6 / 16 and foot["out"] == 6 / 16
