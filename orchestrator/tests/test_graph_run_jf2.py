"""JF2 (proto03_rev 03; review J3): one run of a graph at a time. The run route held nothing across its awaits, so a double-click on ▶ ran the
graph twice — duplicate GPU jobs (rule 10), one run's take lost, Stop seeing only the second. Now the run is held from the request's first
line; a request that fails leaves the graph free and the last run's state as it was."""
from __future__ import annotations

import asyncio
import time
from pathlib import Path
from types import SimpleNamespace as NS

import pytest
from fastapi import HTTPException

from loom2.routes import graphs as R


def _svc(tmp_path: Path):
    ws = NS(path=tmp_path)
    return NS(require_project=lambda: (ws, None, None)), ws


@pytest.fixture
def slow(monkeypatch):
    """The graph read slowed (as a big graph under load), validation clean, the run's task a stand-in that lasts a moment."""
    started: list[str] = []
    monkeypatch.setattr(R, "_get", lambda ws, gid: (time.sleep(0.2), NS(id=gid))[1])
    monkeypatch.setattr(R, "validate", lambda g: [])

    def start(svc, ws, cat, q, gid, g, r):
        started.append(gid)
        return asyncio.create_task(asyncio.sleep(0.3))
    monkeypatch.setattr(R, "_start", start)
    R._RUNS.clear()
    yield started
    R._RUNS.clear()


async def test_two_runs_at_once_make_one(slow, tmp_path: Path):
    svc, ws = _svc(tmp_path)
    a, b = await asyncio.gather(R.graphs_run(svc, "grf_a"), R.graphs_run(svc, "grf_a"), return_exceptions=True)
    ok = [x for x in (a, b) if isinstance(x, dict)]
    refused = [x for x in (a, b) if isinstance(x, HTTPException)]
    assert len(ok) == 1 and ok[0]["running"] and [e.status_code for e in refused] == [409]
    assert slow == ["grf_a"]                                                      # one task, so one set of jobs
    other = await R.graphs_run(svc, "grf_b")                                      # another graph is not held
    assert other["running"] and slow == ["grf_a", "grf_b"]


async def test_a_starting_run_holds_the_graph_against_edits(slow, tmp_path: Path):
    svc, ws = _svc(tmp_path)
    first = asyncio.create_task(R.graphs_run(svc, "grf_a"))
    await asyncio.sleep(0.05)                                                     # inside its graph read: no task yet
    assert R._running(ws, "grf_a") is not None and R._state(ws, "grf_a")["running"]
    with pytest.raises(HTTPException) as e:
        await R.graphs_delete(NS(require_project=lambda: (ws, None, None), hub=None), "grf_a")
    assert e.value.status_code == 409
    await first


async def test_a_refused_run_leaves_the_graph_free(slow, monkeypatch, tmp_path: Path):
    svc, ws = _svc(tmp_path)
    key = R._key(ws, "grf_a")
    R._RUNS[key] = R._Run(error="stopped", made=2)                                # the last run, ended
    monkeypatch.setattr(R, "validate", lambda g: ["node x: no input"])
    with pytest.raises(HTTPException) as e:
        await R.graphs_run(svc, "grf_a")
    assert e.value.status_code == 422
    assert R._running(ws, "grf_a") is None and R._state(ws, "grf_a")["error"] == "stopped" and R._state(ws, "grf_a")["made"] == 2

    def broken(*a):
        raise RuntimeError("no backend")
    monkeypatch.setattr(R, "validate", lambda g: [])
    monkeypatch.setattr(R, "_start", broken)
    with pytest.raises(RuntimeError):
        await R.graphs_run(svc, "grf_a")
    assert R._running(ws, "grf_a") is None and R._state(ws, "grf_a")["made"] == 2  # never stuck "starting"
