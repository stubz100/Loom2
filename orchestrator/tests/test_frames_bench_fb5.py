"""FB5 (D222, D223; .docs/proto03_frames 03 §10): lip-sync frame by frame on the Frames bench.

FB5-2, the mouth chart (D222 FQ5, World first): a character version's close-up and shapes, picked by hand from its Bin (roles
`mouth_<key>`), carried to a new version, let go when the picture leaves its home.

FB5-3, the mouth lane and the 2D paste (D223 a): a shape per frame proposed from the words (letters read as shapes), set by hand, slipped
against the sound; pasted from the speaker's chart onto the frames under the paint — sized by the head's region (the close-up's cut),
centred on the frame's own lips, under the mouth's soft mask; a frame without a shape untouched.

FB5-4, the head made again following the lane (D223 b): the bench's Lip-sync with `lane` sends the chart's pictures frame by frame
(`LayerPass.face_lane`) and the chart's close-up as the face's picture; the chain's read writes them, cut where the reference's head was
cut, as the face video's windows, and queues the head batches with no talking head.

FB5-1, the words on the frames: the lines laid on the shot's lanes over the session; a line's words placed by the aligner (a queued CPU job
in the voices venv — here `fake_align.py`), the E82 bias taken out and moved to where the line plays; a word moved by hand, kept when the
model places the line again."""
from __future__ import annotations

import sys
import time
from pathlib import Path

import pytest
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.config import AppState  # noqa: E402
from loom2.api import create_app  # noqa: E402
from loom2.frames_bench import ALIGN_BIAS_S, FrameStore, words_on_frames  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

HERE = Path(__file__).parent


def test_the_words_on_the_frames():
    line = {"in": 1.0, "out": 3.0, "start": 1.0}                         # the file plays from shot second 1 (its sample t − 1)
    b = ALIGN_BIAS_S
    got = words_on_frames([{"w": "Wait.", "start": 0.25 + b, "end": 0.5 + b}, {"w": "street", "start": 1.0 + b, "end": 1.02 + b},
                           {"w": "gone", "start": 2.5 + b, "end": 2.9 + b}], line, 16, 64)
    assert [(w.w, w.f0, w.f1, w.by) for w in got] == [("Wait.", 20, 24, "model"), ("street", 32, 33, "model")]   # at least a frame; past the line's end dropped
    late = words_on_frames([{"w": "x", "start": 0.0, "end": 0.2}], {"in": 2.0, "out": 3.0, "start": 1.95}, 16, 64)
    assert [(w.f0, w.f1) for w in late] == [(32, 33)]                      # begun before the line plays: from where it plays


def _app(tmp_path: Path, fail: bool = False):
    models = tmp_path / "models"
    (models / "audio_encoders").mkdir(parents=True)
    (models / "audio_encoders" / "wav2vec2_large_english_fp16.safetensors").write_bytes(b"0")   # the roster sees S2V's audio encoder
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(models),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(HERE / "fake_effectcraft.py")},
                                     "voices": {"python": sys.executable, "align": str(HERE / "fake_align.py")}})
    return create_app(state)


def _wait(cl, jid: str, timeout: float = 60) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        j = cl.get(f"/jobs/{jid}").json()
        if j["status"] in ("done", "failed", "cancelled"):
            return j
        time.sleep(0.1)
    raise TimeoutError(jid)


def test_a_lines_words_placed_moved_and_placed_again(tmp_path: Path, monkeypatch):
    from test_layer_pass_ae4 import _wav
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        svc = app.state.services
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 32).id, use=True)          # 2 s at 16
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        s = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"}).json()
        assert cl.get(f"/frames/{s['id']}/lines").json() == {"items": [], "aligner": None}
        prof = cl.post("/story/profiles", json={"name": "Nora"}).json()
        a = svc.catalogue.ingest_file(_wav(tmp_path / "line.wav", seconds=1.2), kind="audio", suite="story", prompt_text="Wait I know this", params={})
        store = StoryStore(ws)
        n = store.create_node("dialogue", "Line", lines=[{"speaker": prof["id"], "text": "Wait I know this", "audio_asset_id": a.id, "audio_text": "Wait I know this"}])
        r = cl.post(f"/finals/{fid}/composition/audio", json={"asset_id": a.id, "layer_id": "footage", "node_id": n.id, "index": 0, "t": 0.5})
        assert r.status_code == 200, r.text
        lines = cl.get(f"/frames/{s['id']}/lines").json()["items"]
        assert len(lines) == 1 and lines[0]["text"] == "Wait I know this" and lines[0]["f0"] == 8 and lines[0]["f1"] > 8 and not lines[0]["placed"]
        layer = lines[0]["layer"]
        assert cl.post(f"/frames/{s['id']}/words", json={"layer": 999}).status_code == 422
        j = _wait(cl, cl.post(f"/frames/{s['id']}/words", json={"layer": layer}).json()["job_id"])
        assert j["status"] == "done", j.get("error")
        sess = cl.get(f"/frames/{s['id']}").json()
        words = sess["lip"]["lines"][0]["words"]
        assert [w["w"] for w in words] == ["Wait", "I", "know", "this"] and all(w["by"] == "model" for w in words)
        assert words[0]["f0"] == round((0.5 + 0.1 - ALIGN_BIAS_S) * 16) and all(8 <= w["f0"] < w["f1"] <= lines[0]["f1"] for w in words)   # where the line plays
        assert cl.get(f"/frames/{s['id']}/lines").json()["items"][0]["placed"]
        # a word moved by hand, kept when the line is placed again
        r = cl.patch(f"/frames/{s['id']}/words", json={"layer": layer, "index": 2, "f0": 20, "f1": 23})
        assert r.status_code == 200 and r.json()["lip"]["lines"][0]["words"][2] == {"w": "know", "f0": 20, "f1": 23, "by": "hand"}
        assert cl.patch(f"/frames/{s['id']}/words", json={"layer": layer, "index": 2, "f0": 30, "f1": 40}).status_code == 422   # past the last frame
        w1 = FrameStore(ws).get(s["id"]).lip.lines[0].words[1]
        assert cl.patch(f"/frames/{s['id']}/words", json={"layer": layer, "index": 2, "f0": w1.f0, "f1": 23}).status_code == 422   # would cover "I"
        r = cl.patch(f"/frames/{s['id']}/words", json={"layer": layer, "index": 2, "f0": w1.f1 - 1, "f1": 23}).json()["lip"]["lines"][0]["words"]
        assert r[1]["f1"] == w1.f1 - 1 and r[2]["f0"] == w1.f1 - 1                                                       # "I" gives way
        cl.patch(f"/frames/{s['id']}/words", json={"layer": layer, "index": 2, "f0": 20, "f1": 23})
        assert cl.patch(f"/frames/{s['id']}/words", json={"layer": layer, "index": 9, "f0": 1, "f1": 2}).status_code == 404
        assert _wait(cl, cl.post(f"/frames/{s['id']}/words", json={"layer": layer}).json()["job_id"])["status"] == "done"
        again = FrameStore(ws).get(s["id"]).lip.lines[0].words
        assert (again[2].f0, again[2].f1, again[2].by) == (20, 23, "hand") and again[0].by == "model"
        # the aligner failing: the job fails with its last lines, the lane as it was
        monkeypatch.setenv("FAKE_ALIGN_FAIL", "1")
        j = _wait(cl, cl.post(f"/frames/{s['id']}/words", json={"layer": layer}).json()["job_id"])
        assert j["status"] == "failed" and "asked to fail" in (j.get("error") or "")
        assert FrameStore(ws).get(s["id"]).lip.lines[0].words[2].by == "hand"


def test_the_aligner_missing_says_why(tmp_path: Path):
    app = _app(tmp_path)
    (tmp_path / "models" / "audio_encoders" / "wav2vec2_large_english_fp16.safetensors").unlink()
    from loom2.frames_bench import words_available
    svc = app.state.services
    svc.roster.scan()
    path, why = words_available(svc.app.settings, svc.roster)
    assert path is None and "fetch it in Models" in why


def test_the_mouth_chart_on_a_character_version(tmp_path: Path):
    from loom2.bins import home, move_things, thing, uses_of, version_home
    from test_groups_d34 import _setup
    ws, cat, groups, ids = _setup(tmp_path, n=4)
    st = StoryStore(ws)
    nora = st.create_profile("Nora", "character", groups, hero_asset_id=ids[0])
    vh = version_home(groups, nora, "v1")
    groups.move([("asset", ids[1]), ("asset", ids[2])], vh.id)
    st.set_mouth(nora.id, "v1", "closeup", ids[1])
    st.set_mouth(nora.id, "v1", "AI", ids[2])
    assert st.profile(nora.id).version("v1").mouth == {"closeup": ids[1], "AI": ids[2]}
    assert thing(groups, ws, ids[1])["roles"] == ["mouth_closeup"] and thing(groups, ws, ids[2])["roles"] == ["mouth_AI"]
    assert [(u["role"]) for u in uses_of(ws, ids[2])] == ["mouth_AI"]
    with pytest.raises(ValueError, match="no 'ah'"):
        st.set_mouth(nora.id, "v1", "ah", ids[2])
    box = st.create_profile("Box", "prop", groups)
    with pytest.raises(ValueError, match="only a character"):
        st.set_mouth(box.id, "v1", "rest", ids[3])
    # a picture that leaves its home lets go of its slot (asked first, as the A-pose)
    out = move_things(groups, ws, [ids[2]], home(groups, "imports").id, confirm=True)
    assert ids[2] in out["moved"] and st.profile(nora.id).version("v1").mouth == {"closeup": ids[1]}
    st.set_mouth(nora.id, "v1", "closeup", None)
    assert st.profile(nora.id).version("v1").mouth == {}


def test_the_mouth_lane_proposed_set_and_slipped():
    from loom2.frames_bench import FrameSession, FrameSource, LipLine, LipWord, letters_to_shapes, propose_shapes, set_shapes, slip_shapes
    assert letters_to_shapes("Wait.") == ["UW", "AI", "CDG"] and letters_to_shapes("street") == ["CDG", "E", "CDG"] and letters_to_shapes("the") == ["LTh", "E"]
    assert letters_to_shapes("mm") == ["MBP"] and letters_to_shapes("...") == ["rest"]
    s = FrameSession(id="frs_0000abcd", name="t", source=FrameSource(kind="post_layer", final_id="f", layer_id="l"), state="ready", frames=12, rate=16, size=[160, 128])
    s.lip.lines = [LipLine(layer=1, asset_id="a", text="Wait mm", words=[LipWord(w="Wait", f0=2, f1=5), LipWord(w="mm", f0=7, f1=9)])]
    s = propose_shapes(s, 1)
    assert s.lip.shapes == [None, None, "UW", "AI", "CDG", "rest", "rest", "MBP", "MBP", None, None, None]
    s = set_shapes(s, [5, 6], "O")
    assert s.lip.shapes[5:7] == ["O", "O"]
    s = slip_shapes(s, 1)
    assert s.lip.shapes[:5] == [None, None, None, "UW", "AI"] and s.lip.shapes[9] == "MBP"
    with pytest.raises(ValueError, match="no mouth shape"):
        set_shapes(s, [1, 1], "ah")
    with pytest.raises(ValueError, match="place the line"):
        propose_shapes(s, 9)


def _face(path: Path, lips: tuple[int, int, int] = (200, 40, 50), mouth: tuple[int, int, int] | None = None) -> Path:
    """A 160×128 frame: a skin-coloured head (60–100 × 20–76) with red lips at 72–88 × 60–64 (a dark open mouth instead when asked)."""
    from PIL import Image, ImageDraw
    im = Image.new("RGB", (160, 128), (40, 60, 90))
    d = ImageDraw.Draw(im)
    d.rectangle([60, 20, 99, 75], fill=(220, 180, 160))
    d.rectangle([72, 60, 87, 63], fill=lips)
    if mouth:
        d.rectangle([73, 58, 86, 68], fill=mouth)
    im.save(path)
    return path


def test_the_mouths_pasted_from_the_chart(tmp_path: Path):
    import numpy as np
    from PIL import Image
    from loom2.clips import ClipStore
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        svc = app.state.services
        (tmp_path / "fr").mkdir()
        frames = [_face(tmp_path / "fr" / f"f{i}.png") for i in range(6)]
        clip = ClipStore(ws).create(frames, model_id="wan22_i2v", fps=16, prompt="she speaks", start_asset_id="ast_start")
        sid = cl.post("/story/flow/shots", json={"title": "Talk", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", clip.id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        s = cl.post("/frames", json={"final_id": fid, "layer_id": "footage", "scope": "layer"}).json()
        d = ws.path / "frames" / s["id"]
        opened = {n: (d / "in" / f"{n:04d}.png").read_bytes() for n in range(6)}
        # Nora's chart: the head cut out ×4 (the close-up) and the same with her mouth open (A I)
        head = Image.open(d / "in" / "0000.png").convert("RGB").crop((60, 20, 100, 76)).resize((160, 224), Image.NEAREST)
        head.save(tmp_path / "close.png")
        ah = head.copy()
        from PIL import ImageDraw
        ImageDraw.Draw(ah).rectangle([52, 152, 107, 195], fill=(30, 10, 10))
        ah.save(tmp_path / "ah.png")
        close_a = svc.catalogue.ingest_file(tmp_path / "close.png", kind="image", suite="story", params={})
        ah_a = svc.catalogue.ingest_file(tmp_path / "ah.png", kind="image", suite="story", params={})
        prof = cl.post("/story/profiles", json={"name": "Nora", "cls": "character"}).json()
        assert cl.put(f"/story/profiles/{prof['id']}/versions/v1/mouth", json={"key": "closeup", "asset_id": close_a.id}).status_code == 200
        body = {"frames": [1, 4], "keys": [{"frame": 1, "box": [60, 20, 40, 56]}], "profile": prof["id"]}
        assert cl.post(f"/frames/{s['id']}/mouths", json=body).status_code == 422                          # no shape on the lane yet
        cl.patch(f"/frames/{s['id']}/mouth", json={"frames": [2, 3], "shape": "AI"})
        r = cl.post(f"/frames/{s['id']}/mouths", json=body)
        assert r.status_code == 422 and "no AI" in r.text                                                 # the chart has no A I yet
        assert cl.put(f"/story/profiles/{prof['id']}/versions/v1/mouth", json={"key": "AI", "asset_id": ah_a.id}).status_code == 200
        r = cl.post(f"/frames/{s['id']}/mouths", json=body)
        assert r.status_code == 200, r.text
        e = r.json()["edits"][-1]
        assert e["kind"] == "mouth" and e["data"]["status"] == "done" and e["data"]["shapes"] == [None, "AI", "AI", None]
        o2 = np.asarray(Image.open(d / "out" / "0002.png").convert("RGB"), np.int16)
        assert o2[63, 80].sum() < 200                                                                      # her mouth open on frame 2
        assert np.array_equal(o2[:15], np.asarray(Image.open(d / "in" / "0002.png").convert("RGB"), np.int16)[:15])   # above the head: as it was
        assert all((d / "out" / f"{n:04d}.png").read_bytes() == opened[n] for n in (0, 1, 4, 5))            # no shape: untouched
        r = cl.post(f"/frames/{s['id']}/mouths", json={**body, "scale": 1.2, "offset": [2, -1]})               # again, larger and nudged: replaced
        assert r.status_code == 200 and [x["kind"] for x in r.json()["edits"]].count("mouth") == 1 and r.json()["edits"][-1]["data"]["scale"] == 1.2
        e = r.json()["edits"][-1]
        lines = cl.get(f"/frames/{s['id']}/lines").json()
        assert lines["items"] == []                                                                       # no line here: the chart rides on lines
        eid = e["id"]
        cl.patch(f"/frames/{s['id']}/edits/{eid}", json={"on": False})
        assert (d / "out" / "0002.png").read_bytes() == opened[2]


def test_the_lane_as_the_heads_face_video(tmp_path: Path):
    import numpy as np
    from PIL import Image
    from loom2.engine.finishers import lane_faces
    from loom2.recipes import LayerPass
    root = tmp_path
    (root / "pics").mkdir()
    for k, c in (("close", 200), ("ah", 60)):
        Image.new("RGB", (64, 64), (c, c, c)).save(root / "pics" / f"{k}.png")
    work = root / "work"
    work.mkdir()
    Image.new("RGB", (64, 64), (200, 200, 200)).save(work / "ref_src.png")
    frames = [f"frames/frs_0000abcd/runs/edt_0000aaaa/in/{i:04d}.png" for i in range(6)]
    base = {"kind": "layer_pass", "preset": "lipsync", "model_id": "m", "strength": 0.1, "seeds": [0], "scope": "below", "frames": frames, "rate": 16,
            "into": "frames/frs_0000abcd/runs/edt_0000aaaa/res", "pick": [10, 10, 0], "ref_asset": "ast_close", "step": {"take_id": "take_node", "stage": "read", "k": 0}}
    lane = [None, "pics/ah.png", "pics/ah.png", None, "pics/close.png", None]
    r = LayerPass.model_validate({**base, "face_lane": lane})            # no lines needed: the lane drives the face
    with pytest.raises(ValueError, match=r"a picture \(or none\) for each frame"):
        LayerPass.model_validate({**base, "face_lane": lane[:3]})
    with pytest.raises(ValueError, match="needs the speaker's lines"):
        LayerPass.model_validate(base)
    with pytest.raises(ValueError, match="no shape"):
        LayerPass.model_validate({**base, "face_lane": [None] * 6})
    wins = lane_faces(r, root, {"ref_box": [16, 16, 32]}, work)
    assert wins == [{"k": 0, "f0": 1, "f1": 3, "frames": 2}, {"k": 1, "f0": 4, "f1": 5, "frames": 1}]
    a = np.asarray(Image.open(work / "face" / "0" / "0001.png"))
    assert a.shape == (512, 512, 3) and int(a.mean()) == 60                         # the A I picture, cut as the reference was, at the crop's size
    with pytest.raises(ValueError, match="close-up"):
        lane_faces(r, root, {"ref_box": None}, work)
