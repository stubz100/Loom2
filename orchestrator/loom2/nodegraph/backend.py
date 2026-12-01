"""K2b (D210, proto03 12): the graph's backend inside the orchestrator. The runner works in a thread (its CPU nodes read and write frames);
what it asks of the product comes back to the event loop: a GPU node is one job on the project's queue — submitted on the loop (the queue
is not thread-safe), awaited there, one at a time behind everything else (rule 10) — and a file it hands over becomes an asset through the
Catalogue (thread-safe), on the Bin's `stage-pass` shelf like the product's own passes, its origin the graph."""
from __future__ import annotations

import asyncio
from pathlib import Path
from typing import Any

from ..origin import JobOrigin

DONE, FAILED = ("done",), ("failed", "cancelled")


class JobFailed(RuntimeError):
    """A node's job ended without a result — the run stops there (a faulted GPU gets nothing more)."""


class InProcessBackend:
    def __init__(self, ws: Any, catalogue: Any, queue: Any, loop: asyncio.AbstractEventLoop, gid: str, poll_s: float = 0.25) -> None:
        self.ws, self.catalogue, self.queue, self.loop, self.gid, self.poll_s = ws, catalogue, queue, loop, gid, poll_s
        self.current_job: str | None = None

    def _origin(self) -> JobOrigin:
        return JobOrigin(suite="stage", surface="graph", ref=self.gid)

    def import_file(self, path: Path) -> dict[str, Any]:
        path = Path(path)
        kind = "video" if path.suffix.lower() in (".mp4", ".webm", ".mov") else "image"
        rec = self.catalogue.ingest_file(path, kind=kind, move=False, suite="stage", lineage_kind="stage-pass", origin=self._origin(),
                                         params={"graph": self.gid})
        rec = self.catalogue.make_thumbs(rec, path)
        return rec.model_dump()

    def asset_path(self, asset_id: str) -> Path:
        rec = self.catalogue.get(asset_id)
        if rec is None:
            raise KeyError(f"no asset {asset_id}")
        return Path(self.ws.path) / rec.path

    def job_record(self, job_id: str) -> dict[str, Any] | None:
        """K3e: a job as the queue keeps it (its recipe as resolved, its drawn seed) — what a starter reads of a performance."""
        j = self.queue.get(job_id)
        return j.model_dump() if j is not None else None

    def asset_record(self, asset_id: str) -> dict[str, Any]:
        """K3a: the Catalogue's record of an asset (its kind, size, length, rate, the params it was made with)."""
        rec = self.catalogue.get(asset_id)
        if rec is None:
            raise KeyError(f"no asset {asset_id}")
        return rec.model_dump()

    async def _run(self, recipe: dict[str, Any]) -> dict[str, Any]:
        job = self.queue.submit(recipe, origin=self._origin())[0]
        await self.queue.flush()
        return await self._wait(job.id, str(recipe.get("kind")))

    async def _wait(self, job_id: str, kind: str = "job") -> dict[str, Any]:
        self.current_job = job_id
        try:
            while True:
                j = self.queue.get(job_id)
                if j is None:
                    raise JobFailed(f"{kind} {job_id} is gone")
                if j.status in DONE:
                    return j.model_dump()
                if j.status in FAILED:
                    raise JobFailed(f"{kind} {job_id} {j.status}: {j.error or 'no reason given'}")
                await asyncio.sleep(self.poll_s)
        finally:
            self.current_job = None

    def wait_job(self, job_id: str) -> dict[str, Any]:
        """K4c-2: a job the node did not submit — the next step of a chain its first job queued (the face's head batches) — awaited."""
        return asyncio.run_coroutine_threadsafe(self._wait(job_id), self.loop).result()

    def run_job(self, recipe: dict[str, Any]) -> dict[str, Any]:
        """From the runner's thread: the job queued and awaited on the loop."""
        return asyncio.run_coroutine_threadsafe(self._run(recipe), self.loop).result()

    def estimate_from_thread(self, recipe: dict[str, Any]) -> dict[str, Any]:
        """K2c: the estimate asked from a planning thread, answered on the loop."""
        async def ask() -> dict[str, Any]:
            return self.estimate(recipe)
        return asyncio.run_coroutine_threadsafe(ask(), self.loop).result()

    def estimate(self, recipe: dict[str, Any]) -> dict[str, Any]:
        """K2c: what the queue says a recipe costs (on the loop's side of things: the queue reads its own history)."""
        from ..recipes import parse_recipe
        return self.queue.estimate(parse_recipe(recipe))
