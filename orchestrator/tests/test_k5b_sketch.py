"""K5b (proto03 15): the sketch is kept with the scene — layers, keys in frame order, strokes as points in the scene; a save brings them back as
written, and the record refuses what it cannot keep (a point that is not x, y, z; two keys at one frame; a colour that is not one)."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from test_graphs_k2b import _app


def test_the_sketch_is_kept_with_the_scene(tmp_path: Path):
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        sid = cl.post("/story/flow/shots", json={"title": "Board", "scene": "new"}).json()["shot_id"]
        st_id = cl.get(f"/story/shots/{sid}").json()["versions"][0]["stage_id"]
        st = cl.get(f"/stages/{st_id}").json()
        assert st["sketch"] == []                                                         # a scene from before K5 reads as none
        stroke = {"points": [[0.0, 1.0, -2.0], [0.5, 1.2, -2.0], [1.0, 1.0, -2.0]], "width": 4, "colour": "#223344"}
        sketch = [{"id": "sk1", "name": "Boards", "colour": "#223344", "shown": True,
                   "keys": [{"frame": 24, "strokes": [stroke]}, {"frame": 0, "strokes": [stroke, stroke]}]}]
        r = cl.put(f"/stages/{st_id}", json={**st, "sketch": sketch})
        assert r.status_code == 200, r.text
        got = cl.get(f"/stages/{st_id}").json()["sketch"]
        assert [k["frame"] for k in got[0]["keys"]] == [0, 24]                           # keys in frame order
        assert got[0]["keys"][1]["strokes"][0] == stroke and got[0]["name"] == "Boards"
        cur = cl.get(f"/stages/{st_id}").json()
        for bad in ([{"id": "sk1", "keys": [{"frame": 0, "strokes": [{"points": [[0, 0], [1, 1]]}]}]}],                 # not x, y, z
                    [{"id": "sk1", "keys": [{"frame": 3}, {"frame": 3}]}],                                              # two keys at one frame
                    [{"id": "sk1", "colour": "red"}],                                                                    # not a colour
                    [{"id": "sk1", "keys": [{"frame": 0, "strokes": [{"points": [[0, 0, 0]]}]}]}]):                    # one point is no line
            assert cl.put(f"/stages/{st_id}", json={**cur, "sketch": bad}).status_code == 422
