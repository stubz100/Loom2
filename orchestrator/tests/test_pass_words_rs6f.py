"""RS6f (D197 G2, proto02 05 A33–A35 · B25): Final's passes say their model and their words — /capabilities.stage.layer_passes names the model
each runs on and the sentence it is told; a pass run with the author's words carries them in its recipe (the face pass's later steps reuse it
whole), blank words run the pass's own sentence, and a seed given is the run's."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_compositions_ae1 import FAKE, _final_assembled  # noqa: E402


def test_a_pass_runs_the_authors_words(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from loom2.engine.graphs import FACE_PROMPT, LIPSYNC_PROMPT, PASS_PROMPT
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}, "variant": "full"})
    app = create_app(state)
    svc = app.state.services
    H = {"X-Loom-Token": svc.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10}, headers=H)
        caps = cl.get("/capabilities", headers=H).json()["stage"]["layer_passes"]
        assert caps["cleanup"]["words"] == PASS_PROMPT and caps["creative"]["words"] == PASS_PROMPT and caps["cleanup"]["model_id"]
        assert caps["face"]["words"] == FACE_PROMPT and caps["lipsync"]["words"] == LIPSYNC_PROMPT
        st = cl.post("/stages", json={"name": "Room"}, headers=H).json()
        f, _ = _final_assembled(svc.ws, st["id"], st["cameras"][0]["id"], tmp_path / "src")
        job = lambda r: cl.get(f"/jobs/{r.json()['job_id']}", headers=H).json()   # noqa: E731
        r = cl.post(f"/finals/{f.id}/layers/fig/pass", json={"preset": "cleanup", "strength": 0.1, "words": "  rain on the coat, sharp hands  ", "seed": 7}, headers=H)
        assert r.status_code == 200, r.text
        j = job(r)
        assert j["recipe"]["prompt_text"] == "rain on the coat, sharp hands" and j["recipe"]["seeds"] == [7] and j["origin"]["payload"]["words"] == "rain on the coat, sharp hands"
        r = cl.post(f"/finals/{f.id}/layers/fig/pass", json={"preset": "cleanup", "strength": 0.1, "words": "   "}, headers=H)
        assert r.status_code == 200 and job(r)["recipe"].get("prompt_text") is None                       # blank: the pass's own sentence
        assert cl.post(f"/finals/{f.id}/layers/fig/pass", json={"preset": "cleanup", "words": "x" * 1001}, headers=H).status_code == 422
