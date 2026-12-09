"""FB2 (D222; .docs/proto03_frames 03): the frames themselves on the Frames bench — hold a frame over a range, replace a range by other frames
(a slip is a replace from a few frames away), drop a range and fill it by blending its neighbours. They act before any paint: the frame map
(each frame as the opened frames it is made of) is written as `base/`, and FB1's strokes paint on it."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.frames_bench import FrameEdit, FrameSession, FrameSource, check_op, frame_map, retimed  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def _s(edits: list[FrameEdit], n: int = 10) -> FrameSession:
    return FrameSession(id="frs_0000abcd", name="t", source=FrameSource(kind="post_layer", final_id="fin_1", layer_id="footage"), state="ready", frames=n, rate=16,
                        size=[160, 128], edits=edits)


def E(kind: str, a: int, b: int, **data) -> FrameEdit:
    return FrameEdit(id=f"{kind}{a}", kind=kind, frames=[a, b], data=data)


def test_the_frame_map():
    m = frame_map(_s([E("hold", 3, 5, source=1)]))
    assert [m[f] for f in (2, 3, 4, 5, 6)] == [[(2, 1.0)], [(1, 1.0)], [(1, 1.0)], [(1, 1.0)], [(6, 1.0)]]
    m = frame_map(_s([E("replace", 6, 7, **{"from": 4})]))                     # the range slipped two frames later
    assert (m[6], m[7]) == ([(4, 1.0)], [(5, 1.0)])
    m = frame_map(_s([E("drop", 2, 3)]))                                        # filled from frames 1 and 4: 2/3 · 1/3, then 1/3 · 2/3
    assert [(k, round(w, 4)) for k, w in m[2]] == [(1, 0.6667), (4, 0.3333)] and [(k, round(w, 4)) for k, w in m[3]] == [(1, 0.3333), (4, 0.6667)]
    m = frame_map(_s([E("hold", 1, 1, source=8), E("replace", 5, 5, **{"from": 1})]))   # a later operation reads what the earlier left
    assert m[5] == [(8, 1.0)]
    assert retimed(_s([E("hold", 3, 5, source=1)])) == {3, 4, 5}
    off = E("hold", 3, 5, source=1)
    off.on = False
    assert retimed(_s([off])) == set()


def test_what_an_operation_may_ask():
    s = _s([])
    check_op(s, E("hold", 3, 5, source=9))
    for e, why in ((E("hold", 3, 5, source=12), "hold which frame"), (E("hold", 4, 4, source=4), "changes nothing"),
                   (E("replace", 6, 9, **{"from": 8}), "not all the session's"), (E("replace", 2, 3, **{"from": 2}), "changes nothing"),
                   (E("drop", 0, 2), "keep the first and the last"), (E("drop", 7, 9), "keep the first and the last"),
                   (E("hold", 8, 12, source=1), "not the session's"), (E("brush", 1, 2), "no frame operation")):
        with pytest.raises(ValueError, match=why):
            check_op(s, e)


def _px(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert("RGB"), np.int16)


def test_hold_replace_drop_with_paint_switched_and_written_back(tmp_path: Path):
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 9).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        s = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"}).json()
        d = ws.path / "frames" / s["id"]
        url = f"/frames/{s['id']}/frame-ops"
        opened = {n: (d / "in" / f"{n:04d}.png").read_bytes() for n in range(9)}
        assert cl.post(url, json={"kind": "drop", "frames": [0, 1]}).status_code == 422
        s = cl.post(url, json={"kind": "hold", "frames": [3, 5], "source": 1}).json()
        assert all((d / "out" / f"{n:04d}.png").read_bytes() == opened[1] for n in (3, 4, 5)) and (d / "out" / "0002.png").read_bytes() == opened[2]
        assert s["ec_layer"] is None                                                   # no paint yet: EffectCraft not asked
        s = cl.post(url, json={"kind": "replace", "frames": [6, 7], "from": 4}).json()   # slipped two frames later — 4 is held frame 1 now
        assert (d / "out" / "0006.png").read_bytes() == opened[1] and (d / "out" / "0007.png").read_bytes() == opened[1]
        s = cl.post(url, json={"kind": "drop", "frames": [1, 1]}).json()
        blend = (_px(d / "in" / "0000.png") + _px(d / "in" / "0002.png")) / 2
        assert np.abs(_px(d / "out" / "0001.png") - blend).max() <= 1                  # the neighbours blended, half and half
        # a brush stroke on a held frame: painted on the base (the held frame), not on the frame opened
        r = cl.post(f"/frames/{s['id']}/strokes", json={"kind": "brush", "frames": [4, 4], "points": [[40, 30], [60, 40]], "color": [1, 0, 0]})
        assert r.status_code == 200, r.text
        s = r.json()
        import json as _json
        proj = _json.loads((d / "bench.ecproj").read_text(encoding="utf-8"))
        assert any("base" in str(it.get("path", "")) for it in proj["items"].values())   # the project reads base/
        hold = next(e for e in s["edits"] if e["kind"] == "hold")
        r = cl.patch(f"/frames/{s['id']}/edits/{hold['id']}", json={"on": False})
        assert r.status_code == 200, r.text
        s = r.json()
        for n in (3, 5):
            got = (d / "out" / f"{n:04d}.png").read_bytes()
            assert got == opened[n], (n, [k for k in opened if opened[k] == got], (d / "base" / f"{n:04d}.png").read_bytes() == opened[n])
        assert (d / "out" / "0006.png").read_bytes() == opened[4]                       # the replace now reads frame 4 itself
        w = cl.post(f"/frames/{s['id']}/write").json()
        take = ws.path / "finals" / fid / "footage" / "passes" / w["id"]
        assert (take / "0006.png").read_bytes() == opened[4] and (take / "0000.png").read_bytes() == opened[0]
        assert (take / "0004.png").read_bytes() == (d / "out" / "0004.png").read_bytes() != opened[4]   # the painted frame
