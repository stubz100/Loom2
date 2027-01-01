"""proto05 wave 4b (D304): the ways to a clip of a shot made from keyframes. A way is a node of the shot's graph and what feeds it: its
settings, its clips and what is out of date live there, so the graph and the Shot room show the same thing. Nothing here starts a model by
itself: a way is made once for each press, whatever the graph's other ways need.

Which clip the shot shows: the newest one made, until one is picked by hand; then that one, until it is let go."""
from __future__ import annotations

import random
from typing import TYPE_CHECKING, Any, Literal

from .board_shots import BoardShot, BoardShots
from .fsio import new_id
from .nodegraph.model import Graph, Node, Ref, Take
from .nodegraph.run import PICKS
from .nodegraph.store import GraphStore
from .story import _LOCK, StoryStore

if TYPE_CHECKING:
    from .groups import GroupStore
    from .catalogue import Catalogue
    from .workspace import Workspace

Way = Literal["keyframes", "clay", "one", "cast", "film"]
LABELS: dict[str, str] = {"keyframes": "From the keyframes", "clay": "From the clay's movement", "one": "From one keyframe", "cast": "From pictures of the cast", "film": "A film of one's own"}
SEEDS = 2**31                                      # a seed drawn here, as the making bar draws one


def _free(g: Graph, base: str) -> str:
    taken, i = {n.id for n in g.nodes}, 2
    name = base
    while name in taken:
        name, i = f"{base}_{i}", i + 1
    return name


def _open(ws: "Workspace", sid: str) -> BoardShot:
    b = BoardShots(ws).get(sid)
    if b.fixed:
        raise ValueError("this shot is finished: a new version of it takes it further")
    return b


def _graph(ws: "Workspace", b: BoardShot) -> Graph:
    """The shot's graph, begun when there is none."""
    gs = GraphStore(ws.path)
    g = gs.get(b.graph) if b.graph else None
    if g is None:
        g = gs.create(Graph(id=new_id("grf"), name=f"{b.name} · clips", nodes=[]))
        StoryStore(ws).set_shot_draft(b.id, b.version, g.id)
    return g


def _from_keyframes(ws: "Workspace", b: BoardShot, g: Graph, variant: str) -> tuple[list[Node], str]:
    """The keyframes, live, into a clip on a model that holds pictures at their moments. Its words for the time after each keyframe begin as
    what happens in it; they are the author's to change."""
    from .nodegraph.starters import _props, holding_pictures
    held = holding_pictures(variant)
    if not held:
        raise ValueError("no video model in this build holds pictures at their moments")
    w, h = held[0].geometry.tiers.get("draft") or held[0].geometry.size or (1024, 576)
    new, source = _keyframes_of(g)
    cid = _free(g, "clip")
    props = {"model_id": held[0].id, "gap_words": _happens(ws, b), "width": w, "height": h, "seeds": [random.randrange(SEEDS)]}
    return [*new, Node(id=cid, kind="picture_to_clip", label=LABELS["keyframes"], props=_props("picture_to_clip", props), inputs={"keys": Ref(node=source)})], cid


def _happens(ws: "Workspace", b: BoardShot) -> list[str]:
    """What happens in each keyframe, as the board says it."""
    from .storyboard import BoardStore
    board, words = BoardStore(ws), []
    for m in b.time.moments:
        try:
            words.append(board.keyframe(m.keyframe).happens.strip())
        except KeyError:
            words.append("")
    while words and not words[-1]:
        words.pop()
    return words


def _keyframes_of(g: Graph) -> tuple[list[Node], str]:
    """The node that reads the shot's keyframes: the graph's own, or a new one."""
    had = next((n for n in g.nodes if n.kind == "keyframes"), None)
    if had is not None:
        return [], had.id
    n = Node(id=_free(g, "keyframes"), kind="keyframes")
    return [n], n.id


def _from_the_clay(ws: "Workspace", b: BoardShot, g: Graph, variant: str, **_: Any) -> tuple[list[Node], str]:
    """The camera and everybody move as they do in the shot's clay, on a model that follows a drawing of it; the keyframes are held at their
    moments, or only the first."""
    from .nodegraph.kinds import guided_spec
    from .nodegraph.starters import _props
    if not b.scene or not b.camera:
        raise ValueError("this shot has no clay yet: make it first")
    spec = guided_spec(None, variant, "depth")
    w, h = spec.geometry.tiers.get("draft") or spec.geometry.size or (1024, 576)
    new, source = _keyframes_of(g)
    seq = Node(id=_free(g, "movement"), kind="scene_sequence", props=_props("scene_sequence", {}))
    c = Node(id=_free(g, "clay"), kind="clip_from_depth", label=LABELS["clay"], inputs={"keys": Ref(node=source), "guide": Ref(node=seq.id)},
             props=_props("clip_from_depth", {"prompt": "", "model_id": spec.id, "gap_words": _happens(ws, b), "width": w, "height": h, "seed": random.randrange(SEEDS)}))
    return [*new, seq, c], c.id


def _from_one(ws: "Workspace", b: BoardShot, g: Graph, variant: str, keyframe: str | None = None, **_: Any) -> tuple[list[Node], str]:
    """One keyframe, moving: the build's image-to-video model, its words what happens in that keyframe."""
    from .models import registry
    from .nodegraph.starters import _props
    from .storyboard import BoardStore
    spec, kid = registry.get(registry.default_model("i2v")), keyframe or b.time.moments[0].keyframe
    if spec is None:
        raise ValueError("no video model in this build")
    try:
        words = BoardStore(ws).keyframe(kid).happens.strip()
    except KeyError:
        raise ValueError("this keyframe is gone: pick another one") from None
    w, h = spec.geometry.tiers.get("draft") or spec.geometry.size or (832, 480)
    k = Node(id=_free(g, "keyframe"), kind="keyframe", props=_props("keyframe", {"keyframe": kid}))
    c = Node(id=_free(g, "one"), kind="picture_to_clip", label=LABELS["one"], inputs={"start": Ref(node=k.id)},
             props=_props("picture_to_clip", {"model_id": spec.id, "prompt_text": words, "width": w, "height": h, "seeds": [random.randrange(SEEDS)]}))
    return [k, c], c.id


def _time_of(g: Graph) -> tuple[list[Node], str]:
    """The node that says how long the shot is: the graph's own, or a new one."""
    had = next((n for n in g.nodes if n.kind == "shot_time"), None)
    if had is not None:
        return [], had.id
    n = Node(id=_free(g, "length"), kind="shot_time")
    return [n], n.id


def cast_pictures(ws: "Workspace", cat: "Catalogue", groups: "GroupStore", sid: str) -> list[dict[str, str]]:
    """Who and what the shot's keyframes show, each with the first picture they are drawn from and their name; the places last."""
    from .cast import CastStore, basis_ids
    from .nodegraph.kinds import REFERENCES_MAX
    from .storyboard import BoardStore
    board, cast, story, seen, out = BoardStore(ws), CastStore(ws), StoryStore(ws), set(), []
    for m in BoardShots(ws).get(sid).time.moments:
        try:
            rec = cat.get(board.keyframe(m.keyframe).picture)
        except KeyError:
            continue
        for w in cast.of(rec).people if rec else []:
            p = story.profile(w.member) if w.member not in seen else None
            seen.add(w.member)
            if p is None:
                continue
            v = next((x for x in p.versions if x.id == w.version), p.versions[-1])
            pics = [x.asset_id for x in v.basis] if v.basis is not None else basis_ids(v, groups, cat)
            if pics:
                out.append((p.cls == "place", {"asset_id": pics[0], "name": "the place where it happens" if p.cls == "place" else p.name}))
    return [x for _, x in sorted(out, key=lambda t: t[0])][:REFERENCES_MAX]


def _from_the_cast(ws: "Workspace", b: BoardShot, g: Graph, variant: str, pictures: list[dict[str, str]] | None = None, **_: Any) -> tuple[list[Node], str]:
    """Pictures of who is in the shot, and words: no keyframe is held. The pictures and the words are the author's to change."""
    from .nodegraph.kinds import _references_spec
    from .nodegraph.starters import _props
    from .storyboard import BoardStore
    spec, board, said = _references_spec(variant), BoardStore(ws), []
    for m in b.time.moments:
        try:
            said.append(board.keyframe(m.keyframe).happens.strip().rstrip("."))
        except KeyError:
            continue
    w, h = spec.geometry.tiers.get("draft") or spec.geometry.size or (864, 480)
    new, time = _time_of(g)
    c = Node(id=_free(g, "cast"), kind="clip_from_references", label=LABELS["cast"], inputs={"shot": Ref(node=time)},
             props=_props("clip_from_references", {"pictures": pictures or [], "prompt_text": ". ".join(x for x in said if x), "width": w, "height": h,
                                                   "seed": random.randrange(SEEDS)}))
    return [*new, c], c.id


def _from_film(ws: "Workspace", b: BoardShot, g: Graph, variant: str, film: str | None = None, **_: Any) -> tuple[list[Node], str]:
    """A film that was brought in, as much of it as the shot is long; without one the form asks for it."""
    from .nodegraph.starters import _props
    new, time = _time_of(g)
    c = Node(id=_free(g, "film"), kind="film", label=LABELS["film"], inputs={"shot": Ref(node=time)}, props=_props("film", {"asset_id": film} if film else {}))
    return [*new, c], c.id


BEGIN: dict[str, Any] = {"keyframes": lambda ws, b, g, variant, **_: _from_keyframes(ws, b, g, variant), "clay": _from_the_clay, "one": _from_one, "cast": _from_the_cast, "film": _from_film}


def begin(ws: "Workspace", sid: str, way: Way, variant: str = "full", like: str | None = None, keyframe: str | None = None, film: str | None = None,
          pictures: list[dict[str, str]] | None = None) -> tuple[BoardShot, str]:
    """The way's node, with settings to change; `like`: one more, with the settings of that one. No model runs."""
    with _LOCK:
        b = _open(ws, sid)
        g = _graph(ws, b)
        if like is not None:
            src = next((n for n in g.nodes if n.id == like), None)
            if src is None:
                raise KeyError(f"no way {like!r} in this shot")
            nid = _free(g, src.id.split("_")[0])
            new = src.model_copy(deep=True, update={"id": nid, "takes": [], "picked": None, "at": None})
            nodes = [new]
            for key, r in list(new.inputs.items()):
                fed = next((n for n in g.nodes if n.id == r.node), None)
                if fed is not None and fed.kind in PICKS:                    # its own to change: the first one keeps the picture it has
                    own = fed.model_copy(deep=True, update={"id": _free(g.model_copy(update={"nodes": [*g.nodes, *nodes]}), fed.id.split("_")[0]), "at": None})
                    nodes.insert(0, own)
                    new.inputs[key] = r.model_copy(update={"node": own.id})
        else:
            nodes, nid = BEGIN[way](ws, b, g, variant, keyframe=keyframe, film=film, pictures=pictures)
        GraphStore(ws.path).change(g.id, lambda cur: cur.nodes.extend(nodes))
        return BoardShots(ws).get(sid), nid


def _step(nodes: list[Node], nid: str) -> Node | None:
    """A step by its flat id: `group/inner` for one in a group."""
    head, _, rest = nid.partition("/")
    n = next((x for x in nodes if x.id == head), None)
    return n if not rest else _step(n.graph.nodes, rest) if n is not None and n.graph else None


def ready(ws: "Workspace", sid: str, nid: str, seed: int | None = None) -> Graph:
    """The graph as this press runs it; `seed` is put on the way first, so what it shows is what runs."""
    with _LOCK:
        b = _open(ws, sid)
        g = GraphStore(ws.path).get(b.graph) if b.graph else None
        n = _step(g.nodes, nid) if g else None
        if g is None or n is None:
            raise KeyError(f"no way {nid!r} in this shot")
        from .nodegraph.kinds import KINDS
        if n.kind not in KINDS:
            raise ValueError("a group makes nothing by itself: make what is in it")
        its = KINDS[n.kind].props.model_fields
        put_in = {"seeds": [seed]} if "seeds" in its else {"seed": seed} if "seed" in its else {}
        if seed is None or all(n.props.get(k) == v for k, v in put_in.items()):
            return g

        def put(cur: Graph) -> None:
            if x := _step(cur.nodes, nid):
                x.props = {**x.props, **put_in}
        return GraphStore(ws.path).change(g.id, put)


def _picked(g: Graph) -> Node | None:
    """The way whose clip was picked by hand."""
    n = next((x for x in g.nodes if x.id == g.output), None)
    return n if n is not None and n.picked is not None and n.picked < len(n.takes) else None


def landed(ws: "Workspace", gid: str, nid: str, take: Take) -> BoardShot | None:
    """A clip was made: it is one of the shot's, and the one it shows unless another was picked by hand."""
    from .shot_lines import shot_of_graph
    out = take.outputs.get("out")
    with _LOCK:
        found = shot_of_graph(ws, gid)
        if found is None or found[1].time is None or found[1].state != "open" or out is None or not out.clip_id:
            return None                                                    # taken apart meanwhile: the clip is in the Bin
        g = GraphStore(ws.path).get(gid)
        free = g is not None and _picked(g) is None
        if free and any(x.id == nid for x in g.nodes):
            GraphStore(ws.path).change(gid, lambda cur: setattr(cur, "output", nid))
        StoryStore(ws).add_take(found[0].id, found[1].id, "clip", out.clip_id, use=free)
        return BoardShots(ws).get(found[0].id)


def pick(ws: "Workspace", sid: str, nid: str, take: int | None) -> BoardShot:
    """This clip is the shot's. None: let go, the newest of that way is the shot's again."""
    with _LOCK:
        b = _open(ws, sid)
        gs = GraphStore(ws.path)
        g = gs.get(b.graph) if b.graph else None
        n = next((x for x in g.nodes if x.id == nid), None) if g else None
        if g is None or n is None or not n.takes or (take is not None and not 0 <= take < len(n.takes)):
            raise KeyError("no such clip in this shot")
        out: Any = n.takes[take if take is not None else -1].outputs.get("out")
        if out is None or not out.clip_id:
            raise ValueError("this is not a clip")

        def put(cur: Graph) -> None:
            for x in cur.nodes:
                x.picked = take if x.id == nid else None
            cur.output = nid
        gs.change(g.id, put)
        StoryStore(ws).add_take(sid, b.version, "clip", out.clip_id, use=True)
        return BoardShots(ws).get(sid)
