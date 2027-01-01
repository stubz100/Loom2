"""D311: a .mov brought in as the .mp4 loom2 plays: kept as it is where that is possible, else made anew, upright."""
from __future__ import annotations

from fractions import Fraction
from pathlib import Path

import av
import numpy as np
import pytest
from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState
from loom2.films import to_mp4

W, H, N = 64, 48, 12


def film(path: Path, codec: str = "libx264", pix: str = "yuv420p", sound: str | None = None) -> Path:
    """Red on the left, blue on the right, the top row of the left half white: which way it stands can be seen."""
    a = np.zeros((H, W, 3), np.uint8)
    a[:, : W // 2], a[:, W // 2:], a[: H // 4, : W // 2] = (200, 30, 30), (30, 30, 200), (235, 235, 235)
    with av.open(str(path), "w", format="mov") as c:
        s = c.add_stream(codec, rate=12)
        s.width, s.height, s.pix_fmt = W, H, pix
        t = c.add_stream(sound, rate=48000) if sound else None
        for _ in range(N):
            c.mux(s.encode(av.VideoFrame.from_ndarray(a, format="rgb24")))
        c.mux(s.encode(None))
        if t is not None:
            f = av.AudioFrame.from_ndarray(np.zeros((1, 2 * 48000), np.int16), format="s16", layout="stereo")
            f.sample_rate, f.pts, f.time_base = 48000, 0, Fraction(1, 48000)
            c.mux(t.encode(f))
            c.mux(t.encode(None))
    return path


def turn(path: Path) -> Path:
    """What a phone held upright writes: the pictures lying, and that they are to be turned a quarter with the clock."""
    b = bytearray(path.read_bytes())
    at = b.index(b"tkhd") + 4 + 40
    one, neg = (0x00010000).to_bytes(4, "big"), (0xFFFF0000).to_bytes(4, "big")
    b[at : at + 36] = b"".join([bytes(4), one, bytes(4), neg, bytes(4), bytes(4), (H << 16).to_bytes(4, "big"), bytes(4), (0x40000000).to_bytes(4, "big")])
    path.write_bytes(b)
    return path


def read(path: Path) -> tuple[list[np.ndarray], str, str, list[str], float]:
    with av.open(str(path)) as c:
        v = c.streams.video[0]
        frames = [f.to_ndarray(format="rgb24") for f in c.decode(video=0)]
        return frames, v.codec_context.name, v.codec_context.pix_fmt, [a.codec_context.name for a in c.streams.audio], float(v.average_rate)


def reads(rgb: np.ndarray, colour: str) -> bool:
    r, g, b = (int(x) for x in rgb)
    return {"red": r > 150 and b < 90, "blue": b > 150 and r < 90, "white": min(r, g, b) > 200}[colour]


def test_what_a_browser_plays_stays_as_it_is(tmp_path):
    src = film(tmp_path / "a.mov", sound="aac")
    assert to_mp4(src, tmp_path / "a.mp4") == "kept"
    (was, *_), (now, codec, pix, sound, fps) = read(src), read(tmp_path / "a.mp4")
    assert (codec, pix, sound, fps, len(now)) == ("h264", "yuv420p", ["aac"], 12.0, N)
    assert all(np.array_equal(x, y) for x, y in zip(was, now))                       # the same pictures to the last bit


def test_a_camera_s_film_is_made_anew_with_its_sound(tmp_path):
    src = film(tmp_path / "b.mov", "prores_ks", "yuv422p10le", sound="pcm_s16le")
    assert to_mp4(src, tmp_path / "b.mp4") == "anew"
    frames, codec, pix, sound, fps = read(tmp_path / "b.mp4")
    assert (codec, pix, sound, fps, len(frames), frames[0].shape) == ("h264", "yuv420p", ["aac"], 12.0, N, (H, W, 3))
    assert reads(frames[0][H - 8, 8], "red") and reads(frames[-1][H - 8, W - 8], "blue") and reads(frames[0][4, 8], "white")


def test_a_phone_held_upright_stands_upright(tmp_path):
    src = turn(film(tmp_path / "c.mov"))
    assert to_mp4(src, tmp_path / "c.mp4") == "anew"
    frames, _, _, sound, _ = read(tmp_path / "c.mp4")
    assert frames[0].shape == (W, H, 3) and len(frames) == N and sound == []
    # a quarter with the clock: what was on the left is on top, what was at the top is on the right
    assert reads(frames[0][8, 8], "red") and reads(frames[0][W - 8, H // 2], "blue") and reads(frames[0][8, H - 4], "white")


def test_brought_in_it_is_a_film_like_any_other(tmp_path):
    AppState(tmp_path / "state").update_settings({"models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(tmp_path / "state")
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as c:
        assert c.post("/project", json={"path": str(tmp_path / "proj"), "name": "P", "size_cap_gb": 10}).status_code == 200
        film(tmp_path / "beach.mov", "prores_ks", "yuv422p10le"), film(tmp_path / "quay.mov")
        a, b = c.post("/assets/import", json={"paths": [str(tmp_path / "beach.mov"), str(tmp_path / "quay.mov")]}).json()["items"]
        assert [(x["kind"], x["w"], x["h"], x["frames"], x["fps"], x["params"]["film"]) for x in (a, b)] == [("video", W, H, N, 12.0, "anew"), ("video", W, H, N, 12.0, "kept")]
        assert a["path"].endswith(".mp4") and a["params"]["imported_from"].endswith("beach.mov") and (tmp_path / "beach.mov").exists()
        assert not list((tmp_path / "proj" / "_temp" / "films").iterdir())
        (tmp_path / "bad.mov").write_bytes(b"not a film")
        r = c.post("/assets/import", json={"paths": [str(tmp_path / "bad.mov")]})
        assert r.status_code == 422 and "bad.mov is not a film loom2 can read" in r.text


def test_no_film_at_all_is_refused(tmp_path):
    (tmp_path / "d.mov").write_bytes(b"not a film")
    with pytest.raises((ValueError, av.FFmpegError)):
        to_mp4(tmp_path / "d.mov", tmp_path / "d.mp4")


def test_a_film_brighter_than_a_screen_is_brought_down_to_one(tmp_path):
    """PQ and HLG, as phones record them: grey as such a film writes it comes out as a screen's grey, not washed out."""
    src = tmp_path / "e.mov"
    grey = np.full((H, W, 3), 148, np.uint8)                                  # PQ: about 200 nits, near a screen's white
    with av.open(str(src), "w", format="mov") as c:
        s = c.add_stream("libx264", rate=12)
        s.width, s.height, s.pix_fmt = W, H, "yuv420p10le"
        s.codec_context.color_trc, s.codec_context.color_primaries, s.codec_context.colorspace = 16, 9, 9
        for _ in range(3):
            c.mux(s.encode(av.VideoFrame.from_ndarray(grey, format="rgb24")))
        c.mux(s.encode(None))
    with av.open(str(src)) as c:
        assert int(c.streams.video[0].codec_context.color_trc) == 16
    assert to_mp4(src, tmp_path / "e.mp4") == "anew"
    frames, _, pix, _, _ = read(tmp_path / "e.mp4")
    assert pix == "yuv420p" and frames[0][H // 2, W // 2].min() > 190 and np.ptp(frames[0][H // 2, W // 2].astype(int)) < 12
