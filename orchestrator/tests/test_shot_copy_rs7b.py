"""RS7b (D225, proto02 08 §7.21): *Copy to other shots…*, the Post's AI steps — copied as owed: the source's steps (from its step records, or
its Post graph's chain) become nodes of the target's Post graph with their settings and no takes, chained over its draft in the same order;
what lies in the source's picture (Repair's area, Face's person, Lip-sync's speaker) dropped and listed; a step no node has (Widen) listed;
the target made a graph first, its Post graph kept as a graph of its own; nothing runs."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.finals import FinalStore, ProcessingLayer  # noqa: E402
from loom2.nodegraph import Graph, Node  # noqa: E402
from loom2.nodegraph.store import GraphStore  # noqa: E402
from loom2.post_graph import owed_props  # noqa: E402
from loom2.routes.finals import source_steps  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def test_the_picks_in_the_picture_are_dropped_and_listed():
    p, listed = owed_props("repair", {"strength": 0.1, "area": [1, 2, 30, 40], "words": "a wall"})
    assert p == {"strength": 0.1, "words": "a wall", "preset": "repair"} and listed == ["Repair: draw its area again"]
    p, listed = owed_props("lipsync", {"pick": [5, 6, 0], "speaker": "Nora", "mouth": "model"})
    assert p == {"mouth": "model", "preset": "lipsync"} and listed == ["Lip-sync: pick the person again", "Lip-sync: pick the speaker again"]


def test_a_graphs_steps_are_read_down_its_chain(tmp_path: Path):
    from types import SimpleNamespace as NS
    gs = GraphStore(tmp_path)
    g = gs.create(Graph(id="grf_post", name="post", nodes=[
        Node(id="draft", kind="graph_output", props={}),
        Node(id="detail", kind="video_pass", props={"preset": "detail", "strength": 0.5}, inputs={"frames": {"node": "draft", "out": "frames"}}),
        Node(id="side", kind="video_pass", props={"preset": "cleanup"}, inputs={"frames": {"node": "draft", "out": "frames"}}),   # off the chain
        Node(id="face", kind="video_pass", props={"preset": "face", "pick": [1, 2, 3]}, inputs={"frames": {"node": "detail", "out": "out"}})],
        output="face"), name="post")
    steps, listed = source_steps(NS(path=tmp_path), NS(from_graph=g.id, processing=[]), lambda j: None)
    assert [x[0] for x in steps] == ["detail", "face"] and listed == []


def test_the_steps_come_in_owed(tmp_path: Path):
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st, store = StoryStore(ws), FinalStore(ws)
        a, b = (cl.post("/story/flow/shots", json={"title": t, "scene": "new"}).json()["shot_id"] for t in ("Gate", "Quay"))
        for sid, tag in ((a, "a"), (b, "b")):
            st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / tag, 5).id, use=True)
        fa = cl.post("/finals/from-take", json={"shot_id": a, "version": "v1"}).json()["id"]
        for fid in (fa,):
            assert cl.post(f"/finals/{fid}/composition").status_code == 200
        # the source's steps as their records say (made before the graphs): Detail, then Face on a person, then a Widen
        for i, (pid, preset, extra) in enumerate((("proc_footage", "detail", {}), ("proc_a1", "face", {"pick": [40.0, 30.0, 2.0]}),
                                                  ("proc_a2", "widen", {"widen": [20, 0, 20, 0]}))):
            store.set_processing(fa, ProcessingLayer(id=pid, above="footage", preset=preset, strength=0.5, model_id="m", job_id=f"job_{i}", frames=5,
                                                     made_at=f"2026-12-11T09:0{i}:00Z", signature="s", **extra))
        r = cl.post(f"/story/shots/{a}/copy", json={"to": [b], "post": True})
        assert r.status_code == 200, r.text
        rep = r.json()["items"][0]
        assert rep["post_made"] and not rep["skipped"]
        assert "Detail: owed" in rep["copied"] and "Face: owed" in rep["copied"]
        assert "Face: pick the person again" in rep["listed"] and any(x.startswith("Widen: a step outside the Post graph") for x in rep["listed"])
        fb = next(f for f in store.list() if f.shot_id == b)
        assert fb.from_graph                                                    # made a graph to hold them
        g = GraphStore(ws.path).get(fb.from_graph)
        chain = []
        nid = g.output
        by = {n.id: n for n in g.nodes}
        while nid:
            chain.append(nid)
            ref = by[nid].inputs.get("frames")
            nid = ref.node if ref else None
        assert [by[x].kind for x in reversed(chain)] == ["graph_output", "video_pass", "video_pass"]
        assert [by[x].props.get("preset") for x in reversed(chain)][1:] == ["detail", "face"]
        assert all(not by[x].takes for x in chain[:-1]) and "pick" not in by["face"].props   # owed: no takes; the person to pick again
        assert any(x.name.endswith("before a copy from Gate") for x in GraphStore(ws.path).list())   # its Post graph kept first
        assert cl.get(f"/finals/{fb.id}/composition").json()["graph_behind"]   # the Post shows them as not made yet
