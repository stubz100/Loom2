"""K7a (proto03 17): view layers — kept with the scene, an object naming only a layer the scene has; a final takes a view layer as a layer of
its own (`view_<id>`: its clay, depth and pose — what a Scene pass node reads), with every one of its passes and the id it is found by."""
from __future__ import annotations

import hashlib
from pathlib import Path

from fastapi.testclient import TestClient

from test_finals_d111 import _png
from test_graphs_k2b import _app


def test_view_layers_are_kept_with_the_scene(tmp_path: Path):
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        st = cl.post("/stages", json={"name": "Market"}).json()
        assert st["view_layers"] == []                                                   # a scene from before K7 has none: everything is Main
        objects = [{"id": "nora", "kind": "mannequin", "name": "Nora"}, {"id": "crate", "kind": "prop", "name": "Crate", "view_layer": "vl1"}]
        r = cl.put(f"/stages/{st['id']}", json={**st, "objects": objects, "view_layers": [{"id": "vl1", "name": "Crowd", "shown": False}]})
        assert r.status_code == 200, r.text
        got = cl.get(f"/stages/{st['id']}").json()
        assert got["view_layers"] == [{"id": "vl1", "name": "Crowd", "shown": False}]
        assert [o["view_layer"] for o in got["objects"]] == [None, "vl1"]
        for bad in ({"objects": [{**objects[1], "view_layer": "gone"}]},                                      # a layer the scene does not have
                    {"view_layers": [{"id": "vl1"}, {"id": "vl1"}]},                                          # two of one id
                    {"view_layers": [{"id": "a b"}]}):                                                        # not an id
            assert cl.put(f"/stages/{st['id']}", json={**got, **bad}).status_code == 422


def test_a_final_takes_a_view_layer(tmp_path: Path):
    app = _app(tmp_path)
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10})
        st = cl.post("/stages", json={"name": "Market"}).json()
        shas = []
        for c in (10, 20, 30):
            b = _png(c)
            sha = hashlib.sha256(b).hexdigest()
            assert cl.put(f"/blobs/{sha}", content=b).status_code == 200
            shas.append(sha)
        still = [shas[0]] * 3
        layers = [{"id": "plate", "kind": "plate", "name": "Market", "passes": {"depth": still, "clay": still}},
                  {"id": "view_vl1", "kind": "view", "name": "Crowd", "passes": {"clay": shas, "depth": shas, "pose": shas}},
                  {"id": "shadows", "kind": "shadows", "name": "Shadows", "passes": {"clay": shas}}]
        body = {"name": "Shot 1", "stage_id": st["id"], "camera_id": st["cameras"][0]["id"], "stage_revision": st["revision"], "range": {"start": 0, "end": 3},
                "rate": 16, "size": {"w": 832, "h": 480}, "frames": 3, "layers": layers}
        r = cl.post("/finals", json=body)
        assert r.status_code == 200, r.text
        f = r.json()
        view = next(x for x in f["layers"] if x["id"] == "view_vl1")
        assert (view["kind"], view["method"], view["passes"]) == ("view", "stage", {"clay": 3, "depth": 3, "pose": 3})
        assert cl.get(f"/finals/{f['id']}/layers/view_vl1/clay/2").content == _png(30)
        short = {**layers[1], "passes": {"clay": shas, "depth": shas}}                                       # its pose missing
        assert cl.post("/finals", json={**body, "layers": [layers[0], short, layers[2]]}).status_code == 422
        named = {**layers[1], "id": "crowd"}                                                                 # a Scene pass node finds it by view_<id>
        assert cl.post("/finals", json={**body, "layers": [layers[0], named, layers[2]]}).status_code == 422
