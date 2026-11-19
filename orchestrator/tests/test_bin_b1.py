"""B1 (D159, proto01_UI2 11 §3): one thing as the Bin shows it — its home and its roles (Imports when it is on no page) — and what uses it:
an entity version (its hero, an A-pose), a shot version (its frame, a take)."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.bins import home, move_things, settle, thing, uses_of, version_home  # noqa: E402
from loom2.story import StoryStore  # noqa: E402

from test_groups_d34 import _setup  # noqa: E402


def test_a_thing_with_its_home_and_what_uses_it(tmp_path: Path):
    ws, cat, groups, ids = _setup(tmp_path, n=4)
    st = StoryStore(ws)
    ines = st.create_profile("Ines", "character", groups, hero_asset_id=ids[0])
    vh = version_home(groups, ines, "v1")
    groups.move([("asset", ids[1])], vh.id)
    st.set_anim_ref(ines.id, "v1", "front", ids[1])
    imports = home(groups, "imports")
    t = thing(groups, ws, ids[0])
    assert t is not None and (t["roles"], t["home_id"], t["path"]) == (["hero"], vh.id, vh.path)
    assert thing(groups, ws, ids[1])["roles"] == ["a_pose_front"]
    loose = thing(groups, ws, ids[3])
    assert loose is not None and (loose["roles"], loose["home_id"], loose["path"]) == ([], imports.id, "imports")
    assert thing(groups, ws, "ast_none") is None
    # what uses it: Ines's v1 names her hero; a shot names a take and its frame
    assert [(u["kind"], u["id"], u["version"], u["role"]) for u in uses_of(ws, ids[0])] == [("version", ines.id, "v1", "hero")]
    gate = st.create_node("shot", "Gate")
    st.add_take(gate.shot_id, "v1", "image", ids[2], use=True)
    assert [(u["kind"], u["name"], u["role"]) for u in uses_of(ws, ids[2])] == [("shot", "Gate", "frame")]   # D205: the shot, no version
    st.add_take(gate.shot_id, "v1", "image", ids[3], use=False)
    assert [u["role"] for u in uses_of(ws, ids[3])] == ["take"]
    assert uses_of(ws, "ast_none") == []


def test_things_put_into_an_entity_or_a_shot_go_to_its_current_version(tmp_path: Path):
    ws, cat, groups, ids = _setup(tmp_path, n=3)
    st = StoryStore(ws)
    ines = st.create_profile("Ines", "character", groups)
    vh = version_home(groups, ines, "v1")
    entity = groups.groups[groups.parent[("group", vh.id)]]                     # world/character/<Ines>
    assert settle(groups, ws, entity.id).id == vh.id and settle(groups, ws, vh.id).id == vh.id
    gate = st.create_node("shot", "Gate")
    sh = home(groups, f"shots/{gate.shot_id}")
    assert settle(groups, ws, sh.id).id == sh.id                                # D205: a shot's home holds its things itself
    world = home(groups, "world")
    assert settle(groups, ws, world.id) is None and settle(groups, ws, home(groups, "world/character").id) is None
    out = move_things(groups, ws, [ids[0]], entity.id)                          # into her current version, where World reads it
    assert out["moved"] == [ids[0]] and thing(groups, ws, ids[0])["path"] == vh.path
    with pytest.raises(ValueError):                                             # a heading takes nothing
        move_things(groups, ws, [ids[1]], world.id)


def test_a_shot_has_no_version_folders(tmp_path: Path):
    """D205 (bins schema 5): a shot's version in use is the shot — a project sorted before folds that version's home into the shot's own
    (its things, its pages), an older version keeps its home, named *an earlier version*, its takes there; the roles read the version in
    use at the shot's home and the older one at its own; a thing a shot uses is named by the shot alone."""
    from loom2.bins import migrate_bins, tree
    from loom2.fsio import atomic_write_json
    ws, cat, groups, ids = _setup(tmp_path, n=3)
    st = StoryStore(ws)
    gate = st.create_node("shot", "Gate")
    st.new_shot_version(gate.shot_id)
    assert st.shot(gate.shot_id).current == "v2"
    base = f"shots/{gate.shot_id}"
    groups.move([("asset", ids[0])], home(groups, f"{base}/v1").id)                  # sorted under the old scheme: a home per version
    groups.move([("asset", ids[1]), ("asset", ids[2])], home(groups, f"{base}/v2").id)
    st.add_take(gate.shot_id, "v2", "image", ids[1], use=True)                       # the frame of the version in use
    # a Post's render stamped `final` before D204 gave it its own shelf (Clay's assembly keeps `final`)
    from PIL import Image
    from loom2.clips import ClipStore
    frames = []
    for i in range(2):
        Image.new("RGB", (8, 8), (i, 0, 0)).save(tmp_path / f"r{i}.png")
        frames.append(tmp_path / f"r{i}.png")
    Image.new("RGB", (8, 8)).save(tmp_path / "proxy.png")
    rc = cat.ingest_file(tmp_path / "proxy.png", lineage_kind="final")
    ClipStore(ws).create(frames, model_id="composition", fps=16, prompt="Final 1", start_asset_id=ids[1], asset_id=rc.id)
    atomic_write_json(ws.path / "bins.json", {"schema_version": 4, "migrated_at": "2026-11-01T00:00:00Z"})
    notes = migrate_bins(ws, groups)
    assert any(n.startswith("D205: the Bin — 1 shot") for n in notes)
    assert any(n.startswith("D204: the Bin — 1 render") for n in notes) and cat.get(rc.id).lineage_kind == "render"
    assert thing(groups, ws, ids[1])["path"] == base and thing(groups, ws, ids[2])["path"] == base
    assert thing(groups, ws, ids[0])["path"] == f"{base}/v1"                          # the older version keeps its home
    assert not any(g.kind == "bin" and g.path == f"{base}/v2" for g in groups.groups.values())
    assert "frame" in thing(groups, ws, ids[1])["roles"]                              # the roles of the version in use, at the shot's home
    assert [(u["name"], u["role"]) for u in uses_of(ws, ids[1])] == [("Gate", "frame")]

    def find(nodes, path):
        for n in nodes:
            if n["path"] == path:
                return n
            got = find(n["children"], path)
            if got:
                return got
    node = find(tree(groups, ws)["homes"], base)
    assert node["count"] == 2 and [k["name"] for k in node["children"]] == ["an earlier version · v1"]
    # a job made for the shot lands in the shot; one naming the older version, in its home; a thing put into the shot stays there
    from loom2.bins import owner_home
    from loom2.story import FOR_SHOT
    assert owner_home(groups, ws, {"suite": "generate", "surface": FOR_SHOT, "ref": None, "payload": {"shot_id": gate.shot_id, "version": "v2"}}).path == base
    assert owner_home(groups, ws, {"suite": "generate", "surface": FOR_SHOT, "ref": None, "payload": {"shot_id": gate.shot_id, "version": "v1"}}).path == f"{base}/v1"
    assert move_things(groups, ws, [ids[0]], node["id"])["moved"] == [ids[0]] and thing(groups, ws, ids[0])["path"] == base
    assert migrate_bins(ws, groups) == []
