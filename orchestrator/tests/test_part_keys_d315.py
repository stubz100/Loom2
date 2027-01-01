"""D315 (proto05/19 §3, §4): a key that says what it holds is kept as it is sent; the scene's version goes up with the first such key and
down with the last; a scene without one is the same file it was."""
import pytest

from loom2.fsio import read_json
from loom2.stages import PART_KEYS_VERSION, STAGE_SCHEMA_VERSION, StageObject, StageStore
from loom2.workspace import Workspace


def _scene(tmp_path):
    store = StageStore(Workspace(tmp_path / "p"))
    st = store.create("Room")
    st.objects.append(StageObject(id="fig_1", kind="mannequin", name="Mara", preset="adult", detail="female"))
    store.save(st)
    return store, store.get(st.id)


def _key(frame, **more):
    return {"frame": frame, "ease": "smooth", "transform": {"pos": [0, 0, 0], "rot": [0, 0, 0], "scale": [1, 1, 1]}, "pose": {"preset": "stand", "joints": {"r_wrist": [0, 0, 30]}}, **more}


def test_a_key_that_holds_a_part_is_kept_and_numbers_the_scene(tmp_path):
    store, st = _scene(tmp_path)
    whole = {"camera": {}, "objects": {"fig_1": [_key(0), _key(24)]}}
    st = store.put(st.id, {"revision": st.revision, "keyframes": whole})
    assert read_json(store.path(st.id))["schema_version"] == STAGE_SCHEMA_VERSION
    some = {"camera": {}, "objects": {"fig_1": [_key(0), _key(12, holds=["r_wrist", "place"]), _key(24)]}}
    st = store.put(st.id, {"revision": st.revision, "keyframes": some})
    kept = read_json(store.path(st.id))
    assert kept["schema_version"] == PART_KEYS_VERSION and kept["keyframes"] == some
    assert store.get(st.id).keyframes == some                                            # read again as it was written
    st = store.put(st.id, {"revision": st.revision, "keyframes": whole})
    assert read_json(store.path(st.id))["schema_version"] == STAGE_SCHEMA_VERSION


def test_an_old_scene_is_the_same_file(tmp_path):
    store, st = _scene(tmp_path)
    store.put(st.id, {"revision": st.revision, "keyframes": {"camera": {}, "objects": {"fig_1": [_key(0)]}}})
    was = store.path(st.id).read_bytes()
    store.save(store.get(st.id))
    assert store.path(st.id).read_bytes() == was


@pytest.mark.parametrize("holds", ["head", [1], {"head": True}])
def test_a_key_that_says_it_wrongly_is_refused(tmp_path, holds):
    store, st = _scene(tmp_path)
    with pytest.raises(ValueError, match="what it holds is a list of names"):
        store.put(st.id, {"revision": st.revision, "keyframes": {"camera": {}, "objects": {"fig_1": [_key(7, holds=holds)]}}})
    assert store.get(st.id).revision == st.revision
