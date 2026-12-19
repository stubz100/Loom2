"""D267 (proto04_UI 06, F1): Draft makes the Layered final shot. The starter builds from a final whose plate is made and whose figures are
only prepared (their placed reference and pose video, no performance): the figure is an *Animate figure* node with no take — owed, so
*Render the stale* performs it — carrying the run's words; a performed one keeps its take as before. Without a final, without a plate, or
with no figure prepared, the starter says which part to make."""
from __future__ import annotations

from pathlib import Path

import pytest

from loom2.finals import FinalStore
from loom2.nodegraph import Ctx, Graph, plan
from loom2.nodegraph.starters import build, layered_final, ready_figures
from loom2.story import ShotVersion

from test_k3e2_assembly import H, N, W, _final


class _Records:
    def __init__(self, fid: str) -> None:
        self.fid = fid

    def asset_record(self, aid: str) -> dict:
        return {"id": aid, "kind": "image" if aid == "ast_ref" else "video", "w": W, "h": H, "frames": N, "fps": 16.0, "params": {"final_id": self.fid}}

    def job_record(self, jid: str) -> dict:
        return {"id": jid, "seed": 5, "recipe": {"prompt_text": "A, walking", "width": W, "height": H}}


def _prepared_only(tmp_path: Path):
    ws, f = _final(tmp_path / "p")
    store = FinalStore(ws)
    f = store.update_layer(f.id, "fig_a", status="passes", batches=[], frames_done=0)        # prepared (reference, pose video), not performed
    return ws, store, f


def test_a_prepared_figure_is_a_node_to_make(tmp_path: Path):
    ws, store, f = _prepared_only(tmp_path)
    assert [x.id for x in ready_figures(f)] == ["fig_a"]
    ctx = Ctx(root=ws.path, backend=_Records(f.id))
    nodes = build(ws, ctx, ShotVersion(id="v1", method="layered"), "layered", final=f, figure_words={"fig_a": "A, the sheet's words, walking to the quay"})
    by = {n.id: n for n in nodes}
    assert by["fig_a"].kind == "animate_figure" and not by["fig_a"].takes                        # owed: Render the stale performs it
    assert by["fig_a"].props["prompt"] == "A, the sheet's words, walking to the quay"             # the run's words
    assert by["fig_a_ref"].props["asset_id"] == "ast_ref" and by["fig_a_pose"].props["asset_id"] == "ast_pose"
    assert {"fig_a_matte", "shaded", "fig_a_over"} <= set(by)                                     # the composition after it, as before
    g = Graph.model_validate({"id": "grf_l", "name": "l", "nodes": [n.model_dump() for n in nodes]})
    states = {p.node.id: p.state for p in plan(g, ctx)}
    assert states["fig_a"] == "owed"


def test_a_performed_figure_keeps_its_take(tmp_path: Path):
    ws, f = _final(tmp_path / "p")
    ctx = Ctx(root=ws.path, backend=_Records(f.id))
    by = {n.id: n for n in build(ws, ctx, ShotVersion(id="v1", method="layered"), "layered", final=FinalStore(ws).get(f.id))}
    assert len(by["fig_a"].takes) == 1 and by["fig_a"].props["prompt"] == "A, walking"          # its job's words, its take


def test_what_is_missing_is_said(tmp_path: Path):
    ws, store, f = _prepared_only(tmp_path)
    ctx = Ctx(root=ws.path, backend=_Records(f.id))
    v = ShotVersion(id="v1", method="layered")
    with pytest.raises(ValueError, match="layers"):
        build(ws, ctx, v, "layered", final=None)
    no_plate = store.update_layer(f.id, "plate", status="passes")
    with pytest.raises(ValueError, match="plate"):
        build(ws, ctx, v, "layered", final=no_plate)
    store.update_layer(f.id, "plate", status="done")
    bare = store.update_layer(f.id, "fig_a", reference_asset_id=None, guide_asset_id=None)
    with pytest.raises(ValueError, match="prepared"):
        build(ws, ctx, v, "layered", final=bare)


def test_the_version_s_newest_final(tmp_path: Path):
    ws, store, f = _prepared_only(tmp_path)
    assert layered_final(ws, None, ShotVersion(id="v1")) is None
    assert layered_final(ws, "sht_1", ShotVersion(id="v1")) is None                               # the record names no shot: not this one's
    f2 = store.get(f.id)
    f2.shot_id, f2.shot_version = "sht_1", "v1"
    store.save(f2)
    assert layered_final(ws, "sht_1", ShotVersion(id="v1")).id == f.id
    assert layered_final(ws, "sht_other", ShotVersion(id="v1")) is None
