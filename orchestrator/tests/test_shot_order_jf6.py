"""JF6 (proto03_rev 03; review J37, RQ1): shots no route reaches keep the order they were made in. Three made in one second used to share
their second-only `created_at` (and their `updated_at`), so the storyboard and Clay's rail showed them in whatever order the store listed
them. A shot and its Flow node are stamped to the microsecond now; a second-only stamp of the same second still sorts first."""
from __future__ import annotations

from pathlib import Path

from loom2.fsio import utc_now, utc_now_fine
from loom2.story import StoryStore
from loom2.workspace import Workspace


def test_shots_made_in_one_second_are_stamped_in_the_order_made(tmp_path: Path):
    st = StoryStore(Workspace.create(tmp_path / "p", name="P"))
    made = [st.create_node("shot", t).shot_id for t in ("Mara reaches the quay", "The ferry horn", "She looks back")]
    at = {s.id: s.created_at for s in st.shots()}
    stamps = [at[sid] for sid in made]
    assert stamps == sorted(stamps) and len(set(stamps)) == 3                  # strictly in the order made
    nodes = sorted(st.flow_nodes().values(), key=lambda n: n.created_at)
    assert [n.shot_id for n in nodes if n.shot_id] == made


def test_old_second_stamps_sort_before_fine_ones_of_the_same_second():
    old, fine = utc_now(), utc_now_fine()
    if old[:19] == fine[:19]:                                                   # the same second (almost always)
        assert old < fine
    assert len(fine) > len(old) and "." in fine
