"""PO5b (D208; E71): Face over everything below on a person the author picks. The person followed from the click through the take (nearest
head each way, a far head or a miss keeps the last pose), the read graph against the pinned engine's nodes (the take in one batch, the
character's picture beside it), the plan the read's finisher writes (the head boxes, the pose crop video, the reference head from the picture
or the person's own face), and the route's refusals and recipe."""
from __future__ import annotations

import json
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.api import create_app  # noqa: E402
from loom2.clips import ClipStore  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.heads import follow, people  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402

FAKE = Path(__file__).parent / "fake_effectcraft.py"


def person(cx: float, cy: float, s: float = 1.0) -> list[float]:
    """COCO-18 as OpenPose's flat list: the nose at (cx, cy), the neck below, the eyes and ears beside — nothing else seen."""
    k = [[0.0, 0.0, 0.0] for _ in range(18)]
    k[0] = [cx, cy, 0.9]
    k[1] = [cx, cy + 30 * s, 0.9]
    k[14], k[15] = [cx - 6 * s, cy - 4 * s, 0.9], [cx + 6 * s, cy - 4 * s, 0.9]
    k[16], k[17] = [cx - 12 * s, cy, 0.8], [cx + 12 * s, cy, 0.8]
    return [v for q in k for v in q]


def frames_json(rows: list[list[tuple[float, float]]], w: int = 400, h: int = 240) -> str:
    return json.dumps([{"people": [{"pose_keypoints_2d": person(x, y)} for x, y in row], "canvas_width": w, "canvas_height": h} for row in rows])


def test_the_person_picked_is_followed():
    # two people walking towards each other's side; she (left) is picked at frame 2; frame 3 misses her
    rows = [[(100 + 10 * i, 80), (300 - 10 * i, 90)] for i in range(6)]
    rows[3] = [(300 - 30, 90)]                                                   # only him in frame 3
    ppl = people(frames_json(rows))
    kps, seen = follow(ppl, (122, 82, 2), 400)
    assert seen == 5
    xs = [k[0][0] for k in kps]
    assert xs == [100, 110, 120, 120, 140, 150]                                  # frame 3 keeps her last pose, not his
    kps, _ = follow(ppl, (282, 88, 2), 400)
    assert [k[0][0] for k in kps][:3] == [300, 290, 280]                          # him, back to the start
    with pytest.raises(ValueError):
        follow(ppl, (200, 220, 2), 400)                                          # nobody's head near the click


def test_normalised_keypoints_come_back_in_pixels():
    d = json.dumps([{"people": [{"pose_keypoints_2d": [0.5, 0.25, 0.9] + [0.0, 0.0, 0.0] * 17}], "canvas_width": 400, "canvas_height": 240}])
    assert people(d)[0][0][0] == [200.0, 60.0, 0.9]


def _roster(tmp_path: Path, specs: list):
    from loom2.roster import ROSTER_BY_ID, Roster
    root = tmp_path / "models"
    for spec in specs:
        for rid in spec.weights():
            e = ROSTER_BY_ID[rid]
            (root / e.folder).mkdir(parents=True, exist_ok=True)
            (root / e.folder / e.name).write_bytes(b"x" * 16)
    return Roster(root, variant="full").scan()


def test_the_read_graph_checks_against_the_engine(tmp_path: Path, object_info: dict):
    from loom2.engine.contract import check_graph
    from loom2.engine.graphs import compile_recipe
    from loom2.models import registry
    from loom2.recipes import LayerPass
    reader = next(s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector"))
    roster = _roster(tmp_path, [reader, registry.get(reader.roles.extra["detector"])] if registry.get(reader.roles.extra["detector"]) else [reader])
    rec = LayerPass(final_id="fin_1", layer_id="footage", preset="face", scope="below", model_id=reader.id, step={"take_id": "take_ab12", "stage": "read"},
                    pick=[120, 80, 3])
    i = {"stage": "read", "video": "in.mp4", "frames": 161, "w": 848, "h": 480, "fps": 24, "ref": None, "pid": "proc_ab12", "below": [2], "signature": "s"}
    c = compile_recipe(rec, roster, object_info, 3, "p", inputs=i)
    g = c.graph
    assert [p for p in check_graph(object_info, g) if "not in enum" not in p] == []
    assert g["5"]["inputs"]["length"] == 161 and g["7"]["inputs"]["bboxes"] == ["6", 0] and "20" not in g
    assert c.summary["stage"] == "read" and c.summary["pick"] == [120, 80, 3] and c.summary["processing"]["pid"] == "proc_ab12"
    c = compile_recipe(rec.model_copy(update={"ref_asset": "ast_1"}), roster, object_info, 3, "p", inputs={**i, "ref": "ref.png"})
    assert c.graph["20"]["inputs"]["image"] == "ref.png" and c.graph["23"]["class_type"] == "PreviewAny"
    assert [p for p in check_graph(object_info, c.graph) if "not in enum" not in p] == []
    for bad in ({"preset": "face", "scope": "below"}, {"preset": "lipsync", "scope": "below", "pick": [1, 1, 0]},
                {"preset": "face", "scope": "layer", "pick": [1, 1, 0]}, {"preset": "cleanup", "scope": "below", "ref_asset": "ast_1"}):
        with pytest.raises(ValueError):
            LayerPass(final_id="fin_1", layer_id="footage", model_id=reader.id, step={"take_id": "take_x", "stage": "read"} if bad["preset"] != "cleanup" else None, **bad)


def test_the_plan_from_the_read(tmp_path: Path):
    from loom2.engine.finishers import face_read_plan
    n = 6
    rows = [[(100 + 10 * i, 80), (300 - 10 * i, 90)] for i in range(n)]
    frames, pose = [], []
    for i in range(n):
        p = tmp_path / "in" / f"f_{i:04d}.png"
        p.parent.mkdir(exist_ok=True)
        Image.new("RGB", (400, 240), (20, 20 + i, 60)).save(p)
        frames.append(p)
        q = tmp_path / "pose" / f"p_{i:04d}.png"
        q.parent.mkdir(exist_ok=True)
        Image.new("RGB", (400, 240), (0, 0, 0)).save(q)
        pose.append(q)
    work = tmp_path / "work"
    work.mkdir()
    plan = face_read_plan({"8": frames_json(rows)}, pose, frames, [122, 82, 2], work, 16, None)
    assert len(plan["boxes"]) == n and plan["ref"] == "frame 3" and plan["seen"] == n and plan["people"] == [2] * n
    assert plan["boxes"][0][0] < plan["boxes"][-1][0]                            # the box moves with her
    assert (work / "pose_head.mp4").is_file() and Image.open(work / "ref_head.png").size == (512, 512)
    assert plan["batches"] and plan["matte"] is None and plan["windows"] == []
    # the character's picture: its widest head is the reference
    ref = tmp_path / "ref.png"
    Image.new("RGB", (300, 400), (200, 150, 120)).save(ref)
    texts = {"8": frames_json(rows), "23": json.dumps([{"people": [{"pose_keypoints_2d": person(150, 100, 2.0)}, {"pose_keypoints_2d": person(40, 300)}],
                                                       "canvas_width": 300, "canvas_height": 400}])}
    plan = face_read_plan(texts, pose, frames, [122, 82, 2], work, 16, ref)
    assert plan["ref"] == "picture"
    with pytest.raises(ValueError):
        face_read_plan({"8": frames_json(rows), "23": json.dumps([{"people": []}])}, pose, frames, [122, 82, 2], work, 16, ref)
    with pytest.raises(ValueError):
        face_read_plan({"8": frames_json(rows[:3])}, pose, frames, [122, 82, 2], work, 16, None)          # keypoints for 3 of 6 frames


def _clip(ws: Workspace, tmp: Path, frames: int):
    tmp.mkdir(parents=True, exist_ok=True)
    files = []
    for i in range(frames):
        p = tmp / f"f{i}.png"
        Image.new("RGB", (160, 128), (10, 10 * i, 120)).save(p)
        files.append(p)
    return ClipStore(ws).create(files, model_id="wan22_i2v", fps=16, prompt="she turns", start_asset_id="ast_start")


def test_the_route(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        sid = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        StoryStore(ws).add_take(sid, "v1", "clip", _clip(ws, tmp_path / "a", 4).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": sid, "version": "v1"}).json()["id"]
        cl.post(f"/finals/{fid}/composition")
        url = f"/finals/{fid}/layers/footage/pass"
        assert cl.post(url, json={"preset": "face", "scope": "below"}).status_code == 422                          # nobody picked
        assert cl.post(url, json={"preset": "face", "scope": "below", "pick": [500, 40, 0]}).status_code == 422     # outside the picture
        assert cl.post(url, json={"preset": "face", "scope": "below", "pick": [40, 40, 9]}).status_code == 422      # past the last frame
        assert cl.post(url, json={"preset": "lipsync", "scope": "below", "pick": [40, 40, 0]}).status_code == 422   # PO5c: no line laid
        assert cl.post(url, json={"preset": "face", "scope": "below", "pick": [40, 40, 1], "ref_asset": "ast_nope"}).status_code == 422
        r = cl.post(url, json={"preset": "face", "scope": "below", "pick": [40.5, 30, 1], "words": "her face, sharp"})
        assert r.status_code == 200, r.text
        job = cl.get(f"/jobs/{r.json()['job_id']}").json()
        rec = job["recipe"]
        caps = cl.get("/capabilities").json()["stage"]["layer_passes"]["face"]
        assert rec["step"]["stage"] == "read" and rec["model_id"] == caps["reader_id"] and rec["pick"] == [40.5, 30, 1] and rec["scope"] == "below"
        assert rec["prompt_text"] == "her face, sharp" and job["origin"]["payload"]["take"] == rec["step"]["take_id"]


async def test_the_chain_over_everything_below(tmp_path: Path, object_info: dict):
    """The read through the fake engine (a person a frame), the plan, the head batch on Wan Animate, the heads pasted over the stack below:
    a processing step named for the take above the picked point, `in/` and `work/` gone."""
    import test_lifecycle
    from test_compositions_ae1 import FAKE as EC_FAKE, N, S, _final_assembled
    from loom2.compositions import CompositionStore
    from loom2.effectcraft import EffectCraft
    from loom2.finals import FinalStore
    from loom2.models import registry
    from loom2.origin import JobOrigin
    from loom2.roster import ROSTER_BY_ID
    from loom2.stages import StageStore
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        rig.app.update_settings({"effectcraft": {"cli": str(EC_FAKE)}})
        st = StageStore(rig.ws).create("Room")
        f, _ = _final_assembled(rig.ws, st.id, st.cameras[0].id, tmp_path / "src")
        ec = EffectCraft(rig.app)
        CompositionStore(rig.ws).make(f, ec)
        ec.stop()
        reader = next(s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector"))
        animate = registry.animate_specs()[0]
        for rids in (reader.weights(), [reader.roles.extra["detector"]], animate.weights(), ["sam3"]):     # the head step mattes with SAM 3
            for rid in rids:
                e = ROSTER_BY_ID[rid]
                p = tmp_path / "models" / e.folder / e.name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(b"x" * 16)
        rig.queue.load()
        await rig.queue.start()
        data = {"kind": "layer_pass", "final_id": f.id, "layer_id": "fig", "preset": "face", "strength": 0.1, "model_id": reader.id, "scope": "below",
                "step": {"take_id": "take_00ab12cd", "stage": "read", "k": 0}, "pick": [S * 0.3, S * 0.15, 1]}
        job = rig.queue.submit(data, origin=JobOrigin(suite="stage", surface="final_layer", ref=f.id, payload={"layer": "fig", "pass": "face", "scope": "below"}))[0]
        j = await rig.wait(job.id, timeout=120)
        assert j.status == "done", (j.error, j.log_tail[-5:])
        assert any("followed in" in line for line in j.log_tail) and j.result["next_job_id"]
        store = FinalStore(rig.ws)
        d = store.processing_dir(f.id, "proc_00ab12cd")
        nj = rig.queue.jobs[j.result["next_job_id"]]
        assert nj.recipe["step"]["stage"] == "head" and nj.recipe["model_id"] == animate.id and nj.recipe["pick"] == data["pick"]
        j2 = await rig.wait(nj.id, timeout=120)
        while j2.status == "done" and j2.result.get("next_job_id"):
            j2 = await rig.wait(j2.result["next_job_id"], timeout=120)
        assert j2.status == "done", (j2.error, j2.log_tail[-5:])
        f2 = store.get(f.id)
        rec = next(p for p in f2.processing if p.id == "proc_00ab12cd")
        assert rec.above == "fig" and rec.preset == "face" and rec.frames == N and rec.below and rec.pick == data["pick"] and rec.ref_asset is None
        assert len(list((d / "frames").glob("*.png"))) == N and Image.open(d / "frames" / "0000.png").size == (S, S)
        assert not (d / "in").exists() and not (d / "work").exists()
    finally:
        await rig.close()


def test_the_paste_below_leaves_the_renders_edge_out():
    """Rig 2026-11-19: over everything below no matte trims the head's edge — the render's shaded rim came in as a light-and-dark outline.
    The paste below pulls the silhouette in: a rim one pixel band wide never reaches the picture."""
    import numpy as np
    from loom2.heads import BELOW_GROW, BELOW_SOFT, paste_head
    head = Image.new("RGBA", (512, 512), (0, 0, 0, 0))
    from PIL import ImageDraw
    d = ImageDraw.Draw(head)
    d.ellipse((96, 96, 416, 416), fill=(255, 255, 255, 255))           # the rim (white) …
    d.ellipse((104, 104, 408, 408), fill=(200, 60, 60, 255))           # … around the face (red), 8 px of 512
    base = np.full((200, 300, 3), (20, 80, 20), np.uint8)
    out, _, _ = paste_head(base, head, (50, 20, 128), None, BELOW_GROW, BELOW_SOFT)
    region = out[20:148, 50:178].astype(int)
    assert (region[..., 1] > 120).sum() == 0                           # no white rim (green high only in the rim)
    assert abs(int(out[84, 114, 0]) - 200) <= 3                          # the face itself in the middle
    grown, _, _ = paste_head(base, head, (50, 20, 128), None)            # the layer's paste keeps a hair-thin margin: the rim comes in
    assert (grown[20:148, 50:178, 1].astype(int) > 120).sum() > 0
