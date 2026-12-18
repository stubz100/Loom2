"""D259 / D260 (proto04_UI WD2): material into shots and starters that add.

D259 — a shot may start from a picture or clip that is not of its clay: *Shots from these, in order* makes one shot per picture, each in a
scene of its own after the one before, the picture its still marked as brought from the Bin; any picture can become a shot's still (a take
marked "bin") or a key's picture (kind "bin"); something that is not a picture of the project is refused.

D260 — a starter adds, never replaces: on a draft that has nodes, `add` puts the starter's nodes beside the existing branches (ids that are
taken renamed, their wires followed, laid out under the lowest node), the draft and its output left as they were."""
from __future__ import annotations

import hashlib
import io
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

from loom2.api import create_app
from loom2.config import AppState
from loom2.nodegraph import Graph, Node, Ref
from loom2.nodegraph.edit import ROW_GAP, add_beside


def _png(rgb=(40, 40, 48)) -> tuple[bytes, str]:
    buf = io.BytesIO()
    Image.new("RGB", (64, 36), rgb).save(buf, format="PNG")
    data = buf.getvalue()
    return data, hashlib.sha256(data).hexdigest()


def _client(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    return app, {"X-Loom-Token": app.state.services.app.token}


def _pictures(cl, H) -> tuple[str, str, dict]:
    """Two pictures of the project (a key's clay and depth passes) and the shot they were taken on."""
    sid = cl.post("/story/flow/shots", json={"title": "Keys", "scene": "new"}, headers=H).json()["shot_id"]
    v = cl.get(f"/story/shots/{sid}", headers=H).json()["versions"][0]
    stage = cl.get(f"/stages/{v['stage_id']}", headers=H).json()
    clay, sha = _png()
    depth, sha2 = _png((90, 90, 90))
    cl.put(f"/blobs/{sha}", content=clay, headers=H)
    cl.put(f"/blobs/{sha2}", content=depth, headers=H)
    take = {"frame": 0, "camera_id": v["camera_id"] or stage["active_camera"], "revision": stage["revision"], "size": {"w": 64, "h": 36},
            "passes": {"clay": sha, "depth": sha2}, "stamp": "s0"}
    shot = cl.post(f"/story/shots/{sid}/versions/{v['id']}/keys", json=take, headers=H).json()
    k = shot["versions"][0]["keys"][0]
    return k["passes"]["clay"], k["passes"]["depth"], shot


def test_shots_from_pictures_in_order(tmp_path: Path):
    app, H = _client(tmp_path)
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "M", "size_cap_gb": 10}, headers=H)
        a, b, _shot = _pictures(cl, H)
        r = cl.post("/story/flow/shots/from", json={"items": [{"kind": "image", "id": a}, {"kind": "image", "id": b}]}, headers=H)
        assert r.status_code == 200, r.text
        nodes = r.json()["items"]
        assert len(nodes) == 2 and all(n["shot_id"] for n in nodes)
        for n, pic in zip(nodes, (a, b)):
            v = cl.get(f"/story/shots/{n['shot_id']}", headers=H).json()["versions"][0]
            assert v["frame_asset_id"] == pic and v["stage_id"]                                   # its still, and a scene of its own
            assert [(t["kind"], t["id"], t["source"]) for t in v["takes"]] == [("image", pic, "bin")]
        edges = cl.get("/story/flow", headers=H).json()["graph"]["edges"]
        assert any(e["from"] == nodes[0]["id"] and e["to"] == nodes[1]["id"] for e in edges)     # the second follows the first
        keys_node = next(n for n in cl.get("/story/flow", headers=H).json()["nodes"] if n.get("shot_id") == _shot["id"])
        assert any(e["from"] == keys_node["id"] and e["to"] == nodes[0]["id"] for e in edges)    # no `after`: at the end of the route
        bad = cl.post("/story/flow/shots/from", json={"items": [{"kind": "image", "id": "ast_none"}]}, headers=H)
        assert bad.status_code == 422
        assert cl.post("/story/flow/shots/from", json={"items": [{"kind": "clip", "id": "clp_none"}]}, headers=H).status_code == 422
        assert cl.post("/story/flow/shots/from", json={"items": []}, headers=H).status_code == 422


def test_a_bin_picture_as_still_and_as_key(tmp_path: Path):
    app, H = _client(tmp_path)
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "M", "size_cap_gb": 10}, headers=H)
        a, b, shot = _pictures(cl, H)
        sid, v = shot["id"], shot["versions"][0]
        r = cl.post(f"/story/shots/{sid}/versions/{v['id']}/take", json={"kind": "image", "id": b, "use": True, "source": "bin"}, headers=H)
        assert r.status_code == 200, r.text
        v2 = r.json()["versions"][0]
        assert v2["frame_asset_id"] == b and v2["takes"][-1]["source"] == "bin"
        made = cl.post(f"/story/shots/{sid}/versions/{v['id']}/take", json={"kind": "image", "id": a, "use": True}, headers=H).json()["versions"][0]
        assert made["takes"][-1]["source"] == "made"                                              # the default: made for the shot
        kid = v["keys"][0]["id"]
        r = cl.post(f"/story/shots/{sid}/versions/{v['id']}/keys/{kid}/picture", json={"asset_id": b, "from_bin": True}, headers=H)
        assert r.status_code == 200, r.text
        k = r.json()["versions"][0]["keys"][0]
        assert k["picture"] == b and k["pictures"][-1]["kind"] == "bin"
        assert cl.post(f"/story/shots/{sid}/versions/{v['id']}/keys/{kid}/picture", json={"asset_id": "ast_none", "from_bin": True}, headers=H).status_code in (404, 422)


def test_add_beside_renames_and_lays_out():
    g = Graph(id="grf_t", name="t", output="clip", nodes=[Node(id="still", kind="picture_asset", at=[0.0, 0.0]),
                                                         Node(id="clip", kind="picture_to_clip", inputs={"start": Ref(node="still")}, at=[260.0, 40.0])])
    new = [Node(id="still", kind="picture_asset", at=[0.0, 0.0]), Node(id="clip", kind="picture_to_clip", inputs={"start": Ref(node="still")}, at=[260.0, 0.0])]
    out, added = add_beside(g, new, "from_still")
    assert [n.id for n in out.nodes[:2]] == ["still", "clip"] and out.output == "clip"           # the draft as it was, its output kept
    assert added == ["from_still_still", "from_still_clip"]
    by = {n.id: n for n in out.nodes}
    assert by["from_still_clip"].inputs["start"].node == "from_still_still"                     # the wire followed the rename
    assert by["from_still_still"].at == [0.0, 40.0 + ROW_GAP] and by["from_still_clip"].at == [260.0, 40.0 + ROW_GAP]   # under the lowest
    empty, _ = add_beside(Graph(id="grf_e", name="e", nodes=[]), new, "x")
    assert empty.output == "clip" and [n.id for n in empty.nodes] == ["still", "clip"]           # an empty draft: the way's output, ids kept


def test_a_starter_adds_to_the_draft(tmp_path: Path):
    app, H = _client(tmp_path)
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "M", "size_cap_gb": 10}, headers=H)
        a, _b, shot = _pictures(cl, H)
        sid, vid = shot["id"], shot["versions"][0]["id"]
        cl.post(f"/story/shots/{sid}/versions/{vid}/take", json={"kind": "image", "id": a, "use": True, "source": "bin"}, headers=H)
        first = cl.post(f"/story/shots/{sid}/versions/{vid}/draft", json={"starter": "from_still"}, headers=H)
        assert first.status_code == 200, first.text
        gid = first.json()["versions"][0]["draft_graph_id"]
        g0 = cl.get(f"/graphs/{gid}", headers=H).json()
        r = cl.post(f"/story/shots/{sid}/versions/{vid}/draft", json={"starter": "from_still", "add": True}, headers=H)
        assert r.status_code == 200, r.text
        assert r.json()["versions"][0]["draft_graph_id"] == gid                                      # the same draft, not a new one
        g1 = cl.get(f"/graphs/{gid}", headers=H).json()
        ids = [n["id"] for n in g1["nodes"]]
        assert len(ids) == 2 * len(g0["nodes"]) and len(set(ids)) == len(ids)
        assert ids[:len(g0["nodes"])] == [n["id"] for n in g0["nodes"]] and g1["output"] == g0["output"]
        assert g1["revision"] == g0["revision"] + 1
        assert cl.post(f"/story/shots/{sid}/versions/{vid}/draft", json={"starter": "empty", "add": True}, headers=H).status_code == 422   # nothing to add
