"""D259 (proto04_UI UQ2): material into shots — a picture or a clip of the Bin as the still or the clip of a new shot. The route's
(*Shots from these, in order*) and, D287, the film clip's job."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel

from .story import StoryStore


class MaterialItem(BaseModel):
    kind: Literal["image", "clip"]
    id: str


def route_end(store: Any) -> str | None:
    """D259: the last node of the route from the Flow's Start (each node's first way out, as the storyboard walks it), None without a Start."""
    g = store.flow_graph()
    at, seen = g.start, set()
    if not at:
        return None
    while at and at not in seen:
        seen.add(at)
        nxt = next((e.to for e in g.edges if e.from_ == at), None)
        if nxt is None:
            return at
        at = nxt
    return at


def shots_from(ws: Any, items: list[MaterialItem], after: str | None) -> list[Any]:
    """D259: each item a new shot after the one before (`make_shot`), its still or clip the item, used, marked "bin". With no `after` they
    join the end of the route, so the storyboard shows and plays them."""
    store = StoryStore(ws)
    out, prev = [], after if after is not None else route_end(store)
    for it in items:
        n = store.make_shot("", after=prev)
        if n.shot_id:
            store.add_take(n.shot_id, "v1", it.kind, it.id, use=True, source="bin")
        out.append(store.flow_node(n.id) or n)                              # the node as it is now (its shot holds the take)
        prev = n.id
    return out
