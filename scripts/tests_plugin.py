"""pytest plugin of scripts/tests_fast.py.

- Leaves out exactly the node ids listed in the file LOOM2_TESTS_SKIP names (pytest's own --deselect matches by prefix, so it would silently
  drop a test whose name starts with a slow one's).
- os.fsync does nothing here: parts side by side queue for the disk (25 s against 11 s for the same files, 2026-12-27). It guards against a power
  cut only, which no test makes; writes, renames and their order are as in the app, and the plain `pytest orchestrator` still syncs.
- D280 (F6): writes each test's start and end to LOOM2_TESTS_PROGRESS as it happens, so a part whose process ends in a hang (pytest-timeout can
  only end the process on Windows) still says what ran and which test hung; and a test over LOOM2_TESTS_STUCK_S seconds has every asyncio
  task's stack, its loop and the threads written beside it — what the process was waiting for, which the timeout's own dump does not say."""
from __future__ import annotations

import asyncio
import asyncio.tasks
import faulthandler
import gc
import io
import json
import os
import threading
import time
from pathlib import Path

os.fsync = lambda fd: None                              # type: ignore[assignment]
PROGRESS = os.environ.get("LOOM2_TESTS_PROGRESS")
STUCK_S = float(os.environ.get("LOOM2_TESTS_STUCK_S", "90"))
_seen: dict[str, dict] = {}
_watch: dict[str, threading.Timer] = {}


def pytest_collection_modifyitems(config, items) -> None:
    src = os.environ.get("LOOM2_TESTS_SKIP")
    if not src:
        return
    skip = set(Path(src).read_text(encoding="utf-8").splitlines())
    out = [i for i in items if i.nodeid in skip]
    if out:
        config.hook.pytest_deselected(items=out)
        items[:] = [i for i in items if i.nodeid not in skip]


def _say(row: dict) -> None:
    if PROGRESS:
        with open(PROGRESS, "a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")


def _stuck(nodeid: str) -> None:
    with open(f"{PROGRESS}.stuck.txt", "a", encoding="utf-8") as f:
        f.write(f"==== {nodeid} after {STUCK_S:.0f} s, {time.strftime('%Y-%m-%d %H:%M:%S')}\n")
        for t in [t for t in list(asyncio.tasks._scheduled_tasks) + list(getattr(asyncio.tasks, "_eager_tasks", [])) if not t.done()]:
            b = io.StringIO()
            try:
                t.print_stack(file=b)
            except Exception as e:  # noqa: BLE001
                b.write(repr(e))
            f.write(f"\nTASK {t.get_name()} cancelling={t.cancelling()} {t!r}\n{b.getvalue()}")
        for loop in [o for o in gc.get_objects() if isinstance(o, asyncio.BaseEventLoop) and not o.is_closed()]:
            f.write(f"\nLOOP {loop!r} ready={len(loop._ready)} scheduled={len(loop._scheduled)} wake-up socket read={getattr(loop, '_self_reading_future', None)!r}\n")
        f.write("\n")
        f.flush()
        faulthandler.dump_traceback(f, all_threads=True)


def pytest_runtest_logstart(nodeid, location) -> None:
    _seen[nodeid] = {"test": nodeid, "s": 0.0, "failed": ""}
    _say({"start": nodeid})
    if PROGRESS:
        t = threading.Timer(STUCK_S, _stuck, (nodeid,))
        t.daemon = True
        t.start()
        _watch[nodeid] = t


def pytest_runtest_logreport(report) -> None:
    r = _seen.get(report.nodeid)
    if r is not None:
        r["s"] = round(r["s"] + report.duration, 3)
        if report.failed and not r["failed"]:
            crash = getattr(report.longrepr, "reprcrash", None)
            r["failed"] = (f"{report.when}: " if report.when != "call" else "") + (crash.message if crash else str(report.longrepr))[:600]


def pytest_runtest_logfinish(nodeid, location) -> None:
    t = _watch.pop(nodeid, None)
    if t:
        t.cancel()
    _say(_seen.pop(nodeid, {"test": nodeid, "s": 0.0, "failed": ""}))
