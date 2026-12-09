"""FB1 (D221, D222, FQ3; .docs/proto03_frames 03): paint, clone and erase on the Frames bench — each stroke an entry of the session's edit list,
drawn as EffectCraft's Paint (`paint.stroke`) into the session's own project, its frames rendered into `out/` while `in/` stays as opened; an
edit switched off or removed makes the project again from the list; written back, the painted frames go where the session came from."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.frames_bench import FrameEdit, FrameSession, FrameSource, check_stroke, stroke_params  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402

PTS = [[40.0, 30.0], [60.0, 40.0], [80.0, 50.0]]


def _s(n: int = 10) -> FrameSession:
    return FrameSession(id="frs_0000abcd", name="t", source=FrameSource(kind="post_layer", final_id="fin_1", layer_id="footage"), state="ready", frames=n, rate=16,
                        size=[160, 128])


def test_a_stroke_as_effectcrafts_paint():
    brush = stroke_params(FrameEdit(id="e1", kind="brush", frames=[3, 3], data={"points": PTS, "diameter": 30, "color": [1, 0, 0, 1]}), 7, 16)
    assert brush["durationMode"] == "singleFrame" and brush["frame"] == 3 and brush["layer"] == 7 and brush["comp"] == "frames" and brush["color"] == [1, 0, 0, 1]
    assert brush["sizePressure"] is False and brush["diameter"] == 30.0                          # every option named: the session's panel never leaks in
    rng = stroke_params(FrameEdit(id="e2", kind="eraser", frames=[2, 6], data={"points": PTS}), 7, 16)
    assert (rng["durationMode"], rng["customFrames"], rng["frame"], rng["eraseMode"]) == ("custom", 5, 2, "paintOnly")
    shift = stroke_params(FrameEdit(id="e3", kind="clone", frames=[4, 4], data={"points": PTS, "source": {"mode": "shift", "value": -2}, "offset": [5, -3]}), 7, 16)
    assert shift["cloneTimeShift"] == -2 / 16 and shift["lockSourceTime"] is False and shift["clonePosition"] == [45.0, 27.0]
    held = stroke_params(FrameEdit(id="e4", kind="clone", frames=[5, 9], data={"points": PTS, "source": {"mode": "frame", "value": 3}}), 7, 16)
    assert held["lockSourceTime"] is True and held["cloneTime"] == 3 / 16 and held["clonePosition"] == [40.0, 30.0] and "cloneTimeShift" not in held


def test_what_a_stroke_may_ask():
    s = _s()
    check_stroke(s, FrameEdit(id="a", kind="clone", frames=[5, 9], data={"points": PTS, "source": {"mode": "frame", "value": 3}}))
    for e, why in ((FrameEdit(id="b", kind="clone", frames=[1, 3], data={"points": PTS, "source": {"mode": "shift", "value": -2}}), "outside"),   # reads frame −1
                   (FrameEdit(id="c", kind="clone", frames=[1, 3], data={"points": PTS, "source": {"mode": "shift", "value": 0}}), "copies nothing"),
                   (FrameEdit(id="d", kind="brush", frames=[8, 12], data={"points": PTS}), "not the session's"),
                   (FrameEdit(id="e", kind="brush", frames=[2, 2], data={"points": []}), "points"),
                   (FrameEdit(id="f", kind="hold", frames=[2, 2], data={"points": PTS}), "no edit kind")):
        with pytest.raises(ValueError, match=why):
            check_stroke(s, e)
    check_stroke(s, FrameEdit(id="g", kind="clone", frames=[1, 3], data={"points": PTS, "source": {"mode": "shift", "value": 0}, "offset": [10, 0]}))   # another place


def _png_bytes(p: Path) -> bytes:
    return p.read_bytes()


def test_paint_clone_erase_switched_removed_and_written_back(tmp_path: Path):
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 6).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        s = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"}).json()
        d = ws.path / "frames" / s["id"]
        opened = {n: _png_bytes(d / "in" / f"{n:04d}.png") for n in range(6)}
        url = f"/frames/{s['id']}/strokes"
        assert cl.post(url, json={"kind": "clone", "frames": [0, 2], "points": PTS, "source": {"mode": "shift", "value": -1}}).status_code == 422   # reads frame −1
        r = cl.post(url, json={"kind": "brush", "frames": [2, 2], "points": PTS, "diameter": 20, "color": [1, 0, 0]})
        assert r.status_code == 200, r.text
        s = r.json()
        assert [(e["kind"], e["frames"], e["on"]) for e in s["edits"]] == [("brush", [2, 2], True)] and s["ec_layer"] is not None
        assert _png_bytes(d / "out" / "0002.png") != opened[2] and _png_bytes(d / "out" / "0001.png") == opened[1]   # the frame painted, its neighbours as opened
        assert all(_png_bytes(d / "in" / f"{n:04d}.png") == opened[n] for n in range(6))                          # in/ never written
        s = cl.post(url, json={"kind": "clone", "frames": [3, 5], "points": PTS, "source": {"mode": "frame", "value": 1}}).json()   # the face from frame 1 over 3–5
        s = cl.post(url, json={"kind": "eraser", "frames": [2, 2], "points": PTS}).json()
        proj = json.loads((d / "bench.ecproj").read_text(encoding="utf-8"))
        paint = next(l for c in proj["comps"].values() for l in c["layers"])["paint"]
        assert [(x["kind"], x["durationMode"]) for x in paint] == [("brush", "singleFrame"), ("clone", "custom"), ("eraser", "singleFrame")]
        assert paint[1]["lockSourceTime"] is True and paint[1]["cloneTime"] == 1 / 16 and paint[2]["eraseMode"] == "paintOnly"
        assert "frames/" not in json.dumps(proj) or all(not str(it.get("path", "")).startswith(str(ws.path)) for it in proj["items"].values())   # footage relative
        assert all(_png_bytes(d / "out" / f"{n:04d}.png") != opened[n] for n in (3, 4, 5))
        # switched off: the project made again without it, its frames back to the frames opened
        clone = next(e for e in s["edits"] if e["kind"] == "clone")
        s = cl.patch(f"/frames/{s['id']}/edits/{clone['id']}", json={"on": False}).json()
        paint = next(l for c in json.loads((d / "bench.ecproj").read_text(encoding="utf-8"))["comps"].values() for l in c["layers"])["paint"]
        assert [x["kind"] for x in paint] == ["brush", "eraser"] and all(_png_bytes(d / "out" / f"{n:04d}.png") == opened[n] for n in (3, 4, 5))
        s = cl.patch(f"/frames/{s['id']}/edits/{clone['id']}", json={"on": True}).json()
        assert _png_bytes(d / "out" / "0004.png") != opened[4]
        brush = next(e for e in s["edits"] if e["kind"] == "brush")
        s = cl.delete(f"/frames/{s['id']}/edits/{brush['id']}").json()
        assert [e["kind"] for e in s["edits"]] == ["clone", "eraser"]
        assert cl.delete(f"/frames/{s['id']}/edits/edt_nope").status_code == 404
        # written back: the painted frames are the take's
        w = cl.post(f"/frames/{s['id']}/write").json()
        take = ws.path / "finals" / fid / "footage" / "passes" / w["id"]
        assert _png_bytes(take / "0004.png") == _png_bytes(d / "out" / "0004.png") != opened[4] and _png_bytes(take / "0000.png") == opened[0]
