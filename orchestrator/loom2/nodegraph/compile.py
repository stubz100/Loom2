"""Checking, ordering and fingerprinting a graph (proto03 03 §4). A node's fingerprint is its kind, its properties (defaults filled) and the
fingerprints of what feeds it — so a change anywhere upstream changes every fingerprint below it, and those nodes show stale (D178, made
general) while everything else keeps its take. Nothing here runs anything."""
from __future__ import annotations

import hashlib
import json
from dataclasses import dataclass
from typing import Literal

from pydantic import ValidationError

from .kinds import KINDS, Ctx, props_key
from .model import FEEDS, Graph, Node, Take


def _input_type(node: Node, name: str) -> str | None:
    kind = KINDS[node.kind]
    if name.startswith("key:"):
        try:
            int(name.split(":", 1)[1])
        except ValueError:
            return None
        return kind.keyed
    return kind.inputs.get(name)


def validate(g: Graph) -> list[str]:
    """Every fault, in words; empty when the graph can be planned."""
    out: list[str] = []
    ids = [n.id for n in g.nodes]
    if len(ids) != len(set(ids)):
        out.append("two nodes share an id")
    by = {n.id: n for n in g.nodes}
    for n in g.nodes:
        kind = KINDS.get(n.kind)
        if kind is None:
            out.append(f"{n.id}: no node kind {n.kind!r}")
            continue
        try:
            kind.props.model_validate(n.props)
        except ValidationError as e:
            out.append(f"{n.id}: {'; '.join(f'{'.'.join(map(str, x['loc']))}: {x['msg']}' for x in e.errors())}")
        for name in sorted(set(kind.inputs) - set(n.inputs) - kind.optional):
            out.append(f"{n.id}: its input {name!r} is not connected")
        for name, ref in n.inputs.items():
            want = _input_type(n, name)
            if want is None:
                out.append(f"{n.id}: {kind.label} has no input {name!r}")
                continue
            up = by.get(ref.node)
            if up is None or up.kind not in KINDS:
                out.append(f"{n.id}.{name}: no node {ref.node!r}")
                continue
            have = KINDS[up.kind].outputs.get(ref.out)
            if have is None:
                out.append(f"{n.id}.{name}: {ref.node} has no output {ref.out!r}")
            elif want not in FEEDS[have]:
                out.append(f"{n.id}.{name}: wants {want}, {ref.node}.{ref.out} gives {have}")
    if not out:
        try:
            order(g)
        except ValueError as e:
            out.append(str(e))
    return out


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


def fingerprints(g: Graph, ctx: Ctx) -> dict[str, str]:
    fps: dict[str, str] = {}
    for n in order(g):
        kind = KINDS[n.kind]
        salt = kind.salt(ctx, kind.props.model_validate(n.props)) if kind.salt else ""
        body = {"kind": n.kind, "props": props_key(n), "inputs": {k: f"{fps[r.node]}:{r.out}" for k, r in sorted(n.inputs.items())}, "salt": salt}
        fps[n.id] = hashlib.sha256(json.dumps(body, sort_keys=True).encode("utf-8")).hexdigest()[:24]
    return fps


@dataclass
class Planned:
    node: Node
    fingerprint: str
    state: Literal["done", "stale", "owed"]
    gpu: bool
    take: Take | None


def plan(g: Graph, ctx: Ctx) -> list[Planned]:
    """Each node's state: done (a take made from exactly this), stale (takes, none from this — something it reads changed), owed (none)."""
    problems = validate(g)
    if problems:
        raise ValueError("; ".join(problems))
    fps = fingerprints(g, ctx)
    out = []
    for n in order(g):
        take = next((t for t in reversed(n.takes) if t.fingerprint == fps[n.id]), None)
        state = "done" if take else "stale" if n.takes else "owed"
        out.append(Planned(n, fps[n.id], state, KINDS[n.kind].gpu, take))
    return out
