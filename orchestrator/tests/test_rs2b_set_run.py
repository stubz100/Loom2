"""RS2b (D197 G2, proto02 03; Q16): a place's set jobs run what their forms show.

- `SetRun` on the place version keeps the fit's lens / relief / decimation, the Fills' expand and feather, the crowd's strength, the
  loop's model and preset, the clean's feather; `set_run` gives the measured defaults when it keeps none;
- PUT …/set/run keeps them (a place only; a loop model that runs no first-to-last-frame loop, or a preset it has not, is refused);
- the fit's job carries them; `loop_model` falls back to the build's default.
"""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.story import ProfileVersion, SetRun, loop_model, set_run  # noqa: E402


def test_the_defaults_are_the_measured_ones():
    v = ProfileVersion(id="v1", group_id="g")
    r = set_run(v)
    assert (r.lens_deg, r.relief, r.decimation, r.fill_expand, r.fill_feather, r.crowd_strength, r.loop_preset, r.clean_feather) == (None, "cut", 2, 6, 8, 0.6, "draft", 8)
    default = registry.default_model("i2v", "full")
    assert loop_model(v, "full") == default
    other = next((s.id for s in registry.SPECS.values() if s.recipes.flf and s.id != default and registry.offered(s, "full")), None)
    if other:
        v.set_run = SetRun(loop_model_id=other)
        assert loop_model(v, "full") == other
    v.set_run = SetRun(loop_model_id="no-such-model")
    assert loop_model(v, "full") == default                                     # a model that is gone: the default, not a failed crowd


def test_the_route_keeps_them_and_the_fit_runs_them(tmp_path: Path):
    from test_graph_parity_d64 import _pin_review
    from test_groups_d34 import _png
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        pic = app.state.services.catalogue.ingest_file(_png(tmp_path / "h.png")).id
        place = cl.post("/story/profiles", json={"name": "Garage", "cls": "place", "hero_asset_id": pic}).json()
        base = f"/story/profiles/{place['id']}/versions/v1/set"
        r = cl.put(f"{base}/run", json={"lens_deg": 62.0, "relief": "sheet", "decimation": 3, "fill_expand": 12, "fill_feather": 10, "crowd_strength": 0.5,
                                        "loop_model_id": None, "loop_preset": "draft", "clean_feather": 6})
        assert r.status_code == 200, r.text
        kept = r.json()["versions"][0]["set_run"]
        assert (kept["lens_deg"], kept["relief"], kept["decimation"], kept["fill_expand"]) == (62.0, "sheet", 3, 12)
        assert cl.put(f"{base}/run", json={"loop_model_id": "no-such-model"}).status_code == 422
        assert cl.put(f"{base}/run", json={"decimation": 0}).status_code == 422
        who = cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}).json()
        assert cl.put(f"/story/profiles/{who['id']}/versions/v1/set/run", json={}).status_code == 422       # only a place has a set
        m = cl.put(f"/story/profiles/{place['id']}/versions/v1/mesh", json={"resolution": 1536, "faces": 80000, "seed": 2})   # the things' models' settings
        assert m.status_code == 200 and m.json()["versions"][0]["mesh"]["faces"] == 80000
        assert cl.put(f"/story/profiles/{place['id']}/versions/v1/mesh", json={"model_id": "nope"}).status_code == 422
        sets = cl.get("/capabilities").json()["set"]
        assert len(sets["fit_models"]) == 1 and sets["loop_models"] and "draft" in sets["loop_models"][0]["presets"]   # the forms' tiles
        q = cl.post(f"{base}/fit", json={"camera_height_m": 1.6})
        assert q.status_code == 200, q.text
        rec = next(j for j in cl.get("/jobs").json()["items"] if j["id"] == q.json()["job_id"])["recipe"]
        assert (rec["lens_deg"], rec["relief"], rec["decimation"]) == (62.0, "sheet", 3)
