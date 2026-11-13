"""RS6a (D197, proto02 03; PG12): every shot reaches the compositor — a final made from a shot version's take (a One pass, image-to-video or
Speaking clip): its one footage layer the take's frames, its size and rate the take's, already assembled, owing nothing; its composition one
footage layer over the frame; the refusals (no take, another shot's clip, a rate a final cannot run at, a final version, no scene)."""
from __future__ import annotations

import json
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

FAKE = Path(__file__).parent / "fake_effectcraft.py"


def _clip(ws: Workspace, tmp: Path, fps: float, frames: int = 4, size: tuple[int, int] = (160, 128)):
    tmp.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(frames):
        p = tmp / f"f{fps}_{i}.png"
        Image.new("RGB", size, (40 * i, 90, 120)).save(p)
        files.append(p)
    return ClipStore(ws).create(files, model_id="wan22_i2v", fps=fps, prompt="she turns", start_asset_id="ast_start")


def test_a_take_becomes_a_final_and_its_composition(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st = StoryStore(ws)
        n = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()
        sid = n["shot_id"]
        body = {"shot_id": sid, "version": "v1"}
        r = cl.post("/finals/from-take", json=body)
        assert r.status_code == 422 and "no take yet" in r.json()["detail"]
        clip = _clip(ws, tmp_path / "src", 16)
        st.add_take(sid, "v1", "clip", clip.id, use=True)
        other = _clip(ws, tmp_path / "other", 16)
        assert "not a take of this shot" in cl.post("/finals/from-take", json={**body, "clip_id": other.id}).json()["detail"]
        odd = _clip(ws, tmp_path / "odd", 30)
        st.add_take(sid, "v1", "clip", odd.id, use=False)
        assert "30 fps" in cl.post("/finals/from-take", json={**body, "clip_id": odd.id}).json()["detail"]
        # the take's final: one footage layer, the take's frames, size and rate, assembled, nothing owed
        r = cl.post("/finals/from-take", json=body)
        assert r.status_code == 200, r.text
        f = r.json()
        assert [(x["id"], x["kind"], x["method"]) for x in f["layers"]] == [("footage", "footage", "take")]
        assert f["from_clip"] == clip.id and f["clip_id"] == clip.id and f["frames"] == 4 and f["rate"] == 16 and f["size"] == {"w": 160, "h": 128}
        assert f["assembled_at"] and f["assembly"]["stack"] == [] and f["shot_id"] == sid and f["shot_version"] == "v1"
        folder = tmp_path / "p" / "finals" / f["id"] / "footage" / "frames"
        assert sorted(p.name for p in folder.iterdir()) == ["0000.png", "0001.png", "0002.png", "0003.png"]
        assert cl.get(f"/finals/{f['id']}/owed").json()["items"] == []
        # its composition: one footage layer filling the frame
        c = cl.post(f"/finals/{f['id']}/composition")
        assert c.status_code == 200, c.text
        assert [(x["id"], x["kind"]) for x in c.json()["layers"]] == [("footage", "footage")] and c.json()["stack"] == [] and c.json()["stale"] is False
        proj = json.loads((tmp_path / "p" / "finals" / f["id"] / "comp.ecproj").read_text(encoding="utf-8"))
        assert [it["path"] for it in proj["items"].values() if it.get("type") == "Footage"] == ["footage/frames/0000.png"]
        # a final version keeps what it was made with; a shot with no scene has nothing to compose on
        st._change_part(sid, lambda p, _r: p.model_copy(update={"versions": [x.model_copy(update={"state": "final"}) for x in p.versions]}))
        assert "is final" in cl.post("/finals/from-take", json=body).json()["detail"]
        assert cl.post("/finals/from-take", json={"shot_id": "sht_nope", "version": "v1"}).status_code == 404
