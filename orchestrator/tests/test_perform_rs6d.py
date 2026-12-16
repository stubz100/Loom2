"""RS6d (D197 G2, proto02 05 A31 · B25): a character layer's performance has a run form — Wan Animate's preset, the pose's strength, the
view it is performed from (auto: D158 / D175's choice by the frames; or the front, the back, the side) and the words after the sheet; the
settings sent are kept on the layer and every batch runs them; a run without them runs what the layer keeps; a view the character lacks and a
preset the model has not are refused, said why."""
import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from test_facing_d158 import _kp  # noqa: E402


def test_a_character_layers_performance_runs_its_form(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.catalogue import Catalogue
    from loom2.config import AppState
    from loom2.finals import BACK_WORDS, CHARACTER_TAIL, FinalStore
    from loom2.groups import GroupStore
    from loom2.story import StoryStore
    from loom2.workspace import Workspace
    from PIL import Image
    from test_finals_d111 import _figure_ref
    from test_graph_parity_d64 import _pin_review
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10}, headers=H)
        ws = Workspace(tmp_path / "proj")
        cat = Catalogue(ws, [32], session_id="t")
        front = cat.ingest_file(_figure_ref(tmp_path / "front.png"), kind="image", move=False, suite="stage")
        back = cat.ingest_file(_figure_ref(tmp_path / "back.png"), kind="image", move=False, suite="stage")
        st = StoryStore(ws)
        p = st.create_profile("Ines", "character", GroupStore(ws, cat), appearance="a young woman in a red raincoat")
        st.set_anim_ref(p.id, "v1", "front", front.id)
        stage = cl.post("/stages", json={"name": "Street"}, headers=H).json()
        png = ws.temp_dir / "p.png"
        png.parent.mkdir(parents=True, exist_ok=True)
        Image.new("RGB", (128, 128), (128, 128, 128)).save(png)
        n = 20
        data = {"name": "Shot", "stage_id": stage["id"], "camera_id": stage["cameras"][0]["id"], "stage_revision": 0, "range": {"start": 0, "end": 19}, "rate": 16,
                "size": {"w": 128, "h": 128}, "frames": n,
                "layers": [{"id": "plate", "kind": "plate", "name": "Street", "method": "projected"}, {"id": "fig", "kind": "figure", "name": "Ines", "object_id": "fig_1", "method": "move", "profile_id": p.id},
                           {"id": "shadows", "kind": "shadows", "name": "Shadows", "method": "stage"}]}
        f = FinalStore(ws).create(data, {"plate": {"depth": [png] * n, "clay": [png] * n}, "fig": {"pose": [png] * n, "depth": [png] * n}, "shadows": {"clay": [png] * n}},
                                  {"fig": [_kp(False)] * n})
        url = f"/finals/{f.id}/layers/fig/run"
        job = lambda r: next(j for j in cl.get("/jobs", headers=H).json()["items"] if j["id"] == r.json()["job_id"])   # noqa: E731
        cancel = lambda r: cl.post(f"/jobs/{r.json()['job_id']}/cancel", headers=H)   # noqa: E731
        # none sent, none kept: the defaults every performance ran with before
        r = cl.post(url, json={}, headers=H)
        assert r.status_code == 200, r.text
        j = job(r)
        assert j["recipe"]["preset"] == "draft" and j["recipe"]["guide"]["strength"] == 1.0 and j["recipe"]["prompt_text"].endswith(CHARACTER_TAIL)
        assert FinalStore(ws).get(f.id).layers[1].perform is None
        cancel(r)
        FinalStore(ws).update_layer(f.id, "fig", status="passes", batches=[])
        # the form's settings: run and kept
        bad = cl.post(url, json={"settings": {"preset": "cinematic"}}, headers=H)
        assert bad.status_code == 422 and "presets" in bad.json()["detail"]
        nob = cl.post(url, json={"settings": {"reference": "back"}}, headers=H)
        assert nob.status_code == 422 and "no back view" in nob.json()["detail"]
        assert cl.post(url, json={"settings": {"pose_strength": 3}}, headers=H).status_code == 422
        st.set_anim_ref(p.id, "v1", "back", back.id)
        s = {"preset": "draft", "pose_strength": 0.8, "reference": "back", "tail": "she walks to the gate, plain background, static camera."}
        r = cl.post(url, json={"settings": s}, headers=H)
        assert r.status_code == 200, r.text
        j = job(r)
        assert r.json()["from_behind"] and r.json()["back_view"]                                   # the back, though the frames face the camera
        assert j["recipe"]["guide"]["strength"] == 0.8 and j["recipe"]["prompt_text"].endswith(s["tail"]) and BACK_WORDS in j["recipe"]["prompt_text"]
        kept = FinalStore(ws).get(f.id).layers[1].perform
        assert kept is not None and kept.model_dump().items() >= s.items()             # D238: + the window rack's defaults
        cancel(r)
        FinalStore(ws).update_layer(f.id, "fig", status="passes", batches=[])
        r = cl.post(url, json={"seed": 7}, headers=H)                                                # a re-run without the form runs what the layer keeps
        assert r.status_code == 200 and job(r)["recipe"]["guide"]["strength"] == 0.8 and job(r)["recipe"]["seeds"] == [7]
