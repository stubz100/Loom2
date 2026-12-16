"""RS6h (D197 G2, proto02 05 A28 · A29 · B25): the plate's path and Fills settings — kept on the plate layer (PUT …/plate/run), run by the
plate generated along the path (LTX's preset, the depth's and the anchors' strength, the lead and the tail) and by a keyframe Fill (its
growth, its feather, its lead); none: the values every plate ran with."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_compositions_ae1 import FAKE, _final_assembled  # noqa: E402


def test_the_plate_runs_its_settings(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from loom2.finals import FILL_LEAD, PLATE_LEAD, PLATE_PATH_TAIL, FinalStore, PlateRun, plate_fill_prompt, plate_path_recipe
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}, "variant": "full"})
    app = create_app(state)
    svc = app.state.services
    H = {"X-Loom-Token": svc.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10}, headers=H)
        st = cl.post("/stages", json={"name": "Room"}, headers=H).json()
        f, _ = _final_assembled(svc.ws, st["id"], st["cameras"][0]["id"], tmp_path / "src")
        beats = [{"frame": 1, "asset_id": "ast_b"}]
        r0 = plate_path_recipe(f, "ltx", "ast_s", "ast_g", "a quay at night", (512, 288), 3, beats=beats)
        assert r0["preset"] == "draft" and r0["guide"]["strength"] == 1.0 and r0["beats"][0]["strength"] == 1.0
        assert r0["prompt_text"] == f"{PLATE_LEAD} a quay at night. {PLATE_PATH_TAIL}"                     # as every plate before
        run = {"path_preset": "draft", "path_strength": 0.8, "beat_strength": 0.6, "path_lead": "An empty harbour.", "path_tail": "The camera drifts.",
               "fill_expand": 64, "fill_feather": 16, "fill_lead": "Continue the stone."}
        r = cl.put(f"/finals/{f.id}/plate/run", json=run, headers=H)
        assert r.status_code == 200 and next(x for x in r.json()["layers"] if x["id"] == "plate")["plate_run"].items() >= run.items()   # D238: + the rack's defaults
        kept = FinalStore(svc.ws).get(f.id).layers[0].plate_run
        r1 = plate_path_recipe(f, "ltx", "ast_s", "ast_g", "a quay at night", (512, 288), 3, beats=beats, run=kept)
        assert r1["guide"]["strength"] == 0.8 and r1["beats"][0]["strength"] == 0.6 and r1["prompt_text"] == "An empty harbour. a quay at night. The camera drifts."
        assert plate_fill_prompt("a quay", kept.fill_lead) == "Continue the stone. a quay" and plate_fill_prompt("a quay") == f"{FILL_LEAD} a quay"
        assert PlateRun().fill_expand == 48 and PlateRun().fill_feather == 32                              # D135's
        assert cl.put(f"/finals/{f.id}/plate/run", json={**run, "fill_expand": 999}, headers=H).status_code == 422
        assert cl.put("/finals/fin_nope/plate/run", json=run, headers=H).status_code == 404
