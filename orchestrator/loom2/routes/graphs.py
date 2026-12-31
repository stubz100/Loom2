"""K2b / K2c (D210; proto03 12): the project's node graphs — list, make, read, edit (an edit names the revision it was made from), delete,
the plan (each node's state and what a GPU node not done costs), run and stop. A run is the graph's runner in a thread, its GPU nodes jobs on
the project's queue (one at a time, rule 10); the graph is held while it runs (an edit or a delete is refused), its takes are written as
they land and `graph.updated` says so."""
from __future__ import annotations

import asyncio
import threading
from dataclasses import dataclass, field
from typing import Any, Callable

from fastapi import APIRouter, HTTPException
from pydantic import BaseModel, Field

from ..nodegraph import Ctx, Graph, plan, run, validate
from ..nodegraph.backend import InProcessBackend
from ..nodegraph.run import Stopped
from ..nodegraph.library import LibraryGroup
from ..nodegraph.model import Take
from ..nodegraph.store import GraphStore, RevisionConflict
from ..schemas import GraphKind, GraphPlan, GraphRun, GraphSummary
from .deps import Svc

router = APIRouter(tags=["graphs"])


@dataclass
class _Run:
    task: asyncio.Task | None = None
    stop: threading.Event = field(default_factory=threading.Event)
    backend: InProcessBackend | None = None
    node: str | None = None
    error: str | None = None
    made: int = 0
    starting: bool = False                         # JF2 (review J3): held from the request's first line, before any await, until its task exists


_RUNS: dict[tuple[str, str], _Run] = {}
_ONES: dict[tuple[str, str], list[_Run]] = {}      # proto05 4b: one node made once more, on a press; several may wait, their jobs take turns in the queue


def _key(ws: Any, gid: str) -> tuple[str, str]:
    return (str(ws.path), gid)


def _live(r: _Run | None) -> bool:
    return bool(r and (r.starting or (r.task and not r.task.done())))


def _running(ws: Any, gid: str) -> _Run | None:
    r = _RUNS.get(_key(ws, gid))
    return r if _live(r) else None


def _making(ws: Any, gid: str) -> bool:
    return bool(_ONES.get(_key(ws, gid)))


def _state(ws: Any, gid: str) -> dict[str, Any]:
    r = _RUNS.get(_key(ws, gid))
    live = _live(r)
    return {"id": gid, "running": live, "node": r.node if r and live else None, "error": r.error if r else None, "made": r.made if r else 0}


class GraphCreate(BaseModel):
    name: str = Field("a graph", min_length=1, max_length=200)
    graph: Graph | None = None                     # a graph to keep as it is (its id kept unless taken); none: an empty one


class GraphPut(BaseModel):
    graph: Graph
    base: int = Field(ge=0)                        # the revision the edit was made from


class GraphPack(BaseModel):
    """K3c: nodes of one level packed into a new group."""
    base: int = Field(ge=0)
    path: list[str] = Field(default_factory=list)  # the level: group ids from the top
    nodes: list[str] = Field(min_length=1)
    name: str = Field("a group", min_length=1, max_length=200)


class Deleted(BaseModel):
    deleted: bool


@router.get("/graphs", response_model=list[GraphSummary])
async def graphs_list(svc: Svc):
    ws, _, _ = svc.require_project()
    gs = await asyncio.to_thread(GraphStore(ws.path).list)
    return [{"id": g.id, "name": g.name, "revision": g.revision, "nodes": len(g.nodes), "running": _running(ws, g.id) is not None} for g in gs]


@router.get("/graphs/kinds", response_model=list[GraphKind])
async def graphs_kinds():
    """K3a: the kinds of node the editor offers — sockets, GPU, the settings declared once (`params.declare("node.<kind>")`)."""
    from ..nodegraph import KINDS
    from ..params import declare
    return [{"name": k.name, "label": k.label, "inputs": dict(k.inputs), "outputs": dict(k.outputs), "optional": sorted(k.optional), "keyed": k.keyed,
             "gpu": k.gpu, "offered": k.offered, "props": [x.model_dump(exclude_none=True) for x in declare(f"node.{k.name}")]} for k in KINDS.values()]


class LibraryGroupSummary(BaseModel):
    """K8b: a Library item as the Add menu lists it."""
    id: str
    name: str
    revision: int
    nodes: int                                     # inside it, its own input and output left out
    inputs: dict[str, str]                         # its ports (name → type), as a group of it takes them
    outputs: list[str]
    updated_at: str


class LibrarySave(BaseModel):
    """K8b: a group of a graph kept in the Library — a new item, or `item` replaced (its revision bumped)."""
    graph_id: str = Field(pattern=r"^grf_[A-Za-z0-9_]{1,40}$")     # JF1 (review J2): ids in a body name files — their own shape only
    node: str = Field(min_length=1)                # the group's flat id (`group/inner` inside a group)
    name: str = Field(min_length=1, max_length=200)
    item: str | None = Field(None, pattern=r"^lib_[A-Za-z0-9_]{1,40}$")


def _summary(x: Any) -> dict[str, Any]:
    gin = next((n for n in x.graph.nodes if n.kind == "group_input"), None)
    gout = next((n for n in x.graph.nodes if n.kind == "group_output"), None)
    return {"id": x.id, "name": x.name, "revision": x.revision, "nodes": sum(1 for n in x.graph.nodes if n.kind not in ("group_input", "group_output")),
            "inputs": {str(k): str(v) for k, v in ((gin.props.get("ports") or {}) if gin else {}).items()}, "outputs": sorted(gout.inputs) if gout else [],
            "updated_at": x.updated_at}


@router.get("/graphs/library", response_model=list[LibraryGroupSummary])
async def graphs_library(svc: Svc):
    """K8b (proto03 18 §3, Q4): the project's Library of node groups."""
    from ..nodegraph.library import GroupLibrary
    ws, _, _ = svc.require_project()
    return [_summary(x) for x in await asyncio.to_thread(GroupLibrary(ws.path).list)]


@router.get("/graphs/library/{lid}", response_model=LibraryGroup)
async def graphs_library_get(svc: Svc, lid: str):
    from ..nodegraph.library import GroupLibrary
    ws, _, _ = svc.require_project()
    x = await asyncio.to_thread(GroupLibrary(ws.path).get, lid)
    if x is None:
        raise HTTPException(404, f"no Library item {lid}")
    return x


@router.post("/graphs/library", response_model=LibraryGroup)
async def graphs_library_save(svc: Svc, body: LibrarySave):
    """K8b: *Save to the Library…* — a group kept as an item, nothing of the shot with it (no takes, nothing held); *Save to the Library
    again* names the item it replaces."""
    from ..nodegraph.edit import level
    from ..nodegraph.library import GroupLibrary
    ws, _, _ = svc.require_project()
    g = await asyncio.to_thread(_get, ws, body.graph_id)
    *path, nid = body.node.split("/")
    try:
        n = next((x for x in level(g, path).nodes if x.id == nid), None)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    if n is None:
        raise HTTPException(404, f"no node {body.node}")
    try:
        rec = await asyncio.to_thread(GroupLibrary(ws.path).save, body.name.strip(), n, item=body.item, from_graph=g.id)
    except KeyError as e:
        raise HTTPException(404, f"no Library item {e.args[0]}")
    except ValueError as e:
        raise HTTPException(422, str(e))
    svc.hub.broadcast("graph.updated", {"id": rec.id, "event": "library", "revision": rec.revision})
    return rec


@router.delete("/graphs/library/{lid}", response_model=Deleted)
async def graphs_library_delete(svc: Svc, lid: str):
    """K8b: an item taken out of the Library — the copies in the graphs stay as they are (Q4)."""
    from ..nodegraph.library import GroupLibrary
    ws, _, _ = svc.require_project()
    if not await asyncio.to_thread(GroupLibrary(ws.path).delete, lid):
        raise HTTPException(404, f"no Library item {lid}")
    svc.hub.broadcast("graph.updated", {"id": lid, "event": "library", "revision": 0})
    return {"deleted": True}


@router.post("/graphs", response_model=Graph)
async def graphs_create(svc: Svc, body: GraphCreate):
    ws, _, _ = svc.require_project()
    g = await asyncio.to_thread(GraphStore(ws.path).create, body.graph.model_copy(update={"name": body.graph.name or body.name}) if body.graph else None, name=body.name)
    svc.hub.broadcast("graph.updated", {"id": g.id, "event": "created", "revision": g.revision})
    return g


def _get(ws: Any, gid: str) -> Graph:
    g = GraphStore(ws.path).get(gid)
    if g is None:
        raise HTTPException(404, f"no graph {gid}")
    return g


@router.get("/graphs/{gid}", response_model=Graph)
async def graphs_get(svc: Svc, gid: str):
    ws, _, _ = svc.require_project()
    return await asyncio.to_thread(_get, ws, gid)


@router.put("/graphs/{gid}", response_model=Graph)
async def graphs_put(svc: Svc, gid: str, body: GraphPut):
    ws, _, _ = svc.require_project()
    if body.graph.id != gid:
        raise HTTPException(422, "the graph's id is not the one in the path")
    if _running(ws, gid):
        raise HTTPException(409, "the graph is running — stop it or wait for it before editing")
    try:
        g = await asyncio.to_thread(GraphStore(ws.path).put, body.graph, body.base)
    except RevisionConflict as e:
        raise HTTPException(409, str(e))
    svc.hub.broadcast("graph.updated", {"id": gid, "event": "edited", "revision": g.revision})
    return g


@router.post("/graphs/{gid}/pack", response_model=Graph)
async def graphs_pack(svc: Svc, gid: str, body: GraphPack):
    """K3c (proto03 13): the chosen nodes into a new group at their level — the wires through it become its ports, the takes go with
    their nodes, every fingerprint stays (nothing turns stale)."""
    from ..nodegraph.edit import pack
    ws, _, _ = svc.require_project()
    if _running(ws, gid):
        raise HTTPException(409, "the graph is running — stop it or wait for it before editing")
    g = await asyncio.to_thread(_get, ws, gid)
    try:
        packed, _gid = pack(g, body.path, body.nodes, body.name)
    except KeyError as e:
        raise HTTPException(404, str(e.args[0]))
    except ValueError as e:
        raise HTTPException(422, str(e))
    try:
        out = await asyncio.to_thread(GraphStore(ws.path).put, packed, body.base)
    except RevisionConflict as e:
        raise HTTPException(409, str(e))
    svc.hub.broadcast("graph.updated", {"id": gid, "event": "edited", "revision": out.revision})
    return out


@router.delete("/graphs/{gid}", response_model=Deleted)
async def graphs_delete(svc: Svc, gid: str):
    ws, _, _ = svc.require_project()
    if _running(ws, gid) or _making(ws, gid):
        raise HTTPException(409, "the graph is running")
    ok = await asyncio.to_thread(GraphStore(ws.path).delete, gid)
    if ok:
        _RUNS.pop(_key(ws, gid), None)
        svc.hub.broadcast("graph.updated", {"id": gid, "event": "deleted"})
    return {"deleted": ok}


@router.get("/graphs/{gid}/plan", response_model=GraphPlan)
async def graphs_plan(svc: Svc, gid: str, apart: bool = False):
    """Each node's state, a GPU node's cost where it is not done, the run's sum; a graph that cannot be planned says why. `apart` (proto05 4f):
    a node that is not finished waits by itself, with its reason, and the others are planned."""
    from ..nodegraph import KINDS
    from ..nodegraph.compile import flatten, sound
    ws, cat, q = svc.require_project()
    g = await asyncio.to_thread(_get, ws, gid)
    waits: dict[str, str] = {}
    all_nodes = g.nodes
    if apart:
        try:
            whole, waits = await asyncio.to_thread(sound, g)
            all_nodes = flatten(g).nodes
            g = whole
        except ValueError:
            pass                                                                 # the whole of it cannot be read: said below, as ever
    problems = await asyncio.to_thread(validate, g)
    live = _running(ws, gid)
    out: dict[str, Any] = {"id": gid, "revision": g.revision, "problems": problems, "nodes": [], "seconds": 0.0, "vram_gb": 0.0,
                           "running": live is not None, "node": live.node if live else None}
    if not problems:                                                              # K4a: what another graph says (a ring, a graph gone) is a problem here
        try:
            from ..nodegraph.compile import fingerprints as _fps
            await asyncio.to_thread(_fps, g, Ctx(root=ws.path))
        except ValueError as e:
            problems = [str(e)]
            out["problems"] = problems
    if problems:                                                                  # K3c: still every node, waiting for the fault to be put right
        try:
            nodes = flatten(g).nodes
        except ValueError:
            nodes = g.nodes
        out["nodes"] = [{"id": n.id, "kind": n.kind, "label": n.label, "state": "waits", "gpu": bool(KINDS[n.kind].gpu) if n.kind in KINDS else False,
                         "fingerprint": "", "takes": len(n.takes)} for n in nodes]
        return out
    be = InProcessBackend(ws, cat, q, asyncio.get_running_loop(), gid)
    ctx = Ctx(root=ws.path, backend=be, variant=svc.app.settings.variant, estimate=be.estimate_from_thread)   # K3b: a Bin asset's dry reads its record
    planned = await asyncio.to_thread(plan, g, ctx, costs=True)
    for p in planned:
        out["nodes"].append({"id": p.node.id, "kind": p.node.kind, "label": p.node.label, "state": "running" if live and live.node == p.node.id else p.state,
                             "gpu": p.gpu, "fingerprint": p.fingerprint, "now": p.now, "fed": p.fed, "takes": len(p.node.takes), "cost": p.cost, "why": p.why, **p.extra})   # D250: held, notes, keys
        if p.cost:
            out["seconds"] += float(p.cost.get("seconds") or 0)
            out["vram_gb"] = max(out["vram_gb"], float(p.cost.get("vram_gb") or 0))
    out["nodes"] += [{"id": n.id, "kind": n.kind, "label": n.label, "state": "waits", "gpu": bool(KINDS[n.kind].gpu) if n.kind in KINDS else False, "fingerprint": "", "takes": len(n.takes), "why": waits[n.id]} for n in all_nodes if n.id in waits]
    out["seconds"] = round(out["seconds"], 1)
    return out


@router.get("/graphs/{gid}/run", response_model=GraphRun)
async def graphs_run_state(svc: Svc, gid: str):
    ws, _, _ = svc.require_project()
    return _state(ws, gid)


@router.post("/graphs/{gid}/run", response_model=GraphRun)
async def graphs_run(svc: Svc, gid: str):
    """Makes what is owed or stale, in the background: a node at a time, a GPU node as a job behind the queue's others."""
    ws, cat, q = svc.require_project()
    key = _key(ws, gid)
    if _running(ws, gid) or _making(ws, gid):
        raise HTTPException(409, "the graph is already running")
    prev, r = _RUNS.get(key), _Run(starting=True)
    _RUNS[key] = r                                                  # JF2 (review J3): before the first await — a second ▶ meanwhile is refused,
    try:                                                            # never a second run of the same graph (duplicate GPU jobs, rule 10)
        g = await asyncio.to_thread(_get, ws, gid)
        problems = await asyncio.to_thread(validate, g)
        if problems:
            raise HTTPException(422, "; ".join(problems))
        r.task = _start(svc, ws, cat, q, gid, g, r)
    except BaseException:
        if _RUNS.get(key) is r:                                     # the last run's state (its error, what it made) stays as it was
            if prev is None:
                _RUNS.pop(key, None)
            else:
                _RUNS[key] = prev
        raise
    finally:
        r.starting = False
    return _state(ws, gid)


def _start(svc: Any, ws: Any, cat: Any, q: Any, gid: str, g: Graph, r: _Run) -> asyncio.Task:
    """The run's task, on the loop: the runner in a thread, its events said as `graph.updated`."""
    loop = asyncio.get_running_loop()
    r.backend = InProcessBackend(ws, cat, q, loop, gid)
    store = GraphStore(ws.path)
    ctx = Ctx(root=ws.path, backend=r.backend, variant=svc.app.settings.variant)

    def event(kind: str, data: dict[str, Any]) -> None:
        if kind == "node.making":
            r.node = data.get("node")
        elif kind == "node.made":
            r.node, r.made = None, r.made + 1
        svc.hub.broadcast("graph.updated", {"id": gid, "event": kind, **data})     # thread-safe: the hub queues onto the loop

    async def go() -> None:
        try:
            await asyncio.to_thread(run, g, ctx, store.save_run, should_stop=r.stop.is_set, on_event=event, log=lambda s: None)
        except Stopped:
            r.error = "stopped"
        except Exception as e:  # noqa: BLE001 — a run's failure is said, not raised: the queue already holds the job's own error
            r.error = str(e)
        finally:
            r.node = None
            svc.hub.broadcast("graph.updated", {"id": gid, "event": "run.ended", "error": r.error, "made": r.made})

    return asyncio.create_task(go())


def make_one(svc: Any, g: Graph, nid: str, landed: Callable[[Take], None]) -> None:
    """proto05 4b (D304): one node of the graph made once more, in the background, as the graph is now: what it needs is made first, nothing
    else is. The graph may be edited meanwhile and the same node asked for again: the jobs wait in the queue. `landed` gets the take."""
    ws, cat, q = svc.require_project()
    if _running(ws, g.id):
        raise HTTPException(409, "the graph is running as a whole: stop it or wait for it")
    loop, key, r = asyncio.get_running_loop(), _key(ws, g.id), _Run()
    r.backend = InProcessBackend(ws, cat, q, loop, g.id)
    store, ctx = GraphStore(ws.path), Ctx(root=ws.path, backend=r.backend, variant=svc.app.settings.variant)
    had = {n.id: len(n.takes) for n in g.nodes}

    def save(x: Graph) -> None:
        store.add_takes(x)
        for n in x.nodes:
            if n.id == nid and len(n.takes) > had.get(nid, 0):
                landed(n.takes[-1])

    def event(kind: str, data: dict[str, Any]) -> None:
        svc.hub.broadcast("graph.updated", {"id": g.id, "event": kind, **data})

    async def go() -> None:
        try:
            await asyncio.to_thread(run, g, ctx, save, on_event=event, log=lambda s: None, only=nid)
        except Exception as e:  # noqa: BLE001 — said, not raised
            r.error = str(e)
        finally:
            _ONES[key].remove(r)
            svc.hub.broadcast("graph.updated", {"id": g.id, "event": "one.ended", "node": nid, "error": r.error})

    _ONES.setdefault(key, []).append(r)
    r.task = asyncio.create_task(go())


@router.post("/graphs/{gid}/stop", response_model=GraphRun)
async def graphs_stop(svc: Svc, gid: str):
    """Stops after the node in hand — a GPU node's job is cancelled; what was made is kept."""
    ws, _, q = svc.require_project()
    r = _running(ws, gid)
    if r is None:
        return _state(ws, gid)
    r.stop.set()
    if r.backend and r.backend.current_job:
        await q.cancel(r.backend.current_job)
    return _state(ws, gid)
