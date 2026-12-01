"""K4b (D210, D204; proto03 14): a shot's Post graph. A graph names its output (the starters name theirs: Layered's composed shot, else the
clip); From another graph with no node reads the other graph's output; the route makes a version's Post — From another graph on the draft's
output at its bottom — once the draft is there, and names a graph of the project's when given."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from loom2.nodegraph import Graph, Node, plan, run, save_graph
from loom2.nodegraph.starters import output_of

from test_graphs_k2b import _app
from test_k4a_graph_output import kinds  # noqa: F401 — the fixture: Paint and Read


def test_the_starters_name_their_output():
    n = lambda i, k: Node(id=i, kind=k)   # noqa: E731
    assert output_of([n("plate", "scene_pass"), n("a_over", "over"), n("b_over", "over")]) == "b_over"
    assert output_of([n("still", "redraw"), n("clip", "clip_from_depth"), n("clip_from_still", "picture_to_clip")]) == "clip"
    assert output_of([n("ref", "picture_asset"), n("fig", "animate_figure")]) == "fig" and output_of([]) is None


def test_from_another_graph_reads_its_output(kinds, tmp_path: Path):  # noqa: F811
    from loom2.nodegraph import Ctx
    ctx = Ctx(root=tmp_path)
    d = Graph.model_validate({"id": "grf_d", "name": "d", "nodes": [{"id": "a", "kind": "paint", "props": {"level": 10}},
                                                                    {"id": "b", "kind": "paint", "props": {"level": 90}}], "output": "b"})
    run(d, ctx, log=lambda s: None)
    post = Graph.model_validate({"id": "grf_p", "name": "p", "nodes": [{"id": "draft", "kind": "graph_output", "props": {"graph_id": "grf_d"}},
                                                                       {"id": "step", "kind": "read", "inputs": {"picture": {"node": "draft", "out": "picture"}}}]})
    run(post, ctx, log=lambda s: None)
    assert post.node("step").takes[-1].outputs["out"].meta["read"] == 90
    d.output = "a"                                                                    # another output named: Post follows it
    save_graph(tmp_path, d)
    assert {p.node.id: p.state for p in plan(post, ctx)}["draft"] == "stale"
    d.output = None
    save_graph(tmp_path, d)
    import pytest
    with pytest.raises(ValueError, match="names no output"):
        plan(post, ctx)


def test_the_post_route(tmp_path: Path):
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        s = cl.post("/story/shots", json={"name": "Ferry"}).json()
        r = cl.post(f"/story/shots/{s['id']}/versions/v1/post", json={})
        assert r.status_code == 422 and "draft first" in r.json()["detail"]
        d = cl.post(f"/story/shots/{s['id']}/versions/v1/draft", json={"starter": "empty"}).json()["versions"][0]["draft_graph_id"]
        made = cl.post(f"/story/shots/{s['id']}/versions/v1/post", json={}).json()["versions"][0]
        g = cl.get(f"/graphs/{made['post_graph_id']}").json()
        assert (g["name"], g["output"], [(n["id"], n["kind"], n["props"]) for n in g["nodes"]]) == ("Ferry · post", "draft", [("draft", "graph_output", {"graph_id": d})])
        assert "names no output" in cl.get(f"/graphs/{g['id']}/plan").json()["problems"][0]          # the empty draft names none: said
        other = cl.post("/graphs", json={"name": "by hand"}).json()
        assert cl.post(f"/story/shots/{s['id']}/versions/v1/post", json={"graph_id": other["id"]}).json()["versions"][0]["post_graph_id"] == other["id"]
