"""proto05 wave 3, step 3e (D300): a picture cast on a place and kept with its version — the part of it that is cast, with whoever stands there
left clear; the baked faces of the set and of its pieces; what lay under a cast is remembered, and every picture it needs counts as used."""
from __future__ import annotations

import hashlib
import io
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image
from pydantic import ValidationError

from loom2.api import create_app
from loom2.config import AppState
from loom2.stages import Surface

CAM = {"pos": [0, 1.5, 3], "target": [0, 1, -2], "roll": 0, "focal_mm": 35, "sensor_mm": 36}


@pytest.fixture
def rig(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        cl.svc, cl.tmp = app.state.services, tmp_path
        yield cl


def put(cl, arr: np.ndarray) -> str:
    buf = io.BytesIO()
    Image.fromarray(arr).save(buf, "PNG")
    sha = hashlib.sha256(buf.getvalue()).hexdigest()
    assert cl.put(f"/blobs/{sha}", content=buf.getvalue()).status_code == 200
    return sha


def picture(cl, w: int = 80, h: int = 40) -> str:
    """Red at the left, green at the right."""
    px = np.zeros((h, w, 3), np.uint8)
    px[:, : w // 2, 0] = 200
    px[:, w // 2:, 1] = 200
    f = cl.tmp / f"pic{w}x{h}.png"
    Image.fromarray(px).save(f)
    return cl.svc.catalogue.ingest_file(f).id


def pixels(cl, aid: str) -> np.ndarray:
    a = cl.svc.catalogue.get(aid)
    with Image.open(cl.svc.catalogue.abs_path(a)) as im:
        return np.array(im.convert("RGBA"))


def place(cl, **sets) -> dict:
    p = cl.post("/story/profiles", json={"name": "Entrance", "cls": "place"}).json()
    if sets.get("set", True):
        r = cl.put(f"/story/profiles/{p['id']}/versions/v1/set", json={"revision": p["revision"], "place_set": {"kind": "room", "sizes": {"width": 4, "depth": 5, "height": 2.6}}})
        assert r.status_code == 200, r.text
        p = r.json()
    return p


def test_the_part_that_is_cast_and_who_is_left_out(rig):
    p, pic = place(rig), picture(rig)
    at = f"/story/profiles/{p['id']}/versions/v1/cast-picture"
    holes = np.zeros((20, 20), np.uint8)
    holes[:, :5] = 255
    r = rig.post(at, json={"asset_id": pic, "box": [0.25, 0.0, 0.5, 1.0], "holes": put(rig, holes)})
    assert r.status_code == 200, r.text
    a = r.json()
    assert (a["w"], a["h"], a["lineage_kind"]) == (40, 40, "surface-bake") and [e["from_id"] for e in rig.get(f"/lineage/{a['id']}").json()["parents"]] == [pic]
    px = pixels(rig, a["id"])
    assert (px[:, :9, 3] == 0).all() and (px[:, 11:, 3] == 255).all()                 # a quarter of it is left out …
    assert (px[2:-2, 2:9, 0] > 150).all()                                              # … and keeps its colour there: no dark edge
    assert px[20, 15, 0] > 150 and px[20, 30, 1] > 150
    out = rig.post(at, json={"asset_id": pic, "box": [-0.5, 0.0, 1.0, 1.0]}).json()    # past the edge there is nothing to cast
    px = pixels(rig, out["id"])
    assert (px[:, :38, 3] == 0).all() and (px[:, 42:, 3] == 255).all()
    for wrong, says in (({"asset_id": "ast_none"}, "no picture"), ({"asset_id": pic, "box": [0, 0, 0, 1]}, "a width"), ({"asset_id": pic, "holes": put(rig, np.full((4, 4), 255, np.uint8))}, "nothing of the picture")):
        r = rig.post(at, json=wrong)
        assert r.status_code == 422 and says in r.json()["detail"], r.text


def test_the_baked_faces_of_the_set_and_its_pieces_stay_with_the_version(rig):
    p, pic = place(rig), picture(rig)
    pid, block = p["id"], {"id": "obj_step", "kind": "prop", "name": "Step", "transform": {"pos": [0, 0, -1], "rot": [0, 0, 0], "scale": [1, 0.2, 0.4]},
                           "surfaces": {"top": {"kind": "colour", "colour": "#884422"}}}
    p = rig.put(f"/story/profiles/{pid}/versions/v1/pieces", json={"revision": p["revision"], "pieces": [block]}).json()
    faces = [{"face": "wall_back", "image": put(rig, np.full((8, 8, 3), 90, np.uint8)), "texel_m": 0.01},
             {"piece": "obj_step", "face": "top", "image": put(rig, np.full((8, 8, 3), 30, np.uint8)), "texel_m": 0.02}]
    r = rig.post(f"/story/profiles/{pid}/versions/v1/surface-bake", json={"source_asset_id": pic, "faces": faces})
    assert r.status_code == 200, r.text
    wall, top = r.json()["pictures"]
    a = rig.get(f"/assets/{top}").json()
    assert (a["lineage_kind"], a["params"]["piece"], a["params"]["face"]) == ("surface-bake", "obj_step", "top")
    mine = {x["asset"]["id"] for x in rig.get(f"/story/profiles/{pid}/versions/v1/bin").json()["items"]}
    assert {wall, top} <= mine                                                         # with the version's own files, not among the imports
    shown = {"kind": "projected", "colour": "#ffffff", "source_asset_id": pic, "camera": CAM, "lit": False, "texel_m": 0.01,
             "casts": [{"source_asset_id": pic, "camera": CAM}]}
    ps = {**p["versions"][0]["place_set"], "surfaces": {"wall_back": {**shown, "asset_id": wall}}}
    p = rig.put(f"/story/profiles/{pid}/versions/v1/set", json={"revision": p["revision"], "place_set": ps}).json()
    p = rig.put(f"/story/profiles/{pid}/versions/v1/pieces", json={"revision": p["revision"], "pieces": [{**block, "surfaces": {"top": {**shown, "asset_id": top, "under": block["surfaces"]["top"]}}}]}).json()
    v = p["versions"][0]
    assert v["place_set"]["surfaces"]["wall_back"]["under"] is None and v["pieces"][0]["surfaces"]["top"]["under"]["colour"] == "#884422"
    assert {u["role"] for u in rig.get(f"/bin/things/{pic}/uses").json()} == {"set_surface", "piece"}      # the picture that was cast, not only its bake
    for body, says in (({"source_asset_id": "ast_none", "faces": faces}, "no picture"), ({"source_asset_id": pic, "faces": [{**faces[1], "piece": "obj_gone"}]}, "no piece obj_gone")):
        r = rig.post(f"/story/profiles/{pid}/versions/v1/surface-bake", json=body)
        assert r.status_code == 422 and says in r.json()["detail"], r.text
    bare = rig.post("/story/profiles", json={"name": "Nowhere", "cls": "place"}).json()
    r = rig.post(f"/story/profiles/{bare['id']}/versions/v1/surface-bake", json={"source_asset_id": pic, "faces": faces[:1]})
    assert r.status_code == 422 and "no set" in r.json()["detail"]


def test_what_lies_under_a_cast():
    brick = {"kind": "picture", "asset_id": "ast_brick"}
    cast = {"kind": "projected", "asset_id": "ast_bake", "source_asset_id": "ast_two", "camera": CAM, "casts": [{"source_asset_id": x, "camera": CAM} for x in ("ast_one", "ast_two")]}
    assert Surface.model_validate({**cast, "under": brick}).pictures() == {"ast_bake", "ast_one", "ast_two", "ast_brick"}
    assert Surface.model_validate(brick).pictures() == {"ast_brick"} and Surface().pictures() == set()
    for wrong in ({**brick, "under": {"kind": "colour"}}, {**cast, "under": cast}):
        with pytest.raises(ValidationError, match="lies over another"):
            Surface.model_validate(wrong)
