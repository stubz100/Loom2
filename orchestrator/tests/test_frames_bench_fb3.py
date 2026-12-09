"""FB3 (D222; .docs/proto03_frames 03): a frame of the Frames bench in Edit and back — the frame as the list makes it opened as an Edit document
(the frames before and after above it, hidden and locked, for reference), changed there, put back as a `picture` entry of the list that
stands for that frame over everything else; put back again, the same entry; its reference layers never in it; a hole shows the frame opened."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def _rgb(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert("RGB"))


def test_a_frame_in_edit_and_back(tmp_path: Path):
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 5).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        s = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"}).json()
        d = ws.path / "frames" / s["id"]
        opened = {n: (d / "in" / f"{n:04d}.png").read_bytes() for n in range(5)}
        assert cl.post(f"/frames/{s['id']}/edit-frame", json={"frame": 9}).status_code == 422
        r = cl.post(f"/frames/{s['id']}/edit-frame", json={"frame": 2})
        assert r.status_code == 200, r.text
        doc_id = r.json()["document_id"]
        docs = app.state.services.documents
        od = docs.get(doc_id)
        names = [(n.name, n.visible, n.locked) for n in od.doc.layers]
        assert names == [("frame 3 (after, reference)", False, True), ("frame 1 (before, reference)", False, True), ("Background", True, False)]
        assert od.doc.meta["frames"]["session"] == s["id"] and od.doc.meta["frames"]["frame"] == 2 and (od.doc.w, od.doc.h) == (160, 128)
        bg = od.doc.layers[-1].id
        assert np.array_equal(od.pixels[bg][..., :3], _rgb(d / "in" / "0002.png"))          # the frame as the list makes it (none yet: as opened)
        # changed in Edit: red, with a hole in the corner; the reference layers made visible (they stay out of what goes back)
        px = np.zeros((128, 160, 4), np.uint8)
        px[..., 0], px[..., 3] = 255, 255
        px[:10, :10, 3] = 0
        od.set_pixels(bg, px)
        for n in od.doc.layers[:2]:
            n.visible = True
        s = cl.post(f"/frames/{s['id']}/put-back", json={"document_id": doc_id}).json()
        assert [(e["kind"], e["frames"]) for e in s["edits"]] == [("picture", [2, 2])]
        out2 = _rgb(d / "out" / "0002.png")
        assert (out2[50, 80] == [255, 0, 0]).all()                                              # the picture, no reference over it
        assert np.array_equal(out2[:10, :10], _rgb(d / "in" / "0002.png")[:10, :10])            # the hole shows the frame opened
        assert all((d / "out" / f"{n:04d}.png").read_bytes() == opened[n] for n in (0, 1, 3, 4))
        # put back again, green: the same entry
        px[..., 0], px[..., 1] = 0, 255
        od.set_pixels(bg, px)
        s = cl.post(f"/frames/{s['id']}/put-back", json={"document_id": doc_id}).json()
        assert len(s["edits"]) == 1 and (_rgb(d / "out" / "0002.png")[50, 80] == [0, 255, 0]).all()
        assert cl.post(f"/frames/{s['id']}/edit-frame", json={"frame": 2}).json()["document_id"] == doc_id      # opened again: the same document
        assert cl.post(f"/frames/{s['id']}/edit-frame", json={"frame": 3}).json()["document_id"] != doc_id
        # switched off: the frame as opened; on again and written back: the take's frame 2 is the picture
        eid = s["edits"][0]["id"]
        s = cl.patch(f"/frames/{s['id']}/edits/{eid}", json={"on": False}).json()
        assert (d / "out" / "0002.png").read_bytes() == opened[2]
        s = cl.patch(f"/frames/{s['id']}/edits/{eid}", json={"on": True}).json()
        w = cl.post(f"/frames/{s['id']}/write").json()
        take = ws.path / "finals" / fid / "footage" / "passes" / w["id"]
        assert (_rgb(take / "0002.png")[50, 80] == [0, 255, 0]).all() and (take / "0001.png").read_bytes() == opened[1]
        # refused: a document of no session, one of another session, none at all
        other = docs.create("plain", 160, 128)
        assert cl.post(f"/frames/{s['id']}/put-back", json={"document_id": other.doc.id}).status_code == 422
        assert cl.post(f"/frames/{s['id']}/put-back", json={"document_id": "doc_nope"}).status_code == 404
