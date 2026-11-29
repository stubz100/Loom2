"""The graph's record (rule 4: a file, a schema version, written atomically by its owner). Wires are kept on the input side, as a node's
`inputs` naming the node and the output that feeds each one."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = 1

Socket = Literal["frames", "picture", "clip", "mask"]
# What an output of a type can feed: a clip is also a sequence of frames; nothing else converts by itself.
FEEDS: dict[str, frozenset[str]] = {"frames": frozenset({"frames"}), "picture": frozenset({"picture"}),
                                    "clip": frozenset({"clip", "frames"}), "mask": frozenset({"mask"})}


class Ref(BaseModel):
    """A wire, seen from the input it ends at: the node and the output it comes from."""
    model_config = ConfigDict(extra="forbid")
    node: str
    out: str = "out"


class Value(BaseModel):
    """An output once made: files under the project (paths relative to its root), an asset, a clip; `meta` is what later nodes read of it
    (the scene it came from, its rate, its size, the seed that made it)."""
    model_config = ConfigDict(extra="forbid")
    type: Socket
    paths: list[str] = Field(default_factory=list)
    asset_id: str | None = None
    clip_id: str | None = None
    meta: dict[str, Any] = Field(default_factory=dict)


class Take(BaseModel):
    """One making of a node: what it was made from (its fingerprint), what it made, and what it cost. Takes are kept — a new run adds one."""
    model_config = ConfigDict(extra="forbid")
    fingerprint: str
    outputs: dict[str, Value]
    at: str
    seconds: float | None = None
    job_ids: list[str] = Field(default_factory=list)
    seed: int | None = None
    vram_peak_gb: float | None = None


class Node(BaseModel):
    model_config = ConfigDict(extra="forbid")
    id: str = Field(pattern=r"^[A-Za-z0-9_]{1,40}$")
    kind: str
    label: str | None = None
    props: dict[str, Any] = Field(default_factory=dict)
    inputs: dict[str, Ref] = Field(default_factory=dict)
    takes: list[Take] = Field(default_factory=list)


class Graph(BaseModel):
    model_config = ConfigDict(extra="forbid")
    schema_version: int = SCHEMA_VERSION
    id: str = Field(pattern=r"^grf_[A-Za-z0-9_]{1,40}$")
    name: str
    nodes: list[Node]

    def node(self, nid: str) -> Node:
        for n in self.nodes:
            if n.id == nid:
                return n
        raise KeyError(nid)
