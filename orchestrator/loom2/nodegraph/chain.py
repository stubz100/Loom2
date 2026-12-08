"""K4d (D210, proto03 14): the chain a composition is written from — the Post graph's output node and, through each node's `frames` input,
every node below it down to the bottom (From another graph: the draft's output, read where it is). Each is a layer of the composition, the
bottom first: its frames as they are on disk (one folder, numbered — nothing copied), its size, rate and length, the take it shows and
whether that take is the node's as it stands now (`done`) or an older one (`stale`: something it reads changed — run Post again)."""
from __future__ import annotations

from dataclasses import dataclass
from pathlib import Path

from PIL import Image

from .compile import flatten, fingerprints, held
from .kinds import KINDS, Ctx
from .model import Node, Value
from .run import load_graph


@dataclass
class ChainLayer:
    node: str                                      # the node's flat id — the composition's layer is found by it across a rewrite
    kind: str
    name: str
    dir: str                                       # the frames' folder, relative to the project
    frames: int
    size: tuple[int, int]
    rate: int
    fingerprint: str                               # the take shown (for the bottom: the draft's node's take)
    state: str                                     # done · stale


def _name(n: Node) -> str:
    if n.label:
        return n.label
    if n.kind == "video_pass":
        return {"cleanup": "Clean up", "creative": "Creative", "detail": "Detail", "repair": "Repair", "face": "Face", "lipsync": "Lip-sync"}.get(str(n.props.get("preset") or "detail"), "A pass")
    if n.kind == "graph_output":
        return "The draft"
    k = KINDS.get(n.kind)
    return k.label if k else n.kind


def _frames_of(root: Path, n: Node, v: Value) -> tuple[str, int, tuple[int, int]]:
    """A value's frames as one numbered folder under the project: its folder, its count, its size."""
    if v.type not in ("frames", "clip") or not v.paths:
        raise ValueError(f"{n.id} gives no frames to show")
    dirs = {Path(p).parent.as_posix() for p in v.paths}
    if len(dirs) != 1:
        raise ValueError(f"{n.id}'s frames are in {len(dirs)} folders — a layer shows one numbered sequence")
    d = dirs.pop()
    if Path(d).is_absolute() or ".." in Path(d).parts:
        raise ValueError(f"{n.id}'s frames are outside the project")
    first = Path(root) / v.paths[0]
    if not first.is_file():
        raise ValueError(f"{n.id}'s frames are not on disk ({v.paths[0]})")
    names = sorted(Path(p).name for p in v.paths)
    if names != [Path(p).name for p in v.paths] or len(set(names)) != len(names):
        raise ValueError(f"{n.id}'s frames are not one numbered sequence")
    with Image.open(first) as im:
        size = im.size
    return d, len(v.paths), (int(size[0]), int(size[1]))


def chain(root: Path, gid: str, above_draft: bool = False) -> list[ChainLayer]:
    """The graph's chain, bottom first. Raises ValueError when there is nothing to compose: no output named, the bottom not made (the draft
    not rendered as it stands), a node of the chain never made, frames not one numbered folder. K4e: `above_draft` leaves the bottom out
    (From another graph — a final whose draft is still the layers it had before it was made a graph)."""
    g = load_graph(root, gid)
    flat = flatten(g)
    by = {n.id: n for n in flat.nodes}
    top = g.output
    if not top:
        from .starters import output_of
        top = output_of(flat.nodes)
    if not top or top not in by:
        raise ValueError("the Post graph names no output — Use as the graph's output on its last step")
    ctx = Ctx(root=Path(root))
    try:
        fps = fingerprints(g, ctx)
    except ValueError:                                                    # K4e: a kept draft needs nothing of the draft graph (it may name no output)
        if not above_draft:
            raise
        fps = fingerprints(g, ctx, frozenset(n.id for n in flat.nodes if n.kind == "graph_output"))
    down: list[tuple[Node, str]] = []                                     # the node and which of its outputs the one above reads
    nid, out, seen = top, "out", set()
    while nid is not None:
        if nid in seen:
            raise ValueError(f"the chain loops through {nid}")
        seen.add(nid)
        n = by[nid]
        down.append((n, out))
        ref = n.inputs.get("frames")
        nid, out = (ref.node, ref.out) if ref else (None, "out")
    down.reverse()
    layers: list[ChainLayer] = []
    rate = 16
    if above_draft and down and down[0][0].kind == "graph_output":
        down = down[1:]
    for i, (n, out) in enumerate(down):
        take = held(n) or next((t for t in reversed(n.takes) if t.fingerprint == fps[n.id]), None)
        state = "done"
        if n.kind == "graph_output" and take is None:                    # the draft read where it is now (nothing to make, nothing copied)
            kind = KINDS[n.kind]
            outputs, _ = kind.make(ctx, kind.props.model_validate(n.props), {}, Path(root) / "graphs" / g.id / n.id)
            fp = fps[n.id]
        elif take is not None:
            outputs, fp = take.outputs, take.fingerprint
        elif n.takes:                                                    # an older take: shown, said stale
            outputs, fp, state = n.takes[-1].outputs, n.takes[-1].fingerprint, "stale"
        else:
            raise ValueError(f"{_name(n)} ({n.id}) is not made yet — run Post first" if n.kind != "graph_output" else f"the bottom ({n.id}) is not made yet")
        v = outputs.get(out) or outputs.get("frames") or next((x for x in outputs.values() if x.type in ("frames", "clip")), None)
        if v is None:
            raise ValueError(f"{n.id} gives no frames to show")
        d, count, size = _frames_of(Path(root), n, v)
        if i == 0:
            rate = int(v.meta.get("rate") or 16)
        layers.append(ChainLayer(node=n.id, kind=n.kind, name=_name(n), dir=d, frames=count, size=size, rate=int(v.meta.get("rate") or rate),
                                 fingerprint=fp, state=state))
    return layers
