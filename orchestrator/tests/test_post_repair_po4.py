"""PO4a (D207; E68f): Post's Repair — a still area painted out over everything below with Wan 2.2 Fun VACE. The pieces (81 frames, each led in
by the last 9 repaired frames of the one before), the work size, the graph against the pinned engine's nodes (one graph, the pieces chained),
the composite (the picture below as it was, only the area changed), the route's refusals and its area clipped to the Post."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.engine.graphs import repair_pieces  # noqa: E402
from loom2.engine.pipeline import repair_work_size  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

FAKE = Path(__file__).parent / "fake_effectcraft.py"


def test_the_pieces_and_the_work_size():
    assert repair_pieces(13) == [(0, 13)] and repair_pieces(81) == [(0, 81)] and repair_pieces(10) == [(0, 13)]
    assert repair_pieces(161) == [(0, 81), (72, 81), (144, 17)]                        # joined: 81 + 72 + 8 = 161
    for n in (82, 161, 241, 257):
        p = repair_pieces(n)
        assert all((ln - 1) % 4 == 0 for _, ln in p) and p[0][1] + sum(ln - 9 for _, ln in p[1:]) >= n
        assert all(p[k + 1][0] == p[k][0] + p[k][1] - 9 for k in range(len(p) - 1))     # each next starts 9 before the last ended
    assert repair_work_size(848, 480, 399360) == (832, 480) and repair_work_size(1216, 704, 399360) == (832, 480)
    assert repair_work_size(640, 360, 399360) == (640, 352)                             # never up


def test_the_repair_graph_checks_against_the_engine(tmp_path: Path, object_info: dict):
    from loom2.engine.contract import check_graph
    from loom2.engine.graphs import REPAIR_PROMPT, build_layer_pass
    from loom2.models import registry
    from loom2.recipes import LayerPass
    from loom2.roster import ROSTER_BY_ID, Roster
    spec = next(s for s in registry.SPECS.values() if s.recipes.repair)
    assert spec not in registry.video_specs() and "open" in ROSTER_BY_ID[spec.id].variants          # Apache-2.0: the open variant too
    root = tmp_path / "models"
    for rid in spec.weights():
        e = ROSTER_BY_ID[rid]
        (root / e.folder).mkdir(parents=True, exist_ok=True)
        (root / e.folder / e.name).write_bytes(b"x" * 16)
    roster = Roster(root, variant="full").scan()
    rec = LayerPass(final_id="fin_1", layer_id="footage", preset="repair", scope="below", model_id=spec.id, area=[600, 40, 200, 200])
    pieces = repair_pieces(161)
    c = build_layer_pass(rec, roster, 3, "p", {"video": "ctl.mp4", "mask": "m.png", "zero": "z.png", "w": 832, "h": 480, "frames": 161, "fps": 16,
                                              "keep": 161, "pieces": pieces, "post_w": 1216, "post_h": 704, "pid": "proc_x", "below": [2], "signature": "s"})
    g = c.graph
    assert [p for p in check_graph(object_info, g) if "not in enum" not in p] == []
    assert sum(1 for x in g.values() if x["class_type"] == "WanVaceToVideo") == 3
    assert g["p1_led"]["inputs"]["image"] == ["p0_dec", 0] and g["p1_led"]["inputs"]["batch_index"] == 72      # led in from the piece before
    assert g["p1_zrep"]["inputs"]["amount"] == 9 and g["p2_new"]["inputs"]["batch_index"] == 9
    assert g["8"]["inputs"]["text"] == REPAIR_PROMPT and c.summary["post"] == [1216, 704] and c.summary["area"] == [600, 40, 200, 200]
    assert c.summary["processing"]["pid"] == "proc_x"
    with pytest.raises(ValueError):
        LayerPass(final_id="fin_1", layer_id="footage", preset="repair", scope="below", model_id=spec.id)                    # no area
    with pytest.raises(ValueError):
        LayerPass(final_id="fin_1", layer_id="footage", preset="repair", scope="layer", model_id=spec.id, area=[0, 0, 50, 50])


def test_only_the_area_changes(tmp_path: Path):
    from loom2.engine.finishers import repair_composite
    below, made = [], []
    for i in range(3):
        b = tmp_path / f"b{i}.png"
        Image.new("RGB", (400, 240), (40, 90, 140)).save(b)
        below.append(b)
        m = tmp_path / f"m{i}.png"
        Image.new("RGB", (200, 120), (250, 10, 10)).save(m)                     # VACE's frames at the work size
        made.append(m)
    out = repair_composite(made, below, [100, 60, 120, 80], (400, 240), tmp_path / "out")
    a = np.asarray(Image.open(out[1]).convert("RGB"), dtype=np.int16)
    assert a.shape == (240, 400, 3)
    assert (a[:40, :] == [40, 90, 140]).all() and (a[:, :80] == [40, 90, 140]).all()   # outside the area (and its feather): the picture below exactly
    assert abs(int(a[100, 160, 0]) - 250) <= 2                                           # inside: the repaired picture


def _clip(ws: Workspace, tmp: Path, frames: int):
    tmp.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(frames):
        p = tmp / f"f{i}.png"
        Image.new("RGB", (160, 128), (10, 10 * i, 120)).save(p)
        files.append(p)
    return ClipStore(ws).create(files, model_id="wan22_i2v", fps=16, prompt="she turns", start_asset_id="ast_start")


def test_the_route(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 4).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        cl.post(f"/finals/{fid}/composition")
        url = f"/finals/{fid}/layers/footage/pass"
        assert cl.post(url, json={"preset": "repair", "scope": "layer", "area": [0, 0, 40, 40]}).status_code == 422
        assert cl.post(url, json={"preset": "repair", "scope": "below"}).status_code == 422                       # no area drawn
        assert cl.post(url, json={"preset": "repair", "scope": "below", "area": [155, 0, 40, 40]}).status_code == 422   # 5 px inside the picture
        r = cl.post(url, json={"preset": "repair", "scope": "below", "area": [120, 100, 80, 80], "words": "a plain brick wall"})
        assert r.status_code == 200, r.text
        job = cl.get(f"/jobs/{r.json()['job_id']}").json()
        assert job["recipe"]["preset"] == "repair" and job["recipe"]["area"] == [120, 100, 40, 28] and job["recipe"]["prompt_text"] == "a plain brick wall"
        assert job["recipe"]["model_id"] == next(m["model_id"] for k, m in cl.get("/capabilities").json()["stage"]["layer_passes"].items() if k == "repair")
