"""PW3 (D275): a place of several pieces — kept on the place's version, guarded by its revision, scenery only; a scene and the place's 3D view
hold them on the place's set (with its own built set, or alone); a new version takes them; the Bin names what they use."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.stages import PlaceSet, StageObject  # noqa: E402
from loom2.story import StoryStore  # noqa: E402

from test_groups_d34 import _png  # noqa: E402
from test_place_sets_cw6 import _client  # noqa: E402

WALL = {"id": "pc_wall", "kind": "prop", "name": "Back wall", "preset": "block", "transform": {"pos": [0, 0, -3], "rot": [0, 0, 0], "scale": [6, 3, 0.2]}}


def test_scenery_only():
    ok = StageObject(id="s", kind="set", preset="built", name="Shop", pieces=[WALL])
    assert ok.pieces[0].name == "Back wall"
    for bad, says in [({"kind": "mannequin"}, "scenery"), ({"kind": "light"}, "scenery"), ({"kind": "set", "preset": "built"}, "needs its set"),
                      ({"kind": "set", "preset": "built", "pieces": [WALL]}, "of its own")]:
        with pytest.raises(ValidationError, match=says):
            StageObject(id="s", kind="set", preset="built", name="Shop", pieces=[{"id": "x", "name": "X", **bad}])
    with pytest.raises(ValidationError, match="twice"):
        StageObject(id="s", kind="set", preset="built", name="Shop", pieces=[WALL, WALL])
    with pytest.raises(ValidationError, match="only a place's set"):
        StageObject(id="s", kind="prop", name="Crate", pieces=[WALL])


def test_a_place_of_pieces_through_the_routes(tmp_path: Path):
    app, cl = _client(tmp_path)
    with cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        svc = app.state.services
        ws, cat, _ = svc.require_project()
        oak = cat.ingest_file(_png(tmp_path / "oak.png")).id
        shop = cl.post("/story/profiles", json={"name": "Bookshop", "cls": "place"}).json()
        pid, url = shop["id"], f"/story/profiles/{shop['id']}/versions/v1/pieces"
        assert cl.post("/stages/bench", json={"profile_id": pid}).status_code == 422                          # nothing to show yet
        wall = {**WALL, "surfaces": {"front": {"kind": "picture", "asset_id": oak}}}
        r = cl.put(url, json={"revision": shop["revision"], "pieces": [wall]})
        assert r.status_code == 200, r.text
        assert r.json()["versions"][0]["pieces"][0]["transform"]["scale"] == [6, 3, 0.2]
        assert cl.put(url, json={"revision": shop["revision"], "pieces": []}).status_code == 409             # based on an older one: not over it
        rev = r.json()["revision"]
        me = {"id": "pc_me", "kind": "set", "preset": "built", "name": "Me", "profile_id": pid, "place_set": PlaceSet().model_dump()}
        assert "not a piece of itself" in cl.put(url, json={"revision": rev, "pieces": [me]}).json()["detail"]
        mara = cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}).json()
        assert cl.put(f"/story/profiles/{mara['id']}/versions/v1/pieces", json={"revision": mara["revision"], "pieces": [wall]}).status_code == 422
        # the 3D view and a new scene hold them on the place's set, with no set of its own
        st = cl.post("/stages/bench", json={"profile_id": pid}).json()["stage"]
        assert st["objects"][0]["place_set"] is None and st["objects"][0]["pieces"][0]["id"] == "pc_wall"
        from loom2.stages import StageStore
        scene = StageStore(ws).scene_stage("Quiet", StoryStore(ws).profile(pid))
        assert [o.kind for o in scene.objects] == ["set"] and scene.objects[0].pieces[0].name == "Back wall"
        # a scene saves with its pieces taken apart; a new version carries them; the picture's uses name the place
        body = cl.get(f"/stages/{scene.id}").json()
        body["objects"][0]["pieces_out"] = True
        body["objects"].append({**wall, "id": "prop_1", "piece_of": body["objects"][0]["id"]})
        saved = cl.put(f"/stages/{scene.id}", json=body)
        assert saved.status_code == 200 and saved.json()["objects"][1]["piece_of"] == body["objects"][0]["id"]
        v2 = cl.post(f"/story/profiles/{pid}/versions", json={}).json()["versions"][1]
        assert v2["pieces"][0]["id"] == "pc_wall"
        assert ("version", pid, "piece") in [(u["kind"], u["id"], u["role"]) for u in cl.get(f"/bin/things/{oak}/uses").json()]
