"""D199: the licence confirmations a model waits for are listed once (config.LICENCE_CONFIRMATIONS) — every roster `confirm` flag has its
entry and is a Settings flag; /capabilities.licences serves them; Settings.licences_answered keeps what the startup question answered."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.config import LICENCE_CONFIRMATIONS, AppState, Settings  # noqa: E402
from loom2.roster import ROSTER  # noqa: E402


def test_every_confirmation_a_model_waits_for_is_listed():
    listed = {x["flag"] for x in LICENCE_CONFIRMATIONS}
    assert {e.confirm for e in ROSTER if e.confirm} <= listed
    for x in LICENCE_CONFIRMATIONS:
        assert Settings.model_fields[x["flag"]].annotation is bool and all(x[k] for k in ("model", "summary", "statement", "help"))


def test_the_startup_answer_is_kept(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        caps = cl.get("/capabilities").json()
        assert [x["flag"] for x in caps["licences"]] == [x["flag"] for x in LICENCE_CONFIRMATIONS]
        assert cl.get("/settings").json()["licences_answered"] == []                                  # a first start: asked
        s = cl.put("/settings", json={"licences_answered": ["h3_licence_confirmed"], "h3_licence_confirmed": True}).json()
        assert s["licences_answered"] == ["h3_licence_confirmed"] and s["h3_licence_confirmed"] is True
    assert AppState(state).settings.licences_answered == ["h3_licence_confirmed"]                    # kept in the app's settings, for every project
