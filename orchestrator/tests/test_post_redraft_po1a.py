"""PO1a (D204, proto02 08 §7.3): Post's draft brought in again in place — a shot's Post made from a take takes the shot's new take: the same
final (never a second one), its footage frames, size, rate and length the new take's; the composition keeps every edit (a mask, an audio
line) and its other layers, its size and length follow; the takes made on the old frames are retired (kept, marked stale, the layer showing
its own frames); a processing layer over it reads stale; the refusals (the same take, a render of the Post, a layered final)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.compositions import CompositionStore  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.finals import FinalStore  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

FAKE = Path(__file__).parent / "fake_effectcraft.py"


def _clip(ws: Workspace, tmp: Path, fps: float, frames: int, size: tuple[int, int], tint: int, model: str = "wan22_i2v"):
    tmp.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(frames):
        p = tmp / f"f{tint}_{i}.png"
        Image.new("RGB", size, (tint, 10 * i, 120)).save(p)
        files.append(p)
    return ClipStore(ws).create(files, model_id=model, fps=fps, prompt="she turns", start_asset_id="ast_start")


def test_the_new_take_comes_in_place(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st = StoryStore(ws)
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        first = _clip(ws, tmp_path / "a", 16, 4, (160, 128), 10)
        st.add_take(sid, "v1", "clip", first.id, use=True)
        f = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()
        fid = f["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        # an edit on the footage (a mask) and a take made on it (a pass's result, shown)
        cs = CompositionStore(ws)
        c = cs.get(FinalStore(ws).get(fid))
        r = cl.post(f"/finals/{fid}/composition/command", json={"id": "layer.addMask", "params": {"layer": c.layers[0].layer, "rect": [4, 4, 40, 40], "shape": "rect"}})
        assert r.status_code == 200, r.text
        rev = r.json()["composition"]["revision"]
        store = FinalStore(ws)
        d = store.pass_dir(fid, "footage", "passes/take_1")
        d.mkdir(parents=True)
        for i in range(4):
            Image.new("RGB", (160, 128), (200, 0, 0)).save(d / f"{i:04d}.png")
        store.add_take(fid, "footage", {"id": "take_1", "preset": "cleanup", "strength": 0.1, "model_id": "m", "job_id": "job_x", "frames": 4, "seed": 0, "made_at": "now"})
        assert store.get(fid).layers[0].source == "take_1"
        # refusals: the take already in, a render of the Post
        assert "draft already" in cl.post(f"/finals/{fid}/draft", json={}).json()["detail"]
        render = _clip(ws, tmp_path / "r", 16, 4, (160, 128), 30, model="composition")
        st.add_take(sid, "v1", "clip", render.id, use=True)
        assert "render of the shot's Post" in cl.post(f"/finals/{fid}/draft", json={}).json()["detail"]
        # the new take: longer, larger, at 24 fps — in place
        second = _clip(ws, tmp_path / "b", 24, 6, (192, 144), 90)
        st.add_take(sid, "v1", "clip", second.id, use=True)
        r = cl.post(f"/finals/{fid}/draft", json={})
        assert r.status_code == 200, r.text
        fin, comp = r.json()["final"], r.json()["composition"]
        assert fin["id"] == fid and fin["from_clip"] == second.id and fin["frames"] == 6 and fin["rate"] == 24 and fin["size"] == {"w": 192, "h": 144}
        assert fin["draft_rev"] == 1
        assert len([x for x in cl.get("/finals").json()["items"] if x.get("shot_id") == sid]) == 1          # one Post per shot
        frames = tmp_path / "p" / "finals" / fid / "footage" / "frames"
        assert sorted(p.name for p in frames.iterdir()) == [f"{i:04d}.png" for i in range(6)]
        assert Image.open(frames / "0000.png").size == (192, 144)
        layer = fin["layers"][0]
        assert layer["source"] is None and layer["takes"][0]["id"] == "take_1" and layer["takes"][0]["stale"] is True   # retired, kept
        assert comp["revision"] > rev and comp["stale"] is False and comp["sources"]["footage"] is None
        proj = json.loads((tmp_path / "p" / "finals" / fid / "comp.ecproj").read_text(encoding="utf-8"))
        cp = next(iter(proj["comps"].values()))
        assert (cp["width"], cp["height"], cp["frameRate"], cp["duration"]) == (192, 144, 24.0, 0.25)
        lay = next(x for x in cp["layers"] if x["id"] == c.layers[0].layer)
        assert lay["masks"] and (lay["in"], lay["out"]) == (0.0, 0.25)                                    # the edit kept, the layer over the new length
        assert [it["path"] for it in proj["items"].values() if it.get("type") == "Footage"] == ["footage/frames/0000.png"]
        # a layered final takes no take: its own build comes in (PO1b) — and only from an assembly
        st.add_take(sid, "v1", "clip", first.id, use=True)
        lay_f = store.get(fid).model_copy(update={"from_clip": None})
        store.save(lay_f)
        assert "assemble the shot first" in cl.post(f"/finals/{fid}/draft", json={}).json()["detail"]
        store.save(lay_f.model_copy(update={"assembled_at": None}))
        assert "not assembled" in cl.post(f"/finals/{fid}/draft", json={}).json()["detail"]


def test_a_processing_layer_reads_stale_after_the_draft_changes(tmp_path: Path):
    """The signature of the stack below a processing layer counts the draft: the same layers on a new take differ; at draft 0 nothing
    changes (the signatures made before PO1a stay)."""
    pj = {"items": {"5": {"id": 5, "type": "Footage", "path": "footage/frames/0000.png"}}, "comps": {"1": {"layers": [{"id": 7, "item": 5, "name": "the take"}]}}}
    layers = CompositionStore._comp_layers(pj)
    s0 = CompositionStore._layer_signature(pj, layers, [7])
    assert CompositionStore._layer_signature(pj, layers, [7], 0) == s0
    assert CompositionStore._layer_signature(pj, layers, [7], 1) != s0
    assert CompositionStore._layer_signature(pj, layers, [7], 2) != CompositionStore._layer_signature(pj, layers, [7], 1)
