"""K8b (proto03 18 §3; Q4 → D210 "copy only — no link"): the project's Library of node groups — a group the author saved, kept under
`graphs/library/<id>.json` (fsio, a schema version, a revision bumped by every save). An item is the group's own graph with nothing of the
shot it came from: no takes, nothing held. Dropped into a graph it becomes a **copy** — a `group` node holding the item's graph and
remembering its source (`Node.source`: the item and the revision it was copied at). Changing the item changes no shot; *Copy again from the
Library* replaces a copy's graph with the item's as it is now (the client's edit)."""
from __future__ import annotations

import threading
from pathlib import Path

from pydantic import BaseModel, ConfigDict, Field

from ..fsio import atomic_write_json, new_id, plain_name, read_json, unlink, utc_now
from .model import Graph, Node

SCHEMA_VERSION = 1
_LOCK = threading.RLock()


class LibraryGroup(BaseModel):
    model_config = ConfigDict(extra="forbid", json_schema_serialization_defaults_required=True)
    schema_version: int = SCHEMA_VERSION
    id: str = Field(pattern=r"^lib_[A-Za-z0-9_]{1,40}$")
    name: str = Field(min_length=1, max_length=200)
    revision: int = 1
    graph: Graph                                   # the group's own graph (its group_input / group_output and the nodes between), no takes
    from_graph: str | None = None                  # where it was saved from (lineage only — nothing reads it back)
    from_node: str | None = None
    created_at: str = Field(default_factory=utc_now)
    updated_at: str = Field(default_factory=utc_now)


def clean(g: Graph) -> Graph:
    """The graph with nothing of a shot: every node's takes and held take gone, inside its groups too."""
    def node(n: Node) -> Node:
        return n.model_copy(update={"takes": [], "picked": None, "graph": clean(n.graph) if n.graph is not None else None})
    return g.model_copy(update={"nodes": [node(n) for n in g.nodes], "revision": 0, "output": None})


class GroupLibrary:
    def __init__(self, root: Path) -> None:
        self.dir = Path(root) / "graphs" / "library"

    def path(self, lid: str) -> Path:
        return self.dir / f"{plain_name(lid)}.json"                  # JF1 (review J2): `Node.source`'s id comes in a graph's body unchecked

    def list(self) -> list[LibraryGroup]:
        if not self.dir.is_dir():
            return []
        out = []
        for p in sorted(self.dir.glob("lib_*.json")):
            try:
                out.append(LibraryGroup.model_validate(read_json(p)))
            except Exception:  # noqa: BLE001 — a record that does not read is left to `get`, which says why
                continue
        return sorted(out, key=lambda x: x.name.lower())

    def get(self, lid: str) -> LibraryGroup | None:
        p = self.path(lid)
        return LibraryGroup.model_validate(read_json(p)) if p.is_file() else None

    def save(self, name: str, group: Node, *, item: str | None = None, from_graph: str | None = None) -> LibraryGroup:
        """A group node kept as an item — a new one, or (`item`) the item it replaces, its revision bumped."""
        if group.kind != "group" or group.graph is None:
            raise ValueError("only a group goes into the Library — group the nodes first")
        with _LOCK:
            cur = self.get(item) if item else None
            if item and cur is None:
                raise KeyError(item)
            rec = LibraryGroup(id=cur.id if cur else new_id("lib"), name=name, revision=(cur.revision + 1) if cur else 1, graph=clean(group.graph),
                               from_graph=from_graph, from_node=group.id, created_at=cur.created_at if cur else utc_now())
            atomic_write_json(self.path(rec.id), rec.model_dump(mode="json", exclude_none=True))
            return rec

    def delete(self, lid: str) -> bool:
        with _LOCK:
            p = self.path(lid)
            if not p.exists():
                return False
            unlink(p)
            return True
