"""C14: the engine is not stopped, restarted or freed under a job that is running — the route says which job and leaves the engine alone
(a gap found by seeding faults, 2026-12-27: the guard had no test)."""
from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState


@pytest.mark.parametrize("verb", ["stop", "restart", "free"])
def test_the_engine_is_left_alone_while_a_job_runs(tmp_path: Path, monkeypatch, verb: str):
    state = tmp_path / "state"
    AppState(state).update_settings({"models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(state)
    with TestClient(app) as client:
        svc = client.app.state.services
        touched: list[str] = []

        async def reached(*_a, **_k):
            touched.append(verb)
            return svc.engine.state()
        monkeypatch.setattr(svc.engine.client if verb == "free" else svc.engine, verb, reached)
        monkeypatch.setattr(svc, "queue", SimpleNamespace(state=lambda: {"running": "job_a"}))
        r = client.post(f"/engine/{verb}")
        assert r.status_code == 409 and "job_a is running" in r.json()["detail"]
        assert touched == []
        monkeypatch.setattr(svc, "queue", SimpleNamespace(state=lambda: {"running": None}))
        client.post(f"/engine/{verb}")
        assert touched == [verb]                                        # idle: the engine is reached
        monkeypatch.setattr(svc, "queue", None)
