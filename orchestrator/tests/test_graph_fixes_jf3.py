"""JF3 (proto03_rev 03): the graph's pictures right — review J4–J9, J17–J20.

J4 two readers of one graph at once never see a false ring (the reading stack per context); J5 a group fed by its own output is a fault,
not a RecursionError, and the shot outputs read past it; J6 a scene copied whole (its sketch and view layers), no empty stage left on a
refusal, every Stage field either copied or named as not; J7 Scatter instances' layers as node ids; J8 a late entrant's matte stitched from
its start; J9 its start carried by the Animate figure node, the figures made before keeping their fingerprints; J17 a rebuild keeps the
author's keyed windows; J18 a grouped output has its picture; J19 an author's template that cannot fill runs the default."""
from __future__ import annotations

import importlib
import threading
from pathlib import Path
from types import SimpleNamespace as NS

import numpy as np
import pytest
from PIL import Image

from loom2.nodegraph import kinds as K
from loom2.nodegraph.compile import validate
from loom2.nodegraph.model import Graph, Node, Ref, Take, Value
from loom2.nodegraph.starters import figure_node_ids
from loom2.workspace import Workspace


# ---- J4 ---------------------------------------------------------------------------------------------------------------------------------

def test_two_readers_of_one_graph_at_once_see_no_ring(monkeypatch, tmp_path: Path):
    """Each thread holds grf_a in its reading stack while the other reads it too: before JF3 the second saw the first's entry."""
    R = importlib.import_module("loom2.nodegraph.run")              # the module (the package exports its `run`)
    inside, go = threading.Barrier(2, timeout=5), threading.Event()

    def slow_load(root, gid):
        inside.wait()                                                     # both threads inside their read of grf_a at once
        go.wait(5)
        raise FileNotFoundError(gid)
    monkeypatch.setattr(R, "load_graph", slow_load)
    errors: list[str] = []

    def read():
        try:
            K._other(K.Ctx(root=tmp_path), K.GraphOutputProps(graph_id="grf_a"))
        except ValueError as e:
            errors.append(str(e))
    ts = [threading.Thread(target=read) for _ in range(2)]
    for t in ts:
        t.start()
    go.set()
    for t in ts:
        t.join(10)
    assert errors == ["no graph grf_a", "no graph grf_a"]                 # not "graphs read each other in a ring"
    assert K._READING.get() == ()


def test_a_real_ring_is_still_named(monkeypatch, tmp_path: Path):
    R = importlib.import_module("loom2.nodegraph.run")              # the module (the package exports its `run`)
    p = K.GraphOutputProps(graph_id="grf_a")
    monkeypatch.setattr(R, "load_graph", lambda root, gid: K._other(K.Ctx(root=tmp_path), p))   # grf_a reads grf_a
    with pytest.raises(ValueError) as e:
        K._other(K.Ctx(root=tmp_path), p)
    assert "ring: grf_a → grf_a" in str(e.value.__cause__) and K._READING.get() == ()


# ---- J5, J18 ----------------------------------------------------------------------------------------------------------------------------

def _group(gid: str, inputs: dict[str, Ref], inner: list[Node] | None = None) -> Node:
    nodes = [Node(id="gin", kind="group_input", props={"ports": {"x": "picture"}}),
             *(inner or []),
             Node(id="gout", kind="group_output", inputs={"y": Ref(node=(inner[0].id if inner else "gin"), out="out" if inner else "x")})]
    return Node(id=gid, kind="group", graph=Graph(id="grf_inner", name="inner", nodes=nodes), inputs=inputs)


def test_a_group_fed_by_its_own_output_is_a_fault_not_a_crash():
    from loom2.shot_level import _take_thumb
    from loom2.strips import graph_output_clip
    one = Graph(id="grf_a", name="a", nodes=[_group("grp", {"x": Ref(node="grp", out="y")})], output="grp/x")
    two = Graph(id="grf_b", name="b", nodes=[_group("g1", {"x": Ref(node="g2", out="y")}), _group("g2", {"x": Ref(node="g1", out="y")})], output="g1/x")
    for g in (one, two):
        problems = validate(g)
        assert len(problems) == 1 and problems[0].startswith("a loop through the group"), problems
        assert graph_output_clip(g) is None and _take_thumb(g) == (None, False)   # the shot outputs read past it


def test_an_output_inside_a_group_has_its_picture():
    from loom2.shot_level import _take_thumb
    take = Take(fingerprint="f", at="2026-12-04T00:00:00Z", outputs={"out": Value(type="picture", paths=["a.png"], asset_id="ast_x")})
    inner = Node(id="paint", kind="picture_asset", props={"asset_id": "ast_x"}, takes=[take])
    g = Graph(id="grf_a", name="a", nodes=[_group("grp", {}, [inner])], output="grp/paint")
    assert _take_thumb(g) == ("ast_x", False)


# ---- J6 ---------------------------------------------------------------------------------------------------------------------------------

def test_a_scene_is_copied_whole_and_every_field_is_accounted_for(tmp_path: Path):
    from loom2.stages import Stage, StageStore
    from loom2.story import SCENE_COPIED, SCENE_NOT_COPIED, copy_scene
    assert set(SCENE_COPIED) | set(SCENE_NOT_COPIED) == set(Stage.model_fields) and not set(SCENE_COPIED) & set(SCENE_NOT_COPIED)
    ws = Workspace.create(tmp_path / "p", name="P")
    stages = StageStore(ws)
    st = stages.create("Quay", {"w": 64, "h": 64, "fps": 24})
    sketch = [{"id": "sk1", "name": "Board", "keys": [{"frame": 0, "strokes": [{"points": [[0, 0, 0], [1, 1, 0]]}]}]}]
    st = stages.put(st.id, {"revision": st.revision, "view_layers": [{"id": "vl1", "name": "Crowd"}], "sketch": sketch, "ambient": 1.5,
                            "objects": [{"id": "obj_a", "kind": "mannequin", "name": "Mara", "preset": "adult", "view_layer": "vl1"}]})
    copy = copy_scene(ws, st.id, "Quay (another angle)")
    a, b = st.model_dump(mode="json"), copy.model_dump(mode="json")
    assert {k: b[k] for k in SCENE_COPIED} == {k: a[k] for k in SCENE_COPIED}             # the sketch and the view layers too
    assert copy.id != st.id and copy.name == "Quay (another angle)" and copy.size == st.size


def test_a_refused_copy_leaves_no_empty_stage(tmp_path: Path, monkeypatch):
    from loom2.stages import StageStore
    from loom2.story import copy_scene
    ws = Workspace.create(tmp_path / "p", name="P")
    stages = StageStore(ws)
    st = stages.create("Quay", {"w": 64, "h": 64, "fps": 24})
    before = {p.name for p in stages.dir.glob("*.json")}

    def refuse(self, st_id, data):
        raise ValueError("refused")
    monkeypatch.setattr(StageStore, "put", refuse)
    with pytest.raises(ValueError):
        copy_scene(ws, st.id, "copy")
    assert {p.name for p in stages.dir.glob("*.json")} == before


# ---- J7 ---------------------------------------------------------------------------------------------------------------------------------

def test_scatter_instances_layers_become_node_ids():
    from loom2.nodegraph.model import Node as N
    layers = [NS(id=x) for x in ("obj_x~3", "obj_x~4", "obj_x_3", "plate", "fig_" + "a" * 60, "obj_mara")]
    ids = figure_node_ids(layers)
    assert ids["obj_mara"] == "obj_mara"                                     # an id that was valid stays as it was
    assert len(set(ids.values())) == len(layers) and "plate" not in ids.values()
    for nid in ids.values():
        for suffix in ("", "_ref", "_pose", "_depth", "_silhouette", "_matte", "_over"):
            N(id=nid + suffix, kind="note")                                  # Node.id's pattern holds for every node the starter makes


# ---- J8, J9 -----------------------------------------------------------------------------------------------------------------------------

def test_a_late_entrants_matte_is_stitched_from_its_start(tmp_path: Path):
    from loom2.clips import ClipStore
    ws = Workspace.create(tmp_path / "p", name="P")
    n, start = 20, 8
    d = ClipStore(ws).dir("clp_a") / "matte"
    d.mkdir(parents=True)
    for i in range(n - start):                                               # the clip covers the frames from the start only
        Image.new("L", (16, 16), 200).save(d / f"{i:06d}.png")
    jobs: list[dict] = []
    ctx = K.Ctx(root=ws.path, backend=NS(run_job=lambda r: (jobs.append(r), {"id": f"job_{len(jobs)}"})[1]))
    fig = Value(type="frames", paths=[""] * n, meta={"clips": ["clp_a"], "start": start, "size": [16, 16]})
    out, info = K._matte_perform(ctx, K.MatteProps(), {"figure": fig}, ws.path / "graphs" / "grf_a" / "m")
    paths = out["out"].paths
    assert len(paths) == n and len(jobs) == 1
    assert all(int(np.asarray(Image.open(ws.path / p)).max()) == 0 for p in paths[:start])          # nobody before he came in
    assert all(int(np.asarray(Image.open(ws.path / p)).min()) == 200 for p in paths[start:])        # his matte from there


def test_the_animate_figure_carries_a_late_entrants_start():
    guide = Value(type="frames", paths=[], asset_id="ast_pose", meta={"size": [848, 480], "rate": 16, "frames": 81})   # a video: no frames to read
    assert K.figure_start(K.AnimateFigureProps(), None, guide) == 0
    assert K.figure_start(K.AnimateFigureProps(start=8), None, guide) == 8
    late = K.animate_figure_recipes(K.AnimateFigureProps(start=8, frames=81), {"guide": guide}, {"reference": "ast_r", "guide": "ast_g"})
    whole = K.animate_figure_recipes(K.AnimateFigureProps(frames=81), {"guide": guide}, {"reference": "ast_r", "guide": "ast_g"})
    assert sum(r["frames"] for r in late) < sum(r["frames"] for r in whole)                          # the plan's cost from its start


def test_figures_made_before_keep_their_fingerprints():
    """`start` came later: at its default it is not in the fingerprint, so a draft's figures made before JF3 do not turn stale."""
    import json
    plain = json.loads(K.props_key(Node(id="fig", kind="animate_figure", props={"prompt": "Mara", "seed": 3})))
    assert "start" not in plain
    late = json.loads(K.props_key(Node(id="fig", kind="animate_figure", props={"prompt": "Mara", "seed": 3, "start": 8})))
    assert late["start"] == 8 and {k: v for k, v in late.items() if k != "start"} == plain


# ---- J17 --------------------------------------------------------------------------------------------------------------------------------

def test_a_rebuild_keeps_the_authors_keyed_windows(tmp_path: Path):
    from loom2.boxes import layer_windows
    from loom2.finals import FinalStore
    from test_window_d163 import _figure, _final
    ws = Workspace.create(tmp_path / "p", name="P")
    kps = {"fig": [_figure(400 + 2 * i, 240, 44) for i in range(20)]}
    f = _final(ws, {"id": "stg_1", "cameras": [{"id": "cam_1"}]}, kps)
    store = FinalStore(ws)
    auto = next(x for x in f.layers if x.id == "fig").window
    keys = [{"frame": 0, "cx": 380.0, "cy": 250.0, "h": 260.0}]
    store.update_layer(f.id, "fig", window_keys=keys)
    png = ws.temp_dir / "p.png"
    passes = {"plate": {"depth": [png] * 20, "clay": [png] * 20}, "fig": {"pose": [png] * 20, "depth": [png] * 20}, "shadows": {"clay": [png] * 20}}
    new, redo = store.rebuild(f.id, {"camera_id": "cam_2"}, passes, kps)                             # the camera moved: the figure is made again
    fig = next(x for x in new.layers if x.id == "fig")
    assert "fig" in redo and fig.window_keys == keys
    assert fig.window == layer_windows(fig, kps["fig"], 20, (new.size["w"], new.size["h"])) and fig.window != auto


# ---- J19 --------------------------------------------------------------------------------------------------------------------------------

def test_a_template_that_cannot_fill_runs_the_default():
    from loom2.place_sets import SET_WORDS, set_words
    key = next(iter(SET_WORDS))
    default = set_words(None, key, what="brick")
    for own in ("A wall of {what.colour}", "A wall of {what[x]}", "A wall of {", "{0}"):
        assert set_words(NS(words={key: own}), key, what="brick") == default, own   # not a failed job: the default sentence
    assert set_words(NS(words={key: "A wall of {what}"}), key, what="brick") == "A wall of brick"   # a template that fills is used
