"""K4a (D210, D204; proto03 14): one graph reads another's output — Post reading its shot's Draft. Nothing is copied (the value's files
are the other graph's); a change on the other side marks the reader and all it feeds stale at once, before the other side is rendered again
(then the reader says it is not made as it stands); rendered again, the reader takes the new take. A held take is what is read. Graphs
reading each other in a ring are named."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from PIL import Image
from pydantic import BaseModel

from loom2.nodegraph import KINDS, Ctx, Graph, NodeKind, Value, plan, run, save_graph
from loom2.nodegraph.kinds import rel


class _Paint(BaseModel):
    level: int = 100


def _paint(ctx, p, inputs, here):
    here.mkdir(parents=True, exist_ok=True)
    Image.fromarray(np.full((4, 4), p.level, np.uint8), "L").save(here / "out.png")
    return {"out": Value(type="picture", paths=[rel(ctx, here / "out.png")], meta={"level": p.level})}, {}


class _None(BaseModel):
    pass


def _read(ctx, p, inputs, here):
    return {"out": Value(type="picture", paths=list(inputs["picture"].paths), meta={"read": inputs["picture"].meta.get("level")})}, {}


@pytest.fixture
def kinds(monkeypatch):
    monkeypatch.setitem(KINDS, "paint", NodeKind("paint", "Paint", {}, {"out": "picture"}, _Paint, make=_paint))
    monkeypatch.setitem(KINDS, "read", NodeKind("read", "Read", {"picture": "picture"}, {"out": "picture"}, _None, make=_read))


def _draft() -> Graph:
    return Graph.model_validate({"id": "grf_draft", "name": "draft", "nodes": [{"id": "shot", "kind": "paint", "props": {"level": 100}}]})


def _post() -> Graph:
    return Graph.model_validate({"id": "grf_post", "name": "post", "nodes": [
        {"id": "draft", "kind": "graph_output", "props": {"graph_id": "grf_draft", "node": "shot"}},
        {"id": "step", "kind": "read", "inputs": {"picture": {"node": "draft", "out": "picture"}}}]})


def test_post_reads_the_draft_without_a_copy_and_follows_it(kinds, tmp_path: Path):
    ctx = Ctx(root=tmp_path)
    d, post = _draft(), _post()
    save_graph(tmp_path, d)
    save_graph(tmp_path, post)
    states = {p.node.id: (p.state, p.why) for p in plan(post, ctx, costs=True)}
    assert states["draft"][0] == "owed"
    with pytest.raises(ValueError, match="not made as it stands"):                   # the draft not rendered: said
        run(post, ctx, lambda g: None, log=lambda s: None)
    run(d, ctx, log=lambda s: None)                                                  # Clay renders its draft
    run(post, ctx, log=lambda s: None)
    got = post.node("step").takes[-1].outputs["out"]
    assert got.paths == d.node("shot").takes[-1].outputs["out"].paths and got.meta["read"] == 100   # the draft's file, not a copy
    assert all(p.state == "done" for p in plan(post, ctx))
    # a change in Clay: Post's reader and all it feeds stale at once, before the draft is rendered again
    d.node("shot").props["level"] = 200
    save_graph(tmp_path, d)
    assert {p.node.id: p.state for p in plan(post, ctx)} == {"draft": "stale", "step": "stale"}
    run(d, ctx, log=lambda s: None)
    run(post, ctx, log=lambda s: None)
    assert post.node("step").takes[-1].outputs["out"].meta["read"] == 200 and len(post.node("step").takes) == 2


def test_a_held_take_is_what_is_read(kinds, tmp_path: Path):
    ctx = Ctx(root=tmp_path)
    d, post = _draft(), _post()
    run(d, ctx, log=lambda s: None)
    d.node("shot").props["level"] = 50
    run(d, ctx, log=lambda s: None)
    d.node("shot").picked = 0                                                        # the draft holds its first take
    save_graph(tmp_path, d)
    run(post, ctx, log=lambda s: None)
    assert post.node("step").takes[-1].outputs["out"].meta["read"] == 100


def test_a_clip_is_also_its_frames_and_a_ring_is_named(kinds, tmp_path: Path, monkeypatch):
    ctx = Ctx(root=tmp_path)
    clip = lambda ctx, p, i, here: ({"out": Value(type="clip", clip_id="clp_x", paths=["a.png", "b.png"])}, {})   # noqa: E731
    monkeypatch.setitem(KINDS, "clipper", NodeKind("clipper", "Clip", {}, {"out": "clip"}, _None, make=clip))
    d = Graph.model_validate({"id": "grf_draft", "name": "d", "nodes": [{"id": "shot", "kind": "clipper"}]})
    run(d, ctx, log=lambda s: None)
    out, _ = KINDS["graph_output"].make(ctx, KINDS["graph_output"].props.model_validate({"graph_id": "grf_draft", "node": "shot"}), {}, tmp_path)
    assert set(out) == {"clip", "frames"} and out["frames"].paths == ["a.png", "b.png"]
    a = Graph.model_validate({"id": "grf_a", "name": "a", "nodes": [{"id": "x", "kind": "graph_output", "props": {"graph_id": "grf_b", "node": "y"}}]})
    b = Graph.model_validate({"id": "grf_b", "name": "b", "nodes": [{"id": "y", "kind": "graph_output", "props": {"graph_id": "grf_a", "node": "x"}}]})
    save_graph(tmp_path, a)
    save_graph(tmp_path, b)
    with pytest.raises(ValueError, match="ring"):
        plan(a, ctx)
    with pytest.raises(ValueError, match="ring"):
        run(a, ctx, lambda g: None, log=lambda s: None)
