"""D234 (proto01_rig 02 §13): the skeleton's other one-click utilities' racks — the guide's settings kept on the version (its route, its
defaults D229's), the shell rig's automatic-weight values (kept, bounded; their defaults the constants shellWeights.ts used), Read the hands
closer's values on FitSettings with the crop's read size reaching the engine's crop."""
from __future__ import annotations

import sys
from pathlib import Path

from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.params import declare  # noqa: E402
from loom2.recipes import parse_recipe  # noqa: E402
from loom2.shell_rig import SHELL_WEIGHTS, ShellRig  # noqa: E402
from loom2.story import FitSettings, GuideSettings  # noqa: E402


def test_the_defaults_are_the_constants_they_replace():
    g = GuideSettings()
    assert (g.lens_mm, g.hands, g.hand_points, g.passes, g.starts, g.start_curl) == (200.0, True, 10, 80, 4, 0.2)
    assert [g.roll_min, g.roll_max, g.flex_min, g.flex_max, g.dev_min, g.dev_max, g.spread_min, g.spread_max, g.thumb_min, g.thumb_max, g.curl_min, g.curl_max] == \
        [-180, 180, -70, 70, -35, 35, -10, 35, -30, 45, 0, 1]                  # stanceHands.ts' LO / HI (D229)
    assert [g.roll_step, g.flex_step, g.dev_step, g.spread_step, g.thumb_step, g.curl_step] == [30, 15, 10, 8, 10, 0.25]
    r = ShellRig()
    assert {k: getattr(r, k) for k in SHELL_WEIGHTS[:7]} == {"heat_core_cm": 1.0, "iterations": 600, "reach": 0.05, "facing_deg": 35.0, "leg_cm": 3.0,
                                                             "transfer_smooth": 8, "hybrid_smooth": 24}   # D236 added the placing values after these
    f = FitSettings()
    assert (f.closer_crop_px, f.closer_margin, f.closer_min, f.closer_inset, f.closer_inset2, f.closer_enough, f.closer_accept, f.closer_points) == \
        (768, 1.6, 0.06, 1.0, 0.3, 15, 10, 5)                                 # benchState.readHandsCloser's (E83)
    assert parse_recipe({"kind": "keypoints", "asset_id": "a"}).crop_px == 768
    for name in ("guide", "shell_rig"):
        assert all(x.declared for x in declare(name) if x.role == "setting")
    assert {x.key for x in declare("shell_rig") if x.role == "setting"} == set(SHELL_WEIGHTS)


def test_the_crop_is_read_at_the_racks_size(tmp_path: Path):
    from types import SimpleNamespace
    from loom2.engine.pipeline import crop_image
    src = tmp_path / "a.png"
    Image.new("RGB", (400, 600), (200, 200, 200)).save(src)
    q = SimpleNamespace(ws=SimpleNamespace(temp_dir=tmp_path / "tmp"))
    with Image.open(crop_image(q, src, [100, 100, 80, 80], "k")) as a, Image.open(crop_image(q, src, [100, 100, 80, 80], "k", 512)) as b:
        assert a.size == (768, 768) and b.size == (512, 512)


def test_the_routes_keep_the_guide_and_the_shell_weights(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from test_graph_parity_d64 import _pin_review
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        p = cl.post("/story/profiles", json={"name": "Nora", "cls": "character", "appearance": "a woman"}).json()
        r = cl.put(f"/story/profiles/{p['id']}/versions/v1/guide-settings", json={**GuideSettings().model_dump(), "lens_mm": 85, "hands": False})
        assert r.status_code == 200 and r.json()["versions"][0]["guide"]["lens_mm"] == 85 and r.json()["versions"][0]["guide"]["hands"] is False
        assert cl.put(f"/story/profiles/{p['id']}/versions/v1/guide-settings", json={"lens_mm": 5}).status_code == 422
        assert cl.put(f"/story/profiles/{p['id']}/versions/v9/guide-settings", json={}).status_code == 404
        url = f"/story/profiles/{p['id']}/versions/v1/shell-rig"
        cur = cl.get(url).json()
        r = cl.put(url, json={**cur, "hybrid_smooth": 40, "heat_core_cm": 2.5})
        assert r.status_code == 200 and (r.json()["hybrid_smooth"], r.json()["heat_core_cm"]) == (40, 2.5)
        assert cl.put(url, json={**r.json(), "facing_deg": 120}).status_code == 422
        f = cl.put(f"/story/profiles/{p['id']}/versions/v1/fit-settings", json={**FitSettings().model_dump(), "closer_crop_px": 1024})
        assert f.status_code == 200 and f.json()["versions"][0]["fit"]["closer_crop_px"] == 1024
