"""D287: an imported film as a shot's clip. The film is made here: a grey that grows by 4 a frame at 30 fps (its picture says which frame it
is) and a tone from one second on — so each frame of the clip tells the moment of the film it shows, and the sound where it begins."""
from __future__ import annotations

import io
import time
from pathlib import Path
from types import SimpleNamespace

import av
import numpy as np
import pytest
import soundfile as sf
from fastapi.testclient import TestClient
from PIL import Image

from loom2 import film_clip
from loom2.api import create_app
from loom2.config import AppState
from loom2.recipes import FilmClip

RATE, SR = 30, 44100


def _film(path: Path, *, n: int = 60, w: int = 320, h: int = 180, sound: bool = True, colour: tuple[int, int, int] | None = None, tagged: bool = False) -> Path:
    with av.open(str(path), "w") as c:
        s = c.add_stream("libx264", rate=RATE)
        s.width, s.height, s.pix_fmt, s.options = w, h, "yuv420p", {"crf": "6", "g": "15"}
        if tagged:
            s.codec_context.colorspace = 1
        a = c.add_stream("aac", rate=SR) if sound else None
        if a is not None:
            a.layout = "stereo"
        for i in range(n):
            arr = np.full((h, w, 3), colour or min(255, 8 + 4 * i), np.uint8)
            f = av.VideoFrame.from_ndarray(arr, format="rgb24").reformat(format="yuv420p", dst_colorspace="ITU709" if h >= 720 else "ITU601")
            for k in s.encode(f):
                c.mux(k)
        for k in s.encode():
            c.mux(k)
        if a is not None:
            t = np.arange(int(SR * n / RATE)) / SR
            tone = (0.5 * np.sin(2 * np.pi * 440 * t) * (t >= 1.0)).astype(np.float32)
            for i in range(0, len(tone), 1024):
                x = av.AudioFrame.from_ndarray(np.ascontiguousarray(np.stack([tone[i:i + 1024]] * 2)), format="fltp", layout="stereo")
                x.sample_rate, x.pts = SR, i
                for k in a.encode(x):
                    c.mux(k)
            for k in a.encode():
                c.mux(k)
    return path


def _shown(p: Path) -> int:
    """Which frame of the film a frame of the clip shows."""
    return round((float(np.asarray(Image.open(p).convert("L")).mean()) - 8) / 4)


def _read(film: Path, out: Path, **kw) -> list[Path]:
    return film_clip.read_frames(film, out, FilmClip(asset_id="ast_x", **kw))


def test_the_films_speed_stays_whatever_the_rates(tmp_path: Path):
    film = _film(tmp_path / "f.mp4")
    whole = _read(film, tmp_path / "a", fps=24)
    assert len(whole) == 48                                                              # two seconds
    assert [_shown(p) for p in whole] == [int(i / 24 * 30 + 1e-6) for i in range(48)]    # the picture of that moment, every one
    twice = _read(film, tmp_path / "b", fps=60)
    assert len(twice) == 120 and [_shown(p) for p in twice[:6]] == [0, 0, 1, 1, 2, 2]
    some = _read(film, tmp_path / "c", fps=30, start_s=1.2, end_s=1.5)                   # past a key frame: read from the one before
    assert [_shown(p) for p in some] == list(range(36, 45))


def test_the_frame_the_films_filled_or_whole(tmp_path: Path):
    film = _film(tmp_path / "f.mp4", n=6, w=320, h=240, colour=(200, 200, 200), sound=False)
    px = {}
    for size in ("own", "fill", "fit"):
        p = _read(film, tmp_path / size, size=size, w=321, h=181)[0]
        im = Image.open(p)
        px[size] = im.size, np.asarray(im.convert("L"))
    assert px["own"][0] == (320, 240) and px["fill"][0] == px["fit"][0] == (320, 180)     # even, as the proxy needs
    assert px["fill"][1].min() > 190
    bars = px["fit"][1]
    assert bars[90, 5] == 0 and bars[90, 314] == 0 and bars[90, 160] > 190 and bars[2, 160] > 190


def test_an_hd_films_colours_are_its_own_and_the_proxys_too(tmp_path: Path):
    from loom2.clips import ClipStore
    from loom2.workspace import Workspace
    want = np.array((200, 40, 60))
    for tagged in (False, True):
        film = _film(tmp_path / f"{tagged}.mp4", n=3, w=1280, h=720, colour=(200, 40, 60), sound=False, tagged=tagged)
        p = _read(film, tmp_path / f"hd{tagged}")
        assert np.abs(np.asarray(Image.open(p[0]))[300, 600].astype(int) - want).max() <= 3
    ws = Workspace.create(tmp_path / "proj", name="P")
    clips = ClipStore(ws)
    rec = clips.encode_proxy(clips.create(p, model_id="film", fps=24, start_asset_id=""))
    with av.open(str(ws.path / rec.proxy_path)) as c:
        f = next(c.decode(video=0))
        assert f.colorspace == 1                                                         # it says which matrix, so every reader gets the same
        assert np.abs(f.to_ndarray(format="rgb24")[300, 600].astype(int) - want).max() <= 3


def test_a_turned_or_squeezed_picture_is_seen_as_it_plays():
    arr = np.zeros((20, 40, 3), np.uint8)
    arr[:, :10] = 255                                                                    # white at the left
    f = SimpleNamespace(height=20, colorspace=6, rotation=-90, to_ndarray=lambda **_k: arr)
    im = np.asarray(film_clip._picture(f, 1.0))
    assert im.shape == (40, 20, 3) and im[0].mean() == 255 and im[-1].mean() == 0         # a quarter clockwise: the left is the top
    f.rotation = 0
    assert film_clip._picture(f, 1.5).size == (60, 20)


def test_the_sound_lies_where_the_film_has_it(tmp_path: Path):
    film = _film(tmp_path / "f.mp4")
    out = film_clip.read_sound(film, tmp_path / "s.flac", 0.5, 1.0)
    data, sr = sf.read(str(out))
    assert sr == SR and data.shape == (SR, 2)
    assert np.abs(data[: int(0.45 * SR)]).max() < 0.02 and np.abs(data[int(0.55 * SR):]).max() > 0.3   # the tone starts at 1 s of the film
    assert film_clip.read_sound(_film(tmp_path / "q.mp4", n=6, sound=False), tmp_path / "q.flac", 0, 0.2) is None


def test_an_imported_film_has_a_thumbnail(rig):
    r = rig.cl.get(f"/thumbs/{rig.film['id']}/256", headers=rig.H)
    assert r.status_code == 200 and rig.film["thumb_status"] == "done"
    im = Image.open(io.BytesIO(r.content)).convert("L")
    assert im.size == (256, 144) and abs(np.asarray(im).mean() - (8 + 4 * 30)) < 4            # the picture one second in


def test_a_stretch_that_ends_before_it_starts_is_refused():
    with pytest.raises(ValueError, match="before it starts"):
        FilmClip(asset_id="ast_x", start_s=2, end_s=1)


def test_reading_stops_when_the_job_is_cancelled(tmp_path: Path):
    film = _film(tmp_path / "f.mp4", sound=False)
    got: list[int] = []
    paths = film_clip.read_frames(film, tmp_path / "o", FilmClip(asset_id="ast_x"), progress=got.append, cancelled=lambda: len(got) > 5)
    assert 0 < len(paths) < 20


# ---- through the queue -----------------------------------------------------------------------------------------------------------------
def _wait(cl, H, jid: str, timeout: float = 60) -> dict:
    t0 = time.time()
    while time.time() - t0 < timeout:
        j = cl.get(f"/jobs/{jid}", headers=H).json()
        if j["status"] in ("done", "failed", "cancelled"):
            return j
        time.sleep(0.05)
    raise AssertionError("the job did not end")


@pytest.fixture
def rig(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "M", "size_cap_gb": 10}, headers=H)
        film = cl.post("/assets/import", json={"paths": [str(_film(tmp_path / "Harbour at dusk.mp4"))], "suite": "import"}, headers=H).json()["items"][0]
        yield SimpleNamespace(cl=cl, H=H, film=film, app=app, tmp=tmp_path)


def _queue(rig, origin: dict | None = None, **kw):
    return rig.cl.post("/jobs", json={"recipe": {"kind": "film_clip", "asset_id": rig.film["id"], **kw}, "stage": False, "origin": origin}, headers=rig.H)


def _home(rig, asset_id: str) -> str:
    g = rig.app.state.services.groups
    return g.groups[g.parent[("asset", asset_id)]].path


def test_only_in_the_bin_it_lies_beside_its_film(rig):
    r = _queue(rig, {"suite": "catalogue", "surface": "film_clip", "ref": rig.film["id"]}, start_s=0.5, end_s=1.5)
    assert r.status_code == 200, r.text
    j = _wait(rig.cl, rig.H, r.json()["jobs"][0]["id"])
    assert j["status"] == "done", j["error"]
    a = rig.cl.get(f"/assets/{j['result']['asset_ids'][0]}", headers=rig.H).json()
    assert (a["kind"], a["frames"], a["w"], a["h"], a["parents"], a["prompt_text"]) == ("video", 24, 320, 180, [rig.film["id"]], "Harbour at dusk.mp4")
    c = rig.cl.get(f"/clips/{j['result']['clip_id']}", headers=rig.H).json()
    assert (c["frames"], c["fps"], c["asset_id"]) == (24, 24, a["id"]) and c["sound_path"].endswith("sound.flac")
    assert _home(rig, a["id"]) == _home(rig, rig.film["id"]) == "imports"
    proxy = rig.app.state.services.require_project()[0].path / c["proxy_path"]
    with av.open(str(proxy)) as v:
        assert len(v.streams.audio) == 1
    assert not list(rig.app.state.services.require_project()[0].temp_dir.glob("film-*"))
    again = _queue(rig)                                                                  # the film stays a film; its clip is refused as one
    assert again.status_code == 200
    rig.film = a
    r = _queue(rig)
    assert r.status_code == 422 and "a clip already" in r.text


def test_it_becomes_the_open_shots_clip(rig):
    sid = rig.cl.post("/story/flow/shots", json={"title": "Quay", "scene": "new"}, headers=rig.H).json()["shot_id"]
    j = _wait(rig.cl, rig.H, _queue(rig, {"suite": "catalogue", "surface": "for_shot", "ref": rig.film["id"], "payload": {"shot_id": sid, "version": "v1"}},
                                    sound=False).json()["jobs"][0]["id"])
    assert j["status"] == "done", j["error"]
    v = rig.cl.get(f"/story/shots/{sid}", headers=rig.H).json()["versions"][0]
    assert v["clip_id"] == j["result"]["clip_id"] and [(t["kind"], t["source"]) for t in v["takes"]] == [("clip", "bin")]
    assert _home(rig, j["result"]["asset_ids"][0]) == f"shots/{sid}"
    assert rig.cl.get(f"/clips/{v['clip_id']}", headers=rig.H).json()["sound_path"] is None


def test_a_new_shot_of_it_follows_the_shot_before(rig):
    before = rig.cl.post("/story/flow/shots", json={"title": "Quay", "scene": "new"}, headers=rig.H).json()
    j = _wait(rig.cl, rig.H, _queue(rig, {"suite": "catalogue", "surface": "film_clip", "ref": rig.film["id"], "payload": {"use": "new", "after": before["id"]}})
              .json()["jobs"][0]["id"])
    assert j["status"] == "done", j["error"]
    sid = j["result"]["shot_id"]
    assert rig.cl.get(f"/story/shots/{sid}", headers=rig.H).json()["versions"][0]["clip_id"] == j["result"]["clip_id"]
    flow = rig.cl.get("/story/flow", headers=rig.H).json()
    node = next(n for n in flow["nodes"] if n.get("shot_id") == sid)
    assert any(e["from"] == before["id"] and e["to"] == node["id"] for e in flow["graph"]["edges"])
    assert _home(rig, j["result"]["asset_ids"][0]) == f"shots/{sid}"


def test_a_shot_that_went_meanwhile_leaves_the_clip_in_the_bin(rig, monkeypatch):
    from loom2.story import StoryStore
    sid = rig.cl.post("/story/flow/shots", json={"title": "Quay", "scene": "new"}, headers=rig.H).json()["shot_id"]
    monkeypatch.setattr(StoryStore, "add_take", lambda *a, **k: (_ for _ in ()).throw(ValueError("version v1 is final")))
    j = _wait(rig.cl, rig.H, _queue(rig, {"suite": "catalogue", "surface": "for_shot", "ref": rig.film["id"], "payload": {"shot_id": sid, "version": "v1"}})
              .json()["jobs"][0]["id"])
    assert j["status"] == "done" and j["result"]["left_in_bin"] == "version v1 is final"
    assert _home(rig, j["result"]["asset_ids"][0]) == "imports"


def test_what_cannot_be_a_clip_is_refused_before_it_runs(rig, monkeypatch):
    r = _queue(rig, start_s=9)
    assert r.status_code == 422 and "the film ends at 2.00 s" in r.text
    monkeypatch.setattr(film_clip, "MOST_FRAMES", 40)
    r = _queue(rig)
    assert r.status_code == 422 and "48 frames" in r.text and "up to 40" in r.text
    assert _queue(rig, start_s=1).status_code == 200
    rig.film = {"id": "ast_nothere"}
    assert _queue(rig).status_code == 422
