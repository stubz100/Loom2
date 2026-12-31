"""Checking, ordering and fingerprinting a graph (proto03 03 §4). A node's fingerprint is its kind, its properties (defaults filled) and the
fingerprints of what feeds it — so a change anywhere upstream changes every fingerprint below it, and those nodes show stale (D178, made
general) while everything else keeps its take. Nothing here runs anything.

K2a (proto03 12): groups. A graph is flattened before it is checked, planned or run — a group's nodes take the ids `group/inner`, its
`group_input` ports become what feeds the group, its `group_output` ports what the group gives — so a node inside a group keeps its own
takes (the flat node shares them) and a fingerprint does not depend on where a node sits. K2c: the plan also says what each GPU node costs."""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass, field
from typing import Any, Literal

from pydantic import ValidationError

from .kinds import KINDS, Ctx, keyable_props, props_key
from .model import FEEDS, Graph, Node, Ref, Take, Value

GROUP, GROUP_IN, GROUP_OUT = "group", "group_input", "group_output"
STRUCTURE = (GROUP, GROUP_IN, GROUP_OUT)


def _ports(n: Node) -> dict[str, str]:
    """A group_input's ports (name → type), from its properties."""
    p = n.props.get("ports") or {}
    return {str(k): str(v) for k, v in p.items()} if isinstance(p, dict) else {}


def _structure(g: Graph, where: str = "") -> list[str]:
    """What flattening needs to be true: a group holds a graph, its inputs are ports its group_input declares, a reference to a group's
    output names a port its group_output takes, a group_input's references name its ports."""
    out: list[str] = []
    by = {n.id: n for n in g.nodes}
    for n in g.nodes:
        name = f"{where}{n.id}"
        if n.kind == GROUP:
            if n.graph is None:
                out.append(f"{name}: a group holds a graph")
                continue
            gin = [x for x in n.graph.nodes if x.kind == GROUP_IN]
            gout = [x for x in n.graph.nodes if x.kind == GROUP_OUT]
            if len(gin) > 1 or len(gout) > 1:
                out.append(f"{name}: a group has at most one group_input and one group_output")
            ports = _ports(gin[0]) if gin else {}
            for port in n.inputs:
                if port not in ports:
                    out.append(f"{name}: the group has no input port {port!r}")
            for port, typ in ports.items():
                if typ not in FEEDS:
                    out.append(f"{name}: the port {port!r} has no type {typ!r}")
            out += _structure(n.graph, f"{name}/")
        for k, r in n.inputs.items():
            up = by.get(r.node)
            if up is None:
                continue                                                          # validate names it, on the flat graph
            if up.kind == GROUP and up.graph is not None:
                gout = next((x for x in up.graph.nodes if x.kind == GROUP_OUT), None)
                if gout is None or r.out not in gout.inputs:
                    out.append(f"{name}.{k}: the group {up.id} gives no {r.out!r}")
            if up.kind == GROUP_IN and r.out not in _ports(up):
                out.append(f"{name}.{k}: the group's input has no port {r.out!r}")
    return out


def flatten(g: Graph) -> Graph:
    """The graph with every group opened: its nodes as `group/inner`, wired to what feeds the group and to what it feeds. The flat nodes
    are shallow copies — they share their `takes` with the record's, so a take made on one is the record's."""
    flat: list[Node] = []

    def level(nodes: list[Node], prefix: str, outer: dict[str, Ref | None], seen: tuple[str, ...]) -> dict[str, Ref]:
        by = {n.id: n for n in nodes}
        given: dict[str, dict[str, Ref]] = {}
        opening: set[str] = set()                     # JF3 (review J5): groups whose inputs are being resolved at this level

        def opened(n: Node) -> dict[str, Ref]:
            if n.id not in given:
                if prefix + n.id in seen or n.id in opening:          # a group fed by its own output, or two feeding each other
                    raise ValueError(f"a loop through the group {prefix + n.id}")
                opening.add(n.id)
                try:
                    given[n.id] = level(n.graph.nodes if n.graph else [], f"{prefix}{n.id}/", {p: src(r) for p, r in n.inputs.items()}, (*seen, prefix + n.id))
                finally:
                    opening.discard(n.id)
            return given[n.id]

        def src(r: Ref) -> Ref | None:
            up = by.get(r.node)
            if up is None:
                return Ref(node=prefix + r.node, out=r.out)                        # dangling: validate names it
            if up.kind == GROUP_IN:
                return outer.get(r.out)
            if up.kind == GROUP:
                return opened(up).get(r.out)
            return Ref(node=prefix + up.id, out=r.out)

        for n in nodes:
            if n.kind == GROUP:
                opened(n)
            elif n.kind not in (GROUP_IN, GROUP_OUT):
                ins = {k: s for k, r in n.inputs.items() if (s := src(r)) is not None}
                flat.append(n.model_copy(update={"id": prefix + n.id, "inputs": ins}))
        gout = next((x for x in nodes if x.kind == GROUP_OUT), None)
        return {p: s for p, r in (gout.inputs.items() if gout else []) if (s := src(r)) is not None}

    level(g.nodes, "", {}, ())
    return Graph.model_construct(schema_version=g.schema_version, id=g.id, name=g.name, nodes=flat, revision=g.revision)


def _input_type(node: Node, name: str) -> str | None:
    kind = KINDS[node.kind]
    if name.startswith("key:"):
        try:
            int(name.split(":", 1)[1])
        except ValueError:
            return None
        return kind.keyed
    return kind.inputs.get(name)


def _faults(g: Graph) -> list[tuple[str, str]]:
    """Every node of a flat graph that cannot be made as it stands, and why."""
    out: list[tuple[str, str]] = []
    by = {n.id: n for n in g.nodes}
    for n in g.nodes:
        kind = KINDS.get(n.kind)
        if kind is None:
            out.append((n.id, f"{n.id}: no node kind {n.kind!r}"))
            continue
        try:
            kind.props.model_validate(n.props)
        except ValidationError as e:
            out.append((n.id, f"{n.id}: {'; '.join(f'{'.'.join(map(str, x['loc']))}: {x['msg']}' for x in e.errors())}"))
        out += [(n.id, x) for x in _keys_faults(n, kind)]
        for name in sorted(set(kind.inputs) - set(n.inputs) - kind.optional):
            out.append((n.id, f"{n.id}: its input {name!r} is not connected"))
        if "keys" in kind.inputs and not ({"start", "keys", "more_keys"} & set(n.inputs)):   # D250: the clip starts on a picture or on its keys
            out.append((n.id, f"{n.id}: its input 'start' is not connected (or wire keys with one on the first frame)"))
        for name, ref in n.inputs.items():
            want = _input_type(n, name)
            if want is None:
                out.append((n.id, f"{n.id}: {kind.label} has no input {name!r}"))
                continue
            up = by.get(ref.node)
            if up is None or up.kind not in KINDS:
                out.append((n.id, f"{n.id}.{name}: no node {ref.node!r}"))
                continue
            have = KINDS[up.kind].outputs.get(ref.out)
            if have is None:
                out.append((n.id, f"{n.id}.{name}: {ref.node} has no output {ref.out!r}"))
            elif want not in FEEDS[have]:
                out.append((n.id, f"{n.id}.{name}: wants {want}, {ref.node}.{ref.out} gives {have}"))
    return out


def _validate_flat(g: Graph) -> list[str]:
    ids = [n.id for n in g.nodes]
    out = ["two nodes share an id"] if len(ids) != len(set(ids)) else []
    out += [x for _, x in _faults(g)]
    if not out:
        try:
            order(g)
        except ValueError as e:
            out.append(str(e))
    return out


def _keys_faults(n: Node, kind: Any) -> list[str]:
    """K7d: keys only on a setting the kind declares keyable, one per frame, each a value the setting takes."""
    out: list[str] = []
    can = keyable_props(kind)
    for prop, ks in n.keys.items():
        if prop not in can:
            out.append(f"{n.id}: {kind.label}'s {prop!r} cannot be keyed — " + (f"only {', '.join(can)} vary over the frames" if can else "its frames take one value"))
            continue
        if not ks:
            out.append(f"{n.id}: {prop!r} has no keys")
            continue
        frames = [k.frame for k in ks]
        if dup := sorted({f for f in frames if frames.count(f) > 1}):
            out.append(f"{n.id}: {prop!r} has two keys at frame {dup[0]}")
        whole = kind.props.model_fields[prop].annotation in (int, "int")
        for k in ks:
            try:
                kind.props.model_validate({**n.props, prop: round(k.value) if whole else k.value})
            except ValidationError as e:
                out.append(f"{n.id}: {prop!r} at frame {k.frame}: {e.errors()[0]['msg']}")
                break
    return out


def validate(g: Graph) -> list[str]:
    """Every fault, in words; empty when the graph can be planned. A node inside a group is named `group/inner`."""
    out = _structure(g)
    if out:
        return out
    try:
        return _validate_flat(flatten(g))
    except ValueError as e:
        return [str(e)]


def sound(g: Graph) -> tuple[Graph, dict[str, str]]:
    """proto05 4f: the graph, flat, without what cannot be made as it stands — a step nothing leads to yet, whatever reads it, a ring — and
    of each of those why. One unfinished step in a shot's graph waits by itself; the ways beside it are planned and made as ever."""
    if out := _structure(g):
        raise ValueError("; ".join(out))
    flat = flatten(g)
    if len({n.id for n in flat.nodes}) != len(flat.nodes):
        raise ValueError("two nodes share an id")
    why: dict[str, str] = {}
    for nid, text in _faults(flat):
        why.setdefault(nid, text)
    while more := {n.id: f"after {r.node}" for n in flat.nodes if n.id not in why for r in n.inputs.values() if r.node in why}:
        why.update(more)
    left, seen = [n for n in flat.nodes if n.id not in why], set[str]()
    while now := [n for n in left if n.id not in seen and all(r.node in seen for r in n.inputs.values())]:
        seen.update(n.id for n in now)
    if ring := sorted(n.id for n in left if n.id not in seen):
        why.update({x: f"a loop through {', '.join(ring)}" for x in ring})
    return flat.model_copy(update={"nodes": [n for n in flat.nodes if n.id not in why]}), why


def order(g: Graph) -> list[Node]:
    """The nodes, each after everything that feeds it (Kahn's, in the record's order where free)."""
    by = {n.id: n for n in g.nodes}
    deps = {n.id: {r.node for r in n.inputs.values()} for n in g.nodes}
    done: list[Node] = []
    seen: set[str] = set()
    while len(done) < len(g.nodes):
        ready = [n for n in g.nodes if n.id not in seen and deps[n.id] <= seen]
        if not ready:
            raise ValueError(f"a loop through {', '.join(sorted(set(by) - seen))}")
        for n in ready:
            seen.add(n.id)
            done.append(n)
    return done


def held(n: Node) -> Take | None:
    """K3c: the take a node holds — the one picked, while it exists."""
    return n.takes[n.picked] if n.picked is not None and n.picked < len(n.takes) else None


def _fingerprints_flat(g: Graph, ctx: Ctx, opaque: frozenset[str] = frozenset(), now: dict[str, tuple[str, str]] | None = None) -> dict[str, str]:
    """`now` (proto05 4b) is filled with what each node would be made from as it stands, a held one too, and with that without its settings."""
    fps: dict[str, str] = {}
    for n in order(g):
        if n.id in opaque:                                                        # K4e: a node not read (a draft kept as layers from before)
            fps[n.id] = f"opaque:{n.id}"
            continue
        if (t := held(n)) is not None:
            fps[n.id] = t.fingerprint                                             # K3c: a held take — what it feeds was made from it
            if now is not None:
                try:
                    now[n.id] = _own(n, fps, ctx)
                except Exception:  # noqa: BLE001 — a held take stands whatever its node says now
                    now[n.id] = ("", "")
            continue
        own = _own(n, fps, ctx)
        fps[n.id] = own[0]
        if now is not None:
            now[n.id] = own
    return fps


def _own(n: Node, fps: dict[str, str], ctx: Ctx) -> tuple[str, str]:
    """What the node is made from: its kind, its settings, what feeds it, what it reads of the project; and only the last two."""
    kind = KINDS[n.kind]
    salt = kind.salt(ctx, kind.props.model_validate(n.props)) if kind.salt else ""
    body = {"kind": n.kind, "props": props_key(n), "inputs": {k: f"{fps[r.node]}:{r.out}" for k, r in sorted(n.inputs.items())}, "salt": salt}
    if n.keys:                                                                    # K7d: keyed — and only then, so a take made before keys still matches
        body["keys"] = {p: [k.model_dump() for k in sorted(ks, key=lambda k: k.frame)] for p, ks in sorted(n.keys.items())}
    def short(x: Any) -> str:
        return hashlib.sha256(json.dumps(x, sort_keys=True).encode("utf-8")).hexdigest()[:24]
    return short(body), short([body["inputs"], salt])


def fingerprints(g: Graph, ctx: Ctx, opaque: frozenset[str] = frozenset()) -> dict[str, str]:
    """Every node's fingerprint, the flat ids (`group/inner` inside a group). K4e: the `opaque` nodes stand for themselves (not read).
    PO5c-2: the graph's id is set while they are drawn (`kinds.GRAPH_ID`) — a Lip-sync node's salt reads its shot's lines."""
    from .kinds import GRAPH_ID
    token = GRAPH_ID.set(g.id)
    try:
        return _fingerprints_flat(flatten(g), ctx, opaque)
    finally:
        GRAPH_ID.reset(token)


@dataclass
class Planned:
    node: Node
    fingerprint: str
    state: Literal["done", "stale", "owed"]
    gpu: bool
    take: Take | None
    cost: dict[str, Any] | None = None            # K2c: a GPU node not done — the queue's estimate of its recipe (seconds, vram_gb, source)
    why: str | None = None                        # K2c: why no cost could be said (an input not known yet, the estimate refused)
    extra: dict[str, Any] = field(default_factory=dict)
    now: str = ""                                  # proto05 4b: the fingerprint of the node as it stands (a held take's own is `fingerprint`)
    fed: str = ""                                  # … and of what it reads, without its settings


def plan(g: Graph, ctx: Ctx, *, costs: bool = False) -> list[Planned]:
    """Each node's state: done (a take made from exactly this, or the take picked — K3c: it holds), stale (takes, none from this — something
    it reads changed), owed (none).
    With `costs` (and `ctx.estimate`), a GPU node not done also says what it would cost: its inputs are carried forward as what they will
    be (a take's outputs, else the kind's `dry` outputs — no files made, no job queued) and its recipe is estimated by the queue."""
    problems = validate(g)
    if problems:
        raise ValueError("; ".join(problems))
    flat = flatten(g)
    now: dict[str, tuple[str, str]] = {}
    fps = _fingerprints_flat(flat, ctx, now=now)
    out: list[Planned] = []
    values: dict[str, dict[str, Value]] = {}
    for n in order(flat):
        kind = KINDS[n.kind]
        take = held(n) or next((t for t in reversed(n.takes) if t.fingerprint == fps[n.id]), None)
        state = "done" if take else "stale" if n.takes else "owed"
        p = Planned(n, fps[n.id], state, kind.gpu, take, now=now[n.id][0], fed=now[n.id][1])
        if costs:
            ins = {k: values[r.node][r.out] for k, r in n.inputs.items() if r.node in values and r.out in values[r.node]}
            known = len(ins) == len(n.inputs)
            props = kind.props.model_validate(n.props)
            refused, follows = False, []
            if known and kind.settle is not None:                                # proto05 4b: as it will run — a clip as long as its shot
                try:
                    was, (props, ins) = props, kind.settle(props, ins)
                    follows = [k for k in ("frames", "fps") if props is not was and hasattr(props, k) and not (k == "fps" and "fps" in n.props)]   # a rate that was set is the node's own
                except Exception as e:  # noqa: BLE001
                    p.why, refused = str(e), True
            if refused:
                known = False
            if take is not None:
                values[n.id] = take.outputs
            elif known and kind.dry is not None:
                try:
                    values[n.id] = kind.dry(ctx, props, ins)
                    p.why = next((str(v.meta["owed"]) for v in values[n.id].values() if v.meta.get("owed")), None)   # proto05 4e: known, and still to be drawn by the page
                except Exception as e:  # noqa: BLE001 — a plan says why, it does not fail
                    p.why = str(e)
            if known and "keys" in kind.inputs and any(x in ins for x in ("keys", "more_keys")):   # D250: what the clip will hold, for Draft's gap words
                from .kinds import held_keys
                holds, notes = held_keys(ins)
                p.extra = {"held": [f for f in holds if f > 0], "notes": notes}
            if n.id in values and (v := values[n.id].get("out")) is not None and v.type == "keys":
                p.extra = {"notes": list(v.meta.get("notes") or []), "keys": [{k: e[k] for k in ("frame", "scene_frame", "picture", "key_id", "keyframe") if k in e}
                                                                             for e in v.meta.get("keys") or []]}
            if known and follows:
                p.extra = {**p.extra, "follows": follows}
            if known and (kind.told is not None or kind.says is not None):       # D278 (KY6): what the run is, after the model's rules
                try:
                    said = kind.says(ctx, props, ins) if kind.says is not None else kind.told(props, kind.recipe(props, ins, kind.placeholders(props, ins), ctx.variant))
                    if said:                                                    # nothing to say of a clip that follows no shot (4e)
                        p.extra = {**p.extra, "runs": said["runs"], "notes": [*(p.extra.get("notes") or []), *said["notes"]]}
                except Exception as e:  # noqa: BLE001
                    p.why, refused = str(e), True
            if take is None and kind.gpu and not refused:
                if not known:
                    p.why = p.why or "after what feeds it is known"
                elif ctx.estimate is None:
                    p.why = "no estimate here"
                else:
                    try:
                        r = kind.recipe(props, ins, kind.placeholders(props, ins), ctx.variant)
                        if isinstance(r, list):                                  # K3e: a node of several jobs — their sum
                            each = [ctx.estimate(x) for x in r]
                            p.cost = {**each[0], "seconds": round(sum(float(c.get("seconds") or 0) for c in each), 1),
                                      "vram_gb": max(float(c.get("vram_gb") or 0) for c in each), "jobs": len(each)}
                        else:
                            p.cost = ctx.estimate(r)
                    except Exception as e:  # noqa: BLE001
                        p.why = str(e)
        out.append(p)
    return out
