"""PW4 (D276): grounds, skies and scattered things — their limits; kept with a scene and with a place; the Bin names the pictures they show."""
from __future__ import annotations

import sys
from pathlib import Path

import pytest
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.bins import uses_of  # noqa: E402
from loom2.stages import GroundSpec, ScatterSpec, SkySpec, StageObject, StageStore  # noqa: E402
from loom2.story import StoryStore  # noqa: E402

from test_groups_d34 import _setup  # noqa: E402


def test_their_limits() -> None:
    assert GroundSpec(shape="heights", n=2, heights=[0, 1, 0.5, 0.25]).heights[1] == 1
    for bad in ({"shape": "heights"}, {"n": 2, "heights": [0, 1]}, {"n": 2, "heights": [0, 1, 2, 0]}, {"samples": 400}, {"paths": [{"id": "p", "points": [[1, 2, 3]]}]}):
        with pytest.raises(ValidationError):
            GroundSpec(**bad)
    for bad in ({"kind": "dome"}, {"haze_from": 50, "haze_to": 20}, {"top": "blue"}):
        with pytest.raises(ValidationError):
            SkySpec(**bad)
    rock = {"id": "r", "kind": "prop", "name": "Rock"}
    assert ScatterSpec(what="things", count=400, things=[rock]).size == [0.9, 1.1]
    for bad in ({"count": 201}, {"size": [2, 1]}, {"things": [{**rock, "kind": "mannequin"}]}, {"things": [{**rock, "preset": "ground", "ground": {}}]}):
        with pytest.raises(ValidationError):
            ScatterSpec(**bad)
    for bad in ({"kind": "prop", "preset": "ground"}, {"kind": "prop", "ground": {}}, {"kind": "set", "preset": "sky"}, {"kind": "plane", "sky": {}}):
        with pytest.raises(ValidationError):
            StageObject(id="x", name="X", **bad)


def test_kept_with_a_scene_and_a_place_and_named_by_the_bin(tmp_path: Path) -> None:
    ws, _cat, groups, ids = _setup(tmp_path, n=4)
    ground = StageObject(id="g", kind="prop", preset="ground", name="Field", ground=GroundSpec(from_asset_id=ids[0], paths=[
        {"id": "p", "points": [[0, 0], [4, 0]], "surface": {"kind": "picture", "asset_id": ids[1]}}]))
    sky = StageObject(id="s", kind="set", preset="sky", name="Sky", sky=SkySpec(kind="band", asset_id=ids[2]))
    trees = StageObject(id="t", kind="scatter", name="Trees", scatter=ScatterSpec(what="things", things=[{"id": "x", "kind": "plane", "name": "Tree", "asset_id": ids[3]}]))
    store = StageStore(ws)
    st = store.create("Park")
    st = store.put(st.id, {**st.model_dump(), "objects": [x.model_dump() for x in (ground, sky, trees)]})       # as the page saves it: its presets are kept ones
    again = store.get(st.id)
    assert again is not None and again.objects[-3].ground.paths[0].points == [[0, 0], [4, 0]] and again.objects[-1].scatter.things[0].name == "Tree"
    assert [[(u["kind"], u["role"]) for u in uses_of(ws, i)] for i in ids] == [[("stage", "ground")], [("stage", "ground")], [("stage", "sky")], [("stage", "scatter")]]
    story = StoryStore(ws)
    park = story.create_profile("Park", "place", groups)
    story.set_pieces(park.id, "v1", [ground, sky, trees])
    assert ("version", park.id, "piece") in [(u["kind"], u["id"], u["role"]) for u in uses_of(ws, ids[3])]
    with pytest.raises(ValueError, match="scenery"):
        story.set_pieces(park.id, "v1", [StageObject(id="c", kind="scatter", name="Crowd", scatter=ScatterSpec())])
