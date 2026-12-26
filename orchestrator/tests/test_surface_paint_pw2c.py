"""PW2c (D273, D269): a block's faces painted from words by Fill — every setting of the form reaches the recipe; a face carries its job
while it is painted; a landing leaves the scene's revision alone, and the marker becomes the picture wherever the scene is read or saved."""
from __future__ import annotations

import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.stages import StageObject, StageStore  # noqa: E402
from loom2.surface_paint import SurfacePaint, queue, sentence_of  # noqa: E402

from test_place_sets_cw6 import _client, _png  # noqa: E402

BLOCK = {"id": "obj_bench", "kind": "prop", "name": "Bench", "transform": {"pos": [0, 0, -2], "rot": [0, 0, 0], "scale": [1.6, 0.5, 0.5]}}


def test_the_sentence_is_the_authors():
    assert "worn oak, filling" in sentence_of(SurfacePaint(), "worn oak.")
    assert sentence_of(SurfacePaint(sentence="{what}"), "worn oak") == "worn oak"
    assert "from directly above" in sentence_of(SurfacePaint(), "asphalt", "top") and "from directly above" not in sentence_of(SurfacePaint(), "asphalt", "left")
    assert sentence_of(SurfacePaint(sentence="Studio photo:"), "worn oak") == "Studio photo: worn oak"
    assert sentence_of(SurfacePaint(sentence="{what} {x}"), "a {b}") == "a {b} {x}"        # braces are text, never a fault


def test_the_route_queues_a_fill_a_face_with_the_forms_values(tmp_path: Path):
    app, cl = _client(tmp_path)
    with cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        svc = app.state.services
        st = cl.post("/stages", json={"name": "Park"}).json()
        st = cl.put(f"/stages/{st['id']}", json={**st, "objects": [BLOCK]}).json()
        shas = {}
        part = np.full((80, 120, 4), 180, np.uint8)
        part[..., 3] = 255
        part[:, :60, 3] = 0
        for name, arr in (("clear", np.zeros((80, 120, 4), np.uint8)), ("part", part), ("seen", np.full((80, 120, 4), 90, np.uint8) | np.array([0, 0, 0, 255], np.uint8))):
            sha, data = _png(arr)
            assert cl.put(f"/blobs/{sha}", content=data).status_code == 200
            shas[name] = sha
        paint = {"sentence": "{what}, straight on", "sentence_level": "{what}, from above", "seed": 7, "expand": 3, "feather": 5, "margin_pct": 40, "min_size": 768, "max_pixels": 500_000, "blend": "seamless",
                 "prompt_mode": "prompt_first", "te_device": "cpu", "ref_max_px": 512, "lit": False, "texel_m": 0.01}
        body = {"object_id": "obj_bench", "paint": paint, "faces": [{"face": "top", "image": shas["clear"], "words": "worn oak slats", "texel_m": 0.01},
                                                                    {"face": "front", "image": shas["part"], "words": "black iron", "texel_m": 0.01}]}
        r = cl.post(f"/stages/{st['id']}/surface-paint", json=body)
        assert r.status_code == 200, r.text
        jobs = r.json()["jobs"]
        assert set(jobs) == {"top", "front"} and jobs["top"] != jobs["front"]
        top, front = svc.queue.jobs[jobs["top"]], svc.queue.jobs[jobs["front"]]
        assert top.recipe["prompt_text"] == "worn oak slats, from above" and front.recipe["prompt_text"] == "black iron, straight on" and top.recipe["mode"] == "fill" and top.seed != front.seed
        for k in ("expand", "feather", "margin_pct", "min_size", "max_pixels", "blend", "prompt_mode", "te_device", "ref_max_px"):
            assert top.recipe[k] == paint[k], k
        docs = svc.require_documents()
        assert docs.get(top.origin.payload["document_id"]).selection.all()                                   # the whole face
        sel = docs.get(front.origin.payload["document_id"]).selection
        assert sel[:, :60].all() and not sel[:, 60:].any()                                                   # only what the cast did not reach
        # the page marks the faces; while a job is ahead the marker stays, and the face is not painted twice
        marked = {f: {"kind": "painted", "paint_job_id": j} for f, j in jobs.items()}
        marked["front"] = {"kind": "colour", "colour": "#112233", "paint_job_id": jobs["front"]}
        st = cl.put(f"/stages/{st['id']}", json={**st, "objects": [{**BLOCK, "surfaces": marked, "paint": paint, "paint_words": {"top": "worn oak slats"}}]}).json()
        assert st["objects"][0]["surfaces"]["top"]["paint_job_id"] == jobs["top"] and st["objects"][0]["paint"]["seed"] == 7
        assert cl.post(f"/stages/{st['id']}/surface-paint", json=body).status_code == 409
        # both stopped: the marker lets go — a face with nothing under it is clay again, the other keeps its colour
        for j in jobs.values():
            assert cl.post(f"/jobs/{j}/cancel").status_code == 200
        for _ in range(100):                                                       # no engine here: a job that was starting goes back to the queue
            ahead = [j for j in jobs.values() if svc.queue.job_live(j)]
            if not ahead:
                break
            cl.post(f"/jobs/{ahead[0]}/cancel")
            time.sleep(0.1)
        faces = cl.get(f"/stages/{st['id']}").json()["objects"][0]["surfaces"]
        assert set(faces) == {"front"} and faces["front"]["colour"] == "#112233" and faces["front"]["paint_job_id"] is None
        # refused in words: nothing left to paint; not a block
        full = {**body, "faces": [{**body["faces"][0], "image": shas["seen"]}]}
        r = cl.post(f"/stages/{st['id']}/surface-paint", json=full)
        assert r.status_code == 422 and "nothing is left to paint" in r.json()["detail"]
        assert cl.post(f"/stages/{st['id']}/surface-paint", json={**body, "object_id": "obj_none"}).status_code == 422


async def test_a_landing_leaves_the_revision_and_a_stale_save_keeps_the_paint(tmp_path: Path, object_info: dict, monkeypatch):
    import test_lifecycle
    from loom2.groups import GroupStore
    from loom2.surface_paint import settle
    from test_graph_parity_d64 import _pin_review
    monkeypatch.setattr(test_lifecycle, "_tree", lambda root: _pin_review().full_roster(root))
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        store = StageStore(rig.ws)
        st = store.create("Park")
        st.objects.append(StageObject.model_validate(BLOCK))
        store.save(st)
        Image.fromarray(np.zeros((64, 96, 4), np.uint8)).save(tmp_path / "clear.png")
        rig.queue.load()
        await rig.queue.start()
        jobs = await queue(rig.queue, st, st.objects[-1], [("top", tmp_path / "clear.png", "worn oak", 0.01)], SurfacePaint())
        doc = store.get(st.id)
        doc.objects[-1].surfaces["top"] = type(doc.objects[-1]).model_validate({**BLOCK, "surfaces": {"top": {"kind": "painted", "paint_job_id": jobs["top"]}}}).surfaces["top"]
        store.save(doc)
        page = doc.model_dump()                                                    # the open page's copy, its marker still on it
        job = await rig.wait(jobs["top"])
        assert job.status == "done", job.error
        aid = job.result["surface"]["asset_id"]
        rec = rig.catalogue.get(aid)
        assert rec.lineage_kind == "surface-paint" and rec.params["words"] == "worn oak" and (rec.w, rec.h) == (96, 64)
        now = store.get(st.id)
        assert now.revision == doc.revision                                         # the page's next save is not refused
        assert now.objects[-1].surfaces["top"].asset_id == aid and now.objects[-1].surfaces["top"].paint_job_id is None
        assert settle(page["objects"], rig.catalogue, rig.queue.job_live)           # the page saved with its stale marker: the picture, not the marker
        assert page["objects"][-1]["surfaces"]["top"]["asset_id"] == aid
        assert store.put(st.id, page).objects[-1].surfaces["top"].words == "worn oak"
    finally:
        await rig.close()
