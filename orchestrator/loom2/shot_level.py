"""K6a (D211, proto03 16): a shot's level in the node editor — its five parts as nodes (Scene · Lines · Draft · Post · Output), each with a
state, a short line and a picture, built on request from the records as RC1's graph is (nothing stored). The wires are fixed: the Shot level
is the shot's structure, not a recipe to wire (16 §2.2). Pure: the route gathers the records and the two graphs' plans."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .shot_graph import line_stale

LevelState = Literal["done", "stale", "owed", "running", "waits", "none"]
PartId = Literal["scene", "lines", "draft", "post", "output"]
EDGES: list[tuple[str, str]] = [("scene", "draft"), ("draft", "post"), ("lines", "post"), ("post", "output")]
RANK = {"done": 0, "stale": 1, "owed": 2, "waits": 3, "running": 4}           # the worst of a plan's nodes is the graph's state (draftLayout's)
FIGURES, PROPS = ("mannequin",), ("prop", "mesh")


class LevelNode(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    id: PartId
    label: str
    line: str = ""                                 # one short line under the label
    state: LevelState = "none"
    thumb: str | None = None                       # an asset to show (a picture, or a clip's asset)
    video: bool = False                            # the thumb is a clip's asset (the viewer plays it)
    ref: dict[str, str] = Field(default_factory=dict)   # what opens it: stage_id + camera_id, graph_id, node_id (the flow node), clip_id
    counts: dict[str, int] = Field(default_factory=dict)   # a graph's nodes by state


class LevelEdge(BaseModel):
    model_config = ConfigDict(populate_by_name=True, json_schema_serialization_defaults_required=True)
    from_: str = Field(alias="from")
    to: str


class ShotLevel(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    shot_id: str
    version: str
    name: str
    nodes: list[LevelNode]
    edges: list[LevelEdge]


def _plural(n: int, word: str) -> str:
    return f"{n} {word}{'' if n == 1 else 's'}"


def _scene(version: Any, stage: Any | None, passes: dict[str, Any] | None) -> LevelNode:
    if stage is None:
        return LevelNode(id="scene", label="Scene", line="no scene")
    objs = [o for o in stage.objects if getattr(o, "visible", True)]
    figs = sum(o.kind in FIGURES for o in objs)
    sets = sum(o.kind == "set" for o in objs)
    props = sum(o.kind in PROPS for o in objs)
    parts = [x for x in (figs and _plural(figs, "figure"), sets and _plural(sets, "set"), props and _plural(props, "prop")) if x]
    strokes = sum(len(k.strokes) for layer in (getattr(stage, "sketch", None) or []) for k in layer.keys)
    if strokes:
        parts.append(_plural(strokes, "stroke"))
    cam = next((c for c in stage.cameras if c.id == version.camera_id), None)
    if cam is not None:
        parts.append(f"{cam.name} {round(cam.focal_mm)} mm")
    thumb = ((passes or {}).get("assets") or {}).get("clay")
    if not thumb and getattr(version, "animatic", None):
        thumb = version.animatic.asset_id
    return LevelNode(id="scene", label="Scene", line=" · ".join(parts) or "empty", state="done", thumb=thumb,
                     ref={"stage_id": stage.id, **({"camera_id": version.camera_id} if version.camera_id else {})})


def _lines(node: Any | None) -> LevelNode:
    lines = list(getattr(node, "lines", None) or [])
    if not lines:
        return LevelNode(id="lines", label="Lines", line="no lines", ref={"node_id": node.id} if node is not None else {})
    voiced = sum(bool(ln.audio_asset_id) for ln in lines)
    stale = sum(line_stale(ln) for ln in lines)
    state = "stale" if stale else "owed" if voiced < len(lines) else "done"
    line = f"{_plural(len(lines), 'line')} · {voiced} voiced" + (f" · {stale} changed since" if stale else "")
    return LevelNode(id="lines", label="Lines", line=line, state=state, ref={"node_id": node.id}, counts={"lines": len(lines), "voiced": voiced, "stale": stale})


def _take_thumb(graph: Any | None) -> tuple[str | None, bool]:
    """The graph's output node's shown take (held, else the latest): its asset and whether it is a clip."""
    if graph is None or not graph.output:
        return None, False
    from .nodegraph.compile import flatten
    try:
        nodes = flatten(graph).nodes               # JF3 (review J18): the output is a flat id — inside a group too (as strips.graph_output_clip)
    except ValueError:                             # a loop through a group (J5): no picture; the level's plan says why
        return None, False
    n = next((x for x in nodes if x.id == graph.output), None)
    if n is None or not n.takes:
        return None, False
    t = n.takes[n.picked] if n.picked is not None and n.picked < len(n.takes) else n.takes[-1]
    v = next(iter(t.outputs.values()), None)
    return (v.asset_id, v.type == "clip") if v is not None and v.asset_id else (None, False)


def _graph(part: Literal["draft", "post"], gid: str | None, graph: Any | None, plan: dict[str, Any] | None) -> LevelNode:
    label = "Draft" if part == "draft" else "Post"
    if not gid or graph is None:
        return LevelNode(id=part, label=label, line=f"no {label.lower()} yet")
    nodes = (plan or {}).get("nodes") or []
    counts: dict[str, int] = {}
    for n in nodes:
        counts[n["state"]] = counts.get(n["state"], 0) + 1
    state = max(counts, key=lambda s: RANK.get(s, 0)) if counts else "none"
    if (plan or {}).get("problems"):
        state = "waits"
    said = {"stale": "stale", "owed": "not made", "running": "making", "waits": "waiting"}
    parts = [_plural(len(nodes), "node")] + [f"{counts[s]} {w}" for s, w in said.items() if counts.get(s)]
    thumb, video = _take_thumb(graph)
    return LevelNode(id=part, label=label, line=" · ".join(parts), state=state, thumb=thumb, video=video, ref={"graph_id": gid}, counts=counts)


def _output(version: Any, clip_asset: Any) -> LevelNode:
    final = getattr(version, "state", "open") != "open"
    if version.clip_id:
        aid = clip_asset(version.clip_id)
        return LevelNode(id="output", label="Output", line="the clip" + (" · final" if final else ""), state="done", thumb=aid, video=bool(aid),
                         ref={"clip_id": version.clip_id})
    if version.frame_asset_id:
        return LevelNode(id="output", label="Output", line="a still" + (" · final" if final else ""), state="done", thumb=version.frame_asset_id)
    if getattr(version, "animatic", None):
        return LevelNode(id="output", label="Output", line="the animatic", state="done", thumb=version.animatic.asset_id, video=bool(version.animatic.asset_id))
    return LevelNode(id="output", label="Output", line="nothing for the episode yet", state="owed")


def shot_level(shot: Any, version: Any, *, node: Any | None, stage: Any | None, passes: dict[str, Any] | None, graphs: dict[str, Any],
               plans: dict[str, dict[str, Any] | None], clip_asset: Any) -> ShotLevel:
    """The five parts of `version` of `shot`: `graphs` / `plans` keyed draft and post (None where the version has none)."""
    nodes = [_scene(version, stage, passes), _lines(node),
             _graph("draft", version.draft_graph_id, graphs.get("draft"), plans.get("draft")),
             _graph("post", version.post_graph_id, graphs.get("post"), plans.get("post")),
             _output(version, clip_asset)]
    return ShotLevel(shot_id=shot.id, version=version.id, name=shot.name, nodes=nodes, edges=[LevelEdge(from_=a, to=b) for a, b in EDGES])
