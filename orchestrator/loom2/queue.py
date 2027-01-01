"""Durable job queue (06 §3b, §7 durability; loom's runner.py rules with the domain stripped): one engine job at
a time, admitted by a VRAM estimate, persisted atomically to `<project>/jobs/queue.json` after every change,
reloaded on restart with running jobs re-queued, warm-group ordering, cancel via `/interrupt`.
"""
from __future__ import annotations

import asyncio
import logging
import shutil
import time
from pathlib import Path
import traceback
from datetime import datetime, timezone
from typing import Any, Literal

from pydantic import BaseModel, ConfigDict, Field

from .catalogue import Catalogue
from .config import AppState
from .engine.client import EngineError, obey_stop
from .engine.follow import EngineFollower, GpuFault, gpu_fault
from .engine.finishers import finisher_for, run_cpu
from .engine.graphs import FOLLOWED, CompileError, estimate_vram_gb, painted_like, recipe_te_id, recipe_weights, ref_load
from .models import registry
from .engine.pipeline import JobCancelled, finalize, plan, quiet_nodes
from .engine.supervisor import EngineSupervisor
from .events import EventHub
from .fsio import StateError, atomic_write_json, free_space_gb, new_id, read_json_or, unlink, utc_now
from .people import plainly
from .recipes import T2I, I2V, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip, Inpaint, Instruct, Render, Segment, StageShot, TTS, TrainLora, ReadPeople, inpaint_model_id, parse_recipe, stage_spec, warm_group
from . import look
from .clay_picture import with_clay, without_clay
from .documents import DocumentStore
from .groups import GroupStore
from .loras import LoraRegistry, check_recipe_loras, publish
from .mentions import resolve_figures, resolve_mentions
from .story import StoryStore, style_of
from . import count, native
from .origin import JobOrigin
from .roster import ROSTER_BY_ID, Roster
from .workspace import Workspace

log = logging.getLogger("loom2.queue")
QUEUE_SCHEMA_VERSION = 2                     # D66: jobs carry `origin` (a version-1 file loads with none)
MAX_WARM_SKIP_S = 600.0


def _age_s(iso: str) -> float:
    try:
        return (datetime.now(timezone.utc) - datetime.fromisoformat(iso)).total_seconds()
    except ValueError:
        return 0.0
JobStatus = Literal["staged", "queued", "running", "done", "failed", "cancelled"]
MIN_FREE_GB = 2.0                            # disk guard: refuse new jobs below this much free space
TERMINAL = {"done", "failed", "cancelled"}


class JobRecord(BaseModel):
    model_config = ConfigDict(json_schema_serialization_defaults_required=True)   # D38: present in every reply → required in the schema
    schema_version: int = QUEUE_SCHEMA_VERSION
    id: str = Field(default_factory=lambda: new_id("job"))
    batch_id: str | None = None
    kind: str
    recipe: dict
    seed: int = 0
    engine: str = "comfyui"
    status: JobStatus = "queued"
    progress: float = 0.0
    progress_text: str = ""
    vram_estimate_gb: float = 0.0
    warm_group: str = ""
    created_at: str = Field(default_factory=utc_now)
    started_at: str | None = None
    finished_at: str | None = None
    wall_s: float | None = None
    result: dict = Field(default_factory=dict)
    error: str | None = None
    log_tail: list[str] = Field(default_factory=list)
    retry_count: int = 0
    resumable: bool = True
    prompt_id: str | None = None
    node_times: dict[str, float] = Field(default_factory=dict)
    variant: str = "full"
    origin: JobOrigin | None = None             # D66: the suite / surface that asked (echoed on events and on the assets it makes)



def model_headroom(recipe: Any, variant: str) -> float | None:
    """D100: the VRAM headroom the job asks the engine for — V17: the largest `engine.vram_headroom_gb` among the models the job loads
    (`plan().weights`: fill_hero runs dev, upscale + refine two models, Reangle and a LayerPass theirs), not the panel's `model_id`;
    None = the engine-wide setting."""
    from .recipes import StageShot, stage_model_id
    ids: set[str] = set()
    try:
        mid = stage_model_id(recipe, variant) if isinstance(recipe, StageShot) else getattr(recipe, "model_id", None)
        if isinstance(mid, str) and mid:
            ids.add(mid)
    except ValueError:
        pass
    try:
        ids |= set(plan(recipe, variant).weights)
    except Exception:  # noqa: BLE001 — a recipe the plan refuses is refused at submit; the panel's model still answers
        pass
    wants = [spec.engine.vram_headroom_gb for mid in ids if (spec := registry.get(mid)) is not None and spec.engine.vram_headroom_gb]
    return max(wants) if wants else None

class JobQueue:
    def __init__(self, ws: Workspace, app: AppState, engine: EngineSupervisor, roster: Roster, catalogue: Catalogue, hub: EventHub) -> None:
        self.documents: DocumentStore | None = None      # set by Services once the project is open (M5 edit jobs)
        self.groups: GroupStore | None = None            # set by Services too (D73: @mentions resolve against the album)
        self.ws, self.app, self.engine, self.roster, self.catalogue, self.hub = ws, app, engine, roster, catalogue, hub
        self.jobs: dict[str, JobRecord] = {}
        self.paused = False
        self._task: asyncio.Task | None = None
        self._loop: asyncio.AbstractEventLoop | None = None        # K: the loop the queue runs on — a submit from a worker thread goes there
        self._wake = asyncio.Event()
        self._running_id: str | None = None
        self._last_group: str | None = None
        self._object_info: dict | None = None
        self._object_info_at: float | None = None
        self.halted: str | None = None           # 2026-11-17: why the queue stopped itself (a GPU fault, a stall) — cleared by Resume
        self.follower = EngineFollower(engine, hub, lambda: self.app.settings, self.halt)     # D64: engine/follow.py
        self._cancel_requested: set[str] = set()
        self._usage_cache: tuple[float, int] | None = None   # V20: the project's asset bytes, as of (monotonic, bytes)
        self._t0 = time.time()
        self._pending: dict | None = None        # D64: the newest queue snapshot waiting for the writer
        try:                                      # LT2 (18 §3a): the project's trained LoRAs, mounted for the engine and known to the slots
            publish(roster, LoraRegistry(ws), Path(app.settings.models_root), (ws.info() or {}).get("id") or ws.path.name)
        except Exception as e:  # noqa: BLE001 — a torn registry never blocks a project
            log.warning("trained LoRAs not published: %s", e)
        self._writer: asyncio.Task | None = None
        self._write_error: OSError | None = None
        self._roster_stamp: tuple | None = None   # D64: the model roots' mtimes at the last scan
        self.resumed_unclean = False
        self.recovery: list[str] = []            # M7: what was quarantined on load (shown as a banner)

    # ---- persistence ------------------------------------------------------------------------------
    def load(self) -> None:
        empty = {"schema_version": QUEUE_SCHEMA_VERSION, "paused": False, "jobs": []}
        try:
            data = read_json_or(self.ws.queue_path, empty)
        except StateError as e:                      # M7: a torn queue.json is quarantined — never fatal, never silently reset
            q = self.ws.queue_path.with_name(f"queue.json.corrupt-{time.strftime('%Y%m%d-%H%M%S')}")
            try:
                self.ws.queue_path.replace(q)
            except OSError:
                q = self.ws.queue_path
            log.error("queue.json unreadable (%s); moved aside as %s", e, q.name)
            self.recovery.append(f"The job queue file was unreadable and was moved aside as {q.name}; jobs that were in flight are lost (their finished outputs are still in the Catalogue).")
            self.paused = True
            data = dict(empty)
        self.paused = bool(data.get("paused")) or bool(self.recovery)          # a quarantined queue file starts paused
        self.halted = data.get("halted") if self.paused else None               # a GPU fault's pause outlives a restart of loom2 (and of the machine)
        for j in data.get("jobs", []):
            try:
                rec = JobRecord.model_validate(j)
            except Exception as e:
                log.warning("dropping unreadable job record: %s", e)
                continue
            if rec.status == "running":
                if rec.resumable and not data.get("clean_shutdown", False):
                    rec.status, rec.progress, rec.prompt_id = "queued", 0.0, None
                    rec.retry_count += 1
                    rec.log_tail.append("re-queued after an unclean shutdown")
                    self.paused = True          # 12 M1 acceptance: relaunch resumes *paused* with the job queued
                    self.resumed_unclean = True
                else:
                    rec.status, rec.error, rec.finished_at = "failed", "interrupted by shutdown", utc_now()
                    self._origin_stopped(rec, "interrupted by shutdown")      # V21: the record waiting on it (a set's face, a variant's clay) lets go
            self.jobs[rec.id] = rec
        self.persist(sync=True)

    def persist(self, clean_shutdown: bool = False, sync: bool = False) -> None:
        """D64: the queue is written off the event loop. The snapshot is taken now (write order is call order); one writer task writes
        the newest snapshot in a thread (`fsio.replace` may retry for ~0.6 s under antivirus locks). Without a running loop, and for the
        shutdown mark and `sync` (the load at start, before any writer exists), the write is synchronous. `await flush()` where the state
        must be on disk before going on."""
        snap = {"schema_version": QUEUE_SCHEMA_VERSION, "paused": self.paused, "halted": self.halted, "clean_shutdown": clean_shutdown, "saved_at": utc_now(),
                "jobs": [j.model_dump() for j in self.jobs.values()]}
        try:
            loop = asyncio.get_running_loop()
        except RuntimeError:
            loop = None
        if loop is None or clean_shutdown or (sync and (self._writer is None or self._writer.done())):
            self._pending = None
            atomic_write_json(self.ws.queue_path, snap)
            return
        self._pending = snap
        if self._writer is None or self._writer.done():
            self._writer = loop.create_task(self._write_pending(), name="loom2-queue-writer")

    async def _write_pending(self) -> None:
        while self._pending is not None:
            snap, self._pending = self._pending, None
            try:
                await asyncio.to_thread(atomic_write_json, self.ws.queue_path, snap)
                self._write_error = None
            except OSError as e:
                self._write_error = e
                log.error("cannot write the queue file: %s", e)

    async def flush(self) -> None:
        """Wait until every persist() so far is on disk; raises the writer's OSError (a full disk) once."""
        while self._writer is not None and not self._writer.done():
            await asyncio.shield(self._writer)
        if self._write_error is not None:
            e, self._write_error = self._write_error, None
            raise e

    # ---- lifecycle --------------------------------------------------------------------------------
    async def start(self) -> None:
        self.load()
        self._reconcile_leftovers()
        self._loop = asyncio.get_running_loop()
        self._task = asyncio.create_task(self._run_loop(), name="loom2-queue")

    JOB_TEMP_PREFIXES = ("assemble", "comp-render", "render", "movie")       # V37: `<temp>/<prefix>-<job>` — the finishers' work folders
    JOB_TEMP_SUBDIRS = ("ai", "lipsync", "tts")                              # and `<temp>/<sub>/<job>` — the crops, the lip-sync and TTS runs
    JOB_TEMP_NAMED = ("mattes", "lead", "passes")                            # review K26: `<temp>/<sub>/…-<job>…` — what a job encoded for its upload
    GRAPHS_KEPT = 200                                                        # D184's graphs as sent: the newest kept for the spikes
    BLOB_AGE_S = 24 * 3600                                                   # review K26: an upload no job names, older than a day, goes at open

    def _sweep_job_temp(self, job_id: str) -> int:
        """V37: the temp folders a job's finisher made go with the job when it fails, is cancelled or was interrupted (a finisher that
        ends well removes its own); never raises."""
        n = 0
        for d in [self.ws.temp_dir / f"{p}-{job_id}" for p in self.JOB_TEMP_PREFIXES] + [self.ws.temp_dir / s / job_id for s in self.JOB_TEMP_SUBDIRS]:
            if d.is_dir():
                shutil.rmtree(d, ignore_errors=True)
                n += 1
        return n + self._sweep_named(job_id)

    def _sweep_named(self, job_id: str) -> int:
        """Review K26: the mattes, lead-ins and pass inputs a job encoded for its upload (named after the job), once it ends."""
        n = 0
        for sub in self.JOB_TEMP_NAMED:
            root = self.ws.temp_dir / sub
            for p in (root.glob(f"*{job_id}*") if root.is_dir() else []):
                try:
                    shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
                    n += 1
                except OSError:
                    pass
        return n

    def _reconcile_k26(self) -> int:
        """Review K26: what nothing swept before — the job-named upload files of jobs no longer live, the graphs as sent beyond the newest
        GRAPHS_KEPT, and uploaded blobs older than a day that no waiting job names. Never raises."""
        import re
        waiting = [j for j in self.jobs.values() if j.status not in TERMINAL]
        live = {j.id for j in waiting}
        named = {str(r.get("blob")) for j in waiting for r in (j.recipe.get("refs") or []) if isinstance(r, dict) and r.get("blob")}
        n = 0
        for sub in self.JOB_TEMP_NAMED:
            root = self.ws.temp_dir / sub
            for p in (list(root.iterdir()) if root.is_dir() else []):
                ids = set(re.findall(r"job_[0-9a-z]+", p.name))
                if ids and not (ids & live):
                    try:
                        shutil.rmtree(p, ignore_errors=True) if p.is_dir() else p.unlink(missing_ok=True)
                        n += 1
                    except OSError:
                        pass
        train = self.ws.temp_dir / "train"                             # a training's saves resume a failed run (LT2): kept while it can be resumed
        for d in (list(train.iterdir()) if train.is_dir() else []):
            j = self.jobs.get(d.name)
            if d.is_dir() and (j is None or j.status in ("done", "cancelled") or (j.status == "failed" and not j.resumable)):
                shutil.rmtree(d, ignore_errors=True)
                n += 1
        graphs = self.ws.queue_path.with_name("graphs")
        try:
            old = sorted((p for p in graphs.glob("*.json") if p.stem not in live), key=lambda p: p.stat().st_mtime)[:-self.GRAPHS_KEPT] if graphs.is_dir() else []
        except OSError:
            old = []
        for p in old:
            unlink(p, missing_ok=True)
            n += 1
        blobs, now = self.ws.temp_dir / "blobs", time.time()
        for p in (list(blobs.iterdir()) if blobs.is_dir() else []):
            try:
                if p.is_file() and p.name not in named and now - p.stat().st_mtime > self.BLOB_AGE_S:
                    p.unlink()
                    n += 1
            except OSError:
                pass
        return n

    def _reconcile_leftovers(self) -> int:
        """B6 (06 §7): engine outputs and crop inputs that belong to no queued or running job — left by a crash or a
        kill — are removed when the project opens. Jobs that were running were re-queued by load() and render again.
        V37: the finishers' work folders too (`_sweep_job_temp`'s places)."""
        live = {j.id for j in self.jobs.values() if j.status in ("queued", "running")}
        removed = 0
        out = self.app.state_dir / "engine_out" / "loom2"
        if out.is_dir():
            for p in out.iterdir():
                if p.is_file() and not any(p.name.startswith(j) for j in live):
                    unlink(p, missing_ok=True)
                    removed += 1
        for sub in self.JOB_TEMP_SUBDIRS:
            root = self.ws.temp_dir / sub
            if root.is_dir():
                for d in root.iterdir():
                    if d.is_dir() and d.name not in live:
                        shutil.rmtree(d, ignore_errors=True)
                        removed += 1
        for prefix in self.JOB_TEMP_PREFIXES:
            for d in self.ws.temp_dir.glob(f"{prefix}-job_*") if self.ws.temp_dir.is_dir() else []:
                if d.is_dir() and d.name[len(prefix) + 1:] not in live:
                    shutil.rmtree(d, ignore_errors=True)
                    removed += 1
        removed += self._reconcile_k26()
        if removed:
            log.info("reconciled %d leftover engine file(s) from earlier runs", removed)
        return removed

    async def stop(self) -> None:
        running = self.jobs.get(self._running_id or "")      # B2: read before the cancelled task's `finally` clears it
        if running is not None and running.status == "running" and not running.resumable:
            was_paused, self.paused = self.paused, True        # C8: the engine is done; the move-in / paste-back / proxy encode is
            t0 = time.time()                                   # seconds of local work — let it finish rather than render twice
            while running.status == "running" and time.time() - t0 < 30.0:
                await asyncio.sleep(0.05)
            self.paused = was_paused
        if self._task:
            self._task.cancel()
            try:
                await self._task
            except (asyncio.CancelledError, Exception):
                pass
            self._task = None
        self.follower.stop()
        if running and running.status == "running":
            if not running.resumable:                        # C8: outputs may be half written — never render this one again
                running.status, running.error, running.finished_at = "failed", "interrupted while its outputs were being written", utc_now()
                self.catalogue.record_job(running.model_dump())
                self._origin_stopped(running, running.error)     # V21: every terminal transition runs the hook
            else:
                submitted = running.prompt_id is not None
                running.status = "queued"           # a clean shutdown re-queues the interrupted job explicitly
                running.progress, running.prompt_id, running.progress_text = 0.0, None, ""
                running.log_tail.append("re-queued by a clean shutdown")
                if submitted:                       # the engine is still rendering it: stop that work now
                    try:
                        await asyncio.wait_for(self.engine.client.interrupt(), 5.0)
                    except Exception:
                        pass
            self.hub.broadcast("job.updated", running.model_dump())
        try:
            await self.flush()
        except OSError:
            pass
        self.persist(clean_shutdown=True)

    def resolve_mentions(self, recipe: Any) -> Any:
        """D73: a T2I recipe's unresolved @mentions turned into references (mentions.py) and, D85, its Story style stamped (story.py);
        other recipes unchanged. The same resolution runs for a preview and a submit (T8: display == reality). D93 (C8): a StageShot's figures
        bound to characters bring their references within the method's room (resolve_figures)."""
        if isinstance(recipe, StageShot):
            from .mentions import stage_place_ref
            from .recipes import stage_model_id
            story = StoryStore(self.ws) if self.ws else None
            recipe = stage_place_ref(recipe, self.ws, self.catalogue, story)       # D186 follow-up: the scene's place leads a clay still's deck
            if not recipe.mentions:
                return recipe
            try:
                spec = registry.get(stage_model_id(recipe, self.app.settings.variant))   # D186: the picked model's room, not the method default's
            except ValueError:
                spec = stage_spec(recipe.method, self.app.settings.variant)
            room = 1 if recipe.method == "refcontrol" else max(0, (spec.inputs.refs_max if spec else 1) - 1)
            return resolve_figures(recipe, self.groups, self.catalogue, room, story)
        if isinstance(recipe, Inpaint) and any(m.revision is None for m in recipe.mentions):   # D295 (2e): @Mara in the words of a masked change
            spec = registry.get(inpaint_model_id(recipe, self.app.settings.variant))
            room = 0 if spec is None or recipe.mode == "quick_remove" else spec.inputs.refs_max if spec.graph in registry.FLUX_GRAPHS else max(0, spec.inputs.refs_max - 1) if spec.recipes.control else 0   # D305: 2.1 has the picture itself as its first
            return resolve_mentions(recipe, self.groups, self.catalogue, room, StoryStore(self.ws), self.roster)
        if isinstance(recipe, Instruct) and any(m.revision is None for m in recipe.mentions):   # D305: and in a change by words, behind the picture itself
            spec = registry.get(recipe.model_id)
            return resolve_mentions(recipe, self.groups, self.catalogue, max(0, (spec.inputs.refs_max if spec else 0) - 1), StoryStore(self.ws), self.roster)
        if not isinstance(recipe, T2I):
            return recipe
        recipe = look.without_look(without_clay(recipe))
        spec = registry.get(recipe.model_id)
        style = style_of(recipe, StoryStore(self.ws) if self.ws else None)
        if recipe.mentions:
            room = (spec.inputs.refs_max if spec else 0) - (1 if recipe.clay is not None and recipe.clay.way == "guide" else 0)   # D295 (2f): the clay takes a place
            room -= look.takes(recipe, style, spec, self.catalogue)                              # 2g: the look's pictures keep theirs
            recipe = resolve_mentions(recipe, self.groups, self.catalogue, max(0, room), StoryStore(self.ws), self.roster)   # LT3: the version's LoRA rides along
        recipe = with_clay(recipe)
        return look.resolve(recipe, style, spec, self.catalogue, self.roster, self.app.settings.variant) if style is not None else recipe

    # ---- API --------------------------------------------------------------------------------------
    def check(self, recipe_data: dict) -> None:
        """D115: what `submit` would refuse (the recipe's shape, its models, its plan), without queueing anything — a batch checks every
        item first, so a refused item leaves no job behind."""
        recipe = parse_recipe(recipe_data)
        self._validate_models(recipe)
        recipe = self.resolve_mentions(recipe)                # V3: a bad mention and the disk guard refuse here too — the batch's promise
        self._clay_there(recipe)
        plan(recipe, self.app.settings.variant)
        self._disk_guard()

    def _clay_there(self, recipe: Any) -> None:
        """D295 (2f): a picture made over the clay needs that clay picture; a preview does not."""
        if isinstance(recipe, T2I) and recipe.clay is not None:
            a = self.catalogue.get(recipe.clay.asset_id) if recipe.clay.asset_id else None
            if a is None or a.kind != "image":
                raise ValueError("the clay picture is not in the project — draw it again" if recipe.clay.asset_id else "the clay picture has not been drawn yet")

    def live_take_ids(self) -> set[str]:
        """K: the take folders of the face / lip-sync passes queued, staged or running (finals.sweep_unfinished leaves them)."""
        out: set[str] = set()
        for j in self.jobs.values():
            step = (j.recipe or {}).get("step") if j.status in ("queued", "staged", "running") and (j.recipe or {}).get("kind") == "layer_pass" else None
            if isinstance(step, dict) and step.get("take_id"):
                out.add(str(step["take_id"]))
        return out

    def submit(self, recipe_data: dict, stage: bool = False, origin: JobOrigin | None = None, batch_id: str | None = None) -> list[JobRecord]:
        """`batch_id`: join an existing batch (17 §3b Expand: one job per coverage cell, one batch) instead of making one per multi-seed submit.
        K (AGENTS rule 3, V22): the queue is the loop's — a route's or a finisher's worker thread (asyncio.to_thread) hands the submit to the
        loop and waits for its jobs (it mutated `jobs` while the loop's `persist()` iterated them, and wrote queue.json beside the writer)."""
        loop = self._loop
        if loop is not None and not loop.is_closed():
            try:
                here = asyncio.get_running_loop()
            except RuntimeError:
                here = None
            if here is not loop:
                async def on_loop() -> list[JobRecord]:
                    return self._submit(recipe_data, stage, origin, batch_id)
                return asyncio.run_coroutine_threadsafe(on_loop(), loop).result()
        return self._submit(recipe_data, stage, origin, batch_id)

    def _submit(self, recipe_data: dict, stage: bool, origin: JobOrigin | None, batch_id: str | None) -> list[JobRecord]:
        recipe = parse_recipe(recipe_data)
        self._validate_models(recipe)
        recipe = self.resolve_mentions(recipe)                # D73: @mentions → references, stamped before the job record is written
        self._clay_there(recipe)
        plan(recipe, self.app.settings.variant)          # D65: a size off the grid (size_policy error), a bad sampler … → 422 here
        self._disk_guard()
        seeds = getattr(recipe, "seeds", None) or [0]
        batch_id = batch_id or (new_id("bat") if len(seeds) > 1 else None)
        out: list[JobRecord] = []
        for seed in seeds:
            seed = int(seed) if int(seed) > 0 else int(time.time_ns() % (2**32))
            rec = JobRecord(kind=recipe.kind, recipe=recipe.model_dump(), seed=seed, batch_id=batch_id, status="staged" if stage else "queued",
                            vram_estimate_gb=estimate_vram_gb(recipe, self.app.settings.variant), warm_group=warm_group(recipe, self.app.settings.variant),
                            variant=self.app.settings.variant, origin=origin)
            if rec.vram_estimate_gb > self.app.settings.vram_budget_gb:
                rec.status, rec.error, rec.finished_at = "failed", f"VRAM estimate {rec.vram_estimate_gb} GB exceeds the budget {self.app.settings.vram_budget_gb} GB", utc_now()
                self.catalogue.record_job(rec.model_dump())                 # C16: a refused job is still a job in the index
                self._origin_stopped(rec, rec.error or "refused")            # V21: every terminal transition runs the hook
            self.jobs[rec.id] = rec
            out.append(rec)
            self.hub.broadcast("job.created", rec.model_dump())
        self.persist()
        self._wake.set()
        return out

    async def cancel(self, job_id: str) -> bool:
        rec = self.jobs.get(job_id)
        if rec is None or rec.status in TERMINAL:
            return False
        if rec.status == "running":
            self._cancel_requested.add(job_id)
            if rec.prompt_id:                   # B5: before submission there is nothing to interrupt; _run_one checks the flag
                try:
                    await self.engine.client.interrupt(rec.prompt_id)     # K86: off the pending queue too
                except Exception as e:
                    log.warning("interrupt failed: %s", e)
            return True
        rec.status, rec.finished_at = "cancelled", utc_now()
        self.persist()
        self.hub.broadcast("job.updated", rec.model_dump())
        self._origin_stopped(rec, "cancelled")
        return True

    def requeue(self, job_id: str) -> JobRecord:
        """LT2: a failed job that can continue (a killed trainer resumes from its newest save) goes back to the queue."""
        rec = self.jobs.get(job_id)
        if rec is None:
            raise KeyError(job_id)
        if rec.status != "failed" or not rec.resumable:
            raise ValueError(f"job {job_id} is {rec.status}" + ("" if rec.resumable else " and cannot be resumed"))
        rec.status, rec.error, rec.finished_at, rec.started_at, rec.progress, rec.progress_text = "queued", None, None, None, 0.0, ""
        rec.retry_count += 1
        self.persist()
        self.hub.broadcast("job.updated", rec.model_dump())
        self._wake.set()
        return rec

    def job_live(self, job_id: str | None) -> bool:
        """V21: whether the job a record waits on is still ahead or running; a marker naming a job that is gone or over is stale, not busy."""
        rec = self.jobs.get(job_id or "")
        return rec is not None and rec.status not in TERMINAL

    def release(self, job_id: str | None = None) -> list[JobRecord]:
        """Staged → queued (one job, or every staged job when no id is given) — 09 §3 'Stage' for overnight runs."""
        out = []
        for rec in self.jobs.values():
            if rec.status == "staged" and (job_id is None or rec.id == job_id):
                rec.status = "queued"
                out.append(rec)
                self.hub.broadcast("job.updated", rec.model_dump())
        if out:
            self.persist()
            self._wake.set()
        return out

    def timing_history(self) -> list[dict]:
        rows = []
        for j in self.jobs.values():
            if j.status == "done" and j.wall_s and j.kind == "t2i":
                comp = j.result.get("compiled") or {}
                rows.append({"model_id": j.recipe.get("model_id"), "px": (comp.get("width") or 0) * (comp.get("height") or 0), "steps": comp.get("steps"), "wall_s": j.wall_s,
                             "held": (comp.get("clay") or {}).get("way") == "held",
                             "ref_load": ref_load(int(comp.get("refs") or 0), int(j.recipe.get("ref_max_px", 1024)))})   # F27: references count
            elif j.status == "done" and j.wall_s and j.kind == "inpaint" and j.recipe.get("mode") not in ("remove", "quick_remove"):
                rows.append({**painted_like(Inpaint.model_construct(**j.recipe), self.app.settings.variant), "wall_s": j.wall_s})
        return rows

    def estimate(self, recipe: Any) -> dict:
        p = plan(recipe, self.app.settings.variant, self.timing_history())
        est, vram = dict(p.estimate), p.vram_gb
        budget = self.app.settings.vram_budget_gb
        est.update({"vram_gb": vram, "vram_budget_gb": budget, "vram_fit": "ok" if vram <= budget * 0.85 else "tight" if vram <= budget else "over"})
        return est

    def delete(self, job_id: str) -> bool:
        rec = self.jobs.get(job_id)
        if rec is None or rec.status not in TERMINAL:
            return False
        del self.jobs[job_id]
        self.persist()
        self.hub.broadcast("job.deleted", {"id": job_id})
        return True

    def pause(self) -> None:
        self.paused = True
        self.persist()
        self.hub.broadcast("queue.state", self.state())

    def halt(self, reason: str) -> None:
        """The queue stops itself: a GPU fault or a stalled engine (the engine already stopped). Nothing more runs until the author resumes."""
        self.paused, self.halted = True, reason
        self.persist()
        self.hub.broadcast("queue.state", self.state())

    def unpause(self) -> None:
        self.paused, self.halted = False, None
        self.persist()
        self.hub.broadcast("queue.state", self.state())
        self._wake.set()

    def get(self, job_id: str) -> JobRecord | None:
        return self.jobs.get(job_id)

    def list(self, status: str | None = None) -> list[dict]:
        """The newest first. A job's time is kept to the second: of two of the same second the one made later comes first as well."""
        rows = [j.model_dump() for j in reversed(self.jobs.values()) if not status or j.status == status]
        return sorted(rows, key=lambda j: j["created_at"], reverse=True)

    def counts(self) -> dict:
        c: dict[str, int] = {}
        for j in self.jobs.values():
            c[j.status] = c.get(j.status, 0) + 1
        return c

    def state(self) -> dict:
        return {"paused": self.paused, "halted": self.halted, "running": self._running_id, "counts": self.counts(), "last_warm_group": self._last_group,
                "resumed_unclean": self.resumed_unclean, "recovery": list(self.recovery) + list(getattr(self.catalogue, "recovery", []) or [])}

    def _check_extend(self, recipe: Any, spec: Any) -> None:
        """D88 XE: the clip exists, it is this model's, the lead is the model's (LTX 9, Wan 1)."""
        from .clips import ClipStore
        if spec.recipes.extend_lead is None:
            raise ValueError(f"{spec.label} does not continue clips")
        ext = recipe.extend_from
        prev = ClipStore(self.ws).get(ext.clip_id)
        if prev is None:
            raise ValueError(f"the clip to extend ({ext.clip_id}) is not in the project")
        if prev.model_id != recipe.model_id:
            raise ValueError(f"a continuation runs on the clip's own model ({prev.model_id}); this job names {recipe.model_id}")
        if ext.lead != spec.recipes.extend_lead:
            raise ValueError(f"{spec.label} continues from the last {spec.recipes.extend_lead} frame(s), not {ext.lead}")
        if prev.frames < ext.lead:
            raise ValueError(f"the clip has {prev.frames} frames; the lead-in needs {ext.lead}")
        if recipe.end_asset or recipe.guide:
            raise ValueError("a continuation takes no end frame and no pass guide (experimental)")

    def _check_lipsync(self, recipe: Any, spec: Any) -> None:
        """D88 XL: the line is an audio asset, in a language the encoder hears, inside one window; one image, nothing else."""
        if not recipe.audio:
            raise ValueError(f"{spec.label} follows a spoken line — voice the line first (Flow · 🎙), then lip-sync it")
        if recipe.end_asset or recipe.beats or recipe.guide or recipe.extend_from:
            raise ValueError(f"{spec.label} takes one image and one line — no end frame, beats, guide or extension")
        a = self.catalogue.get(recipe.audio.asset_id)
        if a is None or a.kind != "audio":
            raise ValueError(f"the line ({recipe.audio.asset_id}) is not an audio asset in the Catalogue")
        lang = (a.params or {}).get("language")
        if lang and spec.recipes.lipsync_languages and lang not in spec.recipes.lipsync_languages:
            raise ValueError(f"{spec.label} hears {' / '.join(spec.recipes.lipsync_languages)} only (E18); this line is {lang}")
        cap = (spec.geometry.frames or 77) / float(spec.geometry.fps or 16)
        if a.duration_s and a.duration_s > cap + 0.05:
            raise ValueError(f"the line is {a.duration_s:.1f} s; {spec.label} makes one window of {cap:.1f} s (experimental) — split the line")

    def _check_references(self, recipe: Any, spec: Any) -> None:
        """D278 (KY7): one to `references` pictures, each an image of the Catalogue, and nothing the model has no place for."""
        if not recipe.references:
            raise ValueError(f"{spec.label} makes a clip from reference pictures — give it at least one")
        if len(recipe.references) > spec.recipes.references:
            raise ValueError(f"{spec.label} reads up to {spec.recipes.references} pictures, not {len(recipe.references)}")
        if recipe.start_asset or recipe.end_asset or recipe.beats or recipe.guide or recipe.extend_from or recipe.audio or recipe.camera:
            raise ValueError(f"{spec.label} takes reference pictures alone — no start or end picture, keys, guide, extension, line or camera move")
        for i, r in enumerate(recipe.references, 1):
            a = self.catalogue.get(r.asset_id)
            if a is None or a.kind != "image":
                raise ValueError(f"picture {i} ({r.asset_id}) is {'gone from the Bin' if a is None else f'a {a.kind}, not a picture'}")

    def _check_animate(self, recipe: Any, spec: Any) -> None:
        """CN4: Animate performs the Stage's pose sequence with the start image as the character — one figure per pass (E19's two small
        runners came back as hands over a face), no end frame, no beats."""
        if not recipe.guide or recipe.guide.kind != "pose":
            raise ValueError(f"{spec.label} performs the Stage's pose sequence — render the pose sequence (Shot tab · guide Pose) first")
        if recipe.end_asset or recipe.beats:
            raise ValueError(f"{spec.label} takes one reference image — no end frame, no beats")
        g = self.catalogue.get(recipe.guide.asset_id)
        if g is None or g.kind != "video":
            raise ValueError(f"the pose sequence ({recipe.guide.asset_id}) is missing from the Catalogue — render it again")
        kp = (g.params or {}).get("keypoints") or []
        most = max((len(f) for f in kp if isinstance(f, list)), default=0)
        cap = spec.recipes.guide_figures
        if cap and most > cap and recipe.start_fit != "crop":                # S3b: from the clip's own first picture several follow it (S0 (c): two)
            raise ValueError(f"the pose sequence holds {most} figures; {spec.label} performs one character per pass (E19) — keep one figure in the camera, "
                             "or use the IC-LoRA method")

    def _validate_models(self, recipe: Any) -> None:
        """B11: an unknown roster id fails at submission (HTTP 422), not minutes later after the engine has started.
        C3 (D26): under the `open` variant every weight the recipe would load must carry the `open` tag — the UI hides them, the
        queue is the gate."""
        if isinstance(recipe, Inpaint) and (recipe.mode == "quick_remove" or recipe.prefill) and not native.available():
            # R9: a missing native extension is refused at submission (HTTP 422), not when the job runs
            what = "Quick Remove" if recipe.mode == "quick_remove" else "the content-aware pre-fill"
            raise ValueError(f"{what} needs the native extension (uv sync --project orchestrator --extra native)")
        if isinstance(recipe, FilmClip):                                     # D287: the film, and the stretch of it
            from .film_clip import validate_film_clip
            validate_film_clip(self, recipe)
        if (isinstance(recipe, Inpaint) and recipe.mode == "quick_remove") or isinstance(recipe, (Render, AssembleFinal, CompRender, FramesOpen, FramesWords, FilmClip)):
            return                       # R3 / P17 / D111 / AE1: CPU only — no model is loaded, so neither the roster nor the open-variant gate applies
        if isinstance(recipe, TTS):                                          # CN2 (19 §3b): the venv, the voice record, the tier, the language, the lines
            from .voices import validate_tts
            validate_tts(self, recipe)
            return
        if isinstance(recipe, StageShot):
            from .recipes import stage_model_id
            main = stage_model_id(recipe, self.app.settings.variant)       # D186: the Still's pick resolved here — one the method cannot run is refused by name
        elif isinstance(recipe, Segment):
            from .recipes import segment_model_id
            main = segment_model_id(recipe)                               # K5: the mode's model, not the recipe's default matte
        else:
            main = recipe.model_id
        for mid in [main, *([recipe.te_id] if getattr(recipe, "te_id", None) else [])]:
            if mid not in ROSTER_BY_ID:
                raise ValueError(f"unknown model id {mid!r}")
        check_recipe_loras(self.roster, recipe, self.app.settings.variant)   # LT1 (18 §3b): the slots' fit, by the model that will run
        if isinstance(recipe, TrainLora):                                   # LT2 (18 §3c): the base, the venv, the version's references
            from .trainer import validate_train
            validate_train(self, recipe)
            return
        spec = registry.get(main)
        if spec is not None and registry.unconfirmed(spec, self.app.settings):   # D193: H3 only after Settings' licence confirmation
            raise ValueError(f"{spec.label} is offered once Settings › Licences confirms its licence (D17, D192)")
        if isinstance(recipe, T2I) and (spec is None or not spec.recipes.t2i):
            raise ValueError(f"no t2i preset for {recipe.model_id!r}")
        if getattr(recipe, "te_id", None):
            try:
                recipe_te_id(recipe, self.app.settings.variant)          # the encoder must pair with the model (TE_ALTERNATES)
            except CompileError as e:
                raise ValueError(str(e))
        if isinstance(recipe, I2V) and spec is not None and spec.recipes.lipsync:   # D88 XL (experimental): one image, one English line, one window
            self._check_lipsync(recipe, spec)
        elif isinstance(recipe, I2V) and spec is not None and spec.recipes.animate:   # CN4 (19 §3d, E19): the pose pass, one figure
            self._check_animate(recipe, spec)
        elif isinstance(recipe, I2V) and spec is not None and spec.recipes.references:   # D278 (KY7): pictures of who and what, no start picture
            self._check_references(recipe, spec)
        elif isinstance(recipe, I2V):
            if recipe.references:
                raise ValueError(f"{spec.label if spec else recipe.model_id} takes no reference pictures — that is a model of its own ({', '.join(s.label for s in registry.reference_specs()) or 'none in this build'})")
            if spec is not None and spec.recipes.follows and (recipe.guide.kind not in spec.recipes.follows if recipe.guide else not spec.recipes.i2v):   # S3b
                raise ValueError(f"{spec.label} does not follow the clay's {FOLLOWED[recipe.guide.kind]}" if recipe.guide else f"{spec.label} makes a clip along a drawing of the clay: give it one")
            if spec is None or not (spec.recipes.i2v or spec.recipes.follows):
                raise ValueError(f"{recipe.model_id!r} is not an image-to-video model ({registry.video_names()})")   # review K85
            if recipe.audio:
                raise ValueError(f"{spec.label} does not follow audio — lip-sync is the S2V model's")
            if recipe.extend_from:                                         # D88 XE (experimental)
                self._check_extend(recipe, spec)
            if recipe.beats and not spec.recipes.beats:
                raise ValueError(f"keyframe beats need a model that takes them ({', '.join(s.label for s in registry.video_specs() if s.recipes.beats)}); {spec.label} takes a start and an end frame")
        variant = self.app.settings.variant
        if variant == "open":
            for mid in recipe_weights(recipe, variant):
                entry = ROSTER_BY_ID.get(mid)
                if entry is not None and "open" not in entry.variants:
                    raise ValueError(f"{mid!r} ({entry.license}) is not part of the open variant (D26)")

    def _disk_guard(self) -> None:
        """03 §6 / 06 §4: refuse new work before the engine starts when the work disk is nearly full or the project is over
        its size cap — a clear 422 at submission instead of a torn output half-way through a clip."""
        free = free_space_gb(self.ws.path)
        if free < MIN_FREE_GB:
            raise ValueError(f"disk guard: only {free:.1f} GB free on the project drive (minimum {MIN_FREE_GB:g} GB) — free space or move the project")
        cap = float((self.ws.info() or {}).get("size_cap_gb") or 0)
        if cap:
            now = time.monotonic()
            if self._usage_cache is None or now - self._usage_cache[0] > 5.0:    # V20: one SQLite sum per few seconds, not per submit on the loop
                self._usage_cache = (now, self.catalogue.usage_bytes())
            used = self._usage_cache[1] / 2**30
            if used > cap:
                raise ValueError(f"disk guard: the project holds {used:.1f} GB of assets, over its {cap:g} GB cap — empty the trash or raise the cap in project.json")

    # ---- scheduling -------------------------------------------------------------------------------
    def _next(self) -> JobRecord | None:
        queued = [j for j in self.jobs.values() if j.status == "queued"]
        if not queued:
            return None
        queued.sort(key=lambda j: j.created_at)
        oldest = queued[0]
        same = [j for j in queued if j.warm_group == self._last_group]
        if same and same[0] is not oldest and _age_s(oldest.created_at) > MAX_WARM_SKIP_S:
            return oldest                      # B11: warm-group affinity never starves another model for more than 10 min
        return same[0] if same else oldest

    async def _run_loop(self) -> None:
        while True:
            obey_stop()                                 # a stop lost inside a job must not end in a wait nobody ends: loom2 would hang while closing
            try:
                job = None if self.paused else self._next()
                if job is None:
                    self._wake.clear()
                    try:
                        await asyncio.wait_for(self._wake.wait(), timeout=2.0)
                    except asyncio.TimeoutError:
                        pass
                    continue
                await self._run_one(job)
            except asyncio.CancelledError:
                raise
            except Exception as e:  # the loop must survive anything a job does
                log.error("queue loop error: %s\n%s", e, traceback.format_exc())
                await asyncio.sleep(1.0)

    def engine_enum(self, cls: str, key: str) -> list[str] | None:
        """An input's enum from the last `/object_info` the engine answered (None before the first job)."""
        try:
            spec = (self._object_info or {})[cls]["input"]["required"][key]
            return list(spec[0]) if isinstance(spec[0], list) else None
        except (KeyError, TypeError, IndexError):
            return None

    async def object_info_fresh(self) -> dict:
        if self._object_info is None or (self.engine.started_at and (self._object_info_at or 0) < self.engine.started_at):
            self._object_info = await self.engine.client.object_info()
            self._object_info_at = time.time()
        return self._object_info

    async def object_info_refresh(self) -> dict:
        """After uploads: the new names appear in LoadImage's enum only after a refresh (E8)."""
        self._object_info = await self.engine.client.object_info()
        self._object_info_at = time.time()
        return self._object_info

    def object_info_cached(self) -> dict | None:
        """The engine's last answer, for /recipes/preview's contract check (None before the first job)."""
        return self._object_info

    def _fail(self, job: JobRecord, msg: str) -> None:
        job.status, job.error, job.finished_at = "failed", msg, utc_now()
        job.wall_s = round(time.time() - self._t0, 1) if hasattr(self, "_t0") else None
        job.log_tail.append(msg)
        self.catalogue.record_job(job.model_dump())
        self.persist()
        self.hub.broadcast("job.updated", job.model_dump())
        self._origin_stopped(job, msg)

    def _origin_stopped(self, job: JobRecord, msg: str) -> None:
        """CW1: a job some record waits on failed or was cancelled — an idea variant's clay step says so; CW6: a set's face waits for the next
        Fill (never raises). V37: the job's temp folders go with it."""
        from .ideas import IDEA_CLAY_SURFACE, clay_failed
        from .place_sets import SET_FILL_SURFACE, fill_failed
        self._sweep_job_temp(job.id)
        if job.origin is not None and job.origin.surface == IDEA_CLAY_SURFACE:
            clay_failed(self, job, msg)
        if job.origin is not None and job.origin.surface == SET_FILL_SURFACE:
            fill_failed(self, job, msg)
        if job.origin is not None and job.origin.surface == "place_thing_model":   # D180: a built set's thing waits for no model now
            from .place_things import model_failed
            model_failed(self, job)
        if job.origin is not None and job.origin.surface == "place_things_clean":   # D180: the set picture is not being cleaned now
            from .place_things import clean_failed
            p = clean_failed(self, job)
            if p is not None:
                self.hub.broadcast("story.changed", {"kind": "profile", "id": p.id, "revision": p.revision})
        if job.kind == "t2i" and (job.recipe or {}).get("count_after") and job.batch_id:   # D295 (2f): the last of a batch stopped — the ones before it are counted
            try:
                if (nxt := count.follow(self, job, T2I.model_validate(job.recipe))) is not None:
                    self.submit(nxt["recipe"], origin=nxt["origin"])
            except ValueError as e:
                log.warning("the people are not counted: %s", e)

    def _finish_cancelled(self, job: JobRecord) -> None:
        self._cancel_requested.discard(job.id)
        job.status, job.finished_at, job.error = "cancelled", utc_now(), None
        job.wall_s = round(time.time() - self._t0, 1)
        self.catalogue.record_job(job.model_dump())
        self.persist()
        self.hub.broadcast("job.updated", job.model_dump())
        self._origin_stopped(job, "cancelled")

    def _cancelled(self, job: JobRecord) -> bool:
        """B5: a cancel that arrived while the job was still preparing (engine start, uploads, region crop)."""
        if job.id in self._cancel_requested:
            self._finish_cancelled(job)
            return True
        return False

    def _cleanup_job_files(self, job: JobRecord) -> None:
        """B6: the engine's files for this job (prefix `loom2/<job_id>`) and the job's crop inputs are transient."""
        try:
            out = self.app.state_dir / "engine_out" / "loom2"
            if out.is_dir():
                for p in out.glob(f"{job.id}*"):
                    unlink(p, missing_ok=True)
            tmp = self.ws.temp_dir / "ai" / job.id
            if tmp.is_dir():
                shutil.rmtree(tmp, ignore_errors=True)
            self._sweep_named(job.id)                                    # review K26: its mattes / lead-in / pass inputs too
        except OSError as e:  # noqa: BLE001
            log.debug("cleanup after %s: %s", job.id, e)

    async def _gpu_fault(self, job: JobRecord) -> None:
        """2026-11-17: the GPU faulted under this job (or the engine died under it). Nothing more may be sent to that engine — the next job
        took the machine down — so it is stopped (never restarted here), this job fails and the queue halts until the author resumes."""
        what = "the engine died" if (job.error or "").startswith("engine process died") else "GPU fault"
        log.error("job %s: %s (%s) — stopping the engine and halting the queue", job.id, what, job.error)
        done = await self.follower.stop_engine()
        self._fail(job, f"{what}: {job.error} — {done}; queue paused")
        self.halt(f"{what[0].upper()}{what[1:]} — {done.split(' — ')[0]}")

    def _engine_unavailable(self, job: JobRecord, why: str) -> None:
        """C2: the engine failed to launch — that is the engine's problem, not this job's. The job goes back to queued, the queue
        pauses and the banners say why, instead of every queued job failing in turn, a health timeout each."""
        log.error("job %s: %s — pausing the queue", job.id, why)
        job.status, job.started_at, job.progress, job.progress_text = "queued", None, 0.0, ""
        job.log_tail.append(why)
        self.paused = True
        self.persist()
        self.hub.broadcast("job.updated", job.model_dump())
        self.hub.broadcast("queue.state", self.state())

    # ---- helpers the pipeline and the finishers call (D64) ------------------------------------------
    def wall_s(self) -> float:
        return round(time.time() - self._t0, 1)

    def progress(self, job: JobRecord, text: str) -> None:
        job.progress_text = text
        self.hub.broadcast("job.updated", job.model_dump())

    def check_cancel(self, job: JobRecord) -> None:
        """B5: a cancel that arrived while the job was preparing ends it here."""
        obey_stop()
        if job.id in self._cancel_requested:
            raise JobCancelled(job.id)

    async def irreversible(self, job: JobRecord) -> None:
        """C8: from here the job's work must never run twice — on disk before its outputs are written."""
        job.resumable = False
        self.persist()
        await self.flush()

    def side(self, coro: Any) -> None:
        tasks: set = getattr(self, "_side_tasks", None) or set()
        self._side_tasks = tasks
        t = asyncio.get_running_loop().create_task(coro)
        tasks.add(t)
        t.add_done_callback(tasks.discard)

    def _complete(self, job: JobRecord, engine: bool = True) -> None:
        """The one completion tail (D64): done fields, the index, the queue file, the event, the warm group. U2e (G1): the job's assets
        that no page took land in their owner's home in the Bin."""
        if self.groups is not None and self.ws is not None and job.result.get("asset_ids"):
            try:
                from .bins import land
                h = land(self.groups, self.ws, job.origin, [str(a) for a in job.result["asset_ids"]])
                if h is not None:
                    self.hub.broadcast("group.changed", {"ids": [h.id]})
            except Exception as e:  # noqa: BLE001 — a home that cannot be written leaves the assets unplaced; the job is done all the same
                job.log_tail.append(f"assets not placed in their home: {e}")
        job.status, job.finished_at, job.progress, job.progress_text = "done", utc_now(), 1.0, "done"
        job.wall_s = self.wall_s()
        self.catalogue.record_job(job.model_dump())
        self.persist()
        self.hub.broadcast("job.updated", job.model_dump())
        if engine:
            self.engine.jobs_since_start += 1
            self._last_group = job.warm_group

    async def _vram_check(self, job: JobRecord) -> None:
        """D69: a GPU job admitted while the engine has less free VRAM than its reserve + 1 GB tells the UI to release what it keeps on the
        GPU while hidden (the Edit canvas kept alive for a fast switch-back). Advisory: a failed probe changes nothing."""
        try:
            stats = await asyncio.wait_for(self.engine.client.system_stats(), 5.0)
            dev = (stats.get("devices") or [{}])[0]
            free = float(dev.get("vram_free", 0)) / 2**30
        except Exception:  # noqa: BLE001
            return
        threshold = float(getattr(self.app.settings.engine, "reserve_vram_gb", 1.5) or 0) + 1.0
        if free < threshold:
            log.info("job %s: engine free VRAM %.2f GB < %.2f GB — asking the UI to release hidden GPU stages", job.id, free, threshold)
            self.hub.broadcast("engine.vram_pressure", {"job_id": job.id, "free_gb": round(free, 2), "threshold_gb": round(threshold, 2)})

    async def _outputs_after_success(self, job: JobRecord, text: bool = False) -> list[dict]:
        """V18: the prompt's outputs from `/history` — ComfyUI writes the history after its `execution_success` event, so one read could
        miss it (the job failed non-resumable, its outputs deleted); read again a few times, briefly."""
        files: list[dict] = []
        for attempt in range(6):
            try:
                hist = await self.engine.client.history(job.prompt_id)
            except Exception as e:  # noqa: BLE001
                log.warning("job %s: /history read failed (%s), trying again", job.id, e)
                hist = None
            files = self.follower.outputs(hist, text=text)
            if files:
                return files
            await asyncio.sleep(0.25 * (attempt + 1))
        return files

    async def _scan_roster(self) -> None:
        """D64: the model trees are walked at the first job and whenever a root's mtime changed (a fetch, a delete), not per job."""
        def stamp_now() -> tuple:
            out = []
            for root in [self.roster.models_root, *self.roster.mounted]:     # a weight lands in a folder: that folder's mtime moves
                if root.is_dir():
                    out += [(str(d), d.stat().st_mtime_ns) for d in [root, *root.iterdir()] if d.is_dir()]
            return tuple(out)
        stamp = await asyncio.to_thread(stamp_now)
        if stamp != self._roster_stamp or self.roster.scanned_at is None:
            await asyncio.to_thread(self.roster.scan)                  # C7: the mounted trees can be large
            self._roster_stamp = stamp

    async def _run_one(self, job: JobRecord) -> None:
        """plan → finalize → submit → follow → finish → complete (D64)."""
        self._running_id = job.id
        self._t0 = time.time()
        job.status, job.started_at, job.progress, job.progress_text = "running", utc_now(), 0.0, "starting engine"
        try:
            self.persist()
            await self.flush()
        except OSError as e:                        # B12 (review): a full disk must not leave a phantom running job
            job.status, job.started_at = "queued", None
            self._running_id = None
            log.error("cannot persist the queue (%s); pausing", e)
            self.paused = True
            return
        self.hub.broadcast("job.updated", job.model_dump())
        try:
            recipe = parse_recipe(job.recipe)
            gated = registry.get(getattr(recipe, "model_id", None))
            if gated is not None and registry.unconfirmed(gated, self.app.settings):   # K (D193): a staged / queued / restored job after the confirmation went
                raise ValueError(f"{gated.label} is offered once Settings › Licences confirms its licence (D17, D192)")
            p = plan(recipe, job.variant)
            if not p.engine:                                           # D62 Quick Remove / P17 draft render: CPU only — the engine is not started
                if p.gpu:                                              # LT2: the trainer takes the whole card — the engine stops, the next engine job restarts it
                    self.progress(job, "stopping the engine")
                    note = await self.engine.free_card()               # K4: an engine started by hand unloads everything first
                    if note:
                        job.log_tail.append(note)
                await run_cpu(job, recipe, self)
                self._complete(job, engine=False)
                return
            try:
                want = model_headroom(recipe, job.variant)
                if await self.engine.ensure_running(want):                  # D100: this model wants another headroom — the engine was restarted
                    job.log_tail.append(f"engine restarted with --vram-headroom {self.engine.headroom_gb:g} GB for this model (D100)")
            except (RuntimeError, OSError) as e:                        # C2: launch failure → hold the queue, keep the job
                obey_stop()                                             # loom2 is closing: the engine is not at fault, the queue is not paused
                self._engine_unavailable(job, f"engine could not start: {e}")
                return
            await self.follower.ensure_ws()
            self.check_cancel(job)
            await self._vram_check(job)
            await self._scan_roster()
            sub = await finalize(job, recipe, self)
            if sub.compiled.problems:
                self._fail(job, "contract: " + "; ".join(sub.compiled.problems)[:1500])
                return
            job.log_tail += [f"resolved {n}" for n in sub.compiled.notes]
            job.result["compiled"] = sub.compiled.summary | {"graph_hash": sub.compiled.graph_hash}
            job.result["serialized_prompt"] = sub.compiled.serialized_prompt
            self.follower.drain()
            self.check_cancel(job)
            job.prompt_id = await self.engine.client.queue_prompt(sub.compiled.graph)
            if job.id in self._cancel_requested:            # cancel() saw no prompt_id yet: interrupt what we just queued
                try:
                    await self.engine.client.interrupt()
                except Exception as e:  # noqa: BLE001
                    log.warning("interrupt failed: %s", e)
            self.progress(job, "queued on engine")
            ok = await self.follower.follow(job, quiet=quiet_nodes(recipe, sub.compiled.graph))
            if job.id in self._cancel_requested or not ok and job.error == "interrupted":
                self._finish_cancelled(job)
                return
            if not ok:
                if self.halted is None and ((job.error or "").startswith("engine process died") or gpu_fault(" ".join([job.error or ""] + job.log_tail[-8:]))):
                    await self._gpu_fault(job)
                    return
                self._fail(job, plainly(recipe, job.error or "engine reported an error") if isinstance(recipe, ReadPeople) else job.error or "engine reported an error")
                return
            await self.irreversible(job)                     # C8: the engine's work is done; what follows must never run twice
            files = await self._outputs_after_success(job, text=getattr(recipe, "kind", None) in ("keypoints", "count_people", "model_joints") or (getattr(recipe, "kind", None) == "layer_pass"
                                                     and recipe.step is not None and recipe.step.stage == "read"))   # D208: the face read's keypoints
            if not files:
                adopted = self.engine.proc is None                 # V44: an engine started outside loom2 writes where it was told, not where the finishers read
                self._fail(job, "the engine finished but produced no output files" + (" — the engine was started outside loom2 (adopted): start it with "
                                "scripts/engine-start.ps1, which takes loom2's own launch, or stop it and let loom2 start its own" if adopted else ""))
                return
            fin = finisher_for(recipe)
            await fin.finish(job, recipe, files, sub, self)
            if fin.frees_cache:
                job.log_tail.append(await self.follower.free_cache(force=getattr(fin, "free_force", False)))   # V13: dropped under pressure, or when the finisher insists
            self._complete(job)
        except JobCancelled:
            self._finish_cancelled(job)
        except GpuFault as e:                                # D201: the enhancer's own engine faulted, died or hung — nothing more goes to the card
            self._fail(job, f"GPU fault: {e} — queue paused")
            self.halt(f"GPU fault — {e}")
        except NotImplementedError as e:
            self._fail(job, str(e))
        except (EngineError, FileNotFoundError, ValueError) as e:
            self._fail(job, str(e))
        except asyncio.CancelledError:
            raise
        except Exception as e:
            log.error("job %s crashed: %s\n%s", job.id, e, traceback.format_exc())
            self._fail(job, f"{type(e).__name__}: {e}")
        finally:
            self._running_id = None
            if job.status in TERMINAL:
                self._cancel_requested.discard(job.id)       # R4: a cancel that lost the race to the end of the job is not kept
                self._cleanup_job_files(job)

