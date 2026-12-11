"""K2b (D210, proto03 12): the project's graphs — one file each under `graphs/<id>.json`, written through fsio, a revision bumped by every
write. An edit names the revision it was made from (a PUT on an older one is refused: someone else wrote since); a run writes its takes
without asking (it holds the graph while it runs, and the routes refuse an edit meanwhile)."""
from __future__ import annotations

import threading
from pathlib import Path

from ..fsio import atomic_write_json, new_id, plain_name, read_json, unlink
from .model import Graph

_LOCK = threading.RLock()


class RevisionConflict(Exception):
    def __init__(self, have: int, base: int) -> None:
        super().__init__(f"the graph is at revision {have}, the edit was made from {base}")
        self.have, self.base = have, base


class GraphStore:
    def __init__(self, root: Path) -> None:
        self.dir = Path(root) / "graphs"

    def path(self, gid: str) -> Path:
        return self.dir / f"{plain_name(gid)}.json"                  # JF1 (review J2): an id from a request never names a file outside

    def list(self) -> list[Graph]:
        if not self.dir.is_dir():
            return []
        out = []
        for p in sorted(self.dir.glob("grf_*.json")):
            try:
                out.append(Graph.model_validate(read_json(p)))
            except Exception:  # noqa: BLE001 — a record that does not read is left to `get`, which says why
                continue
        return out

    def get(self, gid: str) -> Graph | None:
        p = self.path(gid)
        return Graph.model_validate(read_json(p)) if p.is_file() else None

    def _write(self, g: Graph) -> Graph:
        atomic_write_json(self.path(g.id), g.model_dump(mode="json", exclude_none=True))
        return g

    def create(self, g: Graph | None = None, *, name: str = "a graph") -> Graph:
        with _LOCK:
            g = (g or Graph(id=new_id("grf"), name=name, nodes=[])).model_copy(update={"revision": 1})
            if self.path(g.id).exists():
                g = g.model_copy(update={"id": new_id("grf")})
            return self._write(g)

    def put(self, g: Graph, base: int) -> Graph:
        """The author's edit: refused when the graph moved on since `base`."""
        with _LOCK:
            cur = self.get(g.id)
            if cur is not None and cur.revision != base:
                raise RevisionConflict(cur.revision, base)
            keep = {"copied_from": cur.copied_from} if cur is not None and g.copied_from is None and cur.copied_from else {}   # RS7c: lineage stays
            return self._write(g.model_copy(update={"revision": (cur.revision if cur else 0) + 1, **keep}))

    def save_run(self, g: Graph) -> Graph:
        """A run's takes, as they land: the run holds the graph."""
        with _LOCK:
            cur = self.get(g.id)
            g.revision = (cur.revision if cur else g.revision) + 1
            return self._write(g)

    def delete(self, gid: str) -> bool:
        with _LOCK:
            p = self.path(gid)
            if not p.exists():
                return False
            unlink(p)
            return True
