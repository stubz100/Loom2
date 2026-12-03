"""K8a (D214, proto03 18 §2): a shot's outputs by state — final (the version marked final ✓), draft (the newest made clip of the current
version), animatic — and the rule a strip on the episode bench is offered a newer one by: the shot's best, another clip, at least as high
as the strip's own state. The route lists them for every shot."""
from __future__ import annotations

from pathlib import Path
from types import SimpleNamespace as NS

from loom2.strips import newer, outputs_of, state_of


def _shot(versions, current="v1"):
    return NS(id="s", current=current, versions=[NS(id=v, state=st, clip_id=c, animatic=NS(clip_id=a) if a else None, post_graph_id=pg, draft_graph_id=dg)
                                                 for v, st, c, a, pg, dg in versions])


def _fin(clip, version, at):
    return NS(shot_id="s", shot_version=version, clip_id=clip, updated_at=at)


def test_a_shots_outputs_by_state():
    graphs = {"grf_post": "c_post", "grf_draft": "c_draft"}
    clip = graphs.get
    o = outputs_of(_shot([("v1", "open", None, "c_anim", None, None)]), [], clip)
    assert [(x.state, x.clip_id) for x in o] == [("animatic", "c_anim")]                                   # before any model runs
    o = outputs_of(_shot([("v1", "open", "c_take", "c_anim", None, "grf_draft")]), [], clip)
    assert [(x.state, x.clip_id) for x in o] == [("draft", "c_draft"), ("animatic", "c_anim")]            # the Draft graph's output first
    o = outputs_of(_shot([("v1", "open", "c_take", None, "grf_post", "grf_draft")]), [], clip)
    assert o[0].clip_id == "c_post"                                                                        # Post's over Draft's
    o = outputs_of(_shot([("v1", "open", "c_take", None, None, None)]), [_fin("c_old", "v1", "1"), _fin("c_new", "v1", "2")], clip)
    assert [(x.state, x.clip_id) for x in o] == [("draft", "c_new")]                                       # the newest assembled final of an open version
    o = outputs_of(_shot([("v1", "final", "c_v1", None, None, None), ("v2", "open", "c_v2", "c_anim2", None, None)], current="v2"), [], clip)
    assert [(x.state, x.version, x.clip_id) for x in o] == [("final", "v1", "c_v1"), ("draft", "v2", "c_v2"), ("animatic", "v2", "c_anim2")]
    o = outputs_of(_shot([("v1", "final", "c_take", None, None, None)]), [_fin("c_fin", "v1", "1")], clip)
    assert [(x.state, x.clip_id) for x in o] == [("final", "c_fin")]                                      # marked final: its assembled final; no draft beside it
    assert outputs_of(_shot([("v1", "open", None, None, None, None)]), [], clip) == []


def test_a_strip_is_offered_only_what_stands_at_least_as_high():
    o = outputs_of(_shot([("v1", "final", "c_v1", None, None, None), ("v2", "open", "c_v2", "c_anim", None, None)], current="v2"), [])
    assert state_of(o, "c_anim") == "animatic" and state_of(o, "c_v1") == "final" and state_of(o, "c_gone") is None
    assert newer(o, "c_anim").clip_id == "c_v1" and newer(o, "c_v2").clip_id == "c_v1"                    # an animatic or a draft: the final
    assert newer(o, "c_v1") is None                                                                         # the final itself: nothing
    drafts = outputs_of(_shot([("v1", "open", "c_v2", "c_anim", None, None)]), [])
    assert newer(drafts, "c_anim").clip_id == "c_v2" and newer(drafts, "c_older").clip_id == "c_v2"        # an older draft: the newer draft
    assert newer([], "c_x") is None and newer(drafts, None) is None
    anim = outputs_of(_shot([("v1", "open", None, "c_anim2", None, None)]), [])
    assert newer(anim, "c_anim1").clip_id == "c_anim2"                                                    # an older take (re-recorded): the shot's best
    assert newer(drafts, "c_v2") is None and newer(o, "c_anim") is not None


def test_the_route_lists_every_shots_outputs(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.story import StoryStore
    from loom2.workspace import Workspace
    from test_cuts_u7b import _client, _clip, _final
    app = _client(tmp_path)
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "A", "size_cap_gb": 10})
        ws = Workspace(tmp_path / "proj")
        a, b = _clip(ws, tmp_path, "a", (200, 0, 0), 48), _clip(ws, tmp_path, "b", (0, 0, 200))
        st = StoryStore(ws)
        na, nb, nc = (st.create_node("shot", title=t) for t in ("Arrival", "The seal", "Empty"))
        _final(ws, na.shot_id, a.id)
        st.add_take(nb.shot_id, "v1", "clip", b.id, use=True)
        got = cl.get("/story/shots/outputs").json()["items"]
        assert [(x["state"], x["clip_id"]) for x in got[na.shot_id]] == [("draft", a.id)]
        assert [(x["state"], x["clip_id"]) for x in got[nb.shot_id]] == [("draft", b.id)] and got[nc.shot_id] == []
