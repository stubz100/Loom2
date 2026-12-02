"""RS2b (D197 G2, proto02 03; Q16): a place's set jobs run what their forms show.

- `SetRun` on the place version keeps the fit's lens / relief / decimation, the Fills' expand and feather, the clean's feather; `set_run`
  gives the measured defaults when it keeps none; D213: a record that kept the crowd's refine, its loop or their sentences reads without them;
- PUT …/set/run keeps them (a place only);
- the fit's job carries them.
"""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.place_sets import SET_WORDS, fill_prompt, set_words  # noqa: E402
from loom2.place_things import clean_prompt  # noqa: E402
from loom2.story import ProfileVersion, SetRun, set_run  # noqa: E402


def test_the_defaults_are_the_measured_ones():
    v = ProfileVersion(id="v1", group_id="g")
    r = set_run(v)
    assert (r.lens_deg, r.relief, r.decimation, r.fill_expand, r.fill_feather, r.clean_feather) == (None, "cut", 2, 6, 8, 8)
    old = SetRun.model_validate({"crowd_strength": 0.5, "loop_model_id": "wan22-i2v", "loop_preset": "fast", "words": {"crowd_people": "dock workers", "clean": "Take out {what}."}})
    assert old.words == {"clean": "Take out {what}."} and "crowd_strength" not in old.model_dump()   # D213: what went with the crowd reads away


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
        r = cl.put(f"{base}/run", json={"lens_deg": 62.0, "relief": "sheet", "decimation": 3, "fill_expand": 12, "fill_feather": 10, "clean_feather": 6})
        assert r.status_code == 200, r.text
        kept = r.json()["versions"][0]["set_run"]
        assert (kept["lens_deg"], kept["relief"], kept["decimation"], kept["fill_expand"]) == (62.0, "sheet", 3, 12)
        assert cl.put(f"{base}/run", json={"decimation": 0}).status_code == 422
        assert cl.put(f"{base}/run", json={"decimation": 5}).status_code == 422                       # the recipe's range: a kept setting always runs
        assert cl.put(f"{base}/run", json={"lens_deg": 15}).status_code == 422
        who = cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}).json()
        assert cl.put(f"/story/profiles/{who['id']}/versions/v1/set/run", json={}).status_code == 422       # only a place has a set
        m = cl.put(f"/story/profiles/{place['id']}/versions/v1/mesh", json={"resolution": 1536, "faces": 80000, "seed": 2})   # the things' models' settings
        assert m.status_code == 200 and m.json()["versions"][0]["mesh"]["faces"] == 80000
        assert cl.put(f"/story/profiles/{place['id']}/versions/v1/mesh", json={"model_id": "nope"}).status_code == 422
        t = cl.put(f"{base}/run", json={"texel_m": 0.02, "words": {"clean": "Take out {what}."}})
        assert t.status_code == 200 and t.json()["versions"][0]["set_run"]["texel_m"] == 0.02 and t.json()["versions"][0]["set_run"]["words"] == {"clean": "Take out {what}."}
        assert cl.put(f"{base}/run", json={"words": {"nope": "x"}}).status_code == 422
        assert cl.put(f"{base}/run", json={"lens_deg": 62.0, "relief": "sheet", "decimation": 3}).status_code == 200   # back to the fit's values for the job below
        sets = cl.get("/capabilities").json()["set"]
        assert len(sets["fit_models"]) == 1 and "loop_models" not in sets                                          # the fit's tile; no loop (D213)
        assert {w["key"] for w in sets["words"]} == set(SET_WORDS) and sets["texel_by_kind"]["room"] == 0.01              # the sentences' defaults, the bake's texel
        q = cl.post(f"{base}/fit", json={"camera_height_m": 1.6})
        assert q.status_code == 200, q.text
        rec = next(j for j in cl.get("/jobs").json()["items"] if j["id"] == q.json()["job_id"])["recipe"]
        assert (rec["lens_deg"], rec["relief"], rec["decimation"]) == (62.0, "sheet", 3)


def test_the_sentences_default_to_the_measured_ones_and_take_the_authors():
    """RS2c (G1 / G2): with no words kept every prompt is what it was; a kept sentence replaces its default, its placeholders filled."""
    assert fill_prompt("wall_back", "", "a farmhouse kitchen", "room") == fill_prompt("wall_back", "", "a farmhouse kitchen", "room", SetRun())
    assert fill_prompt("wall_back", "", "", "room").startswith("A wall, seen straight on: its surface continued plain and even")
    assert fill_prompt("facade_left", "red brick fronts", "", "street").startswith("A flat elevation of red brick fronts, seen square on")
    assert fill_prompt("road", "", "", "street").startswith("A flat plan view of the road's surface, seen from directly above")
    assert clean_prompt(["Ferry"]) == "Remove the ferry: only what was behind it remains — the water, the ground and the background continued, the same light."
    run = SetRun(words={"fill_plain": "{What}: bare plaster, nothing on it.", "clean": "Take out {what}; paint what was behind {it}."})
    assert fill_prompt("wall_back", "", "", "room", run) == "A wall: bare plaster, nothing on it."
    assert clean_prompt(["Ferry", "Cart"], run) == "Take out the ferry and the cart; paint what was behind them."
    assert set_words(SetRun(words={"clean": "Remove {what} {"}), "clean", what="the ferry", it="it").startswith("Remove the ferry: only what was behind it")   # a stray brace: the default
    assert set_words(SetRun(words={"clean": "Remove {what} from {where}"}), "clean", what="the ferry", it="it") == "Remove the ferry from {where}"                # an unknown name stays as written
    import pytest
    with pytest.raises(ValueError, match="no such sentence"):
        SetRun(words={"nope": "x"})
    assert set(SET_WORDS) == {"fill_facade", "fill_ground", "fill_plain", "fill_rest", "clean"}
