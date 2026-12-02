"""K6a (D211, proto03 16): a shot's level — Scene · Lines · Draft · Post · Output from the records, the graphs' states from their plans, the
wires fixed. Pure: the lines' states and the outputs; the route: a fresh shot, then one with a draft and a Post graph (owed, then made)."""
from __future__ import annotations

import time
from pathlib import Path
from types import SimpleNamespace as NS

from fastapi.testclient import TestClient

from loom2.shot_level import EDGES, shot_level
from test_graphs_k2b import _app
from test_k4a_graph_output import kinds  # noqa: F401 — the fixture: Paint and Read


def _v(**kw):
    return NS(**{"id": "v1", "state": "open", "stage_id": None, "camera_id": None, "clip_id": None, "frame_asset_id": None, "animatic": None,
                 "draft_graph_id": None, "post_graph_id": None, **kw})


def _line(text: str, audio: str | None = None, said: str | None = None):
    return NS(text=text, audio_asset_id=audio, audio_text=said, speed=None, audio_speed=None)


def test_the_parts_from_the_records():
    shot = NS(id="sht_1", name="The glance")
    bare = shot_level(shot, _v(), node=None, stage=None, passes=None, graphs={}, plans={}, clip_asset=lambda c: None)
    by = {n.id: n for n in bare.nodes}
    assert [n.id for n in bare.nodes] == ["scene", "lines", "draft", "post", "output"]
    assert [(e.from_, e.to) for e in bare.edges] == EDGES
    assert (by["scene"].state, by["scene"].line, by["lines"].state, by["draft"].line, by["output"].state) == ("none", "no scene", "none", "no draft yet", "owed")
    node = NS(id="nd_1", lines=[_line("Hello", "ast_a", "Hello"), _line("Again", "ast_b", "Agin"), _line("Bye")])
    lv = shot_level(shot, _v(clip_id="clp_1", state="final"), node=node, stage=None, passes=None, graphs={}, plans={}, clip_asset=lambda c: "ast_clip")
    by = {n.id: n for n in lv.nodes}
    assert (by["lines"].state, by["lines"].line) == ("stale", "3 lines · 2 voiced · 1 changed since")   # a line's words changed since voiced
    assert (by["output"].line, by["output"].thumb, by["output"].video, by["output"].ref) == ("the clip · final", "ast_clip", True, {"clip_id": "clp_1"})
    still = shot_level(shot, _v(frame_asset_id="ast_f"), node=NS(id="nd_1", lines=[_line("Hi")]), stage=None, passes=None, graphs={}, plans={}, clip_asset=lambda c: None)
    sb = {n.id: n for n in still.nodes}
    assert (sb["output"].line, sb["output"].video, sb["lines"].state) == ("a still", False, "owed")


def _wait(cl, gid: str) -> None:
    """The run's end (under the full suite's load it can take seconds): a run left going when the client closes raises in its thread."""
    for _ in range(600):
        if not cl.get(f"/graphs/{gid}/run").json().get("running"):
            return
        time.sleep(0.05)
    raise AssertionError("the draft's run did not end")


def test_the_route(kinds, tmp_path: Path):  # noqa: F811 — the fixture
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "Ferry", "size_cap_gb": 10}).status_code == 200
        sid = cl.post("/story/flow/shots", json={"title": "The glance", "scene": "new"}).json()["shot_id"]
        lv = cl.get(f"/story/shots/{sid}/versions/v1/level").json()
        by = {n["id"]: n for n in lv["nodes"]}
        assert lv["name"] == "The glance" and lv["edges"][0] == {"from": "scene", "to": "draft"}
        assert by["scene"]["state"] == "done" and by["scene"]["ref"]["stage_id"].startswith("stg_") and "mm" in by["scene"]["line"]   # a new scene: its camera
        assert (by["draft"]["state"], by["post"]["state"], by["output"]["state"]) == ("none", "none", "owed")
        # a draft of one node and a Post graph reading it: both owed (their plans), then the draft made
        gid = cl.post(f"/story/shots/{sid}/versions/v1/draft", json={}).json()["versions"][0]["draft_graph_id"]
        g = cl.get(f"/graphs/{gid}").json()
        cl.put(f"/graphs/{gid}", json={"base": g["revision"], "graph": {**g, "output": "shot", "nodes": [{"id": "shot", "kind": "paint", "props": {"level": 100}}]}})
        pid = cl.post(f"/story/shots/{sid}/versions/v1/post", json={}).json()["versions"][0]["post_graph_id"]
        by = {n["id"]: n for n in cl.get(f"/story/shots/{sid}/versions/v1/level").json()["nodes"]}
        assert (by["draft"]["state"], by["draft"]["line"], by["draft"]["ref"]) == ("owed", "1 node · 1 not made", {"graph_id": gid})
        assert by["post"]["state"] == "owed" and by["post"]["ref"] == {"graph_id": pid}
        assert cl.post(f"/graphs/{gid}/run").status_code == 200
        _wait(cl, gid)
        by = {n["id"]: n for n in cl.get(f"/story/shots/{sid}/versions/v1/level").json()["nodes"]}
        assert (by["draft"]["state"], by["draft"]["counts"]) == ("done", {"done": 1})
        assert by["draft"]["thumb"] is None                                       # Paint's take is a file, not a Bin asset: nothing to show by id
        assert cl.get(f"/story/shots/{sid}/versions/v9/level").status_code == 404
