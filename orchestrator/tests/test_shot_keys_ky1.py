"""D246 (KY1, proto04_keys): a shot's keys — taken at a frame from the passes the page rendered there (made assets on the scene's album
page, the key's frame in their params), kept on the open version in frame order with the clay's stamp, one per frame; taken again in
place, moved, removed; a final version keeps its own."""
from __future__ import annotations

import hashlib
import io
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from loom2.api import create_app
from loom2.config import AppState


def _png(rgb=(40, 40, 48)) -> tuple[bytes, str]:
    buf = io.BytesIO()
    Image.new("RGB", (64, 36), rgb).save(buf, format="PNG")
    data = buf.getvalue()
    return data, hashlib.sha256(data).hexdigest()


def test_shot_keys(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "K", "size_cap_gb": 10}, headers=H)
        sid = cl.post("/story/flow/shots", json={"title": "Keys", "scene": "new"}, headers=H).json()["shot_id"]
        shot = cl.get(f"/story/shots/{sid}", headers=H).json()
        v = shot["versions"][0]
        vid, stage = v["id"], cl.get(f"/stages/{v['stage_id']}", headers=H).json()
        cam = v["camera_id"] or stage["active_camera"]
        clay, sha = _png()
        depth, sha2 = _png((90, 90, 90))
        assert cl.put(f"/blobs/{sha}", content=clay, headers=H).status_code == 200
        assert cl.put(f"/blobs/{sha2}", content=depth, headers=H).status_code == 200
        base = f"/story/shots/{sid}/versions/{vid}/keys"
        take = {"frame": 24, "camera_id": cam, "revision": stage["revision"], "size": {"w": 64, "h": 36}, "passes": {"clay": sha, "depth": sha2}, "stamp": "s24"}
        r = cl.post(base, json=take, headers=H)
        assert r.status_code == 200, r.text
        keys = r.json()["versions"][0]["keys"]
        assert [(k["frame"], k["stamp"], k["source"], sorted(k["passes"])) for k in keys] == [(24, "s24", "clay", ["clay", "depth"])]
        a = cl.get(f"/assets/{keys[0]['passes']['clay']}", headers=H).json()
        assert a["lineage_kind"] == "stage-pass" and a["params"]["key_frame"] == 24 and a["params"]["shot_id"] == sid and a["params"]["pass"] == "clay"
        k24 = keys[0]["id"]
        keys = cl.post(base, json={**take, "frame": 0, "stamp": "s0"}, headers=H).json()["versions"][0]["keys"]
        assert [k["frame"] for k in keys] == [0, 24]                                                   # in frame order
        assert cl.post(base, json={**take, "frame": 0}, headers=H).status_code == 422                 # one key per frame
        again = cl.post(base, json={**take, "frame": 30, "stamp": "s30", "key_id": k24}, headers=H).json()["versions"][0]["keys"]
        assert [(k["frame"], k["stamp"]) for k in again] == [(0, "s0"), (30, "s30")] and again[1]["id"] == k24   # taken again in place
        assert cl.post(base, json={**take, "frame": 40, "key_id": "key_none"}, headers=H).status_code == 404
        assert cl.post(base, json={**take, "camera_id": "cam_none"}, headers=H).status_code == 422
        moved = cl.patch(f"{base}/{k24}", json={"frame": 12}, headers=H).json()["versions"][0]["keys"]
        assert [k["frame"] for k in moved] == [0, 12]
        assert cl.patch(f"{base}/{k24}", json={"frame": 0}, headers=H).status_code == 422             # onto another key
        assert cl.patch(f"{base}/key_none", json={"frame": 5}, headers=H).status_code == 404
        left = cl.post(f"{base}/remove", json={"ids": [k24]}, headers=H).json()["versions"][0]["keys"]
        assert [k["frame"] for k in left] == [0]
        assert cl.post(f"{base}/remove", json={"ids": None}, headers=H).json()["versions"][0]["keys"] == []
        assert cl.post(f"{base}/remove", json={"ids": ["key_none"]}, headers=H).status_code == 404
