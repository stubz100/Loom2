"""D247: the timeline's lanes are kept with the scene — a stage saved with its lanes keeps them, a scene from before has none, a copied scene
takes them."""
from loom2.stages import Stage, StageStore
from loom2.story import SCENE_COPIED
from loom2.workspace import Workspace


def test_lanes_kept_on_a_save(tmp_path):
    store = StageStore(Workspace(tmp_path / "p"))
    st = store.create("Room")
    assert st.lanes.model_dump() == {"hidden": [], "collapsed": [], "added": []}
    lanes = {"hidden": ["skl:fig_1", "skl:fig_1"], "collapsed": ["g:fig_1"], "added": ["clp:fig_1"]}
    out = store.put(st.id, {"revision": st.revision, "lanes": lanes})
    assert out.lanes.model_dump() == {"hidden": ["skl:fig_1"], "collapsed": ["g:fig_1"], "added": ["clp:fig_1"]}   # once each
    assert store.get(st.id).lanes.collapsed == ["g:fig_1"]
    out = store.put(st.id, {"revision": out.revision, "name": "Room 2"})                 # a save without them keeps them
    assert out.lanes.added == ["clp:fig_1"]


def test_a_scene_from_before_has_no_lanes():
    old = Stage.model_validate({"id": "stg_old", "name": "Old"})
    assert old.lanes.hidden == [] and old.lanes.collapsed == [] and old.lanes.added == []


def test_a_copied_scene_takes_its_lanes():
    assert "lanes" in SCENE_COPIED
