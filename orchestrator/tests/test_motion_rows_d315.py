"""D315 (proto05/23 §2): motions over one another — a scene says so with its version only while it has one; what a block may say; a shot whose
pictures per second change takes a block's own keys with it."""
import pytest

from loom2.board_clay import retimed
from loom2.fsio import read_json
from loom2.stages import MOTION_ROWS_VERSION, STAGE_SCHEMA_VERSION, MotionBlock, StageObject, StageStore, check_block
from loom2.story import ShotMoment, ShotTime
from loom2.workspace import Workspace


def _scene(tmp_path):
    store = StageStore(Workspace(tmp_path / "p"))
    st = store.create("Room")
    st.objects.append(StageObject(id="fig_1", kind="mannequin", name="Mara", preset="adult", detail="female"))
    store.save(st)
    return store, store.get(st.id)


def _key(frame, **more):
    return {"frame": frame, "ease": "smooth", "transform": {"pos": [0, 0, 0], "rot": [0, 0, 0], "scale": [1, 1, 1]}, "pose": {"preset": "stand", "joints": {"r_index1": [60, 0, 0]}}, "holds": ["r_index1"], **more}


WALK = {"id": "blk_walk", "source": {"kind": "library", "id": "mot_1", "clip": "Walk_Loop"}, "start": 0, "length": 48}
FIST = {"id": "blk_fist", "source": {"kind": "own", "id": ""}, "start": 24, "length": 20, "row": 1, "parts": ["r_hand"], "blend_in": 0, "blend_out": 6, "keys": [_key(0), _key(12)]}


def test_a_motion_over_another_is_kept_and_numbers_the_scene(tmp_path):
    store, st = _scene(tmp_path)
    st = store.put(st.id, {"revision": st.revision, "tracks": {"fig_1": [WALK]}})
    assert read_json(store.path(st.id))["schema_version"] == STAGE_SCHEMA_VERSION            # a walk is the walk it was
    st = store.put(st.id, {"revision": st.revision, "tracks": {"fig_1": [WALK, FIST]}})
    kept = read_json(store.path(st.id))
    assert kept["schema_version"] == MOTION_ROWS_VERSION
    fist = store.get(st.id).tracks["fig_1"][1]
    assert (fist.parts, fist.row, fist.keys, fist.lies, fist.strength) == (["r_hand"], 1, FIST["keys"], "instead", 1.0)
    st = store.put(st.id, {"revision": st.revision, "tracks": {"fig_1": [WALK]}})
    assert read_json(store.path(st.id))["schema_version"] == STAGE_SCHEMA_VERSION


@pytest.mark.parametrize("more, why", [
    ({"parts": []}, "one or more parts"), ({"parts": ["head", "head"]}, "one or more parts"), ({"strength": 1.5}, "only lies on top"),
    ({"keys": [_key(3), _key(3)]}, "one after another"), ({"keys": [{"ease": "smooth"}]}, "a frame each"), ({"keys": [_key(20)]}, "after its end"),
    ({"length": 0, "keys": []}, "at least one frame"), ({"keys": [_key(0, holds="head")]}, "list of names")])
def test_what_it_cannot_say_is_refused(tmp_path, more, why):
    store, st = _scene(tmp_path)
    with pytest.raises(ValueError, match=why):
        store.put(st.id, {"revision": st.revision, "tracks": {"fig_1": [{**FIST, **more}]}})


def test_on_top_it_may_be_twice_as_strong():
    check_block(MotionBlock.model_validate({**FIST, "lies": "on_top", "strength": 2.0}))


def test_other_pictures_per_second_take_its_keys_along(tmp_path):
    store, st = _scene(tmp_path)
    st = store.put(st.id, {"revision": st.revision, "tracks": {"fig_1": [WALK, FIST]}})
    was, now = (ShotTime(fps=fps, frames=4 * fps, moments=[ShotMoment(keyframe="key_1", frame=0)]) for fps in (24, 12))
    walk, fist = retimed(st, was, now).tracks["fig_1"]
    assert (walk.start, fist.start, fist.length, [k["frame"] for k in fist.keys]) == (0, 12, 10, [0, 6])


def test_a_motion_saved_from_a_bar_says_how_it_lies(tmp_path):
    from loom2.animations import AnimationStore, AnimationTemplate
    store = AnimationStore(tmp_path / "stages", tmp_path / "state")
    fist = {"id": "anm_fist", "name": "Fist", "frames": 20, "keys": FIST["keys"]}
    book = store.put(0, [AnimationTemplate.model_validate({**fist, "lies": "on_top"}), AnimationTemplate.model_validate({**fist, "id": "anm_old", "name": "Old"})])
    kept = {t.id: t for t in store.book().items}
    assert (kept["anm_fist"].lies, kept["anm_fist"].keys[0]["holds"]) == ("on_top", ["r_index1"])
    assert kept["anm_old"].lies == "instead" and book.revision == store.book().revision         # one saved before S4 says nothing: in its place
    with pytest.raises(ValueError):
        AnimationTemplate.model_validate({**fist, "lies": "beneath"})
