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
