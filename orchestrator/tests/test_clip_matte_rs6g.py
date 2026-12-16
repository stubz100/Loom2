"""RS6g (D197 G2, proto02 05 A32 · A38): a character layer's matte keeps what SAM 3 looks for and how sure it must be (the layer's; its
matte after a performance runs them; none: `person` at 0.4), and the shot's stage-clip settings keep the clip's preset, the guide's strength
and the seed."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_compositions_ae1 import FAKE, _final_assembled  # noqa: E402


def test_the_matte_and_the_clip_keep_their_settings(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from loom2.finals import FinalStore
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
        url = f"/finals/{f.id}/layers/fig/matte"
        job = lambda r: cl.get(f"/jobs/{r.json()['job_id']}", headers=H).json()   # noqa: E731
        r = cl.post(url, json={}, headers=H)                                                        # nothing kept, nothing sent: E23b's
        assert r.status_code == 200, r.text
        assert (job(r)["recipe"]["text"], job(r)["recipe"]["threshold"]) == ("person", 0.4) and FinalStore(svc.ws).get(f.id).layers[2].matte is None
        r = cl.post(url, json={"text": "a robot", "threshold": 0.3}, headers=H)
        assert (job(r)["recipe"]["text"], job(r)["recipe"]["threshold"]) == ("a robot", 0.3)
        assert FinalStore(svc.ws).get(f.id).layers[2].matte.model_dump() == {"text": "a robot", "threshold": 0.3, "stray_cover": 0.5, "stray_ratio": 2.5}   # kept on the layer (D238: + the stray check's defaults)
        r = cl.post(url, json={}, headers=H)                                                        # again: what the layer keeps
        assert (job(r)["recipe"]["text"], job(r)["recipe"]["threshold"]) == ("a robot", 0.3)
        assert cl.post(url, json={"threshold": 0.99}, headers=H).status_code == 422
        # the shot's stage clip: its preset, the guide's strength and the seed kept with its method
        n = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}, headers=H).json()
        s = cl.put(f"/story/shots/{n['shot_id']}/versions/v1/settings", json={"clip": {"method": "guided", "guide": "pose", "start": None, "preset": "motion", "strength": 0.7, "seed": 4}}, headers=H)
        assert s.status_code == 200 and s.json()["versions"][0]["settings"]["clip"] == {"method": "guided", "guide": "pose", "start": None, "preset": "motion", "strength": 0.7, "seed": 4}
        assert cl.put(f"/story/shots/{n['shot_id']}/versions/v1/settings", json={"clip": {"strength": 5}}, headers=H).status_code == 422
