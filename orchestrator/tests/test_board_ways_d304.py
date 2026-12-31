"""proto05 wave 4b (D304): a clip from the keyframes of a shot — each keyframe's framing held at its moment, the clip as long as the shot at
the rate its model runs, one way made for each press, which clip the shot shows, and what is marked as made before a change."""
from __future__ import annotations

import sys
import threading
import time
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.clips import ClipStore  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.nodegraph import KINDS, Value  # noqa: E402
from loom2.nodegraph.backend import InProcessBackend, JobFailed  # noqa: E402
from loom2.nodegraph.kinds import _as_the_shot, clip_told, held_keys, held_strengths, picture_to_clip_recipe  # noqa: E402
from test_board_shots_d304 import at, ok, rig  # noqa: E402, F401

LTX, LTX25, H3 = (next(s.id for s in registry.video_specs() if s.graph == g and s.recipes.beats) for g in ("ltx23", "ltx25", "minimax_h3"))
CLIP = KINDS["picture_to_clip"]


def settled(model: str, frames: int, fps: int, moments: dict[int, float | None]):
    keys = [{"frame": f, "asset_id": f"a{i}", "source": "board", "strength": s} for i, (f, s) in enumerate(moments.items())]
    p, ins = _as_the_shot(CLIP.props.model_validate({"model_id": model, "width": 1024, "height": 576}),
                          {"keys": Value(type="keys", meta={"time": {"frames": frames, "fps": fps}, "keys": keys})})
    held = held_keys(ins)[0]
    r = CLIP.recipe(p, ins, {"start": held[0], "keys": {f: a for f, a in held.items() if f}, "strengths": {f: s for f, s in held_strengths(ins, held).items() if f}}, "full")
    return CLIP.told(p, r), r


def test_a_clip_is_as_long_as_its_shot_and_runs_at_its_rate():
    said, r = settled(LTX, 120, 24, {0: None, 60: 0.6})
    assert (said["runs"]["frames"], said["runs"]["fps"]) == (121, 24) and said["notes"] == []        # up to the next length, never short of the shot
    assert r["start_asset"] == "a0" and r["beats"] == [{"frame": 60, "asset_id": "a1", "strength": 0.6}]
    said, r = settled(H3, 150, 30, {0: None, 75: 0.6})                                               # its own rate: 5 s are 120 frames, 2.5 s are frame 60
    assert (said["runs"]["frames"], said["runs"]["fps"]) == (124, 24) and [b["frame"] for b in r["beats"]] == [60]
    assert r["beats"][0]["strength"] == 1.0 and any("strengths are not used" in n for n in said["notes"])
    assert settled(LTX, 300, 60, {0: None, 299: None})[0]["runs"]["fps"] == 30                       # 60 a second is more than a clip is made at
    assert [b["frame"] for b in settled(LTX, 49, 24, {0: None, 48: None})[1]["beats"]] == [48]       # a keyframe on the last frame ends the clip
    with pytest.raises(ValueError, match=r"14\.0 s long, and LTX makes up to 10\.7 s"):
        settled(LTX, 336, 24, {0: None})


def test_without_a_shot_the_node_keeps_its_own_length():
    p = CLIP.props.model_validate({"model_id": LTX, "frames": 97, "fps": 24})
    ins = {"keys": Value(type="keys", meta={"keys": [{"frame": 0, "asset_id": "a"}]})}
    assert _as_the_shot(p, ins) == (p, ins) and _as_the_shot(p, {}) == (p, {})


@pytest.fixture
def shot(rig, monkeypatch, tmp_path):  # noqa: F811
    """A shot of two keyframes, and a stand-in for the card that lands a clip of the size and length asked for."""
    k = rig.k
    ok(rig.patch(f"/board/keyframes/{k[0]}", json={"changes": {"happens": "Mara opens the door"}}))
    b = ok(rig.post("/board/shots", json={"keyframes": k[:2]}))["shot"]
    asked: list[dict] = []
    gate = threading.Event()
    gate.set()

    def run_job(self, recipe):
        asked.append(recipe)
        n = len(asked)
        assert gate.wait(20)
        if recipe["prompt_text"].startswith("FAIL"):
            raise JobFailed("i2v job_x failed: out of memory")
        files = []
        for i in range(3):                                                                            # a short one stands for it
            files.append(tmp_path / f"f{n}_{i}.png")
            Image.new("RGB", (64, 36), (30 * i, 10, 10)).save(files[-1])
        c = ClipStore(self.ws).create(files, model_id=recipe["model_id"], fps=recipe["fps"], prompt=recipe["prompt_text"], start_asset_id=recipe.get("start_asset") or "")
        return {"id": f"job_{n}", "seed": recipe["seeds"][0], "vram_peak_gb": 9.0, "result": {"clip_id": c.id, "asset_ids": []}}
    monkeypatch.setattr(InProcessBackend, "run_job", run_job)
    rig.b, rig.asked, rig.gate = b, asked, gate
    yield rig


def way(cl, **body) -> tuple[str, str]:
    r = ok(cl.post(f"/board/shots/{cl.b['id']}/ways", json=body))
    return r["shot"]["graph"], r["node"]


def planned(cl, gid: str) -> dict[str, dict]:
    p = ok(cl.get(f"/graphs/{gid}/plan"))
    assert p["problems"] == []
    return {n["id"]: n for n in p["nodes"]}


def node(cl, gid: str, nid: str) -> dict:
    return next(n for n in ok(cl.get(f"/graphs/{gid}"))["nodes"] if n["id"] == nid)


def make(cl, nid: str, clips: int, **body) -> dict:
    ok(cl.post(f"/board/shots/{cl.b['id']}/ways/{nid}/make", json=body))
    return until(cl, lambda s: s["takes"] == clips)


def until(cl, want) -> dict:
    for _ in range(200):
        s = next(x for x in ok(cl.get("/board/shots"))["shots"] if x["id"] == cl.b["id"])
        if want(s):
            return s
        time.sleep(0.02)
    raise AssertionError(s)


def test_a_way_begins_with_settings_and_runs_nothing(shot):
    gid, nid = way(shot)
    g = ok(shot.get(f"/graphs/{gid}"))
    assert [n["kind"] for n in g["nodes"]] == ["keyframes", "picture_to_clip"] and shot.asked == []
    props = node(shot, gid, nid)["props"]
    assert props["gap_words"] == ["Mara opens the door"] and props["seeds"][0] > 0                    # what happens in each, to be changed
    p = planned(shot, gid)
    assert [(x["frame"], x["keyframe"]) for x in p["keyframes"]["keys"]] == [(0, shot.k[0]), (48, shot.k[1])]
    assert p[nid]["held"] == [48] and p[nid]["follows"] == ["frames", "fps"] and p[nid]["state"] == "owed"
    assert (p[nid]["runs"]["frames"], p[nid]["runs"]["fps"], p[nid]["runs"]["width"]) == (73, 24, 1024)   # 3 s
    again, two = way(shot, like=nid)
    assert again == gid and two != nid and node(shot, gid, two)["props"] == props                     # one more, beside it, on the same keyframes
    assert len(ok(shot.get(f"/graphs/{gid}"))["nodes"]) == 3
    assert shot.post(f"/board/shots/{shot.b['id']}/ways", json={"like": "nothing"}).status_code == 404
    ok(shot.patch(f"/board/shots/{shot.b['id']}", json={"time": {"fps": 24, "frames": 400, "moments": [{"keyframe": shot.k[0], "frame": 0}, {"keyframe": shot.k[1], "frame": 48}]}}))
    assert "shorten it" in planned(shot, gid)[nid]["why"]


def test_the_framing_is_what_the_model_is_given(shot):
    aspect = ok(shot.get("/board"))["aspect"]
    ok(shot.patch(f"/board/keyframes/{shot.k[1]}", json={"changes": {"framing": {"x": 0.25, "y": 0.25, "width": 0.5, "bars": "#000000"}}}))
    _, nid = way(shot)
    make(shot, nid, 1)
    pictures = {k["id"]: k["picture"] for k in ok(shot.get("/board"))["keyframes"]}
    r = shot.asked[0]
    assert r["start_asset"] == pictures[shot.k[0]]                                                    # the whole picture: as it is
    cut = r["beats"][0]["asset_id"]
    a = ok(shot.get(f"/assets/{cut}"))
    assert cut != pictures[shot.k[1]] and a["w"] == 320 and abs(a["w"] / a["h"] - aspect) < 0.02
    assert cut not in [i["asset"]["id"] for i in ok(shot.get("/board/wall"))["items"]]                # it is no sketch
    make(shot, nid, 2, seed=7)
    assert shot.asked[1]["beats"][0]["asset_id"] == cut and shot.asked[1]["seeds"] == [7]             # cut once


def test_the_shot_shows_the_newest_clip_until_one_is_picked(shot):
    gid, a = way(shot)
    first = make(shot, a, 1, seed=1)["clip"]
    assert make(shot, a, 2, seed=2)["clip"] != first and node(shot, gid, a)["props"]["seeds"] == [2]
    assert [t["props"]["seeds"] for t in node(shot, gid, a)["takes"]] == [[1], [2]]                   # each remembers its settings
    b = ok(shot.put(f"/board/shots/{shot.b['id']}/clip", json={"node": a, "take": 0}))["shot"]
    assert b["clip"] == first and node(shot, gid, a)["picked"] == 0
    _, other = way(shot, like=a)
    s = make(shot, other, 3, seed=3)
    assert s["clip"] == first and len(shot.asked) == 3                                                # picked by hand: it stays; the other way did not run again
    assert ok(shot.get(f"/graphs/{gid}"))["output"] == a
    b = ok(shot.put(f"/board/shots/{shot.b['id']}/clip", json={"node": other, "take": None}))["shot"]
    assert b["clip"] == node(shot, gid, other)["takes"][0]["outputs"]["out"]["clip_id"] and node(shot, gid, a).get("picked") is None
    assert shot.put(f"/board/shots/{shot.b['id']}/clip", json={"node": a, "take": 9}).status_code == 404


def test_a_change_marks_the_clip_as_made_before_it(shot):
    gid, nid = way(shot)
    make(shot, nid, 1)
    was = planned(shot, gid)[nid]
    assert was["state"] == "done" and was["now"] == node(shot, gid, nid)["takes"][0]["fingerprint"]
    ok(shot.put(f"/board/shots/{shot.b['id']}/clip", json={"node": nid, "take": 0}))
    other = ok(shot.get("/board"))["keyframes"][3]["picture"]
    ok(shot.patch(f"/board/keyframes/{shot.k[1]}", json={"changes": {"picture": other}}))              # another picture for a keyframe
    p = planned(shot, gid)[nid]
    assert p["state"] == "done" and p["now"] != p["fingerprint"] == was["now"]                        # picked, so it stands; and it is said that it is older
    take = node(shot, gid, nid)["takes"][0]
    assert take["fed"] == was["fed"] != p["fed"]
    assert len(shot.asked) == 1                                                                       # nothing is made again by itself


def test_words_can_be_changed_and_another_asked_for_while_one_is_made(shot):
    gid, nid = way(shot)
    shot.gate.clear()
    url = f"/board/shots/{shot.b['id']}/ways/{nid}/make"
    ok(shot.post(url, json={"seed": 1}))
    for _ in range(200):                                                                              # its keyframes are read first, and land on the graph
        if shot.asked:
            break
        time.sleep(0.02)
    g = ok(shot.get(f"/graphs/{gid}"))
    next(n for n in g["nodes"] if n["id"] == nid)["props"]["prompt_text"] = "slower"
    ok(shot.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}))
    ok(shot.post(url, json={"seed": 2}))
    assert shot.post(f"/graphs/{gid}/run").status_code == 409                                         # the whole graph waits for them
    shot.gate.set()
    until(shot, lambda s: s["takes"] == 2)
    assert {t["fed"] for t in node(shot, gid, nid)["takes"]} == {planned(shot, gid)[nid]["fed"]}          # other words: another clip, not an older one
    assert sorted(r["prompt_text"].split(" ")[0] for r in shot.asked) == ["Mara", "slower."]                 # the words before a line get the stop they lack
    n = node(shot, gid, nid)
    assert n["props"]["prompt_text"] == "slower" and sorted(t["props"]["seeds"][0] for t in n["takes"]) == [1, 2]


def test_one_that_fails_says_so_and_leaves_the_rest(shot):
    gid, nid = way(shot)
    make(shot, nid, 1)
    g = ok(shot.get(f"/graphs/{gid}"))
    next(n for n in g["nodes"] if n["id"] == nid)["props"]["prompt_text"] = "FAIL"
    ok(shot.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}))
    heard = []
    shot.svc.hub.broadcast = (lambda was: lambda kind, data: (heard.append((kind, data)), was(kind, data))[1])(shot.svc.hub.broadcast)
    ok(shot.post(f"/board/shots/{shot.b['id']}/ways/{nid}/make", json={"seed": 5}))
    for _ in range(200):
        if any(d.get("event") == "one.ended" for _, d in heard):
            break
        time.sleep(0.02)
    end = next(d for _, d in heard if d.get("event") == "one.ended")
    assert end["node"] == nid and "out of memory" in end["error"] and len(node(shot, gid, nid)["takes"]) == 1


def test_taken_apart_and_back_with_its_clips(shot):
    _, nid = way(shot)
    make(shot, nid, 1)
    make(shot, nid, 2, seed=5)
    was = ok(shot.request("DELETE", f"/board/shots/{shot.b['id']}"))["shot"]
    r = ok(shot.post("/board/shots", json={"name": was["name"], "time": was["time"], "graph": was["graph"], "clip": was["clip"]}))["shot"]
    assert r["graph"] == was["graph"] and r["clip"] == was["clip"] and at(r) == at(was) and r["takes"] == 2


# ---- 4c: the other ways without clay ----------------------------------------------------------------------------------------------------

def wan() -> str:
    return next(s.id for s in registry.video_specs() if "i2v" in s.recipes.default_for)


def test_a_model_made_for_its_own_rate_keeps_it_unless_another_is_asked_for():
    ins = {"start": Value(type="picture", asset_id="a", meta={"time": {"frames": 120, "fps": 24}})}
    p, _ = _as_the_shot(CLIP.props.model_validate({"model_id": wan()}), ins)
    assert (p.frames, p.fps) == (81, 16)                                                             # 5 s at 16: at 24 what moves would only hurry
    p, _ = _as_the_shot(CLIP.props.model_validate({"model_id": wan(), "fps": 24}), ins)
    assert (p.frames, p.fps) == (121, 24)
    p, _ = _as_the_shot(CLIP.props.model_validate({"model_id": LTX}), ins)
    assert (p.frames, p.fps) == (121, 24)                                                            # it is told the shot's rate
    p, _ = _as_the_shot(CLIP.props.model_validate({"model_id": H3, "fps": 30}), ins)
    assert (p.frames, p.fps) == (124, 24)                                                            # it has one


def test_from_one_keyframe(shot):
    gid, nid = way(shot, way="one", keyframe=shot.k[1])
    n = node(shot, gid, nid)
    assert n["kind"] == "picture_to_clip" and node(shot, gid, n["inputs"]["start"]["node"])["props"] == {"keyframe": shot.k[1]}
    p = planned(shot, gid)[nid]
    assert (p["runs"]["frames"], p["runs"]["fps"]) == (49, 16) and p["follows"] == ["frames", "fps"] and not p["why"]
    b = make(shot, nid, 1, seed=5)
    r = shot.asked[-1]
    assert r["start_asset"] == ok(shot.get("/board"))["keyframes"][1]["picture"] and r["end_asset"] is None and r["seeds"] == [5] and r["frames"] == 49
    assert node(shot, gid, nid)["takes"][0]["picks"] == {"start": {"kind": "keyframe", "props": {"keyframe": shot.k[1]}}}
    assert b["clip"]
    # another keyframe of the board where it ends
    g = ok(shot.get(f"/graphs/{gid}"))
    g["nodes"].append({"id": "end", "kind": "keyframe", "props": {"keyframe": shot.k[2]}})
    next(x for x in g["nodes"] if x["id"] == nid)["inputs"]["end"] = {"node": "end"}
    ok(shot.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}))
    assert planned(shot, gid)[nid]["fed"] != node(shot, gid, nid)["takes"][0]["fed"]                 # the clip there is was made without it
    make(shot, nid, 2, seed=5)
    assert shot.asked[-1]["end_asset"] == ok(shot.get("/board"))["keyframes"][2]["picture"]
    # one more like it has pictures of its own, so that changing them leaves the first one alone
    w = ok(shot.post(f"/board/shots/{shot.b['id']}/ways", json={"way": "one", "like": nid}))
    was, now = node(shot, gid, nid)["inputs"], node(shot, gid, w["node"])["inputs"]
    assert {k: node(shot, gid, r["node"])["props"] for k, r in now.items()} == {k: node(shot, gid, r["node"])["props"] for k, r in was.items()}
    assert not {r["node"] for r in now.values()} & {r["node"] for r in was.values()}


def test_a_model_that_cannot_end_on_a_picture_says_so_before_the_press():
    ins, cam = {"start": Value(type="picture", asset_id="a"), "end": Value(type="picture", asset_id="b")}, next(s for s in registry.video_specs() if s.recipes.camera)
    told = lambda mid: clip_told(p := CLIP.props.model_validate({"model_id": mid}), picture_to_clip_recipe(p, ins, {"start": "a", "end": "b"}))  # noqa: E731
    with pytest.raises(ValueError, match="does not end on a picture"):
        told(cam.id)
    assert told(LTX)["runs"] and told(H3)["runs"]


def test_from_pictures_of_the_cast_as_long_as_the_shot(shot, tmp_path):
    cat = shot.svc.catalogue
    ids = []
    for i, name in enumerate(("mara", "shop")):
        f = tmp_path / f"{name}.png"
        Image.new("RGB", (64, 64), (200, 30 * i, 10)).save(f)
        ids.append(cat.ingest_file(f, kind="image", suite="generate", prompt_text=name).id)
    mara = ok(shot.post("/story/profiles", json={"name": "Mara", "cls": "character", "hero_asset_id": ids[0]}))
    shop = ok(shot.post("/story/profiles", json={"name": "Bookshop", "cls": "place", "hero_asset_id": ids[1]}))
    pic = ok(shot.get("/board"))["keyframes"][0]["picture"]
    for x, a in ((shop, ids[1]), (mara, ids[0])):
        ok(shot.post(f"/cast/pictures/{pic}/who", json={"member": x["id"], "version": x["versions"][0]["id"]}))
        ok(shot.put(f"/cast/{x['id']}/versions/{x['versions'][0]['id']}/basis", json={"basis": [{"asset_id": a}]}))
    gid, nid = way(shot, way="cast")
    n = node(shot, gid, nid)
    assert [(x["asset_id"], x["name"]) for x in n["props"]["pictures"]] == [(ids[0], "Mara"), (ids[1], "the place where it happens")]
    assert n["props"]["prompt_text"] == "Mara opens the door"
    p = planned(shot, gid)[nid]
    assert p["runs"]["frames"] == 73 and p["runs"]["fps"] == 24 and p["follows"] == ["frames"]       # 3 s, up to the model's next length
    make(shot, nid, 1, seed=9)
    assert shot.asked[-1]["seeds"] == [9] and shot.asked[-1]["frames"] == 73
    ok(shot.patch(f"/board/keyframes/{shot.k[0]}", json={"changes": {"framing": {"x": 0.1, "y": 0.1, "width": 0.5, "bars": "#000000"}}}))
    assert planned(shot, gid)[nid]["fed"] == node(shot, gid, nid)["takes"][0]["fed"]                 # it reads no keyframe: none makes it an older one


def test_a_film_of_ones_own(rig, tmp_path):  # noqa: F811
    from test_film_clip_d287 import _film
    film = rig.svc.catalogue.ingest_file(_film(tmp_path / "take one.mp4", n=150), kind="video", suite="animate", params={"imported_from": "take one.mp4"})
    ok(rig.post("/board/shots", json={"keyframes": rig.k[:2]}))
    b = rig.b = ok(rig.get("/board/shots"))["shots"][0]
    w = ok(rig.post(f"/board/shots/{b['id']}/ways", json={"way": "film"}))                            # begun without one: the form asks for it
    assert "pick a film" in planned(rig, w["shot"]["graph"])[w["node"]]["why"] and rig.svc.queue.jobs == {}
    w = ok(rig.post(f"/board/shots/{b['id']}/ways", json={"way": "film", "film": film.id}))
    gid, nid = w["shot"]["graph"], w["node"]
    p = planned(rig, gid)[nid]
    assert (p["runs"]["frames"], p["runs"]["fps"], p["runs"]["width"]) == (72, 24, 320) and p["notes"] == [] and not p["why"]
    b = make(rig, nid, 1)
    c = ClipStore(rig.svc.ws).get(b["clip"])
    assert (c.frames, c.fps, c.model_id) == (72, 24, "film") and c.sound_path
    g = ok(rig.get(f"/graphs/{gid}"))
    next(x for x in g["nodes"] if x["id"] == nid)["props"]["start_s"] = 3.0
    ok(rig.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}))
    p = planned(rig, gid)[nid]
    assert p["runs"]["frames"] == 48 and "ends before the shot does: 2.0 s" in p["notes"][0]          # said, and it may be made all the same


def test_steps_put_together_in_the_graph(shot):
    """4f: a clip that begins with an image of another one, by itself or in a group — each step is asked for by itself, the ways stay what they are."""
    gid, nid = way(shot)
    make(shot, nid, 1)
    g = ok(shot.get(f"/graphs/{gid}"))
    model = node(shot, gid, nid)["props"]
    g["nodes"] += [{"id": "im", "kind": "frame", "props": {"index": 2}, "inputs": {"frames": {"node": nid, "out": "out"}}},
                   {"id": "next", "kind": "picture_to_clip", "props": {**{k: v for k, v in model.items() if k != "gap_words"}, "prompt_text": "he leaves"}, "inputs": {"start": {"node": "im", "out": "out"}}}]
    ok(shot.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}))
    b = make(shot, "next", 2, seed=7)
    assert len(shot.asked) == 2 and shot.asked[1]["prompt_text"] == "he leaves" and shot.asked[1]["seeds"] == [7]      # the way itself was not made again
    assert shot.asked[1]["start_asset"] and b["clip"] == node(shot, gid, "next")["takes"][0]["outputs"]["out"]["clip_id"]   # the newest is the shot's
    # the same two in a group: a step in it goes by the group's name and its own
    g = ok(shot.get(f"/graphs/{gid}"))
    packed = ok(shot.post(f"/graphs/{gid}/pack", json={"base": g["revision"], "path": [], "nodes": ["im", "next"], "name": "what comes after"}))
    grp = next(n["id"] for n in packed["nodes"] if n["kind"] == "group")
    assert planned(shot, gid)[f"{grp}/next"]["state"] == "done"
    ok(shot.post(f"/board/shots/{shot.b['id']}/ways/{grp}/next/make", json={"seed": 8}))
    until(shot, lambda s: len(shot.asked) == 3)
    assert shot.asked[2]["seeds"] == [8]
    for _ in range(200):
        inner = node(shot, gid, grp)["graph"]["nodes"]
        if len(next(n for n in inner if n["id"] == "next")["takes"]) == 2:
            break
        time.sleep(0.02)
    else:
        raise AssertionError("the take is not there")
    assert shot.post(f"/board/shots/{shot.b['id']}/ways/{grp}/make", json={}).status_code == 422                   # a group makes nothing by itself
    assert shot.post(f"/board/shots/{shot.b['id']}/ways/{grp}/nothing/make", json={}).status_code == 404


def test_every_kind_of_step_is_offered_in_the_shot_room_or_says_why_not():
    """The window names the kinds it offers and gives a reason for each of today's that it does not (frontend/src/studio/steps.ts)."""
    import re
    src = (Path(__file__).resolve().parents[2] / "frontend/src/studio/steps.ts").read_text(encoding="utf-8")
    part = lambda name: set(re.findall(r"\b([a-z_]+): ['\"]", re.search(rf"const {name}: Record<string, string> = {{(.*?)\n}}", src, re.S)[1]))   # noqa: E731
    named, not_yet = part("KINDS"), part("NOT_YET")
    kinds = {k.name for k in KINDS.values()}
    assert kinds - named - not_yet == set() and not named & not_yet and (named | not_yet) <= kinds


def test_a_step_that_is_not_finished_waits_by_itself(shot):
    """4f: a step nothing leads to yet, and what reads it, say why; the ways beside them are planned and made as ever."""
    gid, nid = way(shot)
    g = ok(shot.get(f"/graphs/{gid}"))
    at = lambda i, k, **ins: {"id": i, "kind": k, "props": {}, "inputs": {x: {"node": n, "out": "out"} for x, n in ins.items()}}   # noqa: E731
    g["nodes"] += [at("im", "frame"), at("next", "picture_to_clip", start="im"), at("ra", "extend", clip="rb"), at("rb", "extend", clip="ra")]
    ok(shot.put(f"/graphs/{gid}", json={"graph": g, "base": g["revision"]}))
    whole = ok(shot.get(f"/graphs/{gid}/plan"))                                              # today's loom2: nothing of it is planned
    assert whole["problems"] and {n["state"] for n in whole["nodes"]} == {"waits"}
    p = ok(shot.get(f"/graphs/{gid}/plan", params={"apart": True}))
    its = {n["id"]: n for n in p["nodes"]}
    assert p["problems"] == [] and its[nid]["state"] == "owed" and its[nid]["runs"]["frames"] == 73
    assert (its["im"]["state"], its["im"]["why"]) == ("waits", "im: its input 'frames' is not connected") and its["next"]["why"] == "after im"
    assert its["ra"]["why"] == its["rb"]["why"] == "a loop through ra, rb"
    b = make(shot, nid, 1)                                                                    # and made
    assert b["clip"] and len(shot.asked) == 1
    ok(shot.post(f"/board/shots/{shot.b['id']}/ways/next/make", json={}))
    time.sleep(0.3)
    assert len(shot.asked) == 1                                                               # the one that is not finished makes nothing
