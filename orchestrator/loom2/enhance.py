"""D201 (E68h): LTX's prompt enhancer as a queue job — the words of a video shot rewritten from its start picture by Gemma-4 E2B through the core's
`TextGenerateLTX2Prompt`, the text left on the job (`result.text`) for the run form to show and edit (G2).

It never runs inside loom2's engine. There the text generation's per-token weight cast went through DynamicVRAM (comfy-aimdo's malloc graph,
`ops.cast_modules_with_vbar`) and the GPU faulted; the next job sent to that engine took the machine down (journal 2026-11-17 15:39). The queue
stops loom2's engine first (`plan().gpu`, `free_card`), and the job starts a second, short-lived engine on the plain eager path — no DynamicVRAM,
no model compiler, no CUDA/HIP graphs, no async offload, the 9.6 GB model resident (`--highvram`) — on its own port and folders, sends the one
graph, reads the text and stops it (E68h's second run: 20 s with the load, 4 s a prompt after, no fault). An engine that faults, dies or does
not answer raises `GpuFault`: the queue fails the job and halts (91fea6b), nothing more is sent to the card.
"""
from __future__ import annotations

import asyncio
import logging
import os
import subprocess
import time
from pathlib import Path
from typing import TYPE_CHECKING

from .config import AppState
from .engine.client import ComfyClient, EngineError, wait_for_engine
from .engine.follow import GpuFault, gpu_fault
from .engine.supervisor import ENGINE_ENV, IS_WINDOWS, _assign_to_job, _kill_tree
from .recipes import EnhanceWords

if TYPE_CHECKING:
    from .queue import JobQueue, JobRecord

log = logging.getLogger("loom2.enhance")

# The plain eager path (E68h, 2026-11-17 21:26): what the enhancer's engine is launched with on top of loom2's own launch
PLAIN_FLAGS = ("--disable-dynamic-vram", "--disable-comfy-compiler", "--disable-cuda-graphs", "--disable-async-offload", "--highvram")
DROP_FLAGS = ("--reserve-vram", "--vram-headroom", "--async-offload")          # DynamicVRAM's own knobs (each takes a value)
PORT_OFFSET = 1                                                               # loom2's engine port + 1 (8189 by default)
DIRS = ("enhancer_out", "enhancer_tmp", "enhancer_user", "enhancer_in")
TIMEOUT_S = 300.0                                                             # the job's whole run once the engine answers (E68h: 20 s)
DYNAMIC_ON = ("DynamicVRAM support detected and enabled", "aimdo inited")      # the engine log's words when DynamicVRAM came up anyway


class EnhancerEngine:
    """A second ComfyUI on the plain eager path, started for one enhance job and stopped after it (never adopted, never restarted)."""

    def __init__(self, app: AppState, base_argv: list[str], cwd: str) -> None:
        e = app.settings.engine
        self.app = app
        self.port = int(e.port) + PORT_OFFSET
        self.client = ComfyClient(e.host, self.port)
        self.argv = self.plain_argv(base_argv, self.port, app.state_dir)
        self.cwd = cwd
        self.proc: subprocess.Popen | None = None
        self.log_path: Path | None = None
        self._log_fh = None

    @staticmethod
    def plain_argv(base: list[str], port: int, state: Path) -> list[str]:
        """loom2's engine launch with its port and folders replaced, DynamicVRAM's knobs dropped and the plain flags added."""
        swap = {"--port": str(port), "--output-directory": str(state / DIRS[0]), "--temp-directory": str(state / DIRS[1]),
                "--user-directory": str(state / DIRS[2]), "--input-directory": str(state / DIRS[3])}
        out: list[str] = []
        i = 0
        while i < len(base):
            a = base[i]
            if a in swap:
                out += [a, swap[a]]
                i += 2
            elif a in DROP_FLAGS:
                i += 2 if i + 1 < len(base) and not base[i + 1].startswith("--") else 1
            elif a in PLAIN_FLAGS or a in ("--lowvram", "--novram", "--gpu-only", "--normalvram", "--enable-dynamic-vram"):
                i += 1                                                        # the VRAM mode is ours to set (they are mutually exclusive)
            else:
                out.append(a)
                i += 1
        return out + list(PLAIN_FLAGS)

    async def start(self) -> None:
        if await self.client.is_up():
            raise RuntimeError(f"something already listens on port {self.port} — the enhancer starts its own engine there (D201)")
        for d in DIRS:
            (self.app.state_dir / d).mkdir(parents=True, exist_ok=True)
        self.log_path = self.app.logs_dir / f"enhancer-{time.strftime('%Y%m%d-%H%M%S')}.log"
        for old in sorted(self.app.logs_dir.glob("enhancer-*.log"))[:-4]:
            try:
                old.unlink()
            except OSError:
                pass
        self._log_fh = self.log_path.open("ab")
        self.proc = subprocess.Popen(self.argv, cwd=self.cwd, stdout=self._log_fh, stderr=subprocess.STDOUT, env={**os.environ, **ENGINE_ENV},
                                     creationflags=(subprocess.CREATE_NEW_PROCESS_GROUP if IS_WINDOWS else 0))
        _assign_to_job(self.proc)
        ok = await wait_for_engine(self.client, timeout_s=float(self.app.settings.engine.health_timeout_s), alive=self.alive)
        if not ok:
            raise RuntimeError(f"the enhancer's engine did not come up (see {self.log_path})")
        started = self.log_text()
        if any(w in started for w in DYNAMIC_ON):
            raise RuntimeError("the enhancer's engine came up with DynamicVRAM — nothing is sent (D201)")
        devs = [d.get("type") for d in (await self.client.system_stats()).get("devices", [])]
        if not any(t not in (None, "cpu") for t in devs):
            raise RuntimeError("the enhancer's engine sees no GPU")

    def alive(self) -> bool:
        return self.proc is not None and self.proc.poll() is None

    def log_text(self) -> str:
        try:
            if self._log_fh:
                self._log_fh.flush()
            return self.log_path.read_text(encoding="utf-8", errors="replace") if self.log_path else ""
        except OSError:
            return ""

    async def stop(self) -> None:
        proc, self.proc = self.proc, None
        if proc is not None and proc.poll() is None:
            def end() -> None:
                try:
                    proc.terminate()
                    proc.wait(timeout=10)
                except Exception:  # noqa: BLE001
                    pass
                _kill_tree(proc.pid)
            await asyncio.to_thread(end)
        if self._log_fh:
            self._log_fh.close()
            self._log_fh = None
        try:
            await self.client.aclose()
        except Exception:  # noqa: BLE001
            pass


def first_copy(text: str) -> str:
    """At a near-zero temperature the model can write its paragraph twice (E68h on the CPU): the first copy is the prompt."""
    t = (text or "").strip()
    head = t[:80]
    k = t.find(head, 1) if len(head) >= 40 else -1
    return t[:k].strip() if k > 0 else t


def text_of(entry: dict, node: str) -> str | None:
    out = (entry.get("outputs") or {}).get(node) or {}
    for k in ("text", "string", "value"):
        v = out.get(k)
        if v:
            return str(v[0] if isinstance(v, list) else v)
    return None


async def run_enhance(job: JobRecord, recipe: EnhanceWords, q: JobQueue) -> bool:
    """The job: the enhancer's engine started, the picture uploaded, the graph compiled against that engine's /object_info and sent, the text
    read from /history and left on `job.result.text`; the engine stopped whatever happens."""
    from .engine.graphs import compile_recipe
    from .engine.pipeline import fit_reference
    launch = q.engine.launch()
    eng = EnhancerEngine(q.app, launch["argv"], launch["cwd"])
    q.progress(job, "starting the enhancer")
    try:
        await eng.start()
        q.check_cancel(job)
        a = q.catalogue.get(recipe.asset_id)
        src = q.catalogue.abs_path(a) if a else None
        if not src or not Path(src).is_file() or (a is not None and a.kind != "image"):
            raise ValueError(f"the start picture ({recipe.asset_id}) is missing from the Catalogue")
        fitted = await asyncio.to_thread(fit_reference, q, Path(src), 1024, f"enh-{job.id}")
        inputs = {"image": await eng.client.upload_image(fitted)}
        c = compile_recipe(recipe, q.roster, await eng.client.object_info(), 0, f"loom2/{job.id}", inputs=inputs)
        if c.problems:
            raise ValueError("contract: " + "; ".join(c.problems)[:1500])
        job.result["compiled"] = c.summary | {"graph_hash": c.graph_hash}
        pid = await eng.client.queue_prompt(c.graph)
        q.progress(job, "writing")
        t0 = time.time()
        while True:
            if job.id in q._cancel_requested:
                await eng.client.interrupt(pid)
                q.check_cancel(job)
            if not eng.alive():
                raise GpuFault("the enhancer's engine died under the job (a GPU fault?)")
            try:
                entry = await eng.client.history(pid)
            except Exception as ex:  # noqa: BLE001
                raise GpuFault(f"the enhancer's engine stopped answering ({type(ex).__name__})") from ex
            status = (entry or {}).get("status") or {}
            if status.get("completed") or status.get("status_str") in ("success", "error"):
                break
            if time.time() - t0 > TIMEOUT_S:
                raise GpuFault(f"the enhancer did not finish in {TIMEOUT_S:.0f} s (a GPU hang?)")
            await asyncio.sleep(0.5)
        if status.get("status_str") == "error":
            msg = " ".join(str(m) for m in status.get("messages", []))
            tail = eng.log_text()[-4000:]
            if gpu_fault(msg) or gpu_fault(tail):
                raise GpuFault("the GPU faulted in the enhancer: " + msg[-300:])
            raise EngineError("the enhancer failed: " + msg[-600:])
        text = first_copy(text_of(entry, c.output_node) or "")
        if not text:
            raise EngineError("the enhancer returned no text")
        job.result |= {"text": text, "words_in": len(recipe.words.split()), "words_out": len(text.split()), "exec_s": round(time.time() - t0, 1)}
        job.log_tail.append(f"enhanced: {len(recipe.words.split())} → {len(text.split())} words in {time.time() - t0:.0f} s")
        job.progress = 1.0
        return True
    finally:
        await eng.stop()
