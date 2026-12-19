"""D263/D267: Clay's Process retired — Draft makes every shot's clip. Process's cards set the shot version's method (the Story ledger's,
the `own` starter's); a new draft's starter sets it now, an empty draft or a graph named keeps it, a way added beside (D260) keeps it, and
the old settings switch (`show_process`) is read from an old settings file without a word."""
from __future__ import annotations

from loom2.config import Settings


def test_an_old_settings_file_with_the_switch_loads():
    s = Settings.model_validate({"show_process": True})
    assert "show_process" not in s.model_dump()


def test_a_new_draft_s_starter_is_the_method(tmp_path):
    from fastapi.testclient import TestClient
    from test_graphs_k2b import _app
    from loom2.routes.story import METHOD_OF_STARTER
    assert METHOD_OF_STARTER == {"one_pass": "one_pass", "from_still": "start_still", "layered": "layered", "speaking": "speaking"}
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        s = cl.post("/story/shots", json={"name": "Quay"}).json()
        method = lambda: cl.get(f"/story/shots/{s['id']}").json()["versions"][0]["method"]   # noqa: E731
        assert method() is None
        assert cl.post(f"/story/shots/{s['id']}/versions/v1/draft", json={"starter": "empty"}).status_code == 200
        assert method() is None                                               # an empty draft names no method
        # a starter refused (no still yet) changes nothing
        assert cl.post(f"/story/shots/{s['id']}/versions/v1/draft", json={"starter": "speaking"}).status_code == 422
        assert method() is None
        # the store sets it with a new draft — and a final version keeps its own
        from loom2.story import StoryStore
        from loom2.workspace import Workspace
        store = StoryStore(Workspace(tmp_path / "p"))
        assert store.set_shot_draft(s["id"], "v1", None, "one_pass").versions[0].method == "one_pass"
        assert store.set_shot_draft(s["id"], "v1", None, None).versions[0].method == "one_pass"   # none given: kept


def test_a_whole_frame_pose_guide_runs_at_the_model_s_size():
    """D263: Process's Animate method rendered the pose at Wan's 480p; a Scene sequence comes at the scene's size, so Animate figure puts a
    whole frame on the model's short side and grid — a window's guide (Layered's figures) and a smaller frame keep theirs."""
    from loom2.nodegraph.kinds import AnimateFigureProps, figure_recipe
    from loom2.nodegraph.model import Value

    def size(meta: dict, **props) -> tuple[int, int]:
        r = figure_recipe(AnimateFigureProps(**props), {"guide": Value(type="frames", paths=["a"], meta={**meta, "rate": 16})},
                          {"reference": "ast_r", "guide": "ast_g"}, "full", {"frames": 9, "offset": 0}, None)
        return r["width"], r["height"]
    assert size({"size": [1024, 576]}) == (848, 480)
    assert size({"size": [1920, 1080]}) == (848, 480)
    assert size({"size": [848, 480]}) == (848, 480)
    assert size({"size": [320, 480]}) == (320, 480)                         # a window's figure, already small
    assert size({"size": [1024, 576]}, window=[[0.0, 0.0, 1.0]] * 9, frame_size=[1024, 576]) == (1024, 576)   # a window named: as given
