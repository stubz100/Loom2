"""Running a graph (proto03 03 §4, Q7): the nodes in order; a node whose take matches its fingerprint is kept, any other is made — a CPU
node here, a GPU node as one job through the backend, one at a time (rule 10). The record is saved after every take, so a stop keeps what
was made. The first failure stops the run (a faulted GPU gets nothing more). K2a: the graph is run flat — a node inside a group makes its
take on the record's node (they share their takes). K2b: a run can be asked to stop between nodes, and says what it does as it goes."""
from __future__ import annotations

import time
from pathlib import Path
from typing import Any, Callable

from ..fsio import atomic_write_json, plain_name, read_json, utc_now
from .compile import plan, sound
from .kinds import KINDS, Ctx, with_keys
from .model import Graph, Take, Value


def graph_path(root: Path, gid: str) -> Path:
    return Path(root) / "graphs" / f"{plain_name(gid)}.json"         # JF1 (review J2), as GraphStore.path


def load_graph(root: Path, gid: str) -> Graph:
    return Graph.model_validate(read_json(graph_path(root, gid)))


def save_graph(root: Path, g: Graph) -> None:
    atomic_write_json(graph_path(root, g.id), g.model_dump(mode="json", exclude_none=True))


class Stopped(Exception):
    """The run was asked to stop; what was made is kept."""


def _needs(nodes: dict[str, Any], nid: str) -> set[str]:
    """The node and everything that feeds it."""
    if nid not in nodes:
        raise ValueError(f"no node {nid} in this graph")
    out, todo = set(), [nid]
    while todo:
        n = todo.pop()
        if n not in out:
            out.add(n)
            todo += [r.node for r in nodes[n].inputs.values()]
    return out


PICKS = ("keyframe", "picture_asset", "scene_sequence")   # which picture, or what of the clay, is chosen in the node that feeds, not in the one that makes: a take keeps it


def run(g: Graph, ctx: Ctx, save: Callable[[Graph], None] | None = None, *, gpu: bool = True,
        log: Callable[[str], None] = print, should_stop: Callable[[], bool] = lambda: False,
        on_event: Callable[[str, dict[str, Any]], None] = lambda kind, data: None, only: str | None = None) -> list[dict[str, Any]]:
    """Make what is owed or stale. `gpu=False` makes only the CPU nodes it can (a GPU node owed is left, and what it feeds waits).
    `should_stop` is asked before each node (Stopped is raised); `on_event` hears ("node.making" | "node.made", {node, …}).
    `only` (proto05 4b): this node is made once more whatever it has or holds, and of the others just what it needs."""
    save = save or (lambda x: save_graph(ctx.root, x))
    values: dict[str, dict[str, Value]] = {}
    report: list[dict[str, Any]] = []
    if only is None:
        planned = plan(g, ctx)
    else:                                                                 # 4f: a step that is not finished waits by itself, and does not hold up this one
        whole, why = sound(g)
        if only in why:
            raise ValueError(why[only])
        planned = plan(whole, ctx)
    nodes = {p.node.id: p.node for p in planned}
    need = _needs(nodes, only) if only is not None else None
    for p in planned:
        n, kind = p.node, KINDS[p.node.kind]
        if need is not None and n.id not in need:
            continue
        if n.id == only:
            p.take, p.fingerprint = None, p.now
        if p.take is not None:
            values[n.id] = p.take.outputs
            report.append({"node": n.id, "state": "kept"})
            continue
        if any(r.node not in values for r in n.inputs.values()):
            report.append({"node": n.id, "state": "waits"})
            continue
        if kind.gpu and (not gpu or ctx.backend is None):
            report.append({"node": n.id, "state": p.state})
            continue
        if should_stop():
            raise Stopped(n.id)
        inputs = {name: values[r.node][r.out] for name, r in n.inputs.items()}
        here = Path(ctx.root) / "graphs" / g.id / n.id / p.fingerprint[:12]
        props = with_keys(kind.props.model_validate(n.props), n.keys)    # K7d: a keyed setting read per frame by the node
        if kind.settle is not None:
            props, inputs = kind.settle(props, inputs)
        t0 = time.time()
        log(f"{n.id} ({kind.label}): {p.state}, making")
        on_event("node.making", {"node": n.id, "kind": n.kind, "gpu": kind.gpu})
        if kind.gpu and kind.perform is not None:                         # K3e: several jobs in one node (a performance's batches)
            outputs, info = kind.perform(ctx, props, inputs, here)
        elif kind.gpu:
            prepared = kind.prepare(ctx, props, inputs, here)
            recipe = kind.recipe(props, inputs, prepared, ctx.variant)
            job = ctx.backend.run_job(recipe)
            outputs, info = kind.land(ctx, props, inputs, job, here)
            info = {"job_ids": [job["id"]], "seed": job.get("seed"), "vram_peak_gb": job.get("vram_peak_gb"), **info}
        else:
            outputs, info = kind.make(ctx, props, inputs, here)
        picks = {k: {"kind": f.kind, "props": dict(f.props)} for k, r in n.inputs.items() if (f := nodes[r.node]).kind in PICKS} or None
        take = Take(fingerprint=p.fingerprint, outputs=outputs, at=utc_now(), seconds=round(time.time() - t0, 1), **{"props": dict(n.props), "fed": p.fed, "picks": picks, **info})
        n.takes.append(take)
        save(g)
        values[n.id] = outputs
        report.append({"node": n.id, "state": "made", "seconds": take.seconds, **{k: v for k, v in info.items() if v is not None}})
        on_event("node.made", {"node": n.id, "seconds": take.seconds, **{k: v for k, v in info.items() if v is not None}})
        log(f"{n.id}: made in {take.seconds} s")
    return report
