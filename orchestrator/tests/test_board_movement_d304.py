"""proto05 wave 4e (D304): a clip from the clay's movement — it runs as long as the shot, says when the clay has to be drawn for it and how,
follows the drawing as it is now, holds each keyframe or only the first, and is marked as made before the clay changed."""
from __future__ import annotations

import pytest
from test_board_clay_d304 import begun
from test_board_shots_d304 import ok, rig  # noqa: F401 (the fixture)
from test_board_ways_d304 import make, node, planned, shot, until, way  # noqa: F401 (the fixture)
from test_shot_keys_ky1 import _png

from loom2.nodegraph.kinds import drawing_owed
from loom2.routes import graphs
from loom2.shot_graph import stage_stamps
from loom2.stages import Stage


def draw(cl, scene: str, runs: dict, kind: str = "depth", **other) -> str:
    """The clay drawn as the page draws it; the film's id."""
    d, st = {**runs["drawn"], **other}, ok(cl.get(f"/stages/{scene}"))
    data, sha = _png((40, 40, 40))
    cl.put(f"/blobs/{sha}", content=data)
    st = ok(cl.post(f"/stages/{scene}/guide", json={"camera_id": st["active_camera"], "revision": st["revision"], "kind": kind, "fps": d["fps"], "size": {"w": d["width"], "h": d["height"]},
                                                    "range": {"start": 0, "end": 71}, "frames": [sha] * d["frames"]}))
    return st["passes"][0]["guides"][kind]["asset_id"]


@pytest.fixture
def clay(shot):  # noqa: F811
    shot.scene = ok(shot.post(f"/board/shots/{shot.b['id']}/clay", json={"scene": begun(shot.k)}))["shot"]["scene"]
    yield shot


def test_it_needs_clay(shot):  # noqa: F811
    r = shot.post(f"/board/shots/{shot.b['id']}/ways", json={"way": "clay"})
    assert r.status_code == 422 and "no clay yet" in r.json()["detail"]


def test_it_says_how_the_clay_is_drawn_and_follows_that_drawing(clay):
    gid, nid = way(clay, way="clay")
    assert [n["kind"] for n in ok(clay.get(f"/graphs/{gid}"))["nodes"]] == ["keyframes", "scene_sequence", "clip_from_depth"] and clay.asked == []
    assert node(clay, gid, nid)["props"]["gap_words"] == ["Mara opens the door"]
    p = planned(clay, gid)[nid]
    runs = p["runs"]
    assert (runs["frames"], runs["fps"], runs["width"], runs["height"]) == (73, 24, 1024, 576) and p["cost"]["seconds"] > 0     # said before anything is drawn
    assert {k: runs["drawn"][k] for k in ("owed", "kind", "frames", "fps", "width", "height")} == {"owed": "never", "kind": "depth", "frames": 73, "fps": 24, "width": 1024, "height": 576}
    draw(clay, clay.scene, runs, frames=9)
    assert planned(clay, gid)[nid]["runs"]["drawn"]["owed"] == "length"                               # drawn for another length
    film = draw(clay, clay.scene, runs)
    assert planned(clay, gid)[nid]["runs"]["drawn"]["owed"] is None
    make(clay, nid, 1)
    r = clay.asked[0]
    assert r["guide"] == {"asset_id": film, "kind": "depth", "strength": 1.0} and [b["frame"] for b in r["beats"]] == [48] and "steps" not in r
    was = planned(clay, gid)[nid]["fed"]
    again = draw(clay, clay.scene, runs)                                                              # drawn once more with nothing changed: the clip is no older
    assert planned(clay, gid)[nid]["fed"] == was == node(clay, gid, nid)["takes"][0]["fed"]
    make(clay, nid, 2, seed=5)
    assert clay.asked[1]["guide"]["asset_id"] == again and again != film                              # the drawing as it is now, not the one an earlier clip had


def test_a_change_of_the_clay_is_seen_and_drawn_first(clay):
    gid, nid = way(clay, way="clay")
    runs = planned(clay, gid)[nid]["runs"]
    draw(clay, clay.scene, runs)
    make(clay, nid, 1)
    st = ok(clay.get(f"/stages/{clay.scene}"))
    st["keyframes"]["props"] = {"fig_1": {"visible": [{"frame": 20, "value": False, "ease": "hold"}]}}     # a keyed setting: the stamps of finals leave it out
    ok(clay.put(f"/stages/{clay.scene}", json=st))
    p = planned(clay, gid)
    assert p[nid]["runs"]["drawn"]["owed"] == "changed" and p[nid]["fed"] != node(clay, gid, nid)["takes"][0]["fed"]
    ok(clay.post(f"/board/shots/{clay.b['id']}/ways/{nid}/make", json={"seed": 9}))
    until(clay, lambda s: not any(graphs._ONES.values()))
    assert len(clay.asked) == 1                                                                       # nothing follows a drawing of other clay
    draw(clay, clay.scene, runs)
    make(clay, nid, 2, seed=9)


def edit(cl, gid: str, change) -> None:
    g = ok(cl.get(f"/graphs/{gid}"))
    change({n["id"]: n for n in g["nodes"]})
    ok(cl.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}))


def test_only_the_first_keyframe_or_the_poses(clay):
    gid, nid = way(clay, way="clay")

    def first(n):
        n[nid]["props"].update({"hold": "first", "steps": 12, "strength": 0.7})
        n["movement"]["props"] = {"sequence": "pose"}
    edit(clay, gid, first)
    p = planned(clay, gid)[nid]
    assert p["held"] == [] and p["runs"]["drawn"]["kind"] == "pose" and p["runs"]["steps"] == 12
    film = draw(clay, clay.scene, p["runs"], kind="pose")
    make(clay, nid, 1)
    r = clay.asked[0]
    assert "beats" not in r and r["steps"] == 12 and r["guide"] == {"asset_id": film, "kind": "pose", "strength": 0.7}
    assert node(clay, gid, nid)["takes"][0]["picks"]["guide"] == {"kind": "scene_sequence", "props": {"sequence": "pose"}}     # what it followed comes back with its settings
    _, two = way(clay, like=nid)
    assert node(clay, gid, two)["inputs"]["guide"]["node"] == "movement_2" and node(clay, gid, two)["inputs"]["keys"]["node"] == "keyframes"   # its own to change


def test_why_it_is_drawn():
    entry = {"stamps": {"camera": "1"}, "frames": 73, "fps": 24, "size": {"w": 1024, "h": 576}}
    assert drawing_owed(None, [], 73, 24, (1024, 576)) == "never" and drawing_owed(entry, [], 73, 24, (1024, 576)) is None
    assert drawing_owed(entry, ["camera"], 73, 24, (1024, 576)) == "changed" == drawing_owed({**entry, "stamps": {}}, [], 73, 24, (1024, 576))
    assert drawing_owed(entry, [], 73, 30, (1024, 576)) == "length" and drawing_owed(entry, [], 73, 24, (576, 1024)) == "size"


def test_the_stamps_of_finals_stay_as_they_were():
    st = Stage(id="stg_1", objects=[{"id": "fig", "kind": "mannequin", "name": "Mara"}], cameras=[{"id": "cam"}], active_camera="cam",
               keyframes={"camera": {}, "objects": {}, "skeleton": {"fig": [{"frame": 4, "transition": 0, "body": None}]}})
    plain, all_ = stage_stamps(st, "cam"), stage_stamps(st, "cam", every=True)
    assert set(plain) == {"camera", "set", "object:fig"} and set(all_) == {*plain, "keys:fig", "every"} and all(all_[k] == v for k, v in plain.items())
