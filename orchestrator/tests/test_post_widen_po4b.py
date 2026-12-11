"""PO4b (D224; E68f's outpaint): Post's Widen — room painted beyond the frame over everything below with Wan 2.2 Fun VACE, on Repair's graph.
The sides checked (each axis at most half the frame again, even pixels), the control video's canvas and mask, the graph against the pinned
engine's nodes, the composite (the picture below exactly in the middle of the grown canvas, the room the model's), the step's layer placed
so the picture lines up with the frame, and the route's refusals."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.engine.graphs import repair_pieces  # noqa: E402
from loom2.routes.finals import widen_sides  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_post_repair_po4 import FAKE, _clip  # noqa: E402


def test_the_sides():
    assert widen_sides([100, 0, 101, 0], 832, 480) == [100, 0, 100, 0]                  # even pixels
    assert widen_sides([0, 60, 0, 60], 832, 480) == [0, 60, 0, 60]
    assert widen_sides([416, 0, 0, 240], 832, 480) == [416, 0, 0, 240]                   # half again on each axis, all on one side
    for bad in ([300, 0, 200, 0], [0, 200, 0, 50], [4, 4, 4, 0], None, [1, 2, 3]):
        with pytest.raises(ValueError):
            widen_sides(bad, 832, 480)


def test_the_widen_graph_checks_against_the_engine(tmp_path: Path, object_info: dict):
    from loom2.engine.contract import check_graph
    from loom2.engine.graphs import WIDEN_PROMPT, build_layer_pass
    from loom2.models import registry
    from loom2.recipes import LayerPass
    from loom2.roster import ROSTER_BY_ID, Roster
    spec = next(s for s in registry.SPECS.values() if s.recipes.repair)
    root = tmp_path / "models"
    for rid in spec.weights():
        e = ROSTER_BY_ID[rid]
        (root / e.folder).mkdir(parents=True, exist_ok=True)
        (root / e.folder / e.name).write_bytes(b"x" * 16)
    roster = Roster(root, variant="full").scan()
    rec = LayerPass(final_id="fin_1", layer_id="footage", preset="widen", scope="below", model_id=spec.id, widen=[144, 0, 144, 0])
    c = build_layer_pass(rec, roster, 3, "p", {"video": "ctl.mp4", "mask": "m.png", "zero": "z.png", "w": 896, "h": 384, "frames": 81, "fps": 16,
                                              "keep": 81, "pieces": repair_pieces(81), "post_w": 832, "post_h": 480, "pid": "proc_x", "below": [2], "signature": "s"})
    assert [p for p in check_graph(object_info, c.graph) if "not in enum" not in p] == []
    assert c.graph["8"]["inputs"]["text"] == WIDEN_PROMPT and c.summary["preset"] == "widen" and c.summary["widen"] == [144, 0, 144, 0]
    words = LayerPass(final_id="fin_1", layer_id="footage", preset="widen", scope="below", model_id=spec.id, widen=[0, 40, 0, 40], prompt_text="the sky above, the quay below")
    assert build_layer_pass(words, roster, 3, "p", {"video": "v", "mask": "m", "zero": "z", "w": 640, "h": 480, "frames": 13, "fps": 16, "keep": 13,
                                                   "pieces": repair_pieces(13), "post_w": 832, "post_h": 480}).graph["8"]["inputs"]["text"] == "the sky above, the quay below"
    with pytest.raises(ValueError):
        LayerPass(final_id="fin_1", layer_id="footage", preset="widen", scope="below", model_id=spec.id)                       # no sides
    with pytest.raises(ValueError):
        LayerPass(final_id="fin_1", layer_id="footage", preset="widen", scope="layer", model_id=spec.id, widen=[40, 0, 40, 0])
    with pytest.raises(ValueError):
        LayerPass(final_id="fin_1", layer_id="footage", preset="repair", scope="below", model_id=spec.id, area=[0, 0, 50, 50], widen=[40, 0, 40, 0])


def test_the_picture_sits_exactly_in_the_middle(tmp_path: Path):
    from loom2.engine.finishers import widen_composite
    below, made = [], []
    rng = np.random.default_rng(3)
    for i in range(2):
        b = tmp_path / f"b{i}.png"
        Image.fromarray((rng.random((240, 400, 3)) * 255).astype(np.uint8)).save(b)
        below.append(b)
        m = tmp_path / f"m{i}.png"
        Image.new("RGB", (320, 160), (250, 10, 10)).save(m)                     # VACE's frames at the work size, the whole canvas
        made.append(m)
    out = widen_composite(made, below, [100, 0, 60, 40], tmp_path / "out")
    a = np.asarray(Image.open(out[1]).convert("RGB"), dtype=np.int16)
    src = np.asarray(Image.open(below[1]).convert("RGB"), dtype=np.int16)
    assert a.shape == (280, 560, 3)                                               # 400 + 100 + 60, 240 + 0 + 40
    assert (a[10:230, 110:490] == src[10:230, 10:390]).all()                      # inside its feathered edge: the picture exactly
    assert (a[0, 110:490] == src[0, 10:390]).all()                                # the top not widened: its edge whole
    assert abs(int(a[100, 20, 0]) - 250) <= 2 and abs(int(a[270, 300, 0]) - 250) <= 2   # the room: the model's


def test_the_route_and_the_layer_placed(tmp_path: Path):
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
        assert cl.post(url, json={"preset": "widen", "scope": "layer", "widen": [20, 0, 20, 0]}).status_code == 422
        assert cl.post(url, json={"preset": "widen", "scope": "below"}).status_code == 422                         # no sides dragged
        bad = cl.post(url, json={"preset": "widen", "scope": "below", "widen": [60, 0, 30, 0]})                      # 90 px across a 160 px frame
        assert bad.status_code == 422 and "half the frame again" in bad.text
        r = cl.post(url, json={"preset": "widen", "scope": "below", "widen": [40, 0, 39, 0], "words": "the alley goes on"})
        assert r.status_code == 200, r.text
        job = cl.get(f"/jobs/{r.json()['job_id']}").json()
        assert job["recipe"]["preset"] == "widen" and job["recipe"]["widen"] == [40, 0, 38, 0] and job["recipe"]["prompt_text"] == "the alley goes on"
        caps = cl.get("/capabilities").json()["stage"]["layer_passes"]
        assert caps["widen"]["model_id"] == caps["repair"]["model_id"] == job["recipe"]["model_id"] and caps["widen"]["max"] == 0.5

        # the step's frames land (as the finisher writes them): its layer is the grown canvas, placed so the picture lines up with the frame
        from loom2.compositions import CompositionStore
        from loom2.finals import FinalStore, ProcessingLayer
        store = FinalStore(ws)
        f = store.get(fid)
        d = store.processing_dir(fid, "proc_footage") / "frames"
        d.mkdir(parents=True)
        for i in range(f.frames):
            Image.new("RGB", (160 + 40 + 38, 128), (9, 9, 9)).save(d / f"{i:04d}.png")
        store.set_processing(fid, ProcessingLayer(id="proc_footage", above="footage", preset="widen", strength=0.1, model_id=job["recipe"]["model_id"],
                                                  job_id="job_x", frames=f.frames, made_at="2026-12-11T09:00:00Z", signature="s", widen=[40, 0, 38, 0]))
        assert cl.post(f"/finals/{fid}/composition/sync").status_code == 200
        c = CompositionStore(ws).get(store.get(fid))
        lid = c.processing["proc_footage"]
        props = {p["path"]: p["value"] for p in cl.get(f"/finals/{fid}/composition/layers/{lid}").json()["properties"]}
        assert props["transform/anchor"][:2] == [119.0, 64.0] and props["transform/position"][:2] == [79.0, 64.0]   # 238/2 − 40: its left 40 px beyond the frame
        assert next(cl_ for cl_ in c.layers if cl_.id == "proc_footage").name.startswith("Processed · Widen")
