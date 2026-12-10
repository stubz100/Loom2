"""FB6 (D222; .docs/proto03_frames 02 §5, 03 §11): the Frames bench's other sources, each written back where 02 §5 says —

- a Bin clip → a new clip beside it (its home), its parent the clip opened; written again, the same clip;
- a clip that is a shot's take (Clay) → a new take of that shot version beside it, not used;
- a Post-graph node's frames → a *Frames bench* node after it in the same graph (not offered in the Add menu), its take the session's
  frames, made on the CPU; written again, a new take."""
from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.bins import thing  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def _video(svc, ws: Workspace, tmp: Path, n: int = 6):
    """A clip of the Bin: its master, its proxy indexed as a video naming it."""
    from test_post_face_po5 import _clip
    cs = ClipStore(ws)
    rec = cs.encode_proxy(_clip(ws, tmp, n))
    a = svc.catalogue.ingest_file(ws.path / rec.proxy_path, kind="video", in_place=True, suite="stage", params={"clip_id": rec.id}, frames=rec.frames, w=rec.w, h=rec.h)
    rec.asset_id = a.id
    cs.save(rec)
    return rec, a


def _rgb(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert("RGB"), np.int16)


def test_a_bin_clip_and_a_clay_take(tmp_path: Path):
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        svc = app.state.services
        rec, a = _video(svc, ws, tmp_path / "a")
        assert cl.post("/frames", json={"source": "bin_clip"}).status_code == 422
        r = cl.post("/frames", json={"source": "bin_clip", "asset_id": a.id})
        assert r.status_code == 200, r.text
        s = r.json()
        assert s["state"] == "ready" and s["frames"] == 6 and s["source"]["kind"] == "bin_clip" and s["source"]["clip_id"] == rec.id
        d = ws.path / "frames" / s["id"]
        assert (d / "in" / "0002.png").read_bytes() == ClipStore(ws).frame_path(rec.id, 2).read_bytes()
        assert cl.get(f"/frames/{s['id']}/lines").json()["items"] == []                  # no Post: no lanes
        # frame 1 held over 2–3, written back: a new clip beside the one opened, its parent that clip
        cl.post(f"/frames/{s['id']}/frame-ops", json={"kind": "hold", "frames": [2, 3], "source": 1})
        w = cl.post(f"/frames/{s['id']}/write").json()
        assert w["kind"] == "clip" and w["id"] != rec.id
        new = ClipStore(ws).get(w["id"])
        assert new.frames == 6 and new.asset_id and new.params["from_clip"] == rec.id
        assert np.array_equal(_rgb(ClipStore(ws).frame_path(new.id, 3)), _rgb(ClipStore(ws).frame_path(rec.id, 1)))
        na = svc.catalogue.get(new.asset_id)
        assert na.kind == "video" and a.id in (na.parents or [])
        home = thing(svc.groups, ws, a.id)["home_id"]
        assert thing(svc.groups, ws, new.asset_id)["home_id"] == home                     # beside the clip opened
        # written again: the same clip, its frames anew
        cl.patch(f"/frames/{s['id']}/edits/{w['session']['edits'][0]['id']}", json={"on": False})
        w2 = cl.post(f"/frames/{s['id']}/write").json()
        assert w2["id"] == new.id and np.array_equal(_rgb(ClipStore(ws).frame_path(new.id, 3)), _rgb(ClipStore(ws).frame_path(rec.id, 3)))
        assert ClipStore(ws).get(new.id).asset_id == new.asset_id
        # a clip that is a shot's take opens as that take: written back, a new take of the version beside it, not used
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        take, ta = _video(svc, ws, tmp_path / "b", 4)
        StoryStore(ws).add_take(sid, "v1", "clip", take.id, use=True)
        s2 = cl.post("/frames", json={"source": "bin_clip", "asset_id": ta.id}).json()
        assert s2["source"]["kind"] == "clay_take" and (s2["source"]["shot_id"], s2["source"]["version"]) == (sid, "v1")
        w3 = cl.post(f"/frames/{s2['id']}/write").json()
        assert w3["kind"] == "take"
        v = StoryStore(ws).shot(sid).version("v1")
        assert v.clip_id == take.id and any(t.kind == "clip" and t.id == w3["id"] for t in v.takes)     # beside it, the one in use kept
        assert cl.post("/frames", json={"source": "bin_clip", "asset_id": "ast_nope"}).status_code == 422


def test_a_graph_node_written_back_as_a_frames_bench_node(tmp_path: Path):
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        svc = app.state.services
        rec, a = _video(svc, ws, tmp_path / "a")
        g = cl.post("/graphs", json={"name": "post"}).json()
        g["nodes"] = [{"id": "seq", "kind": "sequence_asset", "props": {"asset_id": a.id}, "at": [0, 0]}]
        g = cl.put(f"/graphs/{g['id']}", json={"graph": g, "base": g["revision"]}).json()
        assert cl.post("/frames", json={"source": "graph_node", "graph_id": g["id"], "node_id": "seq"}).status_code == 422   # no take yet
        cl.post(f"/graphs/{g['id']}/run")
        t0 = time.time()
        while cl.get(f"/graphs/{g['id']}/run").json()["running"]:
            assert time.time() - t0 < 20
            time.sleep(0.05)
        r = cl.post("/frames", json={"source": "graph_node", "graph_id": g["id"], "node_id": "seq"})
        assert r.status_code == 200, r.text
        s = r.json()
        assert s["source"]["kind"] == "graph_node" and s["frames"] == 6
        cl.post(f"/frames/{s['id']}/frame-ops", json={"kind": "hold", "frames": [4, 5], "source": 0})
        w = cl.post(f"/frames/{s['id']}/write")
        assert w.status_code == 200, w.text
        nid = w.json()["id"]
        assert w.json()["kind"] == "node" and nid == f"frames_{s['id'][4:]}"
        after = cl.get(f"/graphs/{g['id']}").json()
        n = next(x for x in after["nodes"] if x["id"] == nid)
        assert n["kind"] == "frames_bench" and n["inputs"] == {"frames": {"node": "seq", "out": "out"}} and n["at"] == [260, 0] and len(n["takes"]) == 1
        paths = n["takes"][0]["outputs"]["out"]["paths"]
        assert len(paths) == 6 and np.array_equal(_rgb(ws.path / paths[5]), _rgb(ClipStore(ws).frame_path(rec.id, 0)))
        kinds = {k["name"]: k for k in cl.get("/graphs/kinds").json()}
        assert kinds["frames_bench"]["offered"] is False and kinds["sequence_asset"]["offered"] is True
        # written again: a new take (the node's fingerprint sees the session's writes), the same node
        cl.patch(f"/frames/{s['id']}/edits/{w.json()['session']['edits'][0]['id']}", json={"on": False})
        w2 = cl.post(f"/frames/{s['id']}/write").json()
        n2 = next(x for x in cl.get(f"/graphs/{g['id']}").json()["nodes"] if x["id"] == nid)
        assert w2["id"] == nid and len(n2["takes"]) == 2
        assert np.array_equal(_rgb(ws.path / n2["takes"][1]["outputs"]["out"]["paths"][5]), _rgb(ClipStore(ws).frame_path(rec.id, 5)))
        assert cl.get(f"/graphs/{g['id']}/plan").json()["problems"] == []
