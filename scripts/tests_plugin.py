"""pytest plugin of scripts/tests_fast.py.

- Leaves out exactly the node ids listed in the file LOOM2_TESTS_SKIP names (pytest's own --deselect matches by prefix, so it would silently
  drop a test whose name starts with a slow one's).
- os.fsync does nothing here: parts side by side queue for the disk (25 s against 11 s for the same files, 2026-12-27). It guards against a power
  cut only, which no test makes; writes, renames and their order are as in the app, and the plain `pytest orchestrator` still syncs."""
from __future__ import annotations

import os
from pathlib import Path

os.fsync = lambda fd: None                              # type: ignore[assignment]


def pytest_collection_modifyitems(config, items) -> None:
    src = os.environ.get("LOOM2_TESTS_SKIP")
    if not src:
        return
    skip = set(Path(src).read_text(encoding="utf-8").splitlines())
    out = [i for i in items if i.nodeid in skip]
    if out:
        config.hook.pytest_deselected(items=out)
        items[:] = [i for i in items if i.nodeid not in skip]
