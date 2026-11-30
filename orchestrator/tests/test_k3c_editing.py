"""K3c (D210; proto03 13): the editor's server side — a picked take holds its node (what it feeds reads that take, whatever changes above
it; none picked: it follows again), a node's place in the editor is not part of its fingerprint, and packing a selection into a group keeps
every fingerprint and take (the route too: the revision guard, a missing node named)."""
from __future__ import annotations

import json
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

from loom2.nodegraph import Ctx, Graph, Take, fingerprints, plan, validate
from loom2.nodegraph.edit import level, pack

from test_graphs_k2b import _app, kinds  # noqa: F401 — the fixture: the test's own kinds (a CPU note, a GPU t2i)
from test_nodegraph_k2 import _all_done, _e77, passes  # noqa: F401 — the fixture: scene passes without a project


def test_a_picked_take_holds_its_node(passes):
    g, ctx = _e77(), Ctx(root=passes)
    _all_done(g, ctx)
    before = fingerprints(g, ctx)
    clip = next(n for n in g.nodes if n.id == "clip")
    clip.props["prompt"] = "a slower drift"                                     # a change: the clip and all it feeds are stale …
    stale = {p.node.id for p in plan(g, ctx) if p.state == "stale"}
    assert "clip" in stale and "matte" in stale
    clip.picked = 0                                                              # … unless its first take is held
    states = {p.node.id: p.state for p in plan(g, ctx)}
    assert states["clip"] == "done" and states["matte"] == "done" and fingerprints(g, ctx)["matte"] == before["matte"]
    clip.picked = None                                                           # none picked: it follows its settings again
    assert {p.node.id for p in plan(g, ctx) if p.state == "stale"} == stale
    clip.picked = 7                                                              # a take that is not there holds nothing
    assert {p.node.id for p in plan(g, ctx) if p.state == "stale"} == stale


def test_a_node_s_place_is_not_fingerprinted(passes):
    g, ctx = _e77(), Ctx(root=passes)
    before = fingerprints(g, ctx)
    g.nodes[0].at = [120.0, 40.0]
    assert fingerprints(g, ctx) == before


def test_packing_keeps_every_fingerprint_and_take(passes):
    g, ctx = _e77(), Ctx(root=passes)
    _all_done(g, ctx)
    plain = fingerprints(g, ctx)
    g.nodes[[n.id for n in g.nodes].index("matte")].at = [100.0, 0.0]
    g.nodes[[n.id for n in g.nodes].index("over")].at = [300.0, 200.0]
    packed, gid = pack(g, [], ["matte", "region", "over"], "the cut-out")
    assert validate(packed) == []
    grp = next(n for n in packed.nodes if n.id == gid)
    assert (grp.label, grp.at) == ("the cut-out", [200.0, 100.0])
    assert {n.id for n in level(packed, [gid]).nodes} == {"group_in", "matte", "region", "over", "group_out"}
    fp = fingerprints(packed, ctx)
    assert {k.split("/")[-1]: v for k, v in fp.items()} == plain                # every node as it was, wherever it sits now
    assert all(p.state == "done" for p in plan(packed, ctx))                     # its takes moved with it
    with pytest.raises(KeyError):
        pack(g, [], ["nope"], "x")
    again, inner = pack(packed, [gid], ["region"], "deeper")                     # inside a group too
    assert validate(again) == [] and {k.split("/")[-1]: v for k, v in fingerprints(again, ctx).items()} == plain
    assert level(again, [gid, inner]).nodes[1].id == "region"


def test_the_pack_route(kinds, tmp_path: Path):  # noqa: F811
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        g = cl.post("/graphs", json={"name": "notes"}).json()
        g["nodes"] = [{"id": "a", "kind": "note", "props": {"text": "hello"}, "at": [10, 20]}, {"id": "pic", "kind": "t2i_test"}]
        g = cl.put(f"/graphs/{g['id']}", json={"graph": g, "base": 1}).json()
        assert g["nodes"][0]["at"] == [10.0, 20.0] and g["nodes"][0]["picked"] is None
        r = cl.post(f"/graphs/{g['id']}/pack", json={"base": g["revision"], "nodes": ["a"], "name": "notes"})
        assert r.status_code == 200, r.text
        assert [n["id"] for n in r.json()["nodes"]] == ["group", "pic"] and r.json()["nodes"][0]["graph"]["nodes"][1]["id"] == "a"
        assert cl.post(f"/graphs/{g['id']}/pack", json={"base": g["revision"], "nodes": ["pic"]}).status_code == 409    # made from an older revision
        assert cl.post(f"/graphs/{g['id']}/pack", json={"base": r.json()["revision"], "nodes": ["x"]}).status_code == 404
        assert Graph.model_validate(json.loads(json.dumps(r.json())))
