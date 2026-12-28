"""PW2a (D273, D269): a face's surface — a colour, or a Bin picture tiled — on a block's faces (by face name) and on a place's set (by face
id, over its bake): its limits checked, kept with the scene and the place, kept by a refit of the same kind, and named among the picture's
uses in the Bin."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.bins import uses_of  # noqa: E402
from loom2.place_sets import place_set_from_fit  # noqa: E402
from loom2.stages import PlaceSet, StageObject, StageStore, Surface  # noqa: E402
from loom2.story import StoryStore  # noqa: E402

from test_groups_d34 import _setup  # noqa: E402


def test_a_surface_and_its_limits() -> None:
    s = Surface(kind="picture", asset_id="ast_1", tile_m=[0.3, 0.3], offset_m=[0.1, 0], rotation_deg=90, lit=False)
    assert Surface.model_validate(s.model_dump(mode="json")) == s
    assert Surface().kind == "colour" and Surface().lit
    for bad in [{"kind": "picture"}, {"colour": "red"}, {"tile_m": [0, 1]}, {"tile_m": [1]}, {"offset_m": [500, 0]}, {"rotation_deg": 720}]:
        with pytest.raises(ValidationError):
            Surface(**bad)


def test_a_blocks_faces_only() -> None:
    o = StageObject(id="b", kind="prop", name="Counter", surfaces={"all": {"colour": "#553322"}, "top": {"kind": "picture", "asset_id": "ast_1"}})
    assert set(o.surfaces) == {"all", "top"}
    with pytest.raises(ValidationError, match="faces are"):
        StageObject(id="b", kind="prop", name="B", surfaces={"side": {}})
    with pytest.raises(ValidationError, match="3D model shows"):               # D283: only a picture cast onto it
        StageObject(id="m", kind="mesh", name="M", surfaces={"all": {}})
    for kind in ("set", "plane", "mannequin"):
        with pytest.raises(ValidationError, match="block's"):
            StageObject(id="x", kind=kind, name="X", surfaces={"all": {}})


def test_a_refit_of_the_same_kind_keeps_the_surfaces() -> None:
    fit = {"kind": "room", "sizes": {"width": 5, "depth": 6, "height": 2.8}, "camera": {"pos": [0, 1.6, 3], "target": [0, 1.2, 0]}}
    keep = PlaceSet(kind="room", surfaces={"floor": Surface(kind="picture", asset_id="ast_boards", tile_m=[0.2, 1.2])})
    assert place_set_from_fit(fit, "ast_pic", None, keep).surfaces == keep.surfaces
    assert place_set_from_fit({**fit, "kind": "street"}, "ast_pic", None, keep).surfaces == {}   # another kind has other faces


def test_the_bin_names_a_faces_picture_among_its_uses(tmp_path: Path) -> None:
    ws, _cat, groups, ids = _setup(tmp_path, n=2)
    stages = StageStore(ws)
    st = stages.create("Shop")
    st.objects.append(StageObject(id="obj_counter", kind="prop", name="Counter", surfaces={"top": {"kind": "picture", "asset_id": ids[0]}}))
    stages.save(st)
    assert [(u["kind"], u["role"]) for u in uses_of(ws, ids[0])] == [("stage", "surface")]
    story = StoryStore(ws)
    shop = story.create_profile("Bookshop", "place", groups)
    story.set_place_set(shop.id, "v1", PlaceSet(kind="room", surfaces={"wall_back": Surface(kind="picture", asset_id=ids[1])}))
    assert [(u["kind"], u["id"], u["role"]) for u in uses_of(ws, ids[1])] == [("version", shop.id, "set_surface")]
    again = stages.get(st.id)
    assert again is not None and again.objects[-1].surfaces["top"].asset_id == ids[0]   # kept with the scene


def test_a_picture_cast_onto_a_blocks_faces_is_baked_into_the_bin(tmp_path: Path) -> None:
    """PW2b (D273): the browser's bakes of a block's faces become Bin pictures (lineage surface-bake ← the picture cast); the block's
    projected surfaces then save with the scene, naming the picture and the camera."""
    import hashlib

    from fastapi.testclient import TestClient

    from loom2.api import create_app
    from loom2.config import AppState
    from test_anim_ref_ca0 import _png_bytes
    from test_graph_parity_d64 import _pin_review
    from test_groups_d34 import _png
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        pic = app.state.services.catalogue.ingest_file(_png(tmp_path / "shelves.png")).id
        st = cl.post("/stages", json={"name": "Shop"}).json()
        block = {"id": "obj_shelf", "kind": "prop", "name": "Shelf", "transform": {"pos": [0, 0, -2], "rot": [0, 0, 0], "scale": [2, 2, 0.4]}}
        st = cl.put(f"/stages/{st['id']}", json={**st, "objects": [block]}).json()
        shas = []
        for i in range(2):
            data = _png_bytes(i)
            sha = hashlib.sha256(data).hexdigest()
            assert cl.put(f"/blobs/{sha}", content=data).status_code == 200
            shas.append(sha)
        body = {"object_id": "obj_shelf", "source_asset_id": pic, "faces": [{"face": "front", "image": shas[0], "texel_m": 0.01}, {"face": "top", "image": shas[1], "texel_m": 0.01}]}
        r = cl.post(f"/stages/{st['id']}/surface-bake", json=body)
        assert r.status_code == 200, r.text
        faces = r.json()["faces"]
        assert set(faces) == {"front", "top"}
        a = cl.get(f"/assets/{faces['front']}").json()
        assert a["lineage_kind"] == "surface-bake" and a["params"]["face"] == "front"
        assert [e["from_id"] for e in cl.get(f"/lineage/{faces['front']}").json()["parents"]] == [pic]
        cam = {"pos": [0, 1.5, 3], "target": [0, 1, -2], "roll": 0, "focal_mm": 35, "sensor_mm": 36}
        cast = {"kind": "projected", "asset_id": faces["front"], "source_asset_id": pic, "camera": cam, "texel_m": 0.01, "lit": False}
        st = cl.put(f"/stages/{st['id']}", json={**st, "objects": [{**block, "surfaces": {"front": cast}}]}).json()
        assert st["objects"][0]["surfaces"]["front"]["source_asset_id"] == pic
        assert [u["role"] for u in cl.get(f"/bin/things/{pic}/uses").json()] == ["surface"]   # the picture cast is named among its uses
        assert cl.post(f"/stages/{st['id']}/surface-bake", json={**body, "object_id": "obj_none"}).status_code == 422
        # D283: a ground takes it on its top, a 3D model whole ('all') — its surface names the model, and every picture cast under it is used
        first = app.state.services.catalogue.ingest_file(_png(tmp_path / "first.png", 40)).id
        land = {"id": "obj_land", "kind": "prop", "preset": "ground", "name": "Land", "transform": {"pos": [0, 0, 0], "rot": [0, 0, 0], "scale": [8, 1, 8]}, "ground": {"shape": "hills"}}
        cup = {"id": "obj_cup", "kind": "mesh", "asset_id": "ast_cup", "name": "Cup"}
        st = cl.put(f"/stages/{st['id']}", json={**st, "objects": [land, cup]}).json()
        one = lambda oid, face: cl.post(f"/stages/{st['id']}/surface-bake", json={"object_id": oid, "source_asset_id": pic, "faces": [{"face": face, "image": shas[0], "texel_m": 0.01}]})  # noqa: E731
        assert one("obj_land", "front").status_code == 422 and one("obj_cup", "top").status_code == 422
        assert one("obj_land", "top").status_code == 200
        bake = one("obj_cup", "all").json()["faces"]["all"]
        casts = [{"source_asset_id": a, "camera": cam, "reach": "seen", "angle_deg": 80, "behind": ["obj_land"]} for a in (first, pic)]
        shown = {**cast, "asset_id": bake, "casts": casts, "layout": "triangles", "model_asset_id": "ast_cup"}
        st = cl.put(f"/stages/{st['id']}", json={**st, "objects": [land, {**cup, "surfaces": {"all": shown}}]}).json()
        assert [c["source_asset_id"] for c in st["objects"][1]["surfaces"]["all"]["casts"]] == [first, pic]
        assert [u["role"] for u in cl.get(f"/bin/things/{first}/uses").json()] == ["surface"]
        for wrong in ({"top": shown}, {"all": {**shown, "model_asset_id": None}}, {"all": {"kind": "colour"}}):
            assert cl.put(f"/stages/{st['id']}", json={**st, "objects": [{**cup, "surfaces": wrong}]}).status_code == 422
        assert cl.put(f"/stages/{st['id']}", json={**st, "objects": [{**land, "surfaces": {"left": {"kind": "colour"}}}]}).status_code == 422
        st = cl.put(f"/stages/{st['id']}", json={**st, "objects": [block]}).json()
        assert cl.post(f"/stages/{st['id']}/surface-bake", json={**body, "source_asset_id": "ast_none"}).status_code == 422
