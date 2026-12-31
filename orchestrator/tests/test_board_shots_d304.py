"""proto05 wave 4a (D304): a shot out of keyframes of the board — where each stands, what joins and leaves takes its time with it, a keyframe
in one shot only, and the same record in today's version."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.board_shots import time_of, with_keyframe, without_keyframe  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.storyboard import Keyframe  # noqa: E402


@pytest.fixture
def rig(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(state)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}).status_code == 200
        cat, ids = app.state.services.catalogue, []
        for i in range(5):
            p = tmp_path / f"p{i}.png"
            Image.new("RGB", (640, 360), (40 * i, 90, 160)).save(p)
            ids.append(cat.ingest_file(p, kind="image", suite="generate", prompt_text=f"picture {i}").id)
        cl.k = ok(cl.post("/board/keep", json={"ids": ids}))["board"]["order"]                       # type: ignore[attr-defined]
        for k, s in zip(cl.k, (2.0, 1.0, 4.0, 3.0, 0.5)):                                            # type: ignore[attr-defined]
            ok(cl.patch(f"/board/keyframes/{k}", json={"changes": {"seconds": s}}))
        cl.svc = app.state.services                                                                  # type: ignore[attr-defined]
        yield cl


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def at(shot) -> list[int]:
    return [m["frame"] for m in shot["time"]["moments"]]


def test_each_keyframe_stands_where_the_ones_before_it_have_held():
    ks = [Keyframe(id=f"kfr_{i}", picture="a", seconds=s) for i, s in enumerate((2, 1.5, 0.1))]
    t = time_of(ks, 24)
    assert [m.frame for m in t.moments] == [0, 48, 84] and t.frames == 86
    more = with_keyframe(t, Keyframe(id="kfr_x", picture="a", seconds=1), 1)
    assert [(m.keyframe, m.frame) for m in more.moments] == [("kfr_0", 0), ("kfr_x", 48), ("kfr_1", 72), ("kfr_2", 108)] and more.frames == 110
    assert without_keyframe(more, "kfr_x") == t                                                       # its time leaves with it
    assert [(m.keyframe, m.frame) for m in without_keyframe(t, "kfr_0").moments] == [("kfr_1", 0), ("kfr_2", 36)]
    assert without_keyframe(t, "kfr_2").frames == 84


def test_a_shot_is_made_from_neighbours_and_todays_version_knows_it(rig):
    k = rig.k
    r = rig.post("/board/shots", json={"keyframes": [k[0], k[2]]})
    assert r.status_code == 422 and "side by side" in r.json()["detail"]
    made = ok(rig.post("/board/shots", json={"keyframes": [k[2], k[1]]}))["shot"]                     # picked in any order: the board's counts
    assert made["name"] == "Shot 1" and [m["keyframe"] for m in made["time"]["moments"]] == [k[1], k[2]]
    assert at(made) == [0, 24] and made["time"]["frames"] == 120 and made["time"]["fps"] == 24
    s = ok(rig.get(f"/story/shots/{made['id']}"))
    assert s["versions"][0]["time"]["frames"] == 120 and s["versions"][0]["stage_id"] is None          # no clay until it is asked for
    r = rig.post("/board/shots", json={"keyframes": [k[0], k[1]]})
    assert r.status_code == 422 and "Shot 1" in r.json()["detail"]                                    # a keyframe stands in one shot
    first = ok(rig.post("/board/shots", json={"keyframes": [k[0]], "name": "Opening"}))
    assert [x["name"] for x in first["view"]["shots"]] == ["Opening", "Shot 1"]                       # in the order of the board


def test_moments_length_and_rate_are_the_shots_own(rig):
    k = rig.k
    b = ok(rig.post("/board/shots", json={"keyframes": k[:3]}))["shot"]
    t = b["time"]
    t["moments"][1]["frame"], t["moments"][1]["strength"], t["frames"] = 60, 0.6, 100
    new = ok(rig.patch(f"/board/shots/{b['id']}", json={"time": t, "revision": b["revision"]}))["shot"]
    assert at(new) == [0, 60, 72] and new["time"]["moments"][1]["strength"] == 0.6 and new["time"]["frames"] == 100
    assert ok(rig.get("/board"))["keyframes"][0]["seconds"] == 2.0                                    # the board's seconds stay
    ok(rig.patch(f"/board/keyframes/{k[0]}", json={"changes": {"seconds": 9}}))
    assert at(ok(rig.get("/board/shots"))["shots"][0]) == [0, 60, 72]                                 # and the other way round
    assert rig.patch(f"/board/shots/{b['id']}", json={"time": t, "revision": b["revision"]}).status_code == 409
    for bad, why in (({"moments": [{"keyframe": k[0], "frame": 3}]}, "begins with"), ({"moments": [{"keyframe": k[0], "frame": 0}, {"keyframe": k[1], "frame": 0}]}, "same moment"),
                     ({"frames": 72}, "past the end"), ({"moments": [{"keyframe": k[0], "frame": 0}, {"keyframe": k[0], "frame": 5}]}, "once")):
        r = rig.patch(f"/board/shots/{b['id']}", json={"time": {**t, **bad}})
        assert r.status_code == 422 and why in r.text


def test_keyframes_join_and_leave_with_their_time(rig):
    k = rig.k
    b = ok(rig.post("/board/shots", json={"keyframes": [k[1], k[3 - 1]]}))["shot"]                    # 1 s and 4 s
    sid = b["id"]
    more = ok(rig.post(f"/board/shots/{sid}/add", json={"ids": [k[3], k[0]]}))["shot"]                # one before them (2 s), one after (3 s)
    assert [m["keyframe"] for m in more["time"]["moments"]] == k[:4] and at(more) == [0, 48, 72, 168] and more["time"]["frames"] == 240
    r = rig.post(f"/board/shots/{sid}/add", json={"ids": [k[0]]})
    assert r.status_code == 422 and "already" in r.json()["detail"]
    less = ok(rig.post(f"/board/shots/{sid}/remove", json={"ids": [k[0], k[3]]}))["shot"]
    assert less["time"] == b["time"]
    r = rig.post(f"/board/shots/{sid}/remove", json={"ids": [k[1], k[2]]})
    assert r.status_code == 422 and "apart" in r.json()["detail"]
    ok(rig.post("/board/take-off", json={"ids": [k[2]]}))
    v = ok(rig.get("/board/shots"))
    assert len(v["shots"][0]["time"]["moments"]) == 2 and [x["id"] for x in v["off"]] == [k[2]] and v["off"][0]["picture"] in v["pictures"]   # off the board, still in the shot


def test_taken_apart_and_made_again_as_it_was(rig):
    k = rig.k
    b = ok(rig.post("/board/shots", json={"keyframes": k[:2], "name": "Door"}))["shot"]
    t = {**b["time"], "frames": 200}
    ok(rig.patch(f"/board/shots/{b['id']}", json={"time": t, "name": "The door"}))
    gone = ok(rig.delete(f"/board/shots/{b['id']}"))
    assert gone["view"]["shots"] == [] and gone["shot"]["name"] == "The door" and rig.get(f"/story/shots/{b['id']}").status_code == 404
    assert ok(rig.get("/board"))["board"]["order"] == k                                               # the keyframes stay
    again = ok(rig.post("/board/shots", json={"name": gone["shot"]["name"], "time": gone["shot"]["time"]}))["shot"]
    assert again["time"] == t and again["name"] == "The door"
    assert rig.delete("/board/shots/sht_none").status_code == 404


def test_a_new_version_in_todays_loom2_keeps_the_keyframes(rig):
    b = ok(rig.post("/board/shots", json={"keyframes": rig.k[:2]}))["shot"]
    s = ok(rig.post(f"/story/shots/{b['id']}/versions"))
    assert s["current"] == "v2" and s["versions"][1]["time"] == b["time"]
    assert ok(rig.get("/board/shots"))["shots"][0]["version"] == "v2"
    assert ok(rig.post("/story/shots", json={"name": "Old"}))["versions"][0]["time"] is None and len(ok(rig.get("/board/shots"))["shots"]) == 1   # a shot of today's is no shot of the board
