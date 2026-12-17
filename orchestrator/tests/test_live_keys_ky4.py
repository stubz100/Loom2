"""D250 (KY4a): the Draft reads the shot's keys live — From keys makes a Shot keys node; the plan says its keys and what the clip holds; a
key moved, drawn, added or removed changes the clip's fingerprint (it turns stale), and the same keys again give the same fingerprint."""
from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState
from test_shot_keys_ky1 import _png


def test_live_keys(tmp_path: Path):
    from loom2.engine.finishers import _shot_key_result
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
        r0 = stage["range"]["start"]
        base = f"/story/shots/{sid}/versions/{vid}/keys"
        shas = []
        for rgb in ((40, 40, 48), (90, 60, 60), (60, 90, 60)):
            data, sha = _png(rgb)
            cl.put(f"/blobs/{sha}", content=data, headers=H)
            shas.append(sha)
        take = {"camera_id": cam, "revision": stage["revision"], "size": {"w": 64, "h": 36}, "stamp": "s"}
        cl.post(base, json={**take, "frame": r0, "passes": {"clay": shas[0]}}, headers=H)
        keys = cl.post(base, json={**take, "frame": r0 + 24, "passes": {"clay": shas[1]}}, headers=H).json()["versions"][0]["keys"]
        gid = cl.post(f"/story/shots/{sid}/versions/{vid}/draft", json={"starter": "from_keys"}, headers=H).json()["versions"][0]["draft_graph_id"]
        g = cl.get(f"/graphs/{gid}", headers=H).json()
        assert sorted(n["kind"] for n in g["nodes"]) == ["picture_to_clip", "shot_keys"]

        def plan() -> dict:
            r = cl.get(f"/graphs/{gid}/plan", headers=H).json()
            assert r["problems"] == [], r["problems"]
            return {n["id"]: n for n in r["nodes"]}
        p = plan()
        assert [(k["frame"], k["picture"]) for k in p["keys"]["keys"]] == [(0, "clay"), (24, "clay")] and "still clay" in p["keys"]["notes"][1]
        assert p["clip"]["held"] == [24]
        fp0 = p["clip"]["fingerprint"]
        assert plan()["clip"]["fingerprint"] == fp0                                            # the same keys: the same fingerprint
        cl.patch(f"{base}/{keys[1]['id']}", json={"frame": r0 + 30}, headers=H)                   # a key moved
        p = plan()
        assert p["clip"]["held"] == [30] and p["clip"]["fingerprint"] != fp0
        fp1 = p["clip"]["fingerprint"]
        ws = app.state.services.ws                                                           # a key drawn: its picture in use
        aid = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]["keys"][0]["passes"]["clay"]
        other = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]["keys"][1]["passes"]["clay"]
        _shot_key_result(SimpleNamespace(ws=ws, hub=SimpleNamespace(broadcast=lambda *a, **k: None)), {"shot_id": sid, "version": vid, "key_id": keys[0]["id"]}, other, 0)
        p = plan()
        assert p["keys"]["keys"][0]["picture"] == "drawn" and p["clip"]["fingerprint"] not in (fp0, fp1)
        fp2 = p["clip"]["fingerprint"]
        cl.post(base, json={**take, "frame": r0 + 50, "passes": {"clay": shas[2]}}, headers=H)   # a key added
        p = plan()
        assert p["clip"]["held"] == [30, 50] and p["clip"]["fingerprint"] != fp2
        added = [k["id"] for k in cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]["keys"] if k["frame"] == r0 + 50]
        cl.post(f"{base}/remove", json={"ids": added}, headers=H)                               # and removed: back to before
        assert plan()["clip"]["fingerprint"] == fp2
