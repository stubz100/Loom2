"""K3c (D210, proto03 13): edits the node editor asks of the server because they rewire a level — packing a selection into a group. Every
other edit (a node added, a wire drawn or removed, a setting, a take picked, a node moved) is the client's own, sent whole with the
revision it was made from (PUT /graphs/{gid}).

A pack moves the chosen nodes, their takes with them, into a new group at the same level: each wire that came in from outside becomes one of
the group's input ports (`<node>_<input>`, typed as the input it feeds), each wire that went out one of its output ports (`<node>_<output>`).
Flattening opens the group again to the same wires, so every fingerprint stays the same and every take still matches (K2a)."""
from __future__ import annotations

import re

from .compile import GROUP, GROUP_IN, GROUP_OUT, _ports
from .kinds import KINDS
from .model import Graph, Node, Ref

_ID = re.compile(r"[^A-Za-z0-9_]")


def level(g: Graph, path: list[str]) -> Graph:
    """The graph at `path` (group ids from the top), as the record holds it (edits to it are the record's)."""
    here = g
    for gid in path:
        n = next((x for x in here.nodes if x.id == gid), None)
        if n is None or n.kind != GROUP or n.graph is None:
            raise KeyError(f"no group {'/'.join(path)}")
        here = n.graph
    return here


def _free(taken: set[str], base: str) -> str:
    base = _ID.sub("_", base)[:36] or "n"
    name, i = base, 2
    while name in taken:
        name, i = f"{base}{i}", i + 1
    taken.add(name)
    return name


def _input_type(n: Node, name: str) -> str | None:
    if n.kind == GROUP:
        gin = next((x for x in (n.graph.nodes if n.graph else []) if x.kind == GROUP_IN), None)
        return _ports(gin).get(name) if gin else None
    kind = KINDS.get(n.kind)
    if kind is None:
        return None
    return kind.keyed if name.startswith("key:") else kind.inputs.get(name)


def pack(g: Graph, path: list[str], ids: list[str], name: str) -> tuple[Graph, str]:
    """The graph with `ids` (at `path`) moved into a new group named `name`; the group's id is returned with it."""
    g = g.model_copy(deep=True)
    here = level(g, path)
    chosen = set(ids)
    if not chosen:
        raise ValueError("no node to group")
    by = {n.id: n for n in here.nodes}
    for i in chosen:
        if i not in by:
            raise KeyError(f"no node {i}")
        if by[i].kind in (GROUP_IN, GROUP_OUT):
            raise ValueError("a group's own input and output stay where they are")
    taken = set(by)
    gid = _free(taken, "group")
    inner = [n for n in here.nodes if n.id in chosen]
    inner_ids = {n.id for n in inner}
    gin_id = _free(set(inner_ids), "group_in")
    gout_id = _free(set(inner_ids) | {gin_id}, "group_out")
    ports: dict[str, str] = {}
    group_inputs: dict[str, Ref] = {}
    port_names: set[str] = set()
    for n in inner:
        for k, r in list(n.inputs.items()):
            if r.node in chosen:
                continue
            typ = _input_type(n, k)
            if typ is None:
                raise ValueError(f"{n.id}.{k}: its type is not known")
            port = _free(port_names, f"{n.id}_{k}")
            ports[port], group_inputs[port] = typ, r
            n.inputs[k] = Ref(node=gin_id, out=port)
    out_ports: dict[tuple[str, str], str] = {}
    out_names: set[str] = set()
    for m in here.nodes:
        if m.id in chosen:
            continue
        for k, r in list(m.inputs.items()):
            if r.node in chosen:
                key = (r.node, r.out)
                if key not in out_ports:
                    out_ports[key] = _free(out_names, f"{r.node}_{r.out}")
                m.inputs[k] = Ref(node=gid, out=out_ports[key])
    xs = [n.at for n in inner if n.at]
    at = [sum(p[0] for p in xs) / len(xs), sum(p[1] for p in xs) / len(xs)] if xs else None
    sub = Graph.model_construct(schema_version=g.schema_version, id=f"{g.id}_{gid}"[:44], name=name, revision=0, nodes=[
        Node(id=gin_id, kind=GROUP_IN, props={"ports": ports}),
        *[n.model_copy(update={"at": None}) for n in inner],
        Node(id=gout_id, kind=GROUP_OUT, inputs={port: Ref(node=nid, out=out) for (nid, out), port in out_ports.items()}),
    ])
    group = Node(id=gid, kind=GROUP, label=name, inputs=group_inputs, graph=sub, at=at)
    first = min(i for i, n in enumerate(here.nodes) if n.id in chosen)
    rest = [n for n in here.nodes if n.id not in chosen]
    here.nodes = [*rest[:first], group, *rest[first:]]
    return Graph.model_validate(g.model_dump()), gid


ROW_GAP = 320.0                                   # D260: the space between the draft's lowest node and a way added under it


def add_beside(g: Graph, nodes: list[Node], prefix: str) -> tuple[Graph, list[str]]:
    """D260 (proto04_UI UQ3): a starter's nodes added to a draft that has nodes, as a branch of their own under the ones there — each id
    the draft already uses renamed (`<prefix>_<id>`, its wires followed), each node moved below the lowest one (a node laid out by depth
    keeps no place: it lands at the new row's left). The existing nodes and the graph's output are left as they are; an empty draft's
    output becomes the added way's. Returns the graph and the added nodes' ids, in order."""
    taken = {n.id for n in g.nodes}
    names: dict[str, str] = {}
    for n in nodes:
        names[n.id] = _free(taken, f"{prefix}_{n.id}") if n.id in taken else _free(taken, n.id)
    ys = [n.at[1] for n in g.nodes if n.at]
    top = (max(ys) + ROW_GAP) if ys else (ROW_GAP if g.nodes else 0.0)
    their = [n.at[1] for n in nodes if n.at]
    shift = top - (min(their) if their else 0.0)
    added: list[Node] = []
    for n in nodes:
        ins = {k: Ref(node=names.get(r.node, r.node), out=r.out) for k, r in n.inputs.items()}
        at = [n.at[0], n.at[1] + shift] if n.at else [0.0, top]
        added.append(n.model_copy(update={"id": names[n.id], "inputs": ins, "at": at}))
    out = g.output
    if out is None and not g.nodes:
        from .starters import output_of
        out = output_of(added)
    ng = g.model_copy(update={"nodes": [*g.nodes, *added], "output": out})
    return Graph.model_validate(ng.model_dump()), [n.id for n in added]
