"""K8c (D215, proto03 18 §4.1): a built set is blocks. A set made before K8c reads with no blocks of its own (its kind lays them — the
client's `placeSet.blocksOf`, whose faces are the old ones to the millimetre: placeBlocks.test.ts); a set's own blocks (K8d) are kept and
checked; a block with no size or an unknown inner side is refused; a stage keeps the blocks of the set it binds."""
from __future__ import annotations

import pytest
from pydantic import ValidationError

from loom2.stages import PlaceSet, StageObject


def test_an_old_set_reads_with_no_blocks_of_its_own():
    old = {"kind": "street", "sizes": {"width": 11.9, "length": 30}, "faces": [{"id": "road", "texture_asset_id": "ast_r", "material": "stone paving"}]}
    ps = PlaceSet.model_validate(old)
    assert ps.blocks is None and ps.faces[0].texture_asset_id == "ast_r"
    assert "blocks" not in ps.model_dump(exclude_none=True)                     # written back as it was read


def test_a_sets_own_blocks_are_kept_and_checked():
    b = {"id": "wall_back", "part": "wall", "pos": [0, 0, -3.1], "size": [5, 2.8, 0.2], "inner": "pz"}
    ps = PlaceSet.model_validate({"kind": "room", "blocks": [b, {**b, "id": "panel_1", "yaw": 0.5}]})
    assert [(x.id, x.yaw) for x in ps.blocks] == [("wall_back", 0.0), ("panel_1", 0.5)]
    with pytest.raises(ValidationError):
        PlaceSet.model_validate({"kind": "room", "blocks": [{**b, "size": [5, 0, 0.2]}]})
    with pytest.raises(ValidationError):
        PlaceSet.model_validate({"kind": "room", "blocks": [{**b, "inner": "up"}]})
    obj = StageObject.model_validate({"id": "set_1", "kind": "set", "name": "the street", "preset": "built", "place_set": {"kind": "room", "blocks": [b]}})
    assert obj.place_set.blocks[0].id == "wall_back"


def test_two_blocks_with_one_id_are_refused():
    """K8d: each block's inner side is a face of its own — two blocks sharing an id would be one face twice."""
    b = {"id": "wall_2", "part": "wall", "pos": [0, 0, 0], "size": [3, 2.6, 0.2], "inner": "pz"}
    with pytest.raises(ValidationError, match="share an id"):
        PlaceSet.model_validate({"kind": "room", "blocks": [b, {**b, "pos": [1, 0, 0]}]})
    assert len(PlaceSet.model_validate({"kind": "room", "blocks": [b, {**b, "id": "wall_3"}]}).blocks) == 2
