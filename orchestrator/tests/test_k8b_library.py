"""K8b (proto03 18 §3; Q4 "copy only — no link"): a group kept in the project's Library with nothing of the shot it came from (no takes,
nothing held); listed with its ports; saved again over itself (its revision bumped); taken out (404 after). A copy in a graph remembers its
source (`Node.source`), which the fingerprint does not see — a copy fingerprints as the group it is."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from loom2.nodegraph import Ctx, Graph, fingerprints
from loom2.nodegraph.library import GroupLibrary, clean
from loom2.nodegraph.model import Node, NodeSource, Take, Value


def _group(with_take: bool = True) -> Node:
    take = [Take(fingerprint="f", outputs={"out": Value(type="mask", paths=["x.png"])}, at="t")] if with_take else []
    inner = Graph(id="grf_inner", name="the crowd's mask", nodes=[
        Node(id="gin", kind="group_input", props={"ports": {"depth": "frames"}}),
        Node(id="mask", kind="mask_from_depth", props={"grow": 10}, inputs={"depth": {"node": "gin", "out": "depth"}}, takes=take, picked=0 if take else None),
        Node(id="gout", kind="group_output", inputs={"mask": {"node": "mask"}}),
    ])
    return Node(id="crowd", kind="group", label="the crowd's mask", inputs={"depth": {"node": "d"}}, graph=inner)


def test_an_item_keeps_nothing_of_the_shot(tmp_path: Path):
    lib = GroupLibrary(tmp_path)
    rec = lib.save("Crowd mask", _group(), from_graph="grf_shot")
    mask = next(n for n in rec.graph.nodes if n.id == "mask")
    assert rec.id.startswith("lib_") and rec.revision == 1 and mask.takes == [] and mask.picked is None and mask.props == {"grow": 10}
    again = lib.save("Crowd mask, wider", _group(), item=rec.id)
    assert (again.id, again.revision, again.name, again.created_at) == (rec.id, 2, "Crowd mask, wider", rec.created_at)
    assert [x.id for x in lib.list()] == [rec.id]
    assert lib.delete(rec.id) and lib.get(rec.id) is None and not lib.delete(rec.id)
    assert clean(_group().graph).nodes[1].takes == []


def test_a_copy_fingerprints_as_the_group_it_is(tmp_path: Path):
    src = Node(id="d", kind="sequence_asset", props={"asset_id": "ast_depth"})
    plain = Graph(id="grf_a", name="a", nodes=[src, _group(False)])
    copy = Graph(id="grf_a", name="a", nodes=[src, _group(False).model_copy(update={"source": NodeSource(library_id="lib_x", revision=3)})])
    ctx = Ctx(root=tmp_path)
    assert fingerprints(plain, ctx) == fingerprints(copy, ctx)                           # where it came from is lineage, not what it makes


def test_the_routes(tmp_path: Path):
    from test_cuts_u7b import _client
    app = _client(tmp_path)
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "A", "size_cap_gb": 10})
        g = cl.post("/graphs", json={"name": "shot 1", "graph": Graph(id="grf_shot1", name="shot 1",
                                                                         nodes=[Node(id="d", kind="sequence_asset", props={"asset_id": "ast_depth"}), _group()]).model_dump()}).json()
        assert cl.post("/graphs/library", json={"graph_id": g["id"], "node": "d", "name": "x"}).status_code == 422          # not a group
        assert cl.post("/graphs/library", json={"graph_id": g["id"], "node": "nope", "name": "x"}).status_code == 404
        r = cl.post("/graphs/library", json={"graph_id": g["id"], "node": "crowd", "name": "Crowd mask"})
        assert r.status_code == 200, r.text
        item = r.json()
        assert [n["takes"] for n in item["graph"]["nodes"]] == [[], [], []]
        listed = cl.get("/graphs/library").json()
        assert listed == [{"id": item["id"], "name": "Crowd mask", "revision": 1, "nodes": 1, "inputs": {"depth": "frames"}, "outputs": ["mask"],
                           "updated_at": item["updated_at"]}]
        assert cl.get(f"/graphs/library/{item['id']}").json()["graph"]["nodes"][1]["props"] == {"grow": 10}
        assert cl.post("/graphs/library", json={"graph_id": g["id"], "node": "crowd", "name": "Crowd mask", "item": item["id"]}).json()["revision"] == 2
        assert cl.delete(f"/graphs/library/{item['id']}").status_code == 200 and cl.get(f"/graphs/library/{item['id']}").status_code == 404
        assert cl.get("/graphs/kinds").status_code == 200                                     # the library's paths do not shadow the graphs'
