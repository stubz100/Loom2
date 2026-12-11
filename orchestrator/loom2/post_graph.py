"""K4e (D210, proto03 14): *Make it a graph* — a Final made before K4, converted in place, offered and never forced. Its composition stays the
file it is (every edit, every layer, the pixels it renders); what changes is what the records say of it:

- each step over everything below becomes a node of the shot version's Post graph (A pass over frames, its settings read from the job that
  made it), chained in the composition's stack order over the draft; the earlier attempts of a step (the same point, the same preset — the
  ones PO2a switched off) are the node's earlier takes, the one shown its picked take; nothing is run again and nothing copied (the takes are
  the frames where the final keeps them);
- the final names its graph (`from_graph`) and keeps its draft as the layers it had (`draft_kept`: the plate, the figures over their mattes,
  the shadows, the props or the take's footage) until the author swaps them for the draft graph's output;
- the composition's record names each step's layer by its node (a step layer) and the earlier attempts' layers as kept.

A snapshot is kept first, with the final's record beside it."""
from __future__ import annotations

import shutil
from pathlib import Path
from typing import Any, Callable

from PIL import Image

from .compositions import CompositionLayer, CompositionStore
from .finals import Final, FinalLayer, FinalStore, ProcessingLayer
from .fsio import read_json, utc_now
from .nodegraph import Graph, Node, Take, Value
from .nodegraph.compile import fingerprints
from .nodegraph.kinds import Ctx, VideoPassProps
from .nodegraph.store import GraphStore

LABELS = {"cleanup": "Clean up", "creative": "Creative", "detail": "Detail", "repair": "Repair", "face": "Face", "lipsync": "Lip-sync"}   # PO5c-2: Lip-sync too


def owed_props(preset: str, props: dict[str, Any]) -> tuple[dict[str, Any], list[str]]:
    """RS7b (D225): a step's settings as they come into another shot — what lies in the source's picture dropped and listed to redo: Repair's
    area, Face's and Lip-sync's person, Lip-sync's speaker."""
    p, listed = dict(props), []
    label = LABELS.get(preset, preset)
    if p.pop("area", None) is not None:
        listed.append(f"{label}: draw its area again")
    if p.pop("pick", None) is not None:
        listed.append(f"{label}: pick the person again")
    if p.pop("speaker", None):
        listed.append(f"{label}: pick the speaker again")
    p["preset"] = preset
    return p, listed


def step_props(rec: ProcessingLayer, job: dict[str, Any] | None) -> dict[str, Any]:
    """A step's settings as the node's: the job's recipe where it is kept, else what the final recorded."""
    r = (job or {}).get("recipe") or {}
    p: dict[str, Any] = {"preset": rec.preset, "strength": float(r.get("strength", rec.strength))}
    if rec.preset == "repair" and r.get("area"):
        p["area"] = list(r["area"])
    if r.get("prompt_text"):
        p["words"] = str(r["prompt_text"])
    if rec.pick:
        p["pick"] = list(rec.pick)
    if rec.ref_asset:
        p["ref_asset"] = rec.ref_asset
    if rec.preset == "lipsync":                                           # PO5c-2: the node reads the shot's lines at Clay's places from now on
        if rec.speaker:
            p["speaker"] = rec.speaker
        if rec.mouth:
            p["mouth"] = rec.mouth
    if job and job.get("seed") is not None:
        p["seed"] = int(job["seed"])
    return VideoPassProps.model_validate(p).model_dump(exclude_defaults=True) | {"preset": rec.preset}


def _engine_layers(cs: CompositionStore, f: Final) -> list[dict[str, Any]]:
    """The composition's layers top to bottom, as the project file has them."""
    return cs._comp_layers(read_json(cs.ecproj(f.id)))


def _video_on(l: dict[str, Any]) -> bool:
    return bool((l.get("switches") or {}).get("video", True))


def _frames(ws: Any, store: FinalStore, f: Final, pid: str) -> tuple[list[str], tuple[int, int]]:
    d = store.processing_dir(f.id, pid) / "frames"
    files = sorted(d.glob("*.png"))
    if not files:
        raise ValueError(f"the step {pid} has no frames on disk")
    with Image.open(files[0]) as im:
        size = (int(im.size[0]), int(im.size[1]))
    return [p.relative_to(ws.path).as_posix() for p in files], size


def make_graph(ws: Any, ec: Any, f: Final, post_graph: Callable[[], str], job_of: Callable[[str], dict[str, Any] | None]) -> tuple[Final, Any, Graph, list[str]]:
    """The conversion. `post_graph()` names the version's Post graph (made when it has none — the draft at its bottom); `job_of` reads a
    job's record. Returns the final, its composition, the graph and what was left as it was (a step of a preset no node has)."""
    cs, store, gs = CompositionStore(ws), FinalStore(ws), GraphStore(ws.path)
    if f.from_graph:
        raise ValueError("this final is a graph's already")
    c = cs.get(f)
    if c is None:
        raise ValueError("make the composition first — a final is made a graph from its composition")
    gid = post_graph()
    g = gs.get(gid)
    if g is None:
        raise KeyError(f"no graph {gid}")
    bottom = next((n for n in g.nodes if n.kind == "graph_output"), None)
    if bottom is None or len(g.nodes) != 1:
        raise ValueError("the shot's Post graph has steps of its own already — make it a graph from a version without them")
    engine = _engine_layers(cs, f)
    place = {int(l["id"]): i for i, l in enumerate(engine)}               # 0 = the top
    on = {int(l["id"]): _video_on(l) for l in engine}
    left: list[str] = []
    groups: dict[tuple[str, str], list[ProcessingLayer]] = {}
    for rec in sorted(f.processing, key=lambda p: p.made_at):
        eid = c.processing.get(rec.id)
        if eid is None or eid not in place:
            continue
        if rec.preset not in LABELS:                                      # a preset no node has (none since PO5c-2)
            left.append(rec.id)
            continue
        groups.setdefault((rec.above, rec.preset), []).append(rec)
    shown: dict[tuple[str, str], ProcessingLayer] = {}
    for key, recs_ in groups.items():
        visible = [r for r in recs_ if on.get(c.processing[r.id])]
        shown[key] = min(visible, key=lambda r: place[c.processing[r.id]]) if visible else recs_[-1]
    order = sorted(groups, key=lambda k: -place[c.processing[shown[k].id]])   # bottom first
    used: set[str] = {bottom.id}
    nodes: list[Node] = [bottom]
    step_layers: list[FinalLayer] = []
    comp_steps: dict[str, CompositionLayer] = {}
    kept_ids: set[str] = set()
    below = (bottom.id, "frames")
    for key in order:
        recs_ = groups[key]
        pick = shown[key]
        nid, k = key[1], 2
        while nid in used:
            nid, k = f"{key[1]}_{k}", k + 1
        used.add(nid)
        takes, sizes = [], {}
        for r in recs_:
            paths, size = _frames(ws, store, f, r.id)
            sizes[r.id] = size
            job = job_of(r.job_id) or {}
            takes.append(Take(fingerprint=f"converted:{r.id}", outputs={"out": Value(type="frames", paths=paths, meta={"rate": f.rate, "size": [size[0], size[1]]})},
                              at=r.made_at, job_ids=[r.job_id], seed=job.get("seed")))
        props = step_props(pick, job_of(pick.job_id))
        if props.get("speaker"):                                          # PO5c-2: the speaker by name in the node's Inspector (it reads either)
            from .story import StoryStore
            who = StoryStore(ws).profile(str(props["speaker"]))
            if who is not None:
                props["speaker"] = who.name
        node = Node(id=nid, kind="video_pass", label=LABELS[key[1]], props=props,
                    inputs={"frames": {"node": below[0], "out": below[1]}}, takes=takes)
        nodes.append(node)
        g2 = g.model_copy(update={"nodes": nodes, "output": nid})
        node.picked = None
        try:
            fp = fingerprints(g2, Ctx(root=ws.path))[nid]                 # its fingerprint as it stands: the picked take carries it
        except ValueError:                                                # the draft graph not readable (no output yet): as the chain reads it then
            fp = fingerprints(g2, Ctx(root=ws.path), frozenset({bottom.id}))[nid]
        i = recs_.index(pick)
        takes[i].fingerprint = fp
        node.picked = i
        eid = c.processing[pick.id]
        step_layers.append(FinalLayer(id=nid, kind="step", name=LABELS[key[1]], method="graph", frames_from=str(Path(takes[i].outputs["out"].paths[0]).parent.as_posix()),
                                      frames_done=len(takes[i].outputs["out"].paths), status="done", state="done"))
        old = next((cl for cl in c.layers if cl.id == pick.id), None)
        comp_steps[pick.id] = CompositionLayer(id=nid, kind="step", name=old.name if old else LABELS[key[1]], layer=eid, size=list(sizes[pick.id]), fingerprint=fp)
        kept_ids |= {r.id for r in recs_ if r.id != pick.id}
        below = (nid, "out")
    graph = g.model_copy(update={"nodes": nodes, "output": nodes[-1].id})

    # ---- written: a snapshot first (with the final's record), then the graph, the final, the composition's record ----
    snap = cs.snapshot(f, ec, "before it was made a graph")
    if snap is not None:
        shutil.copyfile(store.path(f.id), cs.snapshots_dir(f.id) / snap.id / "final.json")
    graph = gs.put(graph, g.revision)
    with_left = [p for p in f.processing if p.id in left]
    f2 = store.get(f.id) or f
    f2.from_graph, f2.draft_kept = gid, True
    f2.processing = with_left
    f2.layers = [x for x in f2.layers if x.kind != "step"] + step_layers
    f2.revision += 1
    f2.updated_at = utc_now()
    from .finals import check
    check(f2)
    store.save(f2)
    layers = []
    for cl in c.layers:
        if cl.id in comp_steps:
            layers.append(comp_steps[cl.id])
        elif cl.id in kept_ids:
            layers.append(cl.model_copy(update={"kind": "kept"}))
        else:
            layers.append(cl)
    c.layers = layers
    c.processing = {p: e for p, e in c.processing.items() if p in left}
    c.processing_jobs = {p: j for p, j in c.processing_jobs.items() if p in left}
    c.graph_id, c.final_revision, c.stale = gid, f2.revision, False
    cs.save(c)
    return f2, cs.get(f2), graph, left
