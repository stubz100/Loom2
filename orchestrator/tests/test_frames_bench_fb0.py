"""FB0 (D221, D222; .docs/proto03_frames 03): the Frames bench's sessions.

- A layer opened on its own: linked at once, its frames and thumbnails served, written back as a take of the layer (shown), one take per
  session however often it is written (FQ2).
- The stack at a layer: rendered by a queued `frames_open` job (the fake EffectCraft), written back as a step over the layer (*Processed ·
  Frames*), one step per session, the composition replacing its footage on a second write.
- The sound (the shot's lines over its length), the ids, the media key."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

FAKE = Path(__file__).parent / "fake_effectcraft.py"


def _app(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    return create_app(state)


def test_a_layer_opened_and_written_back_as_its_take(tmp_path: Path):
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 5).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        assert cl.post("/frames", json={"final_id": fid, "layer_id": "nope", "scope": "layer"}).status_code == 422
        r = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"})
        assert r.status_code == 200, r.text
        s = r.json()
        assert s["state"] == "ready" and s["frames"] == 5 and s["size"] == [160, 128] and s["source"]["kind"] == "post_layer" and s["job_id"] is None
        assert [x["id"] for x in cl.get("/frames", params={"final_id": fid}).json()["items"]] == [s["id"]]
        png = cl.get(f"/frames/{s['id']}/frame/3")
        assert png.status_code == 200 and png.headers["content-type"] == "image/png"
        thumb = cl.get(f"/frames/{s['id']}/frame/3", params={"size": 64})
        assert thumb.status_code == 200 and thumb.headers["content-type"] == "image/webp"
        assert cl.get(f"/frames/{s['id']}/frame/5").status_code == 404 and cl.get("/frames/frs_00000000").status_code == 404
        assert cl.get("/frames/proc_x").status_code == 404                                           # not a session id
        assert cl.get(f"/frames/{s['id']}/sound.wav").status_code == 404                              # no line in this shot
        key = app.state.services.app.media_key
        bare = TestClient(app, headers={})
        assert bare.get(f"/frames/{s['id']}/frame/0", params={"k": key}).status_code == 200            # an <img> reads it with the media key
        assert bare.get(f"/frames/{s['id']}", params={"k": key}).status_code == 401                    # the record is not media
        w = cl.post(f"/frames/{s['id']}/write").json()
        assert w["kind"] == "take" and w["id"].startswith("take_") and w["session"]["writes"] == 1
        lay = next(x for x in cl.get(f"/finals/{fid}").json()["layers"] if x["id"] == "footage")
        assert lay["source"] == w["id"] and lay["takes"][-1]["preset"] == "frames" and lay["takes"][-1]["session"] == s["id"]
        w2 = cl.post(f"/frames/{s['id']}/write").json()
        lay = next(x for x in cl.get(f"/finals/{fid}").json()["layers"] if x["id"] == "footage")
        assert w2["id"] == w["id"] and w2["session"]["writes"] == 2 and [t["id"] for t in lay["takes"]].count(w["id"]) == 1   # FQ2: one take per session
        assert cl.delete(f"/frames/{s['id']}").json() == {"deleted": s["id"]}
        assert cl.get(f"/frames/{s['id']}").status_code == 404
        assert next(x for x in cl.get(f"/finals/{fid}").json()["layers"] if x["id"] == "footage")["source"] == w["id"]   # what it wrote stays


def test_written_back_while_a_frame_is_being_read(tmp_path: Path):
    """The page reads the frames it shows: on Windows a file open for reading cannot be deleted, and Write back answered 500 (the browser run
    of 2026-12-29). It waits a moment for the reader now."""
    import threading
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Read", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 5).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        s = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"}).json()
        reader = open(tmp_path / "p" / "frames" / s["id"] / "out" / "0003.png", "rb")
        done = threading.Timer(0.15, reader.close)
        done.start()
        try:
            r = cl.post(f"/frames/{s['id']}/write")
        finally:
            done.join()
        assert r.status_code == 200, r.text
        assert r.json()["kind"] == "take"


async def test_the_stack_opened_by_a_job_and_written_back_as_a_step(tmp_path: Path, object_info: dict):
    import test_lifecycle
    from test_compositions_ae1 import FAKE as EC_FAKE, N, S, _final_assembled
    from test_layer_pass_ae4 import _wav
    from loom2.compositions import CompositionStore
    from loom2.effectcraft import EffectCraft
    from loom2.finals import FinalStore
    from loom2.frames_bench import FrameStore, open_session, sound, write_back
    from loom2.origin import JobOrigin
    from loom2.stages import StageStore
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        rig.app.update_settings({"effectcraft": {"cli": str(EC_FAKE)}})
        st = StageStore(rig.ws).create("Room")
        f, _ = _final_assembled(rig.ws, st.id, st.cameras[0].id, tmp_path / "src")
        ec = EffectCraft(rig.app)
        cs = CompositionStore(rig.ws)
        cs.make(f, ec)
        meta = {"final_layer": None, "asset_id": "ast_line1", "node_id": None, "index": None, "speaker": "prf_mara", "text": "Hello", "duration_s": 0.5}
        cs.add_audio(FinalStore(rig.ws).get(f.id), ec, _wav(tmp_path / "line.wav", seconds=0.5), meta, 0.0625, "Mara · Hello")
        ec.stop()
        s = open_session(rig.ws, f, "post_below", "fig", "Fig down")
        assert s.state == "opening" and s.frames == 0
        with pytest.raises(ValueError, match="not opened"):
            write_back(rig.ws, s)
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "frames_open", "session_id": s.id}, origin=JobOrigin(suite="stage", surface="frames_open", ref=s.id))[0]
        j = await rig.wait(job.id, timeout=60)
        assert j.status == "done", (j.error, j.log_tail[-4:])
        s = FrameStore(rig.ws).get(s.id)
        assert s.state == "ready" and s.frames == N and s.signature and s.below and j.result["session_id"] == s.id
        assert Image.open(FrameStore(rig.ws).frame_path(s, 0)).size == (S, S)
        wav = sound(rig.ws, s)
        assert wav is not None and wav.is_file() and wav.name.startswith("sound_")                    # the line over the shot's length
        kind, pid = write_back(rig.ws, s)
        store = FinalStore(rig.ws)
        rec = next(p for p in store.get(f.id).processing if p.id == pid)
        assert kind == "step" and rec.preset == "frames" and rec.above == "fig" and rec.frames == N and rec.signature == s.signature
        assert len(list((store.processing_dir(f.id, pid) / "frames").glob("*.png"))) == N
        ec = EffectCraft(rig.app)
        c = cs.sync_sources(store.get(f.id), ec)
        name = next(cl.name for cl in c.layers if cl.id == pid)
        assert name.startswith("Processed · Frames")
        kind2, pid2 = write_back(rig.ws, FrameStore(rig.ws).get(s.id))
        assert pid2 == pid and len(store.get(f.id).processing) == 1                                    # FQ2: one step per session
        c2 = cs.sync_sources(store.get(f.id), ec)
        assert c2.processing[pid] == c.processing[pid]                                                 # the same layer, its footage replaced
        ec.stop()
        # a failed opening keeps its reason on the session
        bad = open_session(rig.ws, f, "post_below", "nope", "nobody down")
        jb = await rig.wait(rig.queue.submit({"kind": "frames_open", "session_id": bad.id})[0].id, timeout=60)
        assert jb.status == "failed" and FrameStore(rig.ws).get(bad.id).state == "failed" and "no layer nope" in (FrameStore(rig.ws).get(bad.id).error or "")
    finally:
        await rig.close()
