"""proto05 wave 4d (D304): the clay of a shot — a scene of its own as long as the shot, whose keys go along when a keyframe is put elsewhere,
joins or leaves, and which is taken away and given back."""
from __future__ import annotations

import pytest
from test_board_shots_d304 import at, ok, rig  # noqa: F401 (the fixture)

from loom2.board_clay import retimed, way_of
from loom2.stages import Stage
from loom2.story import ShotTime


def time(*at: tuple[str, int], frames: int = 120, fps: int = 24) -> ShotTime:
    return ShotTime(fps=fps, frames=frames, moments=[{"keyframe": k, "frame": f} for k, f in at])


@pytest.mark.parametrize("now, gives", [
    (time(("a", 0), ("b", 60), ("c", 80)), {0: 0, 20: 30, 40: 60, 60: 70, 80: 80, 100: 100}),          # put elsewhere: its share of the way is kept
    (time(("a", 0), ("b", 40), ("c", 80), frames=200), {20: 20, 80: 80, 119: 119}),                     # longer at its end: nothing moves
    (time(("a", 0), ("x", 24), ("b", 64), ("c", 104), frames=144), {0: 0, 40: 64, 60: 84, 100: 124}),   # one more: what follows moves back
    (time(("a", 0), ("c", 40), frames=80), {0: 0, 60: 30, 80: 40, 100: 60}),
    (time(("b", 0), ("c", 40), frames=80), {20: None, 40: 0, 60: 20, 80: 40}),                          # the first one left: what was before it is over
    (time(("a", 0), ("c", 80), ("b", 100)), {40: 100, 80: 80, 100: 100, 20: 50}),                       # past another one
    (time(("a", 0), ("b", 80), ("c", 160), frames=240, fps=48), {20: 40, 40: 80, 100: 200}),            # another rate over the same time
])
def test_time_moves_the_keys_along(now, gives):
    go = way_of(time(("a", 0), ("b", 40), ("c", 80)), now)
    assert {f: go(f) for f in gives} == gives


def test_the_whole_scene_goes_along():
    def cam(f):
        return {"frame": f, "ease": "smooth", "pos": [f, 1, 4], "target": [0, 1, 0], "focal_mm": 35}
    st = Stage(id="stg_1", objects=[{"id": "fig", "kind": "mannequin", "name": "Mara"}], cameras=[{"id": "cam"}], active_camera="cam", length=120, range={"start": 0, "end": 119},
               keyframes={"camera": {"cam": [cam(0), cam(40), cam(60)]}, "objects": {"fig": [{"frame": 40, "ease": "smooth", "transform": {"pos": [1, 0, 0], "rot": [0, 0, 0], "scale": [1, 1, 1]}}]},
                          "skeleton": {"fig": [{"frame": 40, "transition": 12, "body": None}]}, "props": {"fig": {"visible": [{"frame": 40, "value": True, "ease": "hold"}, {"frame": 80, "value": False, "ease": "hold"}]}}},
               tracks={"fig": [{"source": {"kind": "library", "id": "m", "clip": "x"}, "start": 50, "length": 24}]},
               sketch=[{"id": "s", "keys": [{"frame": 40, "strokes": []}]}],
               from_keyframes={"taken": [{"keyframe": "b", "arrangement": "stg_b", "things": {"o": "fig"}}, {"keyframe": "c", "arrangement": "stg_c"}]})
    was = time(("a", 0), ("b", 40), ("c", 80))
    far = retimed(st, was, time(("a", 0), ("b", 60), ("c", 80)))
    assert [k["frame"] for k in far.keyframes["camera"]["cam"]] == [0, 60, 70] and far.keyframes["objects"]["fig"][0]["frame"] == 60
    assert far.tracks["fig"][0].start == 65 and far.sketch[0].keys[0].frame == 60 and far.keyframes["skeleton"]["fig"][0]["frame"] == 60
    out = retimed(st, was, time(("a", 0), ("c", 40), frames=80))                                       # b leaves, and what its clay gave with it
    assert [k["frame"] for k in out.keyframes["camera"]["cam"]] == [0, 30] and "fig" not in out.keyframes["objects"]
    assert out.keyframes["props"]["fig"]["visible"] == [{"frame": 40, "value": False, "ease": "hold"}]
    assert out.length == 80 and out.range.end == 79 and [t.keyframe for t in out.from_keyframes.taken] == ["c"]
    fast = retimed(st, was, time(("a", 0), ("b", 80), ("c", 160), frames=240, fps=48))
    assert fast.size["fps"] == 48 and fast.length == 240 and fast.keyframes["skeleton"]["fig"][0] == {"frame": 80, "transition": 24, "body": None}
    long = retimed(st, was, time(("a", 0), ("b", 40), ("c", 80), frames=24 * 60))
    assert long.length == 24 * 20                                                                      # a scene has an end of its own: the clay moves for as long as it can


def test_two_keys_on_one_frame_and_the_keyframes_own_stays():
    key = {"ease": "smooth", "pos": [0, 1, 4], "target": [0, 1, 0], "focal_mm": 35}
    st = Stage(id="stg_1", cameras=[{"id": "cam"}], active_camera="cam", keyframes={"camera": {"cam": [{**key, "frame": 39}, {**key, "frame": 40, "focal_mm": 50}]}, "objects": {}})
    close = retimed(st, time(("a", 0), ("b", 40)), time(("a", 0), ("b", 2)))
    assert [(k["frame"], k["focal_mm"]) for k in close.keyframes["camera"]["cam"]] == [(2, 50)]


def begun(k):
    cam = {"id": "cam_1", "name": "Camera 1", "pos": [0, 1.5, 4], "target": [0, 1, 0]}
    keys = [{"frame": f, "ease": "smooth", "pos": [f, 1.5, 4], "target": [0, 1, 0], "focal_mm": 35} for f in (0, 48)]
    return {"objects": [{"id": "fig_1", "kind": "mannequin", "name": "Mara"}], "cameras": [cam], "active_camera": "cam_1", "keyframes": {"camera": {"cam_1": keys}, "objects": {}},
            "from_keyframes": {"taken": [{"keyframe": k[0], "arrangement": "stg_a"}, {"keyframe": k[1], "arrangement": "stg_b"}]}}


def test_a_shot_has_clay_of_its_own(rig):  # noqa: F811
    k = rig.k
    b = ok(rig.post("/board/shots", json={"keyframes": k[:2]}))["shot"]
    assert b["scene"] is None and b["scene_revision"] is None
    r = ok(rig.post(f"/board/shots/{b['id']}/clay", json={"scene": begun(k)}))
    s = r["shot"]
    st = ok(rig.get(f"/stages/{s['scene']}"))
    assert st["purpose"] == "stage" and st["name"] == b["name"] and st["length"] == 72 and st["range"] == {"start": 0, "end": 71} and st["size"]["fps"] == 24
    assert s["camera"] == "cam_1" and s["scene_revision"] == st["revision"] and [o["name"] for o in st["objects"]] == ["Mara"]
    today = next(x for x in ok(rig.get("/story/shots"))["items"] if x["id"] == b["id"])
    assert today["versions"][0]["stage_id"] == s["scene"]                                               # today's version opens the same scene

    # a keyframe put elsewhere takes its keys with it, and the shot says where the scene stands now
    t = s["time"]
    t["moments"][1]["frame"] = 60
    s = ok(rig.patch(f"/board/shots/{b['id']}", json={"time": t, "revision": s["revision"]}))["shot"]
    st = ok(rig.get(f"/stages/{s['scene']}"))
    assert [x["frame"] for x in st["keyframes"]["camera"]["cam_1"]] == [0, 60] and st["revision"] == s["scene_revision"] == 1
    # one more keyframe between nobody: it joins at the end, and nothing moves; one that leaves takes what it gave along
    s = ok(rig.post(f"/board/shots/{b['id']}/add", json={"ids": [k[2]]}))["shot"]
    assert at(s) == [0, 60, 72] and ok(rig.get(f"/stages/{s['scene']}"))["length"] == 72 + 96
    s = ok(rig.post(f"/board/shots/{b['id']}/remove", json={"ids": [k[1]]}))["shot"]
    st = ok(rig.get(f"/stages/{s['scene']}"))
    assert [x["frame"] for x in st["keyframes"]["camera"]["cam_1"]] == [0] and [x["keyframe"] for x in st["from_keyframes"]["taken"]] == [k[0]]

    # taken away, given back; an empty one in its place
    gone = ok(rig.put(f"/board/shots/{b['id']}/clay", json={}))["shot"]
    assert gone["scene"] is None and ok(rig.get(f"/stages/{s['scene']}"))["id"] == s["scene"]
    assert ok(rig.put(f"/board/shots/{b['id']}/clay", json={"scene": s["scene"], "camera": s["camera"]}))["shot"]["scene"] == s["scene"]
    assert rig.put(f"/board/shots/{b['id']}/clay", json={"scene": "stg_none", "camera": "x"}).status_code == 404
    bare = ok(rig.post(f"/board/shots/{b['id']}/clay", json={}))["shot"]
    st = ok(rig.get(f"/stages/{bare['scene']}"))
    assert bare["scene"] != s["scene"] and st["objects"] == [] and len(st["cameras"]) == 1 and st["from_keyframes"] is None


def test_the_shots_say_where_the_keyframes_clay_stands(rig):  # noqa: F811
    k = rig.k
    ok(rig.post(f"/board/keyframes/{k[0]}/clay", json={"start": {"kind": "empty"}}))
    b = ok(rig.post("/board/shots", json={"keyframes": k[:2]}))
    assert b["view"]["clays"] == {}                                                                     # nobody asks: the shot has no clay
    v = ok(rig.post(f"/board/shots/{b['shot']['id']}/clay", json={}))["view"]
    (clay, rev), = v["clays"].items()
    st = ok(rig.get(f"/stages/{clay}"))
    assert st["purpose"] == "keyframe" and rev == st["revision"]
    ok(rig.put(f"/stages/{clay}", json={**st, "ambient": 0.5}))
    assert ok(rig.get("/board/shots"))["clays"] == {clay: rev + 1}
