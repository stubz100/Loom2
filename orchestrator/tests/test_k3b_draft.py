"""K3b (D210; proto03 13): a shot version names its draft graph — the route makes one ("‹shot› · draft") or links a graph of the project's,
an unknown graph is a 404, a final version keeps the draft it was made with (422); the graph.updated frame is typed."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState
from loom2.workspace import Workspace
from loom2.schemas import GraphUpdatedEvent
from loom2.story import StoryStore


def _app(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    return create_app(state)


def test_a_version_names_its_draft(tmp_path: Path):
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        s = cl.post("/story/shots", json={"name": "Ferry"}).json()
        vid = s["versions"][0]["id"]
        assert s["versions"][0]["draft_graph_id"] is None
        made = cl.post(f"/story/shots/{s['id']}/versions/{vid}/draft", json={}).json()
        gid = made["versions"][0]["draft_graph_id"]
        g = cl.get(f"/graphs/{gid}").json()
        assert (g["name"], g["nodes"]) == ("Ferry · draft", [])
        other = cl.post("/graphs", json={"name": "by hand"}).json()
        linked = cl.post(f"/story/shots/{s['id']}/versions/{vid}/draft", json={"graph_id": other["id"]}).json()
        assert linked["versions"][0]["draft_graph_id"] == other["id"]
        assert cl.post(f"/story/shots/{s['id']}/versions/{vid}/draft", json={"graph_id": "grf_nope"}).status_code == 404
        assert cl.post(f"/story/shots/{s['id']}/versions/v9/draft", json={}).status_code == 404
        assert cl.post(f"/story/shots/shot_nope/versions/{vid}/draft", json={}).status_code == 404
        StoryStore(Workspace(tmp_path / "p"))._change_part(s["id"], lambda part, _r: part.model_copy(update={"versions": [v.model_copy(update={"state": "final"}) for v in part.versions]}))   # final (its clip not needed here)
        r = cl.post(f"/story/shots/{s['id']}/versions/{vid}/draft", json={"graph_id": gid})
        assert r.status_code == 422 and "final" in r.json()["detail"]


def test_the_event_frame():
    f = GraphUpdatedEvent.model_validate({"type": "graph.updated", "seq": 4, "data": {"id": "grf_a", "event": "node", "node": "pic", "revision": 3}})
    assert (f.data.id, f.data.node, f.data.error) == ("grf_a", "pic", None)
