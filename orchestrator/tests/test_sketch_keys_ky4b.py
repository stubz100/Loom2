"""D250 (KY4b): a Sketch keys node reads a sketch layer's keys as the page drew them through the shot's camera — each kept with the hash of
the strokes it shows; a key whose strokes changed since (or never drawn) is owed and the node says how to draw it; merged into a clip with
the shot's keys, a shot key wins a shared frame."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState
from test_shot_keys_ky1 import _png

STROKE = {"points": [[0, 1, 0], [0.5, 1.2, 0]], "width": 3.0, "colour": "#e8a33d"}


def test_sketch_keys(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "K", "size_cap_gb": 10}, headers=H)
        sid = cl.post("/story/flow/shots", json={"title": "Sketch", "scene": "new"}, headers=H).json()["shot_id"]
        v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
        vid, st = v["id"], cl.get(f"/stages/{v['stage_id']}", headers=H).json()
        cam = v["camera_id"] or st["active_camera"]
        r0 = st["range"]["start"]
        layer = {"id": "sk1", "name": "Moves", "colour": "#e8a33d", "shown": True,
                 "keys": [{"frame": r0 + 12, "strokes": [STROKE]}, {"frame": r0 + 40, "strokes": [STROKE, STROKE]}]}
        st = cl.put(f"/stages/{st['id']}", json={**st, "sketch": [layer]}, headers=H).json()
        shas = []
        for rgb in ((250, 250, 250), (240, 240, 240), (40, 40, 48)):
            data, sha = _png(rgb)
            cl.put(f"/blobs/{sha}", content=data, headers=H)
            shas.append(sha)
        # a shot key on the first frame, a draft From keys, then the sketch layer's node wired as more keys
        cl.post(f"/story/shots/{sid}/versions/{vid}/keys", json={"frame": r0, "camera_id": cam, "revision": st["revision"], "size": {"w": 64, "h": 36},
                                                                "passes": {"clay": shas[2]}, "stamp": "s"}, headers=H)
        gid = cl.post(f"/story/shots/{sid}/versions/{vid}/draft", json={"starter": "from_keys"}, headers=H).json()["versions"][0]["draft_graph_id"]
        g = cl.get(f"/graphs/{gid}", headers=H).json()
        g["nodes"].append({"id": "sk", "kind": "sketch_keys", "label": "the moves", "props": {"layer": "sk1"}})
        next(n for n in g["nodes"] if n["id"] == "clip")["inputs"]["more_keys"] = {"node": "sk", "out": "out"}
        g = cl.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}, headers=H).json()

        def plan() -> dict:
            r = cl.get(f"/graphs/{gid}/plan", headers=H).json()
            assert r["problems"] == [], r["problems"]
            return {n["id"]: n for n in r["nodes"]}
        p = plan()
        assert "not drawn through the shot's camera" in (p["sk"]["why"] or "") and "12, 40" in p["sk"]["why"]   # never drawn: owed, said how
        st = cl.get(f"/stages/{st['id']}", headers=H).json()
        up = {"camera_id": cam, "revision": st["revision"], "size": {"w": 64, "h": 36}, "layer": "sk1"}
        assert cl.post(f"/stages/{st['id']}/sketch-keys", json={**up, "frames": {str(r0 + 13): shas[0]}}, headers=H).status_code == 422   # no key there
        r = cl.post(f"/stages/{st['id']}/sketch-keys", json={**up, "frames": {str(r0 + 12): shas[0], str(r0 + 40): shas[1]}}, headers=H)
        assert r.status_code == 200, r.text
        a = cl.get(f"/assets/{r.json()['passes'][0]['sketch_keys']['sk1'][str(r0 + 12)]['asset_id']}", headers=H).json()
        assert a["params"]["pass"] == "sketch" and a["params"]["layer"] == "sk1" and a["params"]["key_frame"] == r0 + 12
        p = plan()
        assert [(k["frame"], k["picture"]) for k in p["sk"]["keys"]] == [(12, "sketch"), (40, "sketch")] and p["clip"]["held"] == [12, 40]
        fp = p["clip"]["fingerprint"]
        st = cl.get(f"/stages/{st['id']}", headers=H).json()                                     # a key redrawn: owed again, the clip stale
        st["sketch"][0]["keys"][1]["strokes"] = [STROKE]
        cl.put(f"/stages/{st['id']}", json=st, headers=H)
        p = plan()
        assert "40" in (p["sk"]["why"] or "") and p["clip"]["fingerprint"] != fp
        # a sketch key on the shot key's frame: the shot key is held, said
        st = cl.get(f"/stages/{st['id']}", headers=H).json()
        st["sketch"][0]["keys"].append({"frame": r0, "strokes": [STROKE]})
        st = cl.put(f"/stages/{st['id']}", json=st, headers=H).json()
        cl.post(f"/stages/{st['id']}/sketch-keys", json={**up, "revision": st["revision"], "frames": {str(r0): shas[0], str(r0 + 40): shas[1]}}, headers=H)
        p = plan()
        assert p["clip"]["held"] == [12, 40] and any("frame 0: the shot key is held" in n for n in p["clip"]["notes"])
