"""The graph's record (rule 4: a file, a schema version, written atomically by its owner). Wires are kept on the input side, as a node's
`inputs` naming the node and the output that feeds each one. K2a: a node of kind `group` holds a graph of its own (`graph`); inside it a
`group_input` node gives the group's inputs (its `ports`: name → type) and a `group_output` node takes its outputs. K3c: a node can hold a
picked take (`picked`), and keeps where the node editor shows it (`at`)."""
from __future__ import annotations

from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

SCHEMA_VERSION = 1

Socket = Literal["frames", "picture", "clip", "mask", "keys"]   # D250 (KY4): keys — pictures held at frames, from the shot's keys or a sketch layer's
# What an output of a type can feed: a clip is also a sequence of frames; nothing else converts by itself.
FEEDS: dict[str, frozenset[str]] = {"frames": frozenset({"frames"}), "picture": frozenset({"picture"}),
                                    "clip": frozenset({"clip", "frames"}), "mask": frozenset({"mask"}), "keys": frozenset({"keys"})}


class Ref(BaseModel):
    """A wire, seen from the input it ends at: the node and the output it comes from."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    node: str
    out: str = "out"


class Value(BaseModel):
    """An output once made: files under the project (paths relative to its root), an asset, a clip; `meta` is what later nodes read of it
    (the scene it came from, its rate, its size, the seed that made it)."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    type: Socket
    paths: list[str] = Field(default_factory=list)
    asset_id: str | None = None
    clip_id: str | None = None
    meta: dict[str, Any] = Field(default_factory=dict)


class Take(BaseModel):
    """One making of a node: what it was made from (its fingerprint), what it made, and what it cost. Takes are kept — a new run adds one."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    fingerprint: str
    outputs: dict[str, Value]
    at: str
    seconds: float | None = None
    job_ids: list[str] = Field(default_factory=list)
    seed: int | None = None
    vram_peak_gb: float | None = None
    props: dict[str, Any] | None = None          # proto05 4b (D304): the settings it was made with, as the node had them (none: made before this was kept)
    fed: str | None = None                       # … and what it read, without its settings: other words make another clip, another picture above makes this one an older one
    picks: dict[str, dict[str, Any]] | None = None   # … and which keyframe or picture stood at its start and its end (4c): input → kind and settings


class NodeKey(BaseModel):
    """K7d (proto03 17 §2.3): a node setting's value at a frame of the sequence the node makes (0 the first), eased into from the key
    before it (Clay's eases: straight, ease, hold). Only a setting its kind declares `keyable` takes keys (compile.validate)."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    frame: int = Field(ge=0, le=100_000)
    value: float
    ease: Literal["linear", "ease", "hold"] = "ease"


class NodeSource(BaseModel):
    """K8b (Q4): where a copy came from — a Library item and the revision it was copied at. Lineage only: not fingerprinted, and changing
    the item changes no copy (*Copy again from the Library* is the author's)."""
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    library_id: str
    revision: int = 1


class Node(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    id: str = Field(pattern=r"^[A-Za-z0-9_]{1,40}$")
    kind: str
    label: str | None = None
    props: dict[str, Any] = Field(default_factory=dict)
    inputs: dict[str, Ref] = Field(default_factory=dict)
    takes: list[Take] = Field(default_factory=list)
    graph: "Graph | None" = None                  # K2a: a group's own graph
    picked: int | None = Field(None, ge=0)        # K3c: the take picked (its index) — the node holds it: what it feeds reads that take, whatever changes above
    at: list[float] | None = Field(None, min_length=2, max_length=2)   # K3c: where the node editor shows it (x, y); none: laid out by depth. Not fingerprinted
    keys: dict[str, list[NodeKey]] = Field(default_factory=dict)         # K7d: a keyable setting's keys (its name → keys); none: the setting's one value
    source: NodeSource | None = None                                     # K8b: a group copied from the Library — where from (not fingerprinted)


class Graph(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    schema_version: int = SCHEMA_VERSION
    id: str = Field(pattern=r"^grf_[A-Za-z0-9_]{1,40}$")
    name: str
    nodes: list[Node]
    revision: int = 0                             # K2b: bumped by every write; a PUT names the revision it was made from
    output: str | None = None                     # K4b: the node that is the graph's result (a flat id) — what another graph reads of it (Post of Draft)
    copied_from: dict[str, Any] | None = None     # RS7c (D225, Q6): copied from another shot's draft — {shot_id, version, graph_id, revision, kept (the
                                                  #   graph it replaced, kept as a graph of its own), at}; lineage only, kept through the author's edits

    def node(self, nid: str) -> Node:
        for n in self.nodes:
            if n.id == nid:
                return n
        raise KeyError(nid)


Node.model_rebuild()
