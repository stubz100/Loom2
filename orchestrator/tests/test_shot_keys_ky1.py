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


def test_a_keys_pictures(tmp_path: Path):
    """D246 (KY2): a drawn picture recorded on its key from the job's origin (not the shot's still), an edited one added as its newest
    version, one of them used again or none (back to clay); taken again, the key keeps its pictures; opened in Edit, the document names it."""
    from types import SimpleNamespace

    from loom2.engine.finishers import _shot_key_result
    from loom2.story import StoryStore
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "K", "size_cap_gb": 10}, headers=H)
        sid = cl.post("/story/flow/shots", json={"title": "Keys", "scene": "new"}, headers=H).json()["shot_id"]
        v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
        vid, stage = v["id"], cl.get(f"/stages/{v['stage_id']}", headers=H).json()
        cam = v["camera_id"] or stage["active_camera"]
        clay, sha = _png()
        cl.put(f"/blobs/{sha}", content=clay, headers=H)
        base = f"/story/shots/{sid}/versions/{vid}/keys"
        take = {"frame": 8, "camera_id": cam, "revision": stage["revision"], "size": {"w": 64, "h": 36}, "passes": {"clay": sha}, "stamp": "s8"}
        k = cl.post(base, json=take, headers=H).json()["versions"][0]["keys"][0]
        clay_id = k["passes"]["clay"]
        assert (k["picture"], k["pictures"]) == (None, [])
        # a drawn picture, as the finisher records it (the job's origin names the key)
        ws = app.state.services.ws
        hub = SimpleNamespace(broadcast=lambda *a, **kw: None)
        _shot_key_result(SimpleNamespace(ws=ws, hub=hub), {"shot_id": sid, "version": vid, "key_id": k["id"]}, clay_id, 8)
        k = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]["keys"][0]
        assert k["picture"] == clay_id and [(p["kind"], p["stamp"]) for p in k["pictures"]] == [("drawn", "s8")]
        assert StoryStore(ws).shot(sid).versions[0].frame_asset_id is None                     # not the shot's still
        # opened in Edit: the document names the key
        r = cl.post(f"{base}/{k['id']}/edit", headers=H)
        assert r.status_code == 200, r.text
        doc = app.state.services.require_documents().get(r.json()["document_id"]).doc
        assert doc.meta["shot_key"] == {"shot": sid, "version": vid, "key": k["id"], "frame": 8}
        # an edited picture (any image of the project) added, then the drawn one used again, then none
        red, sha_r = _png((200, 40, 40))
        cl.put(f"/blobs/{sha_r}", content=red, headers=H)
        k9 = cl.post(base, json={**take, "frame": 9, "passes": {"clay": sha_r}}, headers=H).json()["versions"][0]["keys"][1]
        edited = k9["passes"]["clay"]                                                          # any image of the project
        k = cl.post(f"{base}/{k['id']}/picture", json={"asset_id": edited, "edited": True}, headers=H).json()["versions"][0]["keys"][0]
        assert k["picture"] == edited and [p["kind"] for p in k["pictures"]] == ["drawn", "edited"]
        k = cl.post(f"{base}/{k['id']}/picture", json={"asset_id": clay_id}, headers=H).json()["versions"][0]["keys"][0]
        assert k["picture"] == clay_id
        assert cl.post(f"{base}/{k['id']}/picture", json={"asset_id": "ast_nope"}, headers=H).status_code == 422
        # taken again: its pictures stay
        k = cl.post(base, json={**take, "stamp": "s8b", "key_id": k["id"]}, headers=H).json()["versions"][0]["keys"][0]
        assert k["stamp"] == "s8b" and k["picture"] == clay_id and len(k["pictures"]) == 2
        k = cl.post(f"{base}/{k['id']}/picture", json={"asset_id": None}, headers=H).json()["versions"][0]["keys"][0]
        assert k["picture"] is None and len(k["pictures"]) == 2                                 # back to its clay, its versions kept


def test_the_keys_seed(tmp_path: Path):
    """D248: one seed for a shot's keys, kept on the version; none until set; refused out of range."""
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "K", "size_cap_gb": 10}, headers=H)
        sid = cl.post("/story/flow/shots", json={"title": "Keys", "scene": "new"}, headers=H).json()["shot_id"]
        v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
        assert v["key_seed"] is None
        url = f"/story/shots/{sid}/versions/{v['id']}/keys/seed"
        assert cl.put(url, json={"seed": 20261217}, headers=H).json()["versions"][0]["key_seed"] == 20261217
        assert cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]["key_seed"] == 20261217
        assert cl.put(url, json={"seed": 0}, headers=H).status_code == 422
        assert cl.put(url, json={"seed": None}, headers=H).json()["versions"][0]["key_seed"] is None


def test_a_keys_strength(tmp_path: Path):
    """D252: a key's strength set and cleared through its route, kept across Take again; out of range refused."""
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "K", "size_cap_gb": 10}, headers=H)
        sid = cl.post("/story/flow/shots", json={"title": "Strength", "scene": "new"}, headers=H).json()["shot_id"]
        v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
        stage = cl.get(f"/stages/{v['stage_id']}", headers=H).json()
        clay, sha = _png()
        cl.put(f"/blobs/{sha}", content=clay, headers=H)
        base = f"/story/shots/{sid}/versions/{v['id']}/keys"
        take = {"frame": 24, "camera_id": v["camera_id"] or stage["active_camera"], "revision": stage["revision"], "size": {"w": 64, "h": 36}, "passes": {"clay": sha}, "stamp": "s"}
        kid = cl.post(base, json=take, headers=H).json()["versions"][0]["keys"][0]["id"]
        assert cl.put(f"{base}/{kid}/strength", json={"strength": 0.4}, headers=H).json()["versions"][0]["keys"][0]["strength"] == 0.4
        again = cl.post(base, json={**take, "key_id": kid, "stamp": "s2"}, headers=H).json()["versions"][0]["keys"][0]
        assert again["stamp"] == "s2" and again["strength"] == 0.4                                    # kept across Take again
        assert cl.put(f"{base}/{kid}/strength", json={"strength": 0.05}, headers=H).status_code == 422
        assert cl.put(f"{base}/{kid}/strength", json={"strength": None}, headers=H).json()["versions"][0]["keys"][0]["strength"] is None
        assert cl.put(f"{base}/key_none/strength", json={"strength": 0.5}, headers=H).status_code == 404
