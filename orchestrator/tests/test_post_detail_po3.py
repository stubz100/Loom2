"""PO3 (D206, D202; E70): Post's Detail — DFR's detail stage over everything below. The Post grows to the detail size first (≈ 0.9 MP,
multiples of 64, the draft covering it), every unparented picture layer scaled with it about the centre, a snapshot kept before; the graph
(LTX-2.5 with the pixel IC-LoRA, the stack below halved as the reference, ×2, 3 steps) checks against the pinned engine's nodes; a new draft
into a grown Post keeps its size and scales the draft's layers to cover it again; the refusals."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.compositions import detail_size  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

FAKE = Path(__file__).parent / "fake_effectcraft.py"


def test_the_detail_size():
    """E70's sizes: a Wan Draft 832 / 848 × 480 → 1216×704, an LTX Draft 1024×576 → 1280×704; a portrait turned; a draft already that large
    kept (on the grid); never more than ≈ 0.9 MP (+2 %)."""
    assert detail_size(832, 480) == (1216, 704) and detail_size(848, 480) == (1216, 704) and detail_size(1024, 576) == (1280, 704)
    assert detail_size(480, 848) == (704, 1216) and detail_size(1280, 704) == (1280, 704)
    for w, h in ((832, 480), (640, 640), (160, 128), (720, 1280)):
        W, H = detail_size(w, h)
        assert W % 64 == 0 and H % 64 == 0 and W * H <= 901120 * 1.1 and W >= w and H >= h


def test_the_detail_graph_checks_against_the_engine(tmp_path: Path, object_info: dict):
    from loom2.engine.contract import check_graph
    from loom2.engine.graphs import DETAIL_PROMPT, build_layer_pass
    from loom2.models import registry
    from loom2.recipes import LayerPass
    from loom2.roster import ROSTER_BY_ID, Roster
    spec = registry.get("ltx25-distilled-bf16")
    assert spec is not None and spec.recipes.detail == "ltx25-ic-lora-pixel" and spec in registry.video_specs()   # D249 (KY3b): also an image-to-video model now (D206 had it out of the panels)
    root = tmp_path / "models"
    for rid in spec.weights():
        e = ROSTER_BY_ID[rid]
        (root / e.folder).mkdir(parents=True, exist_ok=True)
        (root / e.folder / e.name).write_bytes(b"x" * 16)
    roster = Roster(root, variant="full").scan()
    rec = LayerPass(final_id="fin_1", layer_id="footage", preset="detail", scope="below", model_id=spec.id)
    c = build_layer_pass(rec, roster, 7, "p", {"video": "in.mp4", "w": 1216, "h": 704, "frames": 81, "fps": 16, "keep": 77, "pid": "proc_x", "below": [3, 2], "signature": "s"})
    assert c.summary["processing"] == {"pid": "proc_x", "below": [3, 2], "signature": "s"}                  # the step's record for the finisher
    g = c.graph
    probs = [p for p in check_graph(object_info, g) if "not in enum" not in p]       # the file names are not in the capture's lists
    assert probs == []
    assert g["13"]["inputs"]["width"] == 608 and g["13"]["inputs"]["height"] == 352                  # the reference at half the Post's size
    assert g["6"]["inputs"]["strength_model"] == 0.5 and g["29"]["inputs"]["sigmas"].count(",") == 3   # the IC-LoRA at 0.5, 3 steps
    assert g["20"]["inputs"]["text"] == DETAIL_PROMPT and c.summary["keep"] == 77 and c.summary["width"] == 1216
    with pytest.raises(ValueError):
        LayerPass(final_id="fin_1", layer_id="footage", preset="detail", scope="layer", model_id=spec.id)   # a step, not a layer's take
    from loom2.engine.graphs import CompileError
    with pytest.raises(CompileError):
        build_layer_pass(rec, roster, 7, "p", {"video": "in.mp4", "w": 1200, "h": 704, "frames": 81, "fps": 16})


def _clip(ws: Workspace, tmp: Path, frames: int, size: tuple[int, int], tint: int):
    tmp.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(frames):
        p = tmp / f"f{tint}_{i}.png"
        Image.new("RGB", size, (tint, 10 * i, 120)).save(p)
        files.append(p)
    return ClipStore(ws).create(files, model_id="wan22_i2v", fps=16, prompt="she turns", start_asset_id="ast_start")


def _layers(tmp_path: Path, fid: str) -> tuple[dict, list[dict]]:
    proj = json.loads((tmp_path / "p" / "finals" / fid / "comp.ecproj").read_text(encoding="utf-8"))
    comp = next(iter(proj["comps"].values()))
    return comp, comp["layers"]


def test_detail_grows_the_post_and_a_new_draft_keeps_it(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st = StoryStore(ws)
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 4, (160, 128), 10).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        c0 = cl.post(f"/finals/{fid}/composition").json()
        foot = c0["layers"][0]["layer"]
        hand = cl.post(f"/finals/{fid}/composition/layer", json={"kind": "solid", "color": "#000000"}).json()["result"]
        # refusals: Detail on a layer's own frames
        assert cl.post(f"/finals/{fid}/layers/footage/pass", json={"preset": "detail", "scope": "layer"}).status_code == 422
        # Detail from the footage down: the Post grows to the detail size first, the job queued on LTX-2.5
        r = cl.post(f"/finals/{fid}/layers/footage/pass", json={"preset": "detail", "scope": "below"})
        if app.state.services.app.settings.variant == "open":                                     # CI's open run: LTX-2.5 is full-only (D26)
            assert r.status_code == 422 and "not in this build" in r.text                         # refused before anything moves:
            comp, _ = _layers(tmp_path, fid)
            assert (comp["width"], comp["height"]) == (160, 128)                                  # the Post not grown
            assert cl.get(f"/finals/{fid}/composition/snapshots").json()["items"] == []          # and no snapshot kept for it
            return
        assert r.status_code == 200, r.text
        job = cl.get(f"/jobs/{r.json()['job_id']}").json()
        assert job["recipe"]["model_id"] == "ltx25-distilled-bf16" and job["recipe"]["preset"] == "detail" and job["recipe"]["scope"] == "below"
        W, H = detail_size(160, 128)
        comp, layers = _layers(tmp_path, fid)
        assert (comp["width"], comp["height"]) == (W, H)
        k = max(W / 160, H / 128)
        by = {l["id"]: l for l in layers}
        assert by[foot]["position"][:2] == pytest.approx([W / 2, H / 2]) and by[foot]["scale"][:2] == pytest.approx([100 * k, 100 * k])
        assert by[hand]["scale"][:2] == pytest.approx([100 * k, 100 * k])                                       # every unparented layer
        c = cl.get(f"/finals/{fid}/composition").json()
        assert c["size"] == {"w": W, "h": H} and c["scale"] == pytest.approx(k)
        snaps = cl.get(f"/finals/{fid}/composition/snapshots").json()["items"]
        assert snaps[0]["why"] == f"before the Post grew to {W}×{H} for Detail"
        # a second Detail: no growing again
        assert cl.post(f"/finals/{fid}/layers/footage/pass", json={"preset": "detail", "scope": "below"}).status_code == 200
        assert len(cl.get(f"/finals/{fid}/composition/snapshots").json()["items"]) == len(snaps)
        # a new take of another size: the Post keeps its size, the footage scaled to cover it again
        st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / "b", 6, (192, 144), 90).id, use=True)
        assert cl.post(f"/finals/{fid}/draft", json={}).status_code == 200, "redraft"
        comp, layers = _layers(tmp_path, fid)
        k2 = max(W / 192, H / 144)
        foot_l = next(l for l in layers if l["id"] == foot)
        assert (comp["width"], comp["height"]) == (W, H) and foot_l["scale"][:2] == pytest.approx([100 * k2, 100 * k2])
        assert next(l for l in layers if l["id"] == hand)["scale"][:2] == pytest.approx([100 * k, 100 * k])     # a hand layer is not the draft's
        assert cl.get(f"/finals/{fid}/composition").json()["scale"] == pytest.approx(k2)
