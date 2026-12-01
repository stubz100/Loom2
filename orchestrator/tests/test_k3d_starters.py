"""K3d (D210; proto03 13): a version's draft from its starter, filled from what it ran — the three jobs recorded on Followed (K3a's fixture) as
a version's recipe runs. One pass: the passes, Redraw with the still run's settings and its output kept as a take (held: the still the clip
started from, so it shows made), Clip from depth on the depth sequence with the clip run's settings — its recipe the recorded one. From a
still: Picture to clip with the run's settings, its recipe the recorded one. Nothing ran: the kept forms. The route: `own` follows the method."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from loom2.nodegraph import Graph, plan
from loom2.nodegraph.starters import build, starter_for
from loom2.shot_recipe import RecipeRun, RecipeStep, ShotRecipe
from loom2.story import I2VSettings, ShotSettings, ShotVersion

from test_graphs_k2b import _app
from test_k3a_starters import CTX, FX, _normal, _rebuilt, _value


def _version(method: str, steps: dict[str, list[tuple[str, dict, list[str]]]], **kw) -> ShotVersion:
    return ShotVersion(id="v1", method=method, recipe=ShotRecipe(steps=[RecipeStep(id=sid, runs=[RecipeRun(job_id=j, kind=r["kind"], settings=r, outputs=o)
                                                                                              for j, r, o in runs]) for sid, runs in steps.items()]), **kw)


def _inputs(nodes, nid: str) -> dict:
    """The node's inputs as values: an asset node's own value, a held take's outputs."""
    by = {n.id: n for n in nodes}
    out = {}
    for k, r in by[nid].inputs.items():
        up = by[r.node]
        out[k] = up.takes[up.picked].outputs["out"] if up.picked is not None else _value(up.kind, up.props["asset_id"])
    return out


def test_one_pass_from_what_it_ran():
    shot, clip = FX["jobs"]["shot"]["recipe"], FX["jobs"]["clip"]["recipe"]
    still = clip["start_asset"]
    v = _version("one_pass", {"frame": [("job_s", shot, [still])], "clip": [("job_c", clip, [])]})
    nodes = build(None, CTX, v, "one_pass")
    by = {n.id: n for n in nodes}
    assert {n.id for n in nodes} >= {"clay_pass", "depth_pass", "still", "depth_sequence", "clip"}
    assert by["still"].props["prompt"] == shot["prompt_text"] and len(by["still"].takes) == 1 and by["still"].picked == 0   # held: the clip's start
    g = Graph.model_construct(schema_version=1, id="grf_t", name="t", nodes=nodes, revision=0)
    states = {p.node.id: p.state for p in plan(g, CTX)}
    assert states["still"] == "done" and states["clip"] == "owed"
    redraw = _rebuilt("redraw", by["still"].props, {("picture" if k == "picture" else k): x for k, x in _inputs(nodes, "still").items()})
    assert _normal(redraw, FX["jobs"]["shot"]["seed"]) == _normal(shot, FX["jobs"]["shot"]["seed"])          # the still's recipe, as it ran
    mine = _rebuilt("clip_from_depth", by["clip"].props, _inputs(nodes, "clip"))
    assert _normal(mine, FX["jobs"]["clip"]["seed"]) == _normal(clip, FX["jobs"]["clip"]["seed"])            # the clip's recipe, as it ran


def test_from_a_still_from_what_it_ran():
    r = FX["jobs"]["for_shot"]["recipe"]
    v = _version("start_still", {"clip": [("job_f", r, [])]}, frame_asset_id=r["start_asset"])
    nodes = build(None, CTX, v, "from_still")
    by = {n.id: n for n in nodes}
    assert by["still"].props == {"asset_id": r["start_asset"]} and by["clip"].inputs["start"].node == "still"
    mine = _rebuilt("picture_to_clip", by["clip"].props, _inputs(nodes, "clip"))
    assert _normal(mine, FX["jobs"]["for_shot"]["seed"]) == _normal(r, FX["jobs"]["for_shot"]["seed"])


def test_nothing_ran_the_kept_forms():
    r = FX["jobs"]["for_shot"]["recipe"]
    v = ShotVersion(id="v1", method="start_still", frame_asset_id=r["start_asset"], words="a tram",
                    settings=ShotSettings(i2v=I2VSettings(prompt="", model_id=r["model_id"], frames=33, fps=16, width=832, height=480)))
    by = {n.id: n for n in build(None, CTX, v, "from_still", v.words)}
    assert by["clip"].props["prompt_text"] == "a tram" and by["clip"].props["frames"] == 33 and "width" not in by["clip"].props   # 832 is its default
    assert build(None, CTX, ShotVersion(id="v1", method="one_pass"), "one_pass")[0].id == "still"         # nothing rendered: Redraw unwired, said by the plan
    assert [starter_for(m) for m in ("one_pass", "start_still", "layered", None, "speaking")] == ["one_pass", "from_still", None, None, None]


def test_the_route_s_own_starter(tmp_path: Path):
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        s = cl.post("/story/shots", json={"name": "Layered"}).json()
        r = cl.post(f"/story/shots/{s['id']}/versions/v1/draft", json={"starter": "own"})
        assert r.status_code == 422 and "nothing made" in r.json()["detail"]                                  # nothing made yet: no empty draft by itself
        assert cl.post(f"/story/shots/{s['id']}/versions/v1/draft", json={"starter": "layered"}).status_code == 422   # no final performed
        s2 = cl.post("/story/shots", json={"name": "Still"}).json()
        made = cl.post(f"/story/shots/{s2['id']}/versions/v1/draft", json={"starter": "from_still"}).json()
        g = cl.get(f"/graphs/{made['versions'][0]['draft_graph_id']}").json()
        assert [n["kind"] for n in g["nodes"]] == ["picture_to_clip"]                                          # no still yet: its start unwired
        assert "its input 'start' is not connected" in cl.get(f"/graphs/{g['id']}/plan").json()["problems"][0]


def test_a_layered_version_s_runs_migrate():
    """Followed's v2: Layered, with stills, a guided clip from a picture that is none of them, and clips from a still — all its runs migrate."""
    shot, clip, ptc = FX["jobs"]["shot"]["recipe"], FX["jobs"]["clip"]["recipe"], FX["jobs"]["for_shot"]["recipe"]
    other = next(a for a in FX["assets"] if a != clip["start_asset"] and FX["assets"][a].get("kind") == "image")
    v = _version("layered", {"frame": [("job_s", shot, [other])], "clip": [("job_c", clip, []), ("job_f", ptc, [])]})
    assert starter_for(v.method, v) == "one_pass" and starter_for("layered", _version("layered", {})) is None
    by = {n.id: n for n in build(None, CTX, v, "one_pass")}
    assert by["clip"].inputs["start"].node == "clip_start" and by["clip_start"].props["asset_id"] == clip["start_asset"]   # not the still's take
    assert by["still"].picked is None and by["clip_from_still"].kind == "picture_to_clip"
    assert by["still"].at == [260.0, 0.0] and by["clay_pass"].at == [0.0, 0.0]


def test_k3f_a_still_from_a_picture_from_elsewhere_names_its_scene():
    """K3f (found on Followed): the latest still was made from a clay pass whose record names no scene — the run did; the starter names it
    on Redraw, and a scene named against the picture's own is refused (G4)."""
    import pytest
    from loom2.nodegraph import KINDS, Ctx
    from test_k3a_starters import Assets

    class Bare(Assets):                                                           # a picture brought in from elsewhere: its record names no scene
        def asset_record(self, aid: str) -> dict:
            return {"id": aid, "kind": "image", "w": 1280, "h": 720, "params": {}, "path": "x.png"} if aid == "ast_bare" else super().asset_record(aid)

    ctx = Ctx(root=Path("."), backend=Bare())
    shot = dict(FX["jobs"]["shot"]["recipe"])
    run = {**shot, "passes": {"clay": "ast_bare"}}
    by = {n.id: n for n in build(None, ctx, _version("one_pass", {"frame": [("job_s", run, [])]}), "one_pass")}
    assert (by["still"].props["stage_id"], by["still"].props["camera_id"]) == (shot["stage_id"], shot["camera_id"])
    pic = KINDS["picture_asset"].make(ctx, KINDS["picture_asset"].props.model_validate({"asset_id": "ast_bare"}), {}, Path("."))[0]["out"]
    mine = _rebuilt("redraw", by["still"].props, {"picture": pic})
    assert (mine["stage_id"], mine["camera_id"], mine["passes"]) == (shot["stage_id"], shot["camera_id"], {"clay": "ast_bare"})
    with pytest.raises(ValueError, match="another scene"):
        _rebuilt("redraw", {**by["still"].props, "stage_id": "stg_other"}, {"picture": _value("picture_asset", shot["passes"]["clay"])})


def test_k3f_the_stills_a_clip_held_at_frames_are_wired():
    """K3f (found on Followed): a guided clip that held stills at frames (D184's beats) — each a picture node on a `key:<frame>` input; the
    rebuilt recipe names them as the run did."""
    clip = dict(FX["jobs"]["clip"]["recipe"])
    pics = [a for a, r in FX["assets"].items() if r.get("kind") == "image"][:2]
    clip["beats"] = [{"frame": 120, "asset_id": pics[0], "strength": 0.8}, {"frame": 200, "asset_id": pics[1], "strength": 0.8}]
    nodes = build(None, CTX, _version("one_pass", {"clip": [("job_c", clip, [])]}), "one_pass")
    by = {n.id: n for n in nodes}
    assert {k: r.node for k, r in by["clip"].inputs.items() if k.startswith("key:")} == {"key:120": "clip_at_120", "key:200": "clip_at_200"}
    mine = _rebuilt("clip_from_depth", by["clip"].props, _inputs(nodes, "clip"))
    assert _normal(mine, FX["jobs"]["clip"]["seed"]) == _normal(clip, FX["jobs"]["clip"]["seed"])
