"""K3e-2 (D210; proto03 13): Layered's assembly as nodes gives the assembly's pixels. A small final on disk — a plate with its depth and clay,
the shadows' lit clay, one figure performed with its depth and its matte (offset from its Stage silhouette, so its feet are moved) — is
composed by `assemble_frames` and by the graph the Layered starter wires (scene passes → Where the depth differs → Shade → Over with the
assembly's grow, edge and contact): the frames agree within a rounding. Also: Union of masks, and Matte a performance's batches stitched and
laid back into the frame (a fake engine)."""
from __future__ import annotations

import dataclasses
from pathlib import Path

import numpy as np
from PIL import Image

from loom2.final_assembly import assemble_frames
from loom2.finals import Final, FinalLayer, FinalStore
from loom2.nodegraph import KINDS, Ctx, Graph, Value, run
from loom2.nodegraph import kinds as K
from loom2.workspace import Workspace

N, W, H = 6, 96, 64


def _save(d: Path, arrs: list[np.ndarray], mode: str) -> None:
    d.mkdir(parents=True, exist_ok=True)
    for i, a in enumerate(arrs):
        Image.fromarray(a.astype(np.uint8), mode).save(d / f"{i:04d}.png")


def _final(root: Path) -> tuple[Workspace, Final]:
    ws = Workspace.create(root, name="P", size_cap_gb=10)
    store = FinalStore(ws)
    f = Final(stage_id="stg_t", camera_id="cam_t", stage_revision=1, range={"start": 0, "end": N - 1}, size={"w": W, "h": H}, frames=N,
              layers=[FinalLayer(id="plate", kind="plate", name="plate", method="projected", status="done", frames_done=N, passes={"depth": N, "clay": N}),
                      FinalLayer(id="fig_a", kind="figure", name="A", method="move", status="done", frames_done=N, passes={"depth": N},
                                 reference_asset_id="ast_ref", guide_asset_id="ast_pose", batches=[{"k": 0, "job_id": "job_x", "clip_id": "clp_x"}]),
                      FinalLayer(id="shadows", kind="shadows", name="shadows", method="stage", passes={"clay": N})])
    store.save(f)
    rng = np.random.default_rng(3)
    bare = [np.full((H, W), 40, np.uint8) for _ in range(N)]
    fig_d, matte = [], []
    for i in range(N):
        d = bare[i].copy()
        d[20:56, 30 + i:52 + i] = 120                                     # the figure's silhouette, walking right
        fig_d.append(d)
        m = np.zeros((H, W), np.uint8)
        m[14:52, 32 + i:50 + i] = 230                                     # her matte: four rows above her silhouette's feet
        matte.append(m)
    _save(store.pass_dir(f.id, "plate", "frames"), [rng.integers(0, 255, (H, W, 3)) for _ in range(N)], "RGB")
    _save(store.pass_dir(f.id, "plate", "depth"), bare, "L")
    _save(store.pass_dir(f.id, "plate", "clay"), [np.full((H, W), 180, np.uint8) for _ in range(N)], "L")
    _save(store.pass_dir(f.id, "shadows", "clay"), [np.where(np.arange(W)[None, :] > 60, 90, 180).repeat(H, 0) for _ in range(N)], "L")
    _save(store.pass_dir(f.id, "fig_a", "frames"), [rng.integers(0, 255, (H, W, 3)) for _ in range(N)], "RGB")
    _save(store.pass_dir(f.id, "fig_a", "depth"), fig_d, "L")
    _save(store.pass_dir(f.id, "fig_a", "matte"), matte, "L")
    return ws, f


def test_the_nodes_give_the_assembly_s_pixels(tmp_path: Path, monkeypatch):
    ws, f = _final(tmp_path / "p")
    store = FinalStore(ws)
    # the figure's matte as it is on disk (Matte a performance makes it on the GPU; here it is read)
    mdir = store.pass_dir(f.id, "fig_a", "matte")
    read = lambda ctx, p, i, here: ({"out": Value(type="mask", paths=[K.rel(ctx, x) for x in sorted(mdir.glob("*.png"))])}, {})   # noqa: E731
    monkeypatch.setitem(KINDS, "matte_on_disk", dataclasses.replace(KINDS["mask_union"], name="matte_on_disk", inputs={}, make=read))
    sp = lambda nid, layer, name: {"id": nid, "kind": "scene_pass", "props": {"final_id": f.id, "layer": layer, "pass": name}}   # noqa: E731
    g = Graph.model_validate({"id": "grf_a", "name": "assembly", "nodes": [
        sp("plate", "plate", "beauty"), sp("plate_depth", "plate", "depth"), sp("plate_clay", "plate", "clay"), sp("shadow", "shadows", "clay"),
        sp("fig", "fig_a", "beauty"), sp("fig_depth", "fig_a", "depth"),
        {"id": "matte", "kind": "matte_on_disk"},
        {"id": "sil", "kind": "depth_difference", "inputs": {"depth": {"node": "fig_depth"}, "bare": {"node": "plate_depth"}}},
        {"id": "shaded", "kind": "shade", "inputs": {"picture": {"node": "plate"}, "lit": {"node": "shadow"}, "unlit": {"node": "plate_clay"}, "actors": {"node": "sil"}}},
        {"id": "shot", "kind": "over", "props": {"grow": 36, "soft": 1.2, "edge": 3, "contact": True},
         "inputs": {"bg": {"node": "shaded"}, "fg": {"node": "fig"}, "matte": {"node": "matte"}, "region": {"node": "sil"}}}]})
    ctx = Ctx(root=ws.path)
    run(g, ctx, lambda x: None, log=lambda s: None)
    out = g.node("shot").takes[-1].outputs["out"]
    done = assemble_frames(store, store.get(f.id), tmp_path / "assembled")
    assert out.meta["offset"] == done["offsets_px"]["fig_a"] and out.meta["offset"][1] != 0       # her feet moved onto her silhouette's
    for i, p in enumerate(out.paths):
        a = np.asarray(Image.open(ws.path / p), np.int16)
        b = np.asarray(Image.open(tmp_path / "assembled" / f"{i:06d}.png"), np.int16)
        assert np.abs(a - b).max() <= 1, i                                                     # within a rounding (Shade writes, Over reads)


def test_union_of_masks(tmp_path: Path):
    ctx = Ctx(root=tmp_path)
    for name, x0 in (("a", 0), ("b", 10)):
        m = np.zeros((8, 20), np.uint8)
        m[:, x0:x0 + 5] = 255
        _save(tmp_path / name, [m], "L")
    v = lambda n: Value(type="mask", paths=[f"{n}/0000.png"])   # noqa: E731
    out, _ = K._mask_union(ctx, K.NoProps(), {"a": v("a"), "b": v("b")}, tmp_path / "u")
    got = np.asarray(Image.open(tmp_path / out["out"].paths[0])) > 0
    assert got[:, :5].all() and got[:, 10:15].all() and not got[:, 6:9].any()


def test_a_performance_is_matted_batch_by_batch_and_laid_back(tmp_path: Path, monkeypatch):
    ws = Workspace.create(tmp_path / "p", name="P", size_cap_gb=10)
    from loom2.clips import ClipStore
    clips = ClipStore(ws)
    asked = []

    class Fake:
        def run_job(self, recipe: dict) -> dict:
            asked.append(recipe)
            d = clips.dir(recipe["clip_id"]) / "matte"
            _save(d, [np.full((20, 10), 200, np.uint8) for _ in range(9)], "L")
            return {"id": f"job_{len(asked)}", "result": {}}

    fig = Value(type="frames", paths=[""] * 13, meta={"clips": ["clp_1", "clp_2"], "window_boxes": [[4.0, 2.0, 48.0]], "frame_size": [40, 30], "size": [10, 20]})
    out, info = K._matte_perform(Ctx(root=ws.path, backend=Fake()), K.MatteProps(mode="text"), {"figure": fig}, ws.path / "g")
    assert [r["clip_id"] for r in asked] == ["clp_1", "clp_2"] and asked[0]["mode"] == "text" and info == {"job_ids": ["job_1", "job_2"]}
    assert len(out["out"].paths) == 13 and out["out"].meta["size"] == [40, 30]
    m = np.asarray(Image.open(ws.path / out["out"].paths[0]))
    assert m.shape == (30, 40) and m[2:19, 4:14].min() > 0 and m[:, 15:].max() == 0 and m[:, :3].max() == 0          # the window (480 × 848 at 1/48) back in the frame, fill 0


def test_the_layered_starter_composes_the_assembly_s_shot(tmp_path: Path):
    """The Layered starter on the small final: every GPU node made (its performance and matte the final's), the CPU nodes run — the shot
    is the assembly's."""
    from loom2.nodegraph.starters import build
    from loom2.story import ShotVersion
    ws, f = _final(tmp_path / "p")

    class Records:
        def asset_record(self, aid: str) -> dict:
            return {"id": aid, "kind": "image" if aid == "ast_ref" else "video", "w": W, "h": H, "frames": N, "fps": 16.0, "params": {"final_id": f.id}}

        def job_record(self, jid: str) -> dict:
            return {"id": jid, "seed": 5, "recipe": {"prompt_text": "A, walking", "width": W, "height": H}}

    ctx = Ctx(root=ws.path, backend=Records())
    nodes = build(ws, ctx, ShotVersion(id="v1", method="layered"), "layered", final=FinalStore(ws).get(f.id))
    kinds = {n.id: n.kind for n in nodes}
    assert kinds["fig_a"] == "animate_figure" and kinds["fig_a_matte"] == "matte_performance" and kinds["shaded"] == "shade" and kinds["fig_a_over"] == "over"
    g = Graph.model_validate({"id": "grf_l", "name": "l", "nodes": [n.model_dump() for n in nodes]})
    rep = {r["node"]: r["state"] for r in run(g, ctx, lambda x: None, gpu=False, log=lambda m: None)}
    assert rep["fig_a"] == "kept" and rep["fig_a_matte"] == "kept" and rep["fig_a_over"] == "made"                  # nothing for the GPU to do
    done = assemble_frames(FinalStore(ws), FinalStore(ws).get(f.id), tmp_path / "assembled")
    shot = g.node("fig_a_over").takes[-1].outputs["out"]
    assert shot.meta["offset"] == done["offsets_px"]["fig_a"]
    for i, p in enumerate(shot.paths):
        a = np.asarray(Image.open(ws.path / p), np.int16)
        b = np.asarray(Image.open(tmp_path / "assembled" / f"{i:06d}.png"), np.int16)
        assert np.abs(a - b).max() <= 1, i
