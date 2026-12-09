"""FB4 (D222; .docs/proto03_frames 03): make again here — a region of a range made again by a model (Repair, Clean up, Face, Lip-sync: the Post
graph's pass over frames), from the frames under the paint, into the session's own run folder; the result composited inside the region (its
feather ramping inward, outside the frame exactly as it was), standing for those frames over the frame operations and under the paint.

The jobs are not run here (no engine): the recipe is checked as submitted, the model's frames are written by hand and handed to
`finish_remake`, the follower is driven by a stub queue."""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.frames_bench import FrameEdit, FrameSession, FrameSource, FrameStore, check_remake, finish_remake, overrides, region_box, region_mask  # noqa: E402
from loom2.recipes import node_folder  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def _rgb(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert("RGB"), np.int16)


def _s(n: int = 10) -> FrameSession:
    return FrameSession(id="frs_0000abcd", name="t", source=FrameSource(kind="post_layer", final_id="fin_1", layer_id="footage"), state="ready", frames=n, rate=16,
                        size=[160, 128])


def R(preset: str, a: int, b: int, keys: list[tuple[int, list[float]]]) -> FrameEdit:
    return FrameEdit(id="edt_0000aaaa", kind="remake", frames=[a, b], data={"preset": preset, "region": {"keys": [{"frame": f, "box": bx} for f, bx in keys]},
                                                                           "dir": "runs/edt_0000aaaa", "status": "queued"})


def test_the_region_moves_between_its_keys_and_fades_inward():
    reg = {"keys": [{"frame": 2, "box": [10, 10, 40, 40]}, {"frame": 6, "box": [50, 30, 40, 60]}]}
    assert region_box(reg, 0) == [10, 10, 40, 40] and region_box(reg, 9) == [50, 30, 40, 60]      # held before the first, after the last
    assert region_box(reg, 4) == [30, 20, 40, 50]                                                  # half way
    m = region_mask([20, 10, 40, 30], 100, 60, 10)
    assert m.shape == (60, 100) and m[25, 40] == 1.0                                               # inside, deeper than the feather
    assert m[5, 40] == 0 and m[25, 10] == 0 and m[25, 61] == 0                                     # outside: nothing of the remake
    assert 0 < m[11, 40] < m[14, 40] < 1                                                           # the ramp, inward from the edge
    hard = region_mask([20, 10, 40, 30], 100, 60, 0)
    assert hard[10, 20] == 1 and hard[9, 20] == 0 and hard[10, 60] == 0
    with pytest.raises(ValueError, match="draw the region"):
        region_box({"keys": []}, 0)


def test_what_a_remake_may_ask():
    s = _s()
    check_remake(s, R("repair", 2, 4, [(2, [10, 10, 40, 40])]))
    check_remake(s, R("face", 0, 4, [(0, [10, 10, 40, 40]), (4, [100, 60, 60, 60])]))
    for e, why in ((R("creative", 2, 4, [(2, [10, 10, 40, 40])]), "make again here with"),
                   (R("repair", 8, 12, [(8, [10, 10, 40, 40])]), "not the session's"),
                   (R("face", 2, 4, [(2, [10, 10, 40, 40])]), "at least five"),
                   (R("cleanup", 2, 4, [(2, [150, 10, 40, 40])]), "not inside the frame"),
                   (R("cleanup", 2, 4, [(2, [10, 10, 8, 40])]), "smaller than 16"),
                   (R("repair", 2, 4, [(2, [10, 10, 40, 40]), (4, [140, 10, 40, 40])]), "at frame 4")):
        with pytest.raises(ValueError, match=why):
            check_remake(s, e)
    assert node_folder("frames/frs_0000abcd/runs/edt_0000aaaa/res") and not node_folder("frames/frs_0000abcd/out")


def test_a_region_made_again_composited_switched_and_written_back(tmp_path: Path, monkeypatch):
    from test_post_face_po5 import _clip
    import loom2.routes.frames as rf
    followed: list[tuple[str, str, str]] = []
    monkeypatch.setattr(rf, "follow_remake", lambda svc, sid, eid, jid, poll_s=0.5: followed.append((sid, eid, jid)))
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        svc = app.state.services
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 5).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        s = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"}).json()
        d = ws.path / "frames" / s["id"]
        opened = {n: (d / "in" / f"{n:04d}.png").read_bytes() for n in range(5)}
        assert cl.get(f"/frames/{s['id']}/speakers").json() == {"items": []}                  # no line laid on the shot's lanes
        # a hold first: the remake reads the frames as the list makes them under the paint (frame 3 shows frame 1)
        s = cl.post(f"/frames/{s['id']}/frame-ops", json={"kind": "hold", "frames": [3, 3], "source": 1}).json()
        body = {"preset": "repair", "frames": [2, 3], "keys": [{"frame": 2, "box": [20, 20, 40, 40]}, {"frame": 3, "box": [40, 30, 40, 40]}], "feather": 0,
                "words": "a clean wall"}
        r = cl.post(f"/frames/{s['id']}/remakes", json=body)
        assert r.status_code == 200, r.text
        s = r.json()
        e = s["edits"][-1]
        assert e["kind"] == "remake" and e["frames"] == [2, 3] and e["data"]["status"] == "queued" and e["data"]["dir"] == f"runs/{e['id']}"
        assert followed == [(s["id"], e["id"], e["data"]["job_id"])]
        job = svc.queue.get(e["data"]["job_id"])
        run = f"frames/{s['id']}/runs/{e['id']}"
        rc = job.recipe
        assert rc["kind"] == "layer_pass" and rc["preset"] == "repair" and rc["into"] == f"{run}/res" and rc["prompt_text"] == "a clean wall"
        assert rc["frames"] == [f"{run}/in/0000.png", f"{run}/in/0001.png"] and rc["rate"] == 16
        assert rc["area"] == [20.0, 20.0, 60.0, 50.0]                                        # the region's bounds over the range
        assert (d / "runs" / e["id"] / "in" / "0001.png").read_bytes() == opened[1]          # frame 3 under the paint: the held frame 1
        cl.post(f"/jobs/{job.id}/cancel")                                                    # nothing runs here: the model's frames come by hand
        # refused while it runs: switched or removed
        assert cl.patch(f"/frames/{s['id']}/edits/{e['id']}", json={"on": False}).status_code == 409
        assert cl.delete(f"/frames/{s['id']}/edits/{e['id']}").status_code == 409
        # the model's frames (all blue) come back: inside the region blue, outside exactly the frames as the list made them
        res = d / "runs" / e["id"] / "res"
        res.mkdir(parents=True)
        for i in range(2):
            Image.new("RGB", (160, 128), (0, 0, 255)).save(res / f"{i:04d}.png")
        sess = FrameStore(ws).get(s["id"])
        sess = finish_remake(ws, svc.effectcraft, sess, e["id"], [f"{run}/res/0000.png", f"{run}/res/0001.png"])
        assert next(x for x in sess.edits if x.id == e["id"]).data["status"] == "done" and set(overrides(sess)) == {2, 3}
        o2, o3 = _rgb(d / "out" / "0002.png"), _rgb(d / "out" / "0003.png")
        assert (o2[30, 30] == [0, 0, 255]).all() and (o3[40, 50] == [0, 0, 255]).all()
        assert np.array_equal(o2[5:15, :], _rgb(d / "in" / "0002.png")[5:15, :])            # above the region: the frame as it was
        assert np.array_equal(o3[:, 90:], _rgb(d / "in" / "0001.png")[:, 90:])              # frame 3 still the held frame 1 outside
        assert all((d / "out" / f"{n:04d}.png").read_bytes() == opened[n] for n in (0, 1, 4))
        # paint goes on top of a remake: a brush over frame 2
        s = cl.post(f"/frames/{s['id']}/strokes", json={"kind": "brush", "frames": [2, 2], "points": [[30, 30], [34, 30]], "diameter": 8, "color": [1, 0, 0]}).json()
        assert (_rgb(d / "out" / "0002.png")[30, 30] != [0, 0, 255]).any()                  # the project's render (the fake's: flat), over base/
        assert (_rgb(d / "out" / "0003.png")[40, 50] == [0, 0, 255]).all()                  # not painted: the remake
        # switched off: the frames under it again; on: the remake again
        s = cl.patch(f"/frames/{s['id']}/edits/{e['id']}", json={"on": False}).json()
        assert (_rgb(d / "out" / "0003.png")[40, 50] != [0, 0, 255]).any()
        s = cl.patch(f"/frames/{s['id']}/edits/{e['id']}", json={"on": True}).json()
        assert (_rgb(d / "out" / "0003.png")[40, 50] == [0, 0, 255]).all()
        w = cl.post(f"/frames/{s['id']}/write").json()
        take = ws.path / "finals" / fid / "footage" / "passes" / w["id"]
        assert (_rgb(take / "0003.png")[40, 50] == [0, 0, 255]).all()
        # refused: a face over too few frames, a lip-sync with no line laid, a region outside the frame
        bad = cl.post(f"/frames/{s['id']}/remakes", json={**body, "preset": "face"})
        assert bad.status_code == 422 and "at least five" in bad.text
        bad = cl.post(f"/frames/{s['id']}/remakes", json={**body, "preset": "lipsync", "frames": [0, 4]})
        assert bad.status_code == 422 and "line" in bad.text
        bad = cl.post(f"/frames/{s['id']}/remakes", json={**body, "keys": [{"frame": 2, "box": [150, 20, 40, 40]}]})
        assert bad.status_code == 422


def test_the_follower_takes_the_chain_to_its_last_job(tmp_path: Path, monkeypatch):
    """A face's read queues its heads, the heads the paste: the follower walks `next_job_id` to the last job and finishes with its frames;
    a failed step fails the remake with the reason."""
    import loom2.routes.frames as rf
    jobs = {"job_a": SimpleNamespace(status="done", result={"next_job_id": "job_b"}, error=None),
            "job_b": SimpleNamespace(status="running", result={}, error=None)}
    finished: list[list[str]] = []
    saved: dict[str, FrameSession] = {}
    s = _s(5)
    e = R("face", 0, 4, [(0, [10, 10, 40, 40])])
    e.data["job_id"] = "job_a"
    s.edits.append(e)

    class Store:
        def __init__(self, ws):
            pass

        def get(self, sid):
            return saved.get(sid, s)

        def save(self, x):
            saved[x.id] = x
            return x
    monkeypatch.setattr(rf, "FrameStore", Store)
    monkeypatch.setattr(rf, "finish_remake", lambda ws, ec, x, eid, frames: finished.append(frames) or x)
    monkeypatch.setattr(rf, "fail_remake", lambda ws, x, eid, why: next(y for y in x.edits if y.id == eid).data.update(status="failed", error=why) or x)
    svc = SimpleNamespace(ws=object(), effectcraft=None, queue=SimpleNamespace(get=jobs.get), hub=SimpleNamespace(broadcast=lambda *a: None))

    async def go() -> None:
        rf.follow_remake(svc, s.id, e.id, "job_a", poll_s=0.01)
        rf.follow_remake(svc, s.id, e.id, "job_a", poll_s=0.01)                  # one follower per remake
        await asyncio.sleep(0.05)
        assert e.data["job_id"] == "job_b" and e.data["status"] == "running" and not finished
        jobs["job_b"].status, jobs["job_b"].result = "done", {"frames": ["x/0000.png"]}
        await asyncio.sleep(0.05)
        assert finished == [["x/0000.png"]] and e.id not in rf._FOLLOWED
        e.data |= {"status": "queued", "job_id": "job_c"}
        jobs["job_c"] = SimpleNamespace(status="failed", result={}, error="out of memory")
        rf.resume_remakes(svc, s)
        await asyncio.sleep(0.05)
        assert e.data["status"] == "failed" and "out of memory" in e.data["error"]
    asyncio.run(go())
