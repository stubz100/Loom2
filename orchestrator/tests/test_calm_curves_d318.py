"""D318 (proto05/22): how somebody goes from key to key is kept with them in the scene; a scene from before has nobody who says it, and stays so."""
import json

import pytest

from loom2.fsio import read_json
from loom2.stages import JointCurves, StageObject, StageStore
from loom2.workspace import Workspace


def _scene(tmp_path, **more):
    store = StageStore(Workspace(tmp_path / "p"))
    st = store.create("Room")
    st.objects.append(StageObject(id="fig_1", kind="mannequin", name="Mara", preset="adult", detail="female", **more))
    store.save(st)
    return store, store.get(st.id)


def test_calm_curves_and_their_limits_are_kept(tmp_path):
    store, st = _scene(tmp_path)
    said = {"calm": True, "stop": False, "limits": {"r_shoulder": [[0, 110], [-90, 105], [-90, 90]]}}
    st = store.put(st.id, {"revision": st.revision, "objects": [{**st.objects[0].model_dump(mode="json"), "curves": said}]})
    assert read_json(store.path(st.id))["objects"][0]["curves"] == said
    assert store.get(st.id).objects[0].curves.model_dump(mode="json") == said
    assert JointCurves().model_dump() == {"calm": True, "stop": True, "limits": {}}


def test_a_scene_from_before_has_nobody_with_calm_curves(tmp_path):
    store, st = _scene(tmp_path)
    raw = read_json(store.path(st.id))
    del raw["objects"][0]["curves"]                                                      # as it was written before
    store.path(st.id).write_text(json.dumps(raw), encoding="utf-8")
    was = store.get(st.id)
    assert was.objects[0].curves is None
    store.save(was)
    assert read_json(store.path(st.id))["objects"][0]["curves"] is None


@pytest.mark.parametrize("limits", [{"head": [[0, 10]]}, {"head": [[10, 0], [0, 1], [0, 1]]}, {"head": [[0, 400], [0, 1], [0, 1]]}, {f"j{i}": [[0, 1]] * 3 for i in range(61)}])
def test_limits_that_cannot_be_are_refused(tmp_path, limits):
    store, st = _scene(tmp_path)
    with pytest.raises(ValueError):
        store.put(st.id, {"revision": st.revision, "objects": [{**st.objects[0].model_dump(mode="json"), "curves": {"calm": True, "stop": True, "limits": limits}}]})
    assert store.get(st.id).revision == st.revision
