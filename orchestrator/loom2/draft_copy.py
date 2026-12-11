"""RS7c (D225, proto02 08 §7.21): a shot's Draft graph copied into another shot, bound to it — nothing of the source shot's own picture
comes along, and nothing runs:

- a scene pass reads the target's final, on the layer that matches (the plate and the shadows by kind, a character or a prop by who it is);
- a character's nodes go onto the same character's figure (its node ids and labels the target's): its reference and its pose sequence the
  target figure's, Animate figure performed in the target's window from where the target's figure starts; a character not in the target is
  left out with its nodes (what read its Over reads what was under it, a union of the actors the others);
- a picture or a sequence of the source shot's own (its stills, a pass of its scene) becomes the target's pass of the same name for its
  camera, else it is left out and listed to make again; a picture from elsewhere (the Bin, a character's sheet) is kept;
- Redraw draws the target's scene and camera when it named its scene, and keeps only the figures' characters the target has;
- a pass over frames keeps its settings, what lies in the picture dropped (owed_props); a Frames bench node (the source's frames) is left out;
- no takes: every node is to make.

What is left out is listed, and a node left with an input nothing provides says so (the plan's problems name it too)."""
from __future__ import annotations

from dataclasses import dataclass, field
from typing import Any, Callable

from .nodegraph import KINDS, Node, Ref
from .post_graph import owed_props

FIG_PARTS = ("", "_ref", "_pose", "_depth", "_silhouette", "_matte", "_over")   # starters._layered / _compose: a figure's node and its own
THROUGH = {"over": "bg", "frames_bench": "frames"}   # a node left out: what read it reads this input of it instead


@dataclass
class Bind:
    """What the copy binds to in the target shot."""
    source: str                                        # the source shot's name (for what is listed)
    final_id: str | None = None                        # the target's final (its scene's passes)
    layers: dict[str, str] = field(default_factory=dict)        # a source final's layer → the target's (routes.finals.copy_match)
    figures: dict[str, Any] = field(default_factory=dict)       # a source figure's node id → the target's figure layer
    figure_ids: dict[str, str] = field(default_factory=dict)    # a source figure's node id → the target figure's node id
    names: dict[str, tuple[str, str]] = field(default_factory=dict)   # a source figure's node id → (its name, the target figure's)
    unmatched: dict[str, str] = field(default_factory=dict)     # a source figure's node id → its name: not in the target
    frame: tuple[int, int] | None = None               # the target final's size (a windowed figure is laid back into it)
    stage_id: str | None = None
    camera_id: str | None = None
    own: Callable[[str], str | None] = lambda aid: None   # an asset of the source shot's own → its pass name ('' none); None: from elsewhere
    passes: dict[str, str] = field(default_factory=dict)        # the target's scene passes for its camera: name → asset
    profiles: set[str] = field(default_factory=set)             # the characters the target has


def _drop_none(props: dict[str, Any], keys: tuple[str, ...]) -> dict[str, Any]:
    return {k: v for k, v in props.items() if not (k in keys and v is None)}


def copy_nodes(nodes: list[Node], b: Bind) -> tuple[list[Node], Callable[[str | None], str | None], list[str]]:
    """The nodes bound to the target, takes dropped; a function giving what a source node id became (None: left out, nothing in its
    place); what was left out or must be redone, listed."""
    listed: list[str] = []
    by = {n.id: n for n in nodes}
    fig_of = {fid + part: fid for fid in (*b.figures, *b.unmatched) for part in FIG_PARTS}
    dropped: dict[str, str | None] = {}                 # node id → the input what read it reads instead (None: nothing)
    made: dict[str, Node] = {}                          # source node id → the node bound
    used: set[str] = {n.id for n in nodes if fig_of.get(n.id) is None}   # the ids kept as they are
    for n in nodes:
        fid = fig_of.get(n.id)
        if fid in b.unmatched:
            dropped[n.id] = THROUGH.get(n.kind)
            continue
        props, label, nid = dict(n.props), n.label, n.id
        lay = b.figures.get(fid) if fid else None
        if lay is not None and fid is not None:
            nid = b.figure_ids[fid] + n.id[len(fid):]
            sname, tname = b.names[fid]
            if label and sname != tname:
                label = label.replace(sname, tname)
        name = label or n.id
        if n.kind == "scene_pass":
            layer = b.layers.get(str(props.get("layer")))
            if b.final_id is None or layer is None:
                listed.append(f"{name}: this shot has no such layer rendered — render its scene (Process › Layered) and wire it")
                dropped[n.id] = None
                continue
            props |= {"final_id": b.final_id, "layer": layer}
        elif n.kind in ("picture_asset", "sequence_asset"):
            if lay is not None:                          # the figure's reference and pose: the target figure's own
                ref = n.id.endswith("_ref")
                aid = lay.reference_asset_id if ref else lay.guide_asset_id
                if not aid:
                    listed.append(f"{name}: not made for this shot yet — place {b.names[fid][1]} in Process › Layered, then wire it")
                    dropped[n.id] = None
                    continue
                props["asset_id"] = aid
            else:
                pas = b.own(str(props.get("asset_id") or ""))
                if pas is not None:
                    aid = b.passes.get(pas) if pas else None
                    if not aid:
                        listed.append(f"{name}: {b.source}'s own picture — make or pick this shot's and wire it")
                        dropped[n.id] = None
                        continue
                    props["asset_id"] = aid
        elif n.kind == "animate_figure" and lay is not None:
            win = getattr(lay, "window", None) or None
            props = _drop_none(props | {"window": win, "frame_size": list(b.frame) if win and b.frame else None,
                                        "start": getattr(lay, "start", 0) or None}, ("window", "frame_size", "start"))
        elif n.kind == "redraw":
            if props.get("stage_id"):
                props["stage_id"] = b.stage_id
            if props.get("camera_id"):
                props["camera_id"] = b.camera_id
            ms = list(props.get("mentions") or [])
            keep = [m for m in ms if not (isinstance(m, dict) and m.get("profile_id")) or m["profile_id"] in b.profiles]
            if len(keep) < len(ms):
                gone = ", ".join(str(m.get("name") or "a character") for m in ms if m not in keep)
                listed.append(f"{name}: {gone} not in this shot — left out of its figures")
                props["mentions"] = keep
        elif n.kind == "video_pass":
            props, more = owed_props(str(props.get("preset") or "detail"), props)
            listed += more
        elif n.kind == "frames_bench":
            listed.append(f"{name}: {b.source}'s own frames — not copied")
            dropped[n.id] = THROUGH["frames_bench"]
            continue
        graph = n.graph
        if n.kind == "group" and graph is not None:
            inner, became, more = copy_nodes(graph.nodes, Bind(**{**b.__dict__, "figures": {}, "figure_ids": {}, "names": {}, "unmatched": {}}))
            graph = graph.model_copy(update={"nodes": inner, "output": became(graph.output)})
            listed += more
        if lay is not None:
            base, k = nid, 2
            while nid in used:                           # a renamed figure's node never takes another node's id
                nid, k = f"{base[:36]}_{k}", k + 1
            used.add(nid)
        made[n.id] = n.model_copy(update={"id": nid, "label": label, "props": props, "takes": [], "picked": None, "graph": graph})

    def follow(ref: Ref) -> Ref | None:
        seen: set[str] = set()
        while ref.node in dropped:
            if ref.node in seen:
                return None
            seen.add(ref.node)
            through = dropped[ref.node]
            nxt = by[ref.node].inputs.get(through) if through else None
            if nxt is None:
                return None
            ref = nxt
        return Ref(node=made[ref.node].id, out=ref.out) if ref.node in made else None

    moved = True
    while moved:                                         # a union of masks with one side left out is that side
        moved = False
        for oid, m in list(made.items()):
            if m.kind != "mask_union":
                continue
            left = [k for k, r in by[oid].inputs.items() if follow(r) is not None]
            if len(left) < 2:
                dropped[oid] = left[0] if left else None
                del made[oid]
                moved = True
    out: list[Node] = []
    for oid, m in made.items():
        ins = {k: r2 for k, r in by[oid].inputs.items() if (r2 := follow(r)) is not None}
        kind = KINDS.get(m.kind)
        if kind is not None:
            for k in by[oid].inputs:
                if k not in ins and k in kind.inputs and k not in kind.optional:
                    listed.append(f"{m.label or m.id}: its {k} is not wired in this shot — wire it in the Draft")
        out.append(m.model_copy(update={"inputs": ins}))

    def became(oid: str | None) -> str | None:
        if oid is None:
            return None
        r = follow(Ref(node=oid))
        return r.node if r else None
    return out, became, listed
