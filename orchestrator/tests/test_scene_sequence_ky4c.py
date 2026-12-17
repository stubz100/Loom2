"""D250 (KY4c): a Scene sequence node reads the shot's camera's sequence as last rendered — the sequence keeps the blocking it was rendered
from (`stage_stamps`), so a camera, set, figure or thing changed since makes the node say so (render it again in Clay) and turns what reads
it stale; From keys with the clay's depth makes it."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState
from test_shot_keys_ky1 import _png


def test_scene_sequence(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "K", "size_cap_gb": 10}, headers=H)
        sid = cl.post("/story/flow/shots", json={"title": "Depth", "scene": "new"}, headers=H).json()["shot_id"]
        v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
        vid, st = v["id"], cl.get(f"/stages/{v['stage_id']}", headers=H).json()
        cam = v["camera_id"] or st["active_camera"]
        r0 = st["range"]["start"]
        shas = []
        for i in range(9):
            data, sha = _png((20 * i, 20 * i, 20 * i))
            cl.put(f"/blobs/{sha}", content=data, headers=H)
            shas.append(sha)
        cl.post(f"/story/shots/{sid}/versions/{vid}/keys", json={"frame": r0, "camera_id": cam, "revision": st["revision"], "size": {"w": 64, "h": 36},
                                                                "passes": {"clay": shas[0]}, "stamp": "s"}, headers=H)
        body = {"camera_id": cam, "revision": st["revision"], "kind": "depth", "fps": 24, "size": {"w": 64, "h": 36}, "range": {"start": r0, "end": r0 + 8},
                "frames": shas}
        st = cl.post(f"/stages/{st['id']}/guide", json=body, headers=H).json()
        g = next(e for e in st["passes"] if e["camera_id"] == cam)["guides"]["depth"]
        assert set(g["stamps"]) >= {"camera", "set"}                                             # the blocking it was rendered from
        gid = cl.post(f"/story/shots/{sid}/versions/{vid}/draft", json={"starter": "from_keys_depth"}, headers=H).json()["versions"][0]["draft_graph_id"]
        nodes = {n["id"]: n for n in cl.get(f"/graphs/{gid}", headers=H).json()["nodes"]}
        assert nodes["depth_sequence"]["kind"] == "scene_sequence"

        def plan() -> dict:
            r = cl.get(f"/graphs/{gid}/plan", headers=H).json()
            assert r["problems"] == [], r["problems"]
            return {n["id"]: n for n in r["nodes"]}
        p = plan()
        assert not p["depth_sequence"]["why"] and p["clip"]["why"] != "after what feeds it is known"
        fp = p["depth_sequence"]["fingerprint"], p["clip"]["fingerprint"]
        st = cl.get(f"/stages/{st['id']}", headers=H).json()                                     # the camera moved: the blocking changed
        st["cameras"][0]["pos"] = [1.0, 1.5, 4.0]
        cl.put(f"/stages/{st['id']}", json=st, headers=H)
        p = plan()
        assert "the blocking changed since the depth sequence was rendered (camera)" in (p["depth_sequence"]["why"] or "")
        assert (p["depth_sequence"]["fingerprint"], p["clip"]["fingerprint"]) != fp and p["clip"]["fingerprint"] != fp[1]
        st = cl.get(f"/stages/{st['id']}", headers=H).json()                                     # rendered again: current
        st = cl.post(f"/stages/{st['id']}/guide", json={**body, "revision": st["revision"]}, headers=H).json()
        assert not plan()["depth_sequence"]["why"]
