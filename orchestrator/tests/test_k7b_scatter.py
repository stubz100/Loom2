"""K7b (proto03 17 §2.2): a Scatter is kept with the scene — its entities, place, count, seed, clips, heading, spread, offset and speed as
written; a place being drawn (fewer points than it needs) is kept too; the record refuses what it cannot mean."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from test_graphs_k2b import _app


def test_a_scatter_is_kept_with_the_scene(tmp_path: Path):
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        st = cl.post("/stages", json={"name": "Market"}).json()
        spec = {"entities": [{"profile_id": "prf_a", "shell": "ast_shell"}], "where": "path", "points": [[-3, -2], [3, -2]], "count": 12, "seed": 7,
                "actions": [{"kind": "library", "id": "lib1", "clip": "Walk_RM"}], "heading": "path", "spread": 10, "offset": 48, "speed": [0.9, 1.1]}
        sc = {"id": "sc1", "kind": "scatter", "name": "Passers", "scatter": spec}
        r = cl.put(f"/stages/{st['id']}", json={**st, "objects": [sc]})
        assert r.status_code == 200, r.text
        got = cl.get(f"/stages/{st['id']}").json()["objects"][0]
        assert got["kind"] == "scatter" and got["scatter"]["count"] == 12 and got["scatter"]["entities"][0]["shell"] == "ast_shell"
        assert got["scatter"]["actions"][0]["clip"] == "Walk_RM" and got["scatter"]["speed"] == [0.9, 1.1]
        cur = cl.get(f"/stages/{st['id']}").json()
        drawing = {**sc, "scatter": {**spec, "where": "area", "heading": "towards", "points": [[0, 0]]}}   # an area with one point so far
        assert cl.put(f"/stages/{st['id']}", json={**cur, "objects": [drawing]}).status_code == 200
        cur = cl.get(f"/stages/{st['id']}").json()
        for bad in ({"where": "area", "heading": "path"},              # along a path it is not on
                    {"speed": [1.5, 1.0]},                             # a range the wrong way round
                    {"points": [[0, 0, 0], [1, 1, 1]]},                # a point is x, z on the floor
                    {"count": 0}):
            assert cl.put(f"/stages/{st['id']}", json={**cur, "objects": [{**sc, "scatter": {**spec, **bad}}]}).status_code == 422, bad


def test_a_clip_follows_the_ground_when_told_and_a_scatters_figures_unless_told_not(tmp_path: Path):
    """D286: a kept scene's clips stay level (the field missing: off); a scatter's figures go with the ground unless told otherwise."""
    walk = {"source": {"kind": "library", "id": "lib1", "clip": "Walk_RM"}, "start": 0}
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        st = cl.post("/stages", json={"name": "Hills"}).json()
        body = {**st, "objects": [{"id": "f1", "kind": "mannequin", "name": "Mara"}, {"id": "f2", "kind": "mannequin", "name": "Ines"},
                                  {"id": "sc1", "kind": "scatter", "name": "Passers", "scatter": {"count": 3}}, {"id": "sc2", "kind": "scatter", "name": "Level", "scatter": {"count": 3, "follow_ground": False}}],
                "tracks": {"f1": [walk], "f2": [{**walk, "follow_ground": True}]}}
        r = cl.put(f"/stages/{st['id']}", json=body)
        assert r.status_code == 200, r.text
        got = cl.get(f"/stages/{st['id']}").json()
        assert [got["tracks"][f][0]["follow_ground"] for f in ("f1", "f2")] == [False, True]
        assert [o["scatter"]["follow_ground"] for o in got["objects"] if o["scatter"]] == [True, False]
