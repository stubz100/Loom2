"""RS8 (D197 G1, Q22): the preset sets and stand-ins retired — a scene holding one reads with blocks of its bounds in its place (schema 5),
what hung under it kept where it was, and a stage is never written with one again."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.retired_presets import _rot, compose, retire  # noqa: E402
from loom2.stages import Stage, StageObject, check, migrate  # noqa: E402

T = lambda pos=(0, 0, 0), rot=(0, 0, 0), scale=(1, 1, 1): {"pos": list(pos), "rot": list(rot), "scale": list(scale)}  # noqa: E731


def test_a_stand_in_becomes_a_block_in_place_with_its_keys_and_what_hangs_under_it():
    crate = {"id": "crate_1", "kind": "prop", "name": "Crate", "preset": "crate", "colour_id": 1, "transform": T((2, 0, 1), (0, 30, 0), (2, 2, 2))}
    cup = {"id": "cup", "kind": "prop", "name": "Cup", "preset": "block", "parent": "crate_1", "colour_id": 2, "transform": T((0, 0.6, 0), scale=(0.2, 0.2, 0.2))}
    keys = {"camera": {}, "objects": {"crate_1": [{"frame": 0, "transform": T((2, 0, 1), scale=(1, 1, 1))}], "cup": [{"frame": 5, "transform": T((0.3, 0.6, 0))}]}}
    objs, k, notes = retire([crate, cup], keys)
    c, u = objs
    assert c["id"] == "crate_1" and c["preset"] == "block" and c["transform"]["scale"] == pytest.approx([1.2, 1.2, 1.2])
    assert c["transform"]["pos"] == [2, 0, 1] and c["transform"]["rot"] == [0, 30, 0]
    assert k["objects"]["crate_1"][0]["transform"]["scale"] == pytest.approx([0.6, 0.6, 0.6])           # its keys sized the same
    assert u["parent"] == "crate_1" and u["transform"]["pos"] == pytest.approx([0, 1, 0])                 # 0.6 up in a 0.6 frame: 1 in a unit one
    assert u["transform"]["scale"] == pytest.approx([1 / 3, 1 / 3, 1 / 3], abs=1e-4)
    assert k["objects"]["cup"][0]["transform"]["pos"] == pytest.approx([0.5, 1, 0])
    assert notes == ["Crate: the crate stand-in became a block of 0.6 × 0.6 × 0.6 m in its place"]
    assert crate["preset"] == "crate"                                                                     # pure: the input untouched


def test_a_preset_set_gives_its_pieces_where_they_stood_and_lets_go_of_what_it_held():
    room = {"id": "set_r", "kind": "set", "name": "Kitchen", "preset": "room", "colour_id": 1, "locked": True, "view_layer": "vl1",
            "transform": T((1, 0, 2), (0, 90, 0))}
    lamp = {"id": "lamp", "kind": "light", "name": "Lamp", "parent": "set_r", "colour_id": 2, "transform": T((0, 2, -1))}
    keys = {"camera": {}, "objects": {"set_r": [{"frame": 0, "transform": T()}], "lamp": [{"frame": 3, "transform": T((0, 2, 0))}]}}
    objs, k, notes = retire([room, lamp], keys)
    blocks = [o for o in objs if o["kind"] == "prop"]
    assert [b["name"] for b in blocks] == ["Kitchen · floor", "Kitchen · back wall", "Kitchen · side wall"]
    assert all(b["preset"] == "block" and b["locked"] and b["view_layer"] == "vl1" and b["parent"] is None for b in blocks)
    back = blocks[1]["transform"]                                   # its foot (0, 0, −3.2) turned 90° about y → (−3.2, 0, 0), moved by (1, 0, 2)
    assert back["pos"] == pytest.approx([-2.2, 0, 2]) and back["rot"] == pytest.approx([0, 90, 0]) and back["scale"] == pytest.approx([9, 3.2, 0.2])
    assert blocks[0]["transform"]["pos"] == pytest.approx([1, -0.02, 2])                                    # the floor's top at 0, as it was drawn
    assert len({o["colour_id"] for o in objs}) == 4
    l = next(o for o in objs if o["id"] == "lamp")
    assert l["parent"] is None and l["transform"]["pos"] == pytest.approx([0, 2, 2]) and l["transform"]["rot"] == pytest.approx([0, 90, 0])
    assert k["objects"]["lamp"][0]["transform"]["pos"] == pytest.approx([1, 2, 2])
    assert "set_r" not in k["objects"]
    assert notes == ["Kitchen: the room set became 3 blocks (floor, back wall, side wall); Lamp no longer under it, where it was; its keys dropped (the blocks stand at its first place)"]


def test_every_retired_kind_and_nothing_else():
    objs = [{"id": f"s{n}", "kind": "set", "name": p, "preset": p} for n, p in enumerate(("street", "deck", "empty", None))]
    objs += [{"id": f"p{n}", "kind": "prop", "name": p, "preset": p} for n, p in enumerate(("stool", "table", "pole", "block", None))]
    objs += [{"id": "img", "kind": "set", "name": "Pic", "preset": "image"}, {"id": "blt", "kind": "set", "name": "Kitchen", "preset": "built"},
             {"id": "lu", "kind": "set", "name": "Line-up", "preset": "lineup"}]
    out, _k, notes = retire(objs)
    assert sum(o["kind"] == "prop" for o in out) == 3 + 4 + 1 + 1 + 5 and len(notes) == 7
    assert [o["preset"] for o in out if o["kind"] == "set"] == ["image", "built", "lineup"]
    table = next(o for o in out if o["id"] == "p1")
    assert table["transform"]["scale"] == pytest.approx([1.4, 0.775, 0.8])
    again, _k2, n2 = retire(out)
    assert again == out and n2 == []                                                                       # nothing left to retire


def test_compose_keeps_a_turn():
    got = compose(T((0, 0, 0), (10, 20, 30)), T())
    assert got["rot"] == pytest.approx([10, 20, 30], abs=1e-3)
    got = compose(T((0, 0, 0), (0, 90, 0)), T(rot=(0, 90, 0)))
    assert [v for row in _rot(got["rot"]) for v in row] == pytest.approx([v for row in _rot([0, 180, 0]) for v in row], abs=1e-6)   # the same turn, whichever angles name it


def test_a_schema_4_scene_reads_retired_and_is_never_written_with_one():
    raw = {"schema_version": 4, "id": "stg_1", "objects": [{"id": "c", "kind": "prop", "name": "Crate", "preset": "crate", "colour_id": 1}], "cameras": []}
    out = migrate(raw)
    assert out["schema_version"] == 5 and out["objects"][0]["preset"] == "block"
    with pytest.raises(ValueError, match="retired"):
        check(Stage(id="s", objects=[StageObject(id="c", kind="prop", name="Crate", preset="crate")]))
    with pytest.raises(ValueError, match="retired"):
        check(Stage(id="s", objects=[StageObject(id="r", kind="set", name="Room", preset="room")]))
    check(Stage(id="s", objects=[StageObject(id="b", kind="prop", name="Block", preset="block"), StageObject(id="b2", kind="prop", name="Box")]))
