"""RS6j (D197 G2, D31): the Still's encoder — kept with the shot's Still form (StillSettings.te_id) and carried by the plate's still (the
plate route's te_id onto its stage_shot recipe and the payload its anchor stills are made from); none: the model's preset's."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_finals_d111 import _final_on_disk  # noqa: E402


def test_the_stills_encoder_is_kept_and_reaches_the_plate(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from loom2.engine import graphs
    from loom2.models import registry
    from loom2.recipes import StageShot, stage_model_id
    from loom2.workspace import Workspace
    from test_graph_parity_d64 import _pin_review
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    mid = stage_model_id(StageShot(stage_id="s", camera_id="c", passes={"clay": "a"}))
    opts = graphs.te_options(registry.get(mid))
    assert len(opts) > 1, "the clay method's model has an alternate encoder (D31)"
    alt = opts[1]
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10}, headers=H)
        # the shot's Still form keeps it
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}, headers=H).json()["shot_id"]
        still = {"method": "clay", "model_id": None, "te_id": alt, "prompt_text": "a gate", "refs": [], "count": 1, "tier": "draft", "use_as_is": False}
        s = cl.put(f"/story/shots/{sid}/versions/v1/settings", json={"still": still}, headers=H).json()
        assert s["versions"][0]["settings"]["still"]["te_id"] == alt
        # the plate's still runs it, and its anchors are made from the same payload
        st = cl.post("/stages", json={"name": "Room"}, headers=H).json()
        f = _final_on_disk(Workspace(tmp_path / "proj"), st["id"], st["cameras"][0]["id"])
        r = cl.post(f"/finals/{f.id}/plate", json={"prompt_text": "a room", "te_id": alt}, headers=H)
        assert r.status_code == 200, r.text
        job = next(j for j in cl.get("/jobs", headers=H).json()["items"] if j["id"] == r.json()["job_id"])
        assert job["recipe"]["te_id"] == alt and job["origin"]["payload"]["te_id"] == alt
        assert graphs.recipe_te_id(StageShot.model_validate(job["recipe"])) == alt
        # none: the preset's
        r2 = cl.post(f"/finals/{f.id}/plate", json={"prompt_text": "a room"}, headers=H)
        job2 = next(j for j in cl.get("/jobs", headers=H).json()["items"] if j["id"] == r2.json()["job_id"])
        assert job2["recipe"]["te_id"] is None and graphs.recipe_te_id(StageShot.model_validate(job2["recipe"])) == opts[0]
