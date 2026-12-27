"""proto04_world D277, D279: a place all round — the picture maths (a photograph laid in, turning, bands, what is kept laid back), the surface
closed where its ends meet and its ground read, the recipe and its graphs, each step's job through the fake engine landing on its place, and the
routes with what they refuse."""
from __future__ import annotations

from pathlib import Path

import numpy as np
import pytest
from fake_comfy import list_loras, room_glb
from loom2 import panorama as pa
from loom2.engine import graphs
from loom2.engine.pipeline import plan
from loom2.groups import GroupStore
from loom2.models import registry
from loom2.recipes import PanoDepth, PanoRun, Panorama, parse_recipe
from loom2.relief import glb_read, mesh_arrays
from loom2.stages import StageStore
from loom2.story import StoryStore
from PIL import Image
from test_mesh_d84 import _pin_review
from test_skeleton_bench_cs2 import _client

W, H = 512, 256


def _halves(w: int = 80, h: int = 40) -> Image.Image:
    """A photograph red on its left, blue on its right, white along its top."""
    a = np.zeros((h, w, 3), np.uint8)
    a[:, : w // 2, 0] = 255
    a[:, w // 2:, 2] = 255
    a[: h // 8] = 255
    return Image.fromarray(a)


# ---- the picture ----------------------------------------------------------------------------------------------------------------------
def test_a_photograph_is_laid_in_where_its_camera_looked():
    out, there = pa.lay_in(_halves(), W, 60.0)
    cols = np.flatnonzero(there[H // 2])
    assert (cols[-1] - cols[0] + 1) / W * 360 == pytest.approx(60, abs=1.5) and (cols[0] + cols[-1]) / 2 == pytest.approx(W / 2 - 0.5, abs=1)
    assert out[H // 2, W // 2 - 20, 0] > 200 and out[H // 2, W // 2 + 20, 2] > 200                     # not mirrored
    assert (out[H // 2, 10] == pa.FLAT).all() and there[H // 2, 10] == 0
    rows = np.flatnonzero(there[:, W // 2])
    assert out[rows[0] + 1, W // 2 - 10].min() > 200                                                    # nor upside down
    _, right = pa.lay_in(_halves(), W, 60.0, heading_deg=90)
    assert np.flatnonzero(right[H // 2]).mean() == pytest.approx(W * 0.75, abs=1)                       # a heading grows to the right
    _, up = pa.lay_in(_halves(), W, 60.0, tilt_deg=30)
    assert np.flatnonzero(up[:, W // 2]).mean() == pytest.approx(H / 2 - 30 / 180 * H, abs=3)           # a tilt grows upwards
    _, back = pa.lay_in(_halves(), W, 60.0, heading_deg=180)
    assert back[H // 2, 0] == 1 and back[H // 2, -1] == 1 and back[H // 2, W // 2] == 0                 # across the join


def test_turning_bands_and_what_is_kept():
    x = np.tile(np.arange(W, dtype=np.float32)[None, :, None], (H, 1, 3))
    t = pa.turned(x, 90)
    assert t[0, W // 2, 0] == W * 3 // 4 and (pa.turned(t, -90) == x).all() and (pa.turned(x, 180)[0, W // 2] == 0).all()
    m = pa.band_mask(W, H, 64, 0)
    assert m[0].sum() == 64 and m[0, W // 2] == 1 and m[0, 0] == 0
    s = pa.band_mask(W, H, 64, 8)
    assert 0 < s[0, W // 2 - 34] < 1 and s[0, W // 2] == 1
    around = pa.around_mask(pa.lay_in(_halves(), W, 60.0)[1], 6)
    assert around[H // 2, W // 2] == 0 and around[H // 2, 0] == 1
    edge = np.flatnonzero(pa.lay_in(_halves(), W, 60.0)[1][H // 2])[0]
    assert around[H // 2, edge - 1] == 1                                                                  # nothing of the photograph's outside is left half-seen
    assert pa.closes(np.tile(np.sin(np.arange(W) / W * 2 * np.pi)[None, :, None] * 100 + 128, (H, 1, 3))) < 2 < pa.closes(x)


def test_the_seam_is_painted_into_the_picture_at_its_own_size(tmp_path: Path):
    src = tmp_path / "p.png"
    rng = np.random.default_rng(1)
    whole = rng.integers(0, 255, (H, W, 3), dtype=np.uint8)
    Image.fromarray(whole).save(src)
    r = Panorama(step="seam", asset_id="a", model_id="klein-9b", prompt_text="x", band_px=64, band_soft_px=0, band_at_deg=180, seeds=[1]).model_copy(update={"width": 256})
    inp = pa.prepared(r, src)
    assert inp["canvas"].shape == (128, 256, 3) and inp["mask"].shape == (128, 256) and inp["whole"].shape == (H, W, 3)
    out = pa.finished(r, np.full((128, 256, 3), 200, np.float32), inp)
    assert out.shape == (H, W, 3)
    assert (out[:, 0] == 200).all() and (out[:, -1] == 200).all() and (out[:, 80:W - 80] == whole[:, 80:W - 80]).all()   # the join painted, the rest untouched
    r2 = r.model_copy(update={"step": "around", "lens_deg": 60.0, "width": W})
    _halves().save(src)
    inp = pa.prepared(r2, src)
    out = pa.finished(r2, np.zeros((H, W, 3), np.float32), inp)
    assert (out[H // 2, W // 2 + 10] == inp["canvas"][H // 2, W // 2 + 10]).all() and (out[H // 2, 5] == 0).all()        # the photograph kept


# ---- the surface ----------------------------------------------------------------------------------------------------------------------
def _facing(pos: np.ndarray, idx: np.ndarray) -> np.ndarray:
    """Each triangle's normal against the direction to it: one sign over a surface seen from inside."""
    t = pos[idx.astype(int)]
    n = np.cross(t[:, 1] - t[:, 0], t[:, 2] - t[:, 0])
    return np.sign((n * t.mean(1)).sum(1))


def test_the_surface_is_closed_and_its_ground_read(tmp_path: Path):
    f = tmp_path / "r.glb"
    f.write_bytes(room_glb(w=96, h=48))
    pos, uv, idx = mesh_arrays(*glb_read(f))
    was = len(idx)
    r = pa.surface_of(f, PanoDepth())
    assert r["closed"] and r["faces"] == was + 2 * 47 and r["drop"] == pytest.approx(0.8, abs=0.01) and r["slope_deg"] < 1 and abs(r["front_deg"]) < 3
    pos, uv, idx = mesh_arrays(*glb_read(f))                                                              # written back whole
    assert len(idx) == r["faces"] and uv[:, 0].max() > 1.0 - 1e-6
    face = _facing(pos, idx)
    size = np.linalg.norm(np.cross(pos[idx[:, 1].astype(int)] - pos[idx[:, 0].astype(int)], pos[idx[:, 2].astype(int)] - pos[idx[:, 0].astype(int)]), axis=1)
    big = size > 1e-6
    assert len(set(face[big])) == 1                                                                       # the joining quads face as the rest do


def test_walls_close_by_are_not_the_ground(tmp_path: Path):
    f = tmp_path / "r.glb"
    f.write_bytes(room_glb(w=96, h=48, radius=0.5))                                                       # its walls reach 58° down: most of what lies below 30° is wall
    r = pa.surface_of(f, PanoDepth())
    assert r["drop"] == pytest.approx(0.8, abs=0.01) and r["slope_deg"] < 1 and r["flat_cm"] < 1


def test_a_cut_surface_stays_open_where_it_was_cut_and_other_files_are_left(tmp_path: Path):
    f = tmp_path / "r.glb"
    f.write_bytes(room_glb())
    pos, uv, idx = mesh_arrays(*glb_read(f))
    far = pos.copy()
    far[np.abs(uv[:, 0] - 1) < 1e-6] *= 1.5                                                               # the last column half as far again: a jump
    assert pa.close_arrays(far, uv, idx, 0.04)[3] == 0 and pa.close_arrays(far, uv, idx, None)[3] == 23
    inner = (uv[:, 0] > 0.2) & (uv[:, 0] < 0.8)
    remap = np.cumsum(inner) - 1
    keep = inner[idx.astype(int)].all(1)
    assert pa.close_arrays(pos[inner], uv[inner], remap[idx[keep].astype(int)])[3] == 0                   # neither end reaches the edge
    from fake_comfy import minimal_glb
    f.write_bytes(minimal_glb())
    before = f.read_bytes()
    assert pa.surface_of(f, PanoDepth())["closed"] is False and f.read_bytes() == before


def test_the_picture_goes_with_the_closed_surface(tmp_path: Path):
    f = tmp_path / "r.glb"
    f.write_bytes(room_glb())
    pos, uv, idx = mesh_arrays(*glb_read(f))
    png = tmp_path / "t.png"
    _halves().save(png)
    pa.glb_write(f, pos, uv, idx, png.read_bytes())
    pa.surface_of(f, PanoDepth())
    doc, binary = glb_read(f)
    bv = doc["bufferViews"][doc["images"][0]["bufferView"]]
    assert binary[bv["byteOffset"]: bv["byteOffset"] + bv["byteLength"]] == png.read_bytes() and doc["samplers"][0]["wrapS"] == 10497


def test_a_wide_skys_horizon_is_read_where_its_columns_agree(tmp_path: Path):
    """D281: light above, dark below, whatever the clouds over it; nothing where the columns do not agree, or the picture is flat."""
    a = np.full((640, 1536, 3), 190, np.uint8)
    a[200:260, 300:900] = 120                                                         # a cloud over a part of it
    a[550:] = 60
    assert pa.horizon_of(Image.fromarray(a)) == pytest.approx(550 / 640, abs=0.01)
    a[:] = 190
    for i in range(12):                                                              # roofs, each at its own height
        a[250 + 30 * ((i * 5) % 12):, i * 128:(i + 1) * 128] = 60
    assert pa.horizon_of(Image.fromarray(a)) is None
    assert pa.horizon_of(Image.new("RGB", (1536, 640), (120, 140, 160))) is None


def test_the_piece_stands_by_the_eye_height():
    rel = {"drop": 0.8, "front_deg": 10.0, "low": -0.8}
    o = pa.piece(rel, "ast_r", pa.PanoStand(eye_m=1.6, turn_deg=30), "set_1")
    assert o.transform.scale == [2.0] * 3 and o.floor_y == -0.8 and o.transform.rot == [0.0, -20.0, 0.0] and o.transform.pos == [0.0] * 3 and o.preset == "image"
    assert pa.piece(rel, "ast_r", pa.PanoStand(scale=3), "set_1").transform.scale == [3.0] * 3
    with pytest.raises(ValueError, match="no ground"):
        pa.piece({"front_deg": 0.0, "low": -0.5}, "ast_r", pa.PanoStand(), "set_1")
    assert pa.piece({"low": -0.5}, "ast_r", pa.PanoStand(scale=2), "set_1").floor_y == -0.5


# ---- the recipe and its graphs ----------------------------------------------------------------------------------------------------------
def test_the_models_and_the_recipe():
    assert registry.default_model("panorama") == "klein-9b" and registry.default_model("panorama_around") == "klein-base-9b"
    with pytest.raises(ValueError):
        parse_recipe({"kind": "panorama", "step": "seam", "model_id": "klein-9b", "prompt_text": "x", "seeds": [1]})             # no picture
    with pytest.raises(ValueError):
        parse_recipe({"kind": "panorama", "step": "around", "asset_id": "a", "model_id": "klein-9b", "prompt_text": "x", "seeds": [1]})   # no lens
    r = parse_recipe(pa.recipe_of(PanoRun(prompt_text=" ", steps=None), "words", None, "a harbour at dusk", 7, "full"))
    assert isinstance(r, Panorama) and r.prompt_text == "a harbour at dusk" and r.seeds == [7]
    assert pa.prompt_of(r) == "Equirectangular 360 panorama, a harbour at dusk"
    assert pa.prompt_of(r.model_copy(update={"lead": "All round:"})) == "All round: a harbour at dusk"
    p = plan(r)
    assert p.engine and p.params["steps"] == 4 and p.params["width"] == 2048 and p.params["height"] == 1024


def test_the_graphs(tmp_path: Path, object_info: dict):
    roster = _pin_review().full_roster(tmp_path)
    base = {"kind": "panorama", "model_id": "klein-base-9b", "prompt_text": "a quay", "seeds": [1], "negative": "blur", "steps": 12, "cfg": 3.0}
    c = graphs.build_panorama(parse_recipe({**base, "step": "words"}), roster, 5, "loom2/j", None, {})
    k = next(n for n in c.graph.values() if n["class_type"] == "KSampler")["inputs"]
    assert k["steps"] == 12 and k["cfg"] == 3.0 and k["seed"] == 5 and k["denoise"] == 1.0
    assert "LoraLoaderModelOnly" in {n["class_type"] for n in c.graph.values()} and "SetLatentNoiseMask" not in {n["class_type"] for n in c.graph.values()}
    off = graphs.build_panorama(parse_recipe({**base, "step": "words", "pano_strength": 0}), roster, 5, "loom2/j", None, {})
    assert "LoraLoaderModelOnly" not in {n["class_type"] for n in off.graph.values()}
    r = parse_recipe({**base, "step": "around", "asset_id": "ast_p", "lens_deg": 60, "source_ref": True})
    c = graphs.build_panorama(r, roster, 5, "loom2/j", {"ast_p": "p.png"}, {"image": "canvas.png", "mask_name": "mask.png"})
    classes = [n["class_type"] for n in c.graph.values()]
    assert {"SetLatentNoiseMask", "DifferentialDiffusion", "ReferenceLatent", "LoadImageMask"} <= set(classes) and classes.count("ReferenceLatent") == 2       # both sides of the CFG
    for g in (c, off):
        for n in g.graph.values():
            assert n["class_type"] in object_info, n["class_type"]
            for v in n["inputs"].values():
                assert not (isinstance(v, list) and len(v) == 2 and isinstance(v[0], str)) or v[0] in g.graph
    with pytest.raises(graphs.CompileError):
        graphs.build_panorama(r, roster, 5, "loom2/j", {"ast_p": "p.png"}, {})
    with pytest.raises(graphs.CompileError):
        graphs.build_panorama(parse_recipe({**base, "step": "words", "scheduler": "nope"}), roster, 5, "loom2/j", None, {})
    d = graphs.build_set_from_image(parse_recipe({"kind": "image_to_set", "asset_id": "a", "pano": {"relief": "cut", "cut_at": 0.1, "decimation": 6}}), roster, "loom2/j", "p.png")
    m = next(n for n in d.graph.values() if n["class_type"] == "MoGePointMapToMesh")["inputs"]
    assert m["discontinuity_threshold"] == 0.1 and m["decimation"] == 6 and {n["class_type"] for n in d.graph.values()} <= set(object_info)
    s = graphs.build_set_from_image(parse_recipe({"kind": "image_to_set", "asset_id": "a", "pano": {}}), roster, "loom2/j", "p.png")
    assert next(n for n in s.graph.values() if n["class_type"] == "MoGePointMapToMesh")["inputs"]["discontinuity_threshold"] == 0.0


# ---- the jobs, landing on their place ----------------------------------------------------------------------------------------------------
async def test_every_step_lands_on_its_place(tmp_path: Path, object_info: dict, monkeypatch):
    import test_lifecycle
    monkeypatch.setattr(test_lifecycle, "_tree", lambda root: _pin_review().full_roster(root))
    _pin_review().full_roster(tmp_path / "models")
    list_loras(object_info, tmp_path / "models")                                                       # the engine's list knows the 360° LoRA of the tree
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        store = StoryStore(rig.ws)
        groups = rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        place = store.create_profile("Quay", "place", groups)
        pid = place.id
        photo = tmp_path / "photo.png"
        _halves(160, 90).save(photo)
        pic = rig.catalogue.ingest_file(photo, kind="image", move=False, suite="generate")
        store.change_pano(pid, "v1", lambda x: x.model_copy(update={"photo_asset_id": pic.id}))
        rig.queue.load()
        await rig.queue.start()

        def pano() -> pa.PlacePano:
            return pa.of(StoryStore(rig.ws).profile(pid).version("v1"))

        async def run(recipe: dict, surface: str, **payload):
            job = rig.queue.submit(recipe, origin=pa.origin(surface, pid, "v1", **payload))[0]
            j = await rig.wait(job.id, timeout=60)
            assert j.status == "done", (j.error, j.log_tail[-5:])
            return j

        # the lens read: only the number is kept (the fake's relief has no UVs: it says so)
        lens = rig.queue.submit({"kind": "image_to_set", "asset_id": pic.id, "relief": "sheet", "decimation": 4}, origin=pa.origin(pa.PANO_LENS_SURFACE, pid, "v1", **{"from": pic.id}))[0]
        j = await rig.wait(lens.id, timeout=60)
        assert j.status == "failed" and "type it" in (j.error or "") and pano().around.lens_deg is None
        from test_image_set_sc3 import grid_glb
        grid_glb(tmp_path / "g.glb", 62.0)
        rig.fake.glb_for = lambda g: (tmp_path / "g.glb").read_bytes()
        j = await run({"kind": "image_to_set", "asset_id": pic.id, "relief": "sheet", "decimation": 4}, pa.PANO_LENS_SURFACE, **{"from": pic.id})
        assert pano().around.lens_deg == pytest.approx(62, abs=1) and not j.result.get("asset_ids")
        rig.fake.glb_for = None
        # from words, round the photograph, the seam
        words = await run({**pa.recipe_of(PanoRun(width=512), "words", None, "a quay", 3, "full")}, pa.PANO_SURFACE, step="words")
        a = rig.catalogue.get(words.result["asset_ids"][0])
        assert a.lineage_kind == "panorama" and (a.w, a.h) == (512, 256) and pano().picture_asset_id == a.id and a.params["all_round"] and a.parents == []
        around = await run(pa.recipe_of(pano().around.model_copy(update={"width": 512}), "around", pic.id, "a quay", 3, "full"), pa.PANO_SURFACE, step="around")
        b = rig.catalogue.get(around.result["asset_ids"][0])
        got = np.asarray(Image.open(rig.catalogue.abs_path(b)).convert("RGB"))
        assert b.parents == [pic.id] and got[128, 250, 0] > 200 and got[128, 262, 2] > 200 and tuple(got[128, 5]) == (255, 0, 255)      # the photograph kept, the rest the engine's
        seam = await run(pa.recipe_of(PanoRun(width=512, band_px=64, band_soft_px=0), "seam", b.id, "a quay", 3, "full"), pa.PANO_SURFACE, step="seam")
        c = rig.catalogue.get(seam.result["asset_ids"][0])
        assert c.parents == [b.id] and pano().picture_asset_id == c.id
        # a sky (D281): the place's sky picture, its own picture all round left
        r = pa.recipe_of(pano().sky.model_copy(update={"width": 512, "prompt_text": "storm clouds"}), "sky", None, "a quay", 3, "full")
        assert r["step"] == "words" and pa.prompt_of(parse_recipe(r)) == pa.SKY_LEAD.replace("{words}", "storm clouds")
        sky = await run(r, pa.PANO_SURFACE, step="sky")
        assert pano().sky_asset_id == sky.result["asset_ids"][0] and pano().picture_asset_id == c.id
        # the depth, closed; and stood
        depth = await run({"kind": "image_to_set", "asset_id": c.id, "pano": PanoDepth().model_dump()}, pa.PANO_DEPTH_SURFACE, **{"from": c.id})
        m = rig.catalogue.get(depth.result["asset_ids"][0])
        assert m.kind == "mesh" and m.params["relief"]["closed"] and pano().relief_asset_id == m.id and pano().relief_from == c.id
    finally:
        await rig.close()


# ---- the routes --------------------------------------------------------------------------------------------------------------------------
def test_the_routes(tmp_path: Path):
    app, cl = _client(tmp_path)
    with cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        svc = app.state.services
        _, cat, _ = svc.require_project()
        place = cl.post("/story/profiles", json={"name": "Quay", "cls": "place"}).json()
        mara = cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}).json()
        url = f"/story/profiles/{place['id']}/versions/v1/panorama"

        def add(name: str, w: int, h: int) -> str:
            f = tmp_path / f"{name}.png"
            Image.fromarray(np.random.default_rng(len(name)).integers(0, 255, (h, w, 3), dtype=np.uint8)).save(f)
            return cat.ingest_file(f, kind="image", move=True, suite="generate").id
        photo, photo2, wide = add("photo", 96, 64), add("photo-two", 96, 64), add("wide", 256, 128)

        def now() -> dict:
            return cl.get(f"/story/profiles/{place['id']}").json()["versions"][0]
        assert now()["pano"] is None
        assert cl.put(f"/story/profiles/{mara['id']}/versions/v1/panorama", json={"photo_asset_id": photo}).status_code == 422        # a character is not
        assert cl.put(url, json={"picture_asset_id": photo}).status_code == 422 and cl.put(url, json={"photo_asset_id": "ast_nope"}).status_code == 422
        for step in ("around", "seam", "depth", "lens"):
            assert cl.post(url + "/run", json={"step": step}).status_code == 422, step                                                # nothing picked yet
        assert cl.put(url, json={"photo_asset_id": photo}).status_code == 200
        r = cl.post(url + "/run", json={"step": "around"})
        assert r.status_code == 422 and "lens" in r.json()["detail"]
        a = {**now()["pano"]["around"], "lens_deg": 70, "heading_deg": 20, "prompt_text": "a stone quay"}
        assert cl.put(url, json={"around": a}).status_code == 200 and now()["pano"]["photo_asset_id"] == photo                        # only what was named
        r = cl.post(url + "/run", json={"step": "around"})
        assert r.status_code == 200, r.text
        rec = cl.get(f"/jobs/{r.json()['job_id']}").json()
        assert rec["recipe"]["kind"] == "panorama" and rec["recipe"]["lens_deg"] == 70 and rec["recipe"]["heading_deg"] == 20 and rec["recipe"]["prompt_text"] == "a stone quay"
        assert rec["recipe"]["model_id"] == "klein-base-9b" and rec["origin"]["payload"]["step"] == "around"
        assert cl.put(url, json={"photo_asset_id": photo2}).status_code == 200 and now()["pano"]["around"]["lens_deg"] is None        # another photograph
        r = cl.post(url + "/run", json={"step": "words"})
        assert r.status_code == 200 and "Quay" in cl.get(f"/jobs/{r.json()['job_id']}").json()["recipe"]["prompt_text"]               # the place's own words
        r = cl.post(url + "/run", json={"step": "sky"})                                                                               # D281: never the place's words
        assert r.status_code == 422 and "sky" in r.json()["detail"]
        assert cl.put(url, json={"sky": {**now()["pano"]["sky"], "prompt_text": "low rain clouds"}, "sky_asset_id": photo}).status_code == 200   # any picture may be its sky
        r = cl.post(url + "/run", json={"step": "sky"})
        rec = cl.get(f"/jobs/{r.json()['job_id']}").json()
        assert rec["recipe"]["step"] == "words" and rec["recipe"]["prompt_text"] == "low rain clouds" and rec["origin"]["payload"]["step"] == "sky" and now()["pano"]["sky_asset_id"] == photo
        f = tmp_path / "sky.png"
        Image.fromarray(np.vstack([np.full((86, 240, 3), 200, np.uint8), np.full((14, 240, 3), 50, np.uint8)])).save(f)
        sky = cat.ingest_file(f, kind="image", move=True, suite="generate").id
        assert cl.get(f"/story/skies/{sky}/horizon").json()["horizon"] == pytest.approx(0.86, abs=0.01) and cl.get(f"/story/skies/{wide}/horizon").json() == {"horizon": None}
        assert cl.get("/story/skies/ast_nope/horizon").status_code == 422
        assert cl.put(url, json={"picture_asset_id": wide}).status_code == 200
        assert cl.post(url + "/turn", json={"heading_deg": 0}).status_code == 422
        p = cl.post(url + "/turn", json={"heading_deg": 90}).json()["versions"][0]["pano"]
        t = cat.get(p["picture_asset_id"])
        x, y = (np.asarray(Image.open(cat.abs_path(cat.get(q)))) for q in (wide, t.id))
        assert t.id != wide and t.parents == [wide] and t.lineage_kind == "panorama" and (np.roll(x, -64, axis=1) == y).all()
        r = cl.post(url + "/run", json={"step": "depth"})
        assert r.status_code == 200 and cl.get(f"/jobs/{r.json()['job_id']}").json()["recipe"]["pano"]["decimation"] == 2
        # stood: no surface yet; then one, laid again in place, then with another eye height
        assert cl.post(url + "/stand").status_code == 422
        f = tmp_path / "m.glb"
        f.write_bytes(room_glb())
        mesh = cat.ingest_file(f, kind="mesh", move=True, suite="story", params={"relief": pa.surface_of(f, PanoDepth())})
        svc_ws = svc.require_project()[0]
        StoryStore(svc_ws).change_pano(place["id"], "v1", lambda q: q.model_copy(update={"relief_asset_id": mesh.id, "relief_from": t.id}))
        v = cl.post(url + "/stand").json()["versions"][0]
        assert len(v["pieces"]) == 1 and v["pieces"][0]["id"] == v["pano"]["piece_id"] and v["pieces"][0]["transform"]["scale"][0] == pytest.approx(2.0, abs=0.05)
        assert cl.put(url, json={"stand": {"eye_m": 3.2, "turn_deg": 0, "scale": None}}).status_code == 200
        v = cl.post(url + "/stand").json()["versions"][0]
        assert len(v["pieces"]) == 1 and v["pieces"][0]["transform"]["scale"][0] == pytest.approx(4.0, abs=0.1)
        assert cl.get("/capabilities").json()["panorama"]["default_model"] == {"words": "klein-9b", "around": "klein-base-9b", "seam": "klein-9b", "sky": "klein-9b"}
        # seen from its middle, at the eye height it stands by: its bench and a new scene
        svc_st = StageStore(svc_ws)
        prof = StoryStore(svc_ws).profile(place["id"])
        bench, _ = svc_st.bench(prof, "v1")
        eye = next(c for c in bench.cameras if c.id == bench.active_camera)
        assert eye.pos == [0.0, pytest.approx(3.2, abs=0.01), 0.0] and eye.target[2] == -1.0 and next(o for o in bench.objects if o.kind == "mannequin").transform.pos == [0.0, 0.0, -2.5]
        assert svc_st.scene_stage("Quay day", prof).cameras[0].pos[1] == pytest.approx(3.2, abs=0.01)
        assert cl.put(url, json={"stand": {"eye_m": 1.6, "turn_deg": 0, "scale": None}}).status_code == 200 and cl.post(url + "/stand").status_code == 200
        again, changed = svc_st.bench(StoryStore(svc_ws).profile(place["id"]), "v1")
        assert changed and again.id == bench.id and next(c for c in again.cameras if c.id == again.active_camera).pos[1] == pytest.approx(1.6, abs=0.01)
        # a new version carries what was made; a final one is not changed
        v2 = cl.post(f"/story/profiles/{place['id']}/versions", json={"label": "Night"}).json()
        assert [x.get("pano", {}) and x["pano"]["picture_asset_id"] for x in v2["versions"]][-1] == t.id
