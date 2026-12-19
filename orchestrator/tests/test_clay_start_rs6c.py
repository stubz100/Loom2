"""RS6c (D197 G4, proto02 01 §5.5): a shot's clip starts from its clay — an image-to-video job for a shot with a scene takes a start (and an
end) that is, or descends from, a picture made from that scene (a pass; an edit of one through the lineage); a picture from elsewhere — another
shot's scene, an import — is refused with why; a shot with no scene (before RS3) and a free clip (no shot) are not checked; Speaking's
still too.
D259: a picture given to the shot from the Bin is its own to start from too."""
from __future__ import annotations

import hashlib
import sys
from pathlib import Path

from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.clay_lineage import made_from_clay  # noqa: E402
from loom2.config import AppState  # noqa: E402


def _png(p: Path, colour: tuple[int, int, int]) -> bytes:
    Image.new("RGB", (64, 64), colour).save(p)
    return p.read_bytes()


def test_a_shots_clip_starts_from_its_clay(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    svc = app.state.services
    with TestClient(app, headers={"X-Loom-Token": svc.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        a = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()
        b = cl.post("/story/flow/shots", json={"title": "Road", "after": a["id"], "scene": "new"}).json()
        shot = lambda sid: cl.get(f"/story/shots/{sid}").json()["versions"][0]   # noqa: E731
        va, vb = shot(a["shot_id"]), shot(b["shot_id"])

        def clay_pass(v: dict, colour: tuple[int, int, int]) -> str:
            data = _png(tmp_path / f"pass{colour}.png", colour)
            sha = hashlib.sha256(data).hexdigest()
            assert cl.put(f"/blobs/{sha}", content=data, headers={"Content-Type": "application/octet-stream"}).status_code in (200, 201, 204)
            st = cl.get(f"/stages/{v['stage_id']}").json()
            r = cl.post(f"/stages/{v['stage_id']}/passes", json={"camera_id": v["camera_id"], "revision": st["revision"], "size": {"w": 64, "h": 64}, "passes": {"clay": sha}})
            assert r.status_code == 200, r.text
            return [e for e in r.json()["passes"] if e["camera_id"] == v["camera_id"]][-1]["assets"]["clay"]   # the pass's own id (not "the newest image": two can share a time)
        mine, theirs = clay_pass(va, (90, 90, 90)), clay_pass(vb, (40, 40, 40))
        src = tmp_path / "import.png"
        _png(src, (200, 10, 10))
        imported = cl.post("/assets/import", json={"paths": [str(src)], "suite": "import"}).json()["items"][0]["id"]
        cat = svc.catalogue
        edited = cat.ingest_file(Path(_png_path(tmp_path)), kind="image", move=False, suite="edit", parents=[mine]).id   # an edit of the clay still
        assert made_from_clay(cat, mine, va["stage_id"]) and made_from_clay(cat, edited, va["stage_id"])
        assert not made_from_clay(cat, theirs, va["stage_id"]) and not made_from_clay(cat, imported, va["stage_id"])
        caps = cl.get("/capabilities").json()["defaults"]["i2v"]

        def submit(start: str, end: str | None = None, shot_id: str | None = a["shot_id"]):
            rec = {"kind": "i2v", "model_id": caps, "start_asset": start, "width": 832, "height": 480, "frames": 9, "fps": 16, "prompt_text": "she turns",
                   **({"end_asset": end} if end else {})}
            return cl.post("/jobs", json={"recipe": rec, "stage": True, **({"origin": {"suite": "story", "surface": "for_shot", "payload": {"shot_id": shot_id, "version": "v1"}}} if shot_id else {})})
        assert submit(mine).status_code == 200 and submit(edited).status_code == 200                # its clay, and an edit of it
        r = submit(imported)
        assert r.status_code == 422 and "not from Gate's clay" in r.json()["detail"] and "For a shot" in r.json()["detail"]
        assert submit(theirs).status_code == 422                                                   # another shot's scene is not this one's
        assert "end picture" in submit(mine, imported).json()["detail"]
        assert submit(imported, shot_id=None).status_code == 200                                    # a free clip: not a shot's
        # D259 (proto04_UI UQ2): a picture given to the shot from the Bin is the shot's to start from
        assert cl.post(f"/story/shots/{a['shot_id']}/versions/v1/take", json={"kind": "image", "id": imported, "use": False, "source": "bin"}).status_code == 200
        assert submit(imported).status_code == 200
        assert submit(theirs).status_code == 422                                                   # another scene's pass, not given: still refused
        # Speaking's still: the version's frame
        r = cl.post(f"/story/shots/{a['shot_id']}/versions/v1/lipsync", json={"image_asset_id": imported, "audio_asset_id": "ast_none"})
        assert r.status_code == 422


def _png_path(tmp: Path) -> str:
    p = tmp / "edited.png"
    Image.new("RGB", (64, 64), (120, 120, 120)).save(p)
    return str(p)
