"""K8a (D214, proto03 18 §2): a shot's outputs as the episode bench takes them — one per state, each a clip the bench can lay as a movie strip.

- **final**: the version marked final — its assembled final (a `Final` made for that version), else the clip it fixed (a version made in one
  pass, or a take the author used);
- **draft**: the newest made clip of the current version not marked final — its Post graph's output, else its Draft graph's, else its latest
  assembled final, else the clip the version uses;
- **animatic**: the current version's animatic (Record ▶, C3).

A strip on the bench is a fixed copy (Q13): it keeps the clip it was laid with. It is offered the shot's best output (final, then draft, then
animatic) when that is another clip and stands at least as high as the strip's own state — an animatic strip the draft or the final, a draft
strip the final, a final strip nothing; a strip whose clip is no longer any of the shot's outputs (an older take: re-recorded, remade) is
offered the best whatever it is. Nothing here changes the cut. Pure: the caller hands in the
finals and a reader of a graph's output clip."""
from __future__ import annotations

from typing import Any, Callable, Literal

from pydantic import BaseModel, ConfigDict

StripState = Literal["animatic", "draft", "final"]
RANK: dict[str, int] = {"animatic": 0, "draft": 1, "final": 2}


class ShotOutput(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)
    state: StripState
    version: str
    clip_id: str


def _final_clip(shot: Any, v: Any, finals: list[Any]) -> str | None:
    """A version's assembled final (the newest made for it; one from before A1 names no version: the current one)."""
    mine = sorted((f for f in finals if f.shot_id == shot.id and f.clip_id and (f.shot_version or shot.current) == v.id),
                  key=lambda f: f.updated_at, reverse=True)
    return mine[0].clip_id if mine else None


def outputs_of(shot: Any, finals: list[Any], graph_clip: Callable[[str | None], str | None] = lambda gid: None) -> list[ShotOutput]:
    """The shot's outputs, best first (final, draft, animatic), each at most once and each a different clip."""
    cur = next((v for v in shot.versions if v.id == shot.current), None)
    marked = cur if cur is not None and cur.state == "final" else next((v for v in reversed(shot.versions) if v.state == "final"), None)
    out: list[ShotOutput] = []
    if marked is not None and (c := _final_clip(shot, marked, finals) or marked.clip_id):
        out.append(ShotOutput(state="final", version=marked.id, clip_id=c))
    if cur is not None and cur.state != "final":
        c = graph_clip(getattr(cur, "post_graph_id", None)) or graph_clip(getattr(cur, "draft_graph_id", None)) or _final_clip(shot, cur, finals) or cur.clip_id
        if c and all(o.clip_id != c for o in out):
            out.append(ShotOutput(state="draft", version=cur.id, clip_id=c))
    a = getattr(cur, "animatic", None) if cur is not None else None
    if a is not None and a.clip_id and all(o.clip_id != a.clip_id for o in out):
        out.append(ShotOutput(state="animatic", version=cur.id, clip_id=a.clip_id))
    return out


def state_of(outputs: list[ShotOutput], clip_id: str | None) -> StripState | None:
    """The state a strip's clip stands for now — the output it is; None: an older take of the shot (no output now)."""
    return next((o.state for o in outputs if o.clip_id == clip_id), None)


def newer(outputs: list[ShotOutput], clip_id: str | None) -> ShotOutput | None:
    """The output a strip laid with `clip_id` may update to: the shot's best, when it is another clip at least as high as the strip's state."""
    if not outputs or not clip_id:
        return None
    best, mine = outputs[0], state_of(outputs, clip_id)
    return best if best.clip_id != clip_id and (mine is None or RANK[best.state] >= RANK[mine]) else None


def graph_output_clip(graph: Any) -> str | None:
    """A graph's result as a clip: its output node's shown take (held, else the latest), when that is a clip."""
    if graph is None or not getattr(graph, "output", None):
        return None
    from .nodegraph.compile import flatten
    try:
        flat = flatten(graph)
    except ValueError:                             # JF3 (review J5): a graph that cannot be opened (a loop through a group) gives no clip —
        return None                                # its own Draft says why; every other shot's outputs are still read
    n = next((x for x in flat.nodes if x.id == graph.output), None)                           # a flat id: inside a group too
    if n is None or not n.takes:
        return None
    t = n.takes[n.picked] if n.picked is not None and n.picked < len(n.takes) else n.takes[-1]
    v = next(iter(t.outputs.values()), None)
    return v.clip_id if v is not None and v.type == "clip" and v.clip_id else None
