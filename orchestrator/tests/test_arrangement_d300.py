"""proto05 wave 3, 3a (D300): a keyframe's clay — its own arrangement, the ways to make the first one, and where the people of a picture stand."""
from __future__ import annotations

import math
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.arrangement import Seen, seen_in, stand  # noqa: E402
from loom2.cast import CastStore  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.stages import StageStore  # noqa: E402
from loom2.storyboard import Framing  # noqa: E402

FILM = 16 / 9


@pytest.fixture
def rig(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(state)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}).status_code == 200
        cl.svc = app.state.services                                       # type: ignore[attr-defined]

        def picture(name: str, w: int = 640, h: int = 360) -> str:
            p = tmp_path / f"{name}.png"
            Image.new("RGB", (w, h), (90, 90, 160)).save(p)
            return cl.svc.catalogue.ingest_file(p, kind="image", suite="generate", prompt_text=name).id   # type: ignore[attr-defined]
        cl.picture = picture                                               # type: ignore[attr-defined]
        yield cl


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def keyframe(cl, name: str) -> dict:
    aid = cl.picture(name)
    v = ok(cl.post("/board/keep", json={"ids": [aid]}))
    return next(k for k in v["keyframes"] if k["picture"] == aid)


def begin(cl, k: dict, **start) -> tuple[dict, dict]:
    """The keyframe with its new clay, and that clay."""
    r = ok(cl.post(f"/board/keyframes/{k['id']}/clay", json={"start": start}))
    now = next(x for x in r["view"]["keyframes"] if x["id"] == k["id"])
    assert now["arrangement"] == r["arrangement"]
    return {**now, "begun": r["begun"]}, ok(cl.get(f"/stages/{r['arrangement']}"))


# ---- where they stand -------------------------------------------------------------------------------------------------------------------------

def outline(x: float, z: float, tall: float, cam: tuple[float, float], tilt: float, lens: float = 35.0) -> Seen:
    """Somebody standing at x, z before a camera at the height and distance given, as its picture shows them."""
    tan_h, t = 18 / lens, math.radians(tilt)

    def point(dx: float, y: float) -> tuple[float, float]:
        up, away = y - cam[0], cam[1] - z
        depth = away * math.cos(t) - up * math.sin(t)
        return (1 + (x + dx) / depth / tan_h) / 2, (1 - (up * math.cos(t) + away * math.sin(t)) / depth / tan_h * FILM) / 2
    wide = 0.27 * tall / 2
    return Seen(left=point(-wide, tall / 2)[0], right=point(wide, tall / 2)[0], top=point(0, tall)[1], bottom=point(0, 0)[1], height_m=tall)


@pytest.mark.parametrize("tilt,high,far", [(0, 1.5, 4.0), (12, 2.2, 4.0), (35, 5.0, 5.0), (-10, 0.6, 4.0)])
def test_the_camera_and_the_places_are_read_from_people_of_known_height(tilt, high, far):
    people = [(-1.0, 0.5, 1.7), (0.8, -1.5, 1.82), (0.2, 1.0, 1.2)]
    cam, at = stand([outline(x, z, h, (high, far), tilt) for x, z, h in people], FILM)
    down = math.degrees(math.atan2(cam.pos[1] - cam.target[1], cam.pos[2]))
    assert abs(down - tilt) <= 1.5 and abs(cam.pos[1] - high) < 0.1
    for (x, z, _), a in zip(people, at):
        assert abs(a.x - x) < 0.12 and abs((cam.pos[2] - a.z) - (far - z)) < 0.2 and a.y == 0.0 and not a.guessed
    assert abs(sum(a.z for a in at)) < 0.01                                   # the middle of them is the middle of the floor


def test_what_the_author_sets_goes_before_what_is_read():
    seen = [outline(-1.0, 0.5, 1.7, (1.5, 4.0), 0), outline(0.8, -1.5, 1.8, (1.5, 4.0), 0)]
    cam, _ = stand(seen, FILM, lens_mm=50.0, tilt_deg=20.0, height_m=3.0)
    assert cam.focal_mm == 50.0 and cam.pos[1] == 3.0 and abs(math.degrees(math.atan2(3.0 - cam.target[1], cam.pos[2])) - 20) < 0.1
    # a longer lens: the same outlines are further away
    assert stand(seen, FILM, lens_mm=70.0)[0].pos[2] > 1.8 * stand(seen, FILM, lens_mm=35.0)[0].pos[2]


def test_one_person_alone_leaves_the_camera_level_and_faces_it():
    cam, (a,) = stand([outline(1.0, 0.0, 1.7, (1.5, 4.0), 0)], FILM)
    assert cam.pos[1] == cam.target[1] == pytest.approx(1.5, abs=0.02) and a.x == pytest.approx(1.0, abs=0.02) and a.z == 0.0
    assert a.yaw == pytest.approx(-14.0, abs=0.5)                             # turned to the camera, which stands to their right


def test_somebody_cut_by_the_edge_is_a_guess_by_their_width():
    whole, near = outline(-0.6, -1.0, 1.7, (1.5, 4.0), 0), outline(0.5, 2.0, 1.7, (1.5, 4.0), 0)
    box = [round(v * n) for v, n in zip((near.left, near.top, near.right, min(near.bottom, 1.0)), (640, 360, 640, 360))]
    cut = seen_in(box, (640, 360), Framing(), FILM, 1.7)
    assert not cut.feet and cut.head
    _, (a, b) = stand([whole, cut], FILM)
    assert not a.guessed and b.guessed and b.z - a.z == pytest.approx(3.0, abs=0.35)
    # nobody seen whole: the head still says how high the camera is
    cam, (c,) = stand([cut], FILM)
    assert c.guessed and cam.pos[1] == pytest.approx(1.5, abs=0.1)


def test_a_thing_on_a_table_keeps_its_height():
    seen = [outline(-0.6, 0.0, 1.7, (1.5, 4.0), 0)]
    lamp = outline(0.6, 0.0, 0.5, (1.5 - 0.8, 4.0), 0)                       # a lamp of half a metre, 80 cm up
    _, (_, a) = stand([*seen, Seen(**{**lamp.__dict__, "stands": False})], FILM)
    assert a.y == pytest.approx(0.8, abs=0.03) and a.z == pytest.approx(0.0, abs=0.05)


def test_the_framing_is_what_the_camera_sees():
    half = seen_in([320, 90, 400, 270], (640, 360), Framing(x=0.25, y=0.25, width=0.5), FILM, 1.7)
    assert (half.left, half.right, half.top, half.bottom) == pytest.approx((0.5, 0.75, 0.0, 1.0)) and half.feet and half.head


# ---- the record -------------------------------------------------------------------------------------------------------------------------------

def test_clay_is_one_keyframes_and_no_scene(rig):
    a, b = keyframe(rig, "one"), keyframe(rig, "two")
    assert a["arrangement"] is None and ok(rig.get("/stages"))["items"] == []   # none is made by keeping a picture
    a, st = begin(rig, a, kind="empty")
    assert st["purpose"] == "keyframe" and st["objects"] == [] and len(st["cameras"]) == 1 and st["length"] == 1
    fmt = ok(rig.get("/project"))["format"]
    assert (st["size"]["w"], st["size"]["h"]) == (fmt["width"], fmt["height"])
    assert ok(rig.get("/stages"))["items"] == [] and [x["id"] for x in ok(rig.get("/stages?purpose=keyframe"))["items"]] == [st["id"]]
    # it does not move, and it is nobody else's
    moving = {**st, "keyframes": {"camera": {st["active_camera"]: [{"frame": 0}]}, "objects": {}}}
    r = rig.put(f"/stages/{st['id']}", json=moving)
    assert r.status_code == 422 and "does not move" in r.text
    r = rig.patch(f"/board/keyframes/{b['id']}", json={"changes": {"arrangement": st["id"]}})
    assert r.status_code == 422 and "copy it" in r.text
    scene = ok(rig.post("/stages", json={"name": "A scene"}))
    assert rig.patch(f"/board/keyframes/{b['id']}", json={"changes": {"arrangement": scene["id"]}}).status_code == 422
    # taken away and given back
    v = ok(rig.patch(f"/board/keyframes/{a['id']}", json={"changes": {"arrangement": None}}))
    assert v["keyframes"][0]["arrangement"] is None and ok(rig.get(f"/stages/{st['id']}"))["id"] == st["id"]
    assert ok(rig.patch(f"/board/keyframes/{a['id']}", json={"changes": {"arrangement": st["id"]}}))["keyframes"][0]["arrangement"] == st["id"]


def test_a_copy_is_a_copy(rig):
    a, b = keyframe(rig, "one"), keyframe(rig, "two")
    assert rig.post(f"/board/keyframes/{b['id']}/clay", json={"start": {"kind": "keyframe", "keyframe": a["id"]}}).status_code == 422   # it has none
    _, st = begin(rig, a, kind="empty")
    st = ok(rig.put(f"/stages/{st['id']}", json={**st, "objects": [{"id": "b1", "kind": "prop", "name": "Counter", "preset": "block"}], "ambient": 0.4}))
    _, copy = begin(rig, b, kind="keyframe", keyframe=a["id"])
    assert copy["id"] != st["id"] and copy["objects"] == st["objects"] and copy["cameras"] == st["cameras"] and copy["ambient"] == 0.4
    ok(rig.put(f"/stages/{copy['id']}", json={**copy, "objects": []}))
    assert len(ok(rig.get(f"/stages/{st['id']}"))["objects"]) == 1


def test_a_scene_of_todays_clay_at_one_moment(rig):
    k = keyframe(rig, "one")
    fig = {"id": "f1", "kind": "mannequin", "name": "Mara", "preset": "adult", "transform": {"pos": [1, 0, 2], "rot": [0, 0, 0], "scale": [1, 1, 1]}, "path": [[0, 0], [1, 2]]}
    cams = [{"id": "c1", "name": "Wide"}, {"id": "c2", "name": "Close", "focal_mm": 85}]
    _, st = begin(rig, k, kind="scene", objects=[fig], cameras=cams, active_camera="c2")
    assert st["objects"][0]["transform"]["pos"] == [1, 0, 2] and st["objects"][0]["path"] is None and st["active_camera"] == "c2" and len(st["cameras"]) == 2
    assert rig.post(f"/board/keyframes/{k['id']}/clay", json={"start": {"kind": "scene", "objects": [], "cameras": cams, "active_camera": "nope"}}).status_code == 422


def test_a_place_is_seen_by_its_own_camera(rig):
    k = keyframe(rig, "one")
    place = ok(rig.post("/story/profiles", json={"name": "Bookshop", "cls": "place"}))
    r = rig.post(f"/board/keyframes/{k['id']}/clay", json={"start": {"kind": "place", "member": place["id"]}})
    assert r.status_code == 422 and "no set" in r.text
    cam = {"pos": [0.3, 1.6, 2.0], "target": [0.1, 1.3, -3.0], "roll": 0.0, "focal_mm": 24.0, "sensor_mm": 36.0}
    ps = {"kind": "room", "sizes": {"width": 5, "depth": 6, "height": 2.8}, "parts": {}, "faces": [], "sources": [{"asset_id": k["picture"], "camera": cam}]}
    ok(rig.put(f"/story/profiles/{place['id']}/versions/v1/set", json={"revision": place["revision"], "place_set": ps}))
    _, st = begin(rig, k, kind="place", member=place["id"])
    assert [o["kind"] for o in st["objects"]] == ["set"] and st["objects"][0]["profile_id"] == place["id"]   # the bench's figure for scale stays there
    assert st["cameras"][0]["pos"] == cam["pos"] and st["cameras"][0]["focal_mm"] == 24.0


def test_walls_seen_from_behind_are_left_out_from_the_start(rig):
    """D308: a camera outside the room looks in, whichever way the clay begins with a place; a copy keeps what the other one has."""
    k, other = keyframe(rig, "one"), keyframe(rig, "two")
    place = ok(rig.post("/story/profiles", json={"name": "Bookshop", "cls": "place"}))
    ps = {"kind": "room", "sizes": {"width": 5, "depth": 6, "height": 2.8}, "parts": {}, "faces": [], "sources": []}
    ok(rig.put(f"/story/profiles/{place['id']}/versions/v1/set", json={"revision": place["revision"], "place_set": ps}))
    _, st = begin(rig, k, kind="place", member=place["id"])
    assert [o["walls_open"] for o in st["objects"]] == [True]
    room = {**st["objects"][0], "walls_open": False}
    fig = {"id": "f1", "kind": "mannequin", "name": "Mara", "preset": "adult"}
    _, bare = begin(rig, k, kind="scene", objects=[{**room, "place_set": None}, fig], cameras=[{"id": "c1", "name": "Wide"}], active_camera="c1")
    assert [o["walls_open"] for o in bare["objects"]] == [True, False]                                     # its walls are read from the place itself
    _, scene = begin(rig, k, kind="scene", objects=[room, fig], cameras=[{"id": "c1", "name": "Wide"}], active_camera="c1")
    assert [o["walls_open"] for o in scene["objects"]] == [True, False]                                    # the place alone; nothing else has walls
    scene["objects"][0]["walls_open"] = False                                                              # it stays a setting …
    ok(rig.put(f"/stages/{scene['id']}", json=scene))
    _, copy = begin(rig, other, kind="keyframe", keyframe=k["id"])
    assert copy["objects"][0]["walls_open"] is False                                                       # … and a copy is a copy


def test_a_place_of_pieces_is_a_set_too(rig):
    # a place all round, under a sky, or put together of things has no `place_set`, only its pieces
    k, has = keyframe(rig, "one"), lambda: [v["has_set"] for m in ok(rig.get("/cast"))["members"] for v in m["versions"]]
    place = ok(rig.post("/story/profiles", json={"name": "Yard", "cls": "place"}))
    assert has() == [False]
    wall = {"id": "pc_wall", "kind": "prop", "name": "Back wall", "preset": "block", "transform": {"pos": [0, 0, -3], "rot": [0, 0, 0], "scale": [6, 3, 0.2]}}
    ok(rig.put(f"/story/profiles/{place['id']}/versions/v1/pieces", json={"revision": place["revision"], "pieces": [wall]}))
    assert has() == [True]
    _, st = begin(rig, k, kind="place", member=place["id"])
    assert [(o["kind"], len(o["pieces"])) for o in st["objects"]] == [("set", 1)]


def test_who_is_in_the_picture_stands_where_they_are_in_it(rig):
    k = keyframe(rig, "two people")
    r = rig.post(f"/board/keyframes/{k['id']}/clay", json={"start": {"kind": "people"}})
    assert r.status_code == 422 and "outline" in r.text
    who = {n: ok(rig.post("/story/profiles", json={"name": n, "cls": c})) for n, c in (("Mara", "character"), ("Old man", "character"), ("Lantern", "prop"), ("Bookshop", "place"))}
    rec, store = rig.svc.catalogue.get(k["picture"]), CastStore(rig.svc.ws)

    def mask(l, t, r, b):
        m = np.zeros((360, 640), np.uint8)
        m[t:b, l:r] = 255
        return m
    store.say(rec, who["Mara"]["id"], "v1", mask(120, 100, 180, 320))
    store.say(rec, who["Old man"]["id"], "v1", mask(420, 130, 480, 270))
    store.say(rec, who["Lantern"]["id"], "v1", mask(300, 200, 320, 230))     # no 3D model
    store.say(rec, who["Bookshop"]["id"], "v1")                             # a place stands nowhere
    k, st = begin(rig, k, kind="people")
    mara, man = st["objects"]
    assert (mara["name"], man["name"]) == ("Mara", "Old man") and mara["profile_id"] == who["Mara"]["id"] and mara["version"] == "v1" and mara["kind"] == "mannequin"
    assert mara["transform"]["pos"][0] < 0 < man["transform"]["pos"][0] and mara["transform"]["pos"][2] > man["transform"]["pos"][2]   # the larger one is nearer
    assert k["begun"] == {"guessed": [], "left_out": [{"name": "Lantern", "why": "model"}]}
    # with other settings it is made again, and the one before is still there
    k2, st2 = begin(rig, k, kind="people", lens_mm=85, tilt_deg=10)
    assert st2["id"] != st["id"] and st2["cameras"][0]["focal_mm"] == 85 and StageStore(rig.svc.ws).get(st["id"]) is not None


def test_a_picture_in_a_keyframes_clay_is_used_by_that_keyframe(rig):
    from loom2.bins import uses_of
    a, pic = keyframe(rig, "one"), rig.picture("poster")
    _, st = begin(rig, a, kind="empty")
    ok(rig.put(f"/stages/{st['id']}", json={**st, "objects": [{"id": "p1", "kind": "plane", "name": "Poster", "asset_id": pic}]}))
    got = [u for u in uses_of(rig.svc.ws, pic) if u["kind"] in ("stage", "keyframe")]
    assert got == [{"kind": "keyframe", "id": a["id"], "version": None, "name": "keyframe 1", "role": "clay"}]
