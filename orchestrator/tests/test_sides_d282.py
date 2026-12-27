"""D282 (D277's third part): a prop's model from its sides — the pictures framed alike (sides.framed), the framing's graph and job, the slots a
version keeps, the multi-view graph, its seconds by the sides it reads, and the refusals: no front, one side only, a picture that is not square."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.engine import graphs  # noqa: E402
from loom2.engine.pipeline import plan, preview_problems  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import FrameFields, ImageToMesh, Reangle, parse_recipe  # noqa: E402
from loom2.sides import PropSides, SidePicture, built_from, framed, not_square  # noqa: E402
from loom2.story import MeshSettings, Profile, ProfileVersion, StoryStore, anim_ref_sentence, check_profile, mesh_recipe  # noqa: E402
from test_graph_parity_d64 import _pin_review  # noqa: E402

FOUR = "pixal3d-sides-int8"
SIDES = {"left": "ast_l", "back": "ast_b", "right": "ast_r"}


def side(w: int, h: int, box: tuple[int, int, int, int], halo: int = 0) -> tuple[Image.Image, Image.Image]:
    im, m = Image.new("RGB", (w, h), (200, 200, 200)), Image.new("L", (w, h), halo)
    im.paste((180, 60, 40), box)
    m.paste(255, box)
    return im, m


def box_of(im: Image.Image) -> tuple[int, int, int, int]:
    ys, xs = np.nonzero(np.asarray(im).max(-1) > 60)
    return int(xs.min()), int(ys.min()), int(xs.max()) + 1, int(ys.max()) + 1


def test_every_side_is_as_tall_as_the_others_centred_on_black():
    raw = {"front": side(400, 300, (100, 50, 300, 150)), "left": side(600, 600, (200, 100, 300, 300))}     # 200×100, and 100×200 drawn larger
    out = framed(raw, FrameFields())
    f, l = box_of(out["front"]), box_of(out["left"])
    assert out["front"].size == (1024, 1024) and out["front"].getpixel((0, 0)) == (0, 0, 0)
    assert f[2] - f[0] == pytest.approx(1024 / 1.1, abs=3)                                       # the widest reaches the room
    assert f[3] - f[1] == pytest.approx(l[3] - l[1], abs=3)                                      # one height
    for b in (f, l):
        assert (b[0] + b[2]) / 2 == pytest.approx(512, abs=2) and (b[1] + b[3]) / 2 == pytest.approx(512, abs=2)
    tall = box_of(framed(raw, FrameFields(pad=1.6))["front"])
    assert tall[2] - tall[0] == pytest.approx(1024 / 1.6, abs=3)


def test_as_drawn_keeps_each_pictures_own_size():
    raw = {"front": side(400, 400, (100, 100, 300, 300)), "back": side(800, 800, (300, 300, 500, 500))}  # half the picture, a quarter of it
    out = framed(raw, FrameFields(scale="drawn"))
    f, b = box_of(out["front"]), box_of(out["back"])
    assert f[3] - f[1] == pytest.approx(1024 / 1.1, abs=3) and b[3] - b[1] == pytest.approx(1024 / 2.2, abs=3)


def test_the_cut_out_value_and_the_hard_edge():
    raw = {"front": side(200, 200, (50, 50, 150, 150), halo=90)}                                  # a halo at 0.35
    soft, hard = framed(raw, FrameFields())["front"], framed(raw, FrameFields(edge="hard"))["front"]
    assert box_of(soft) == box_of(hard)                                                            # below the cut: not in the box
    whole = np.asarray(framed(raw, FrameFields(cut=0.3))["front"])
    assert whole[60, 60].max() > 40 and np.asarray(framed(raw, FrameFields(cut=0.3, pad=1.1))["front"])[512, 512].max() > 150
    with pytest.raises(ValueError, match="nothing was found on the front picture"):
        framed({"front": (Image.new("RGB", (64, 64)), Image.new("L", (64, 64)))}, FrameFields())


def _version(**kw) -> ProfileVersion:
    return ProfileVersion(id="v1", group_id="grp_x", **kw)


def test_what_a_build_needs():
    s = PropSides(front=SidePicture(asset_id="ast_f"))
    with pytest.raises(ValueError, match="front picture first"):
        built_from(_version(sides=PropSides(left=SidePicture(asset_id="ast_l"))))
    with pytest.raises(ValueError, match="at least one other side"):
        built_from(_version(sides=s))
    s = s.model_copy(update={"back": SidePicture(asset_id="ast_b")})
    assert built_from(_version(sides=s)) == {"front": "ast_f", "back": "ast_b"}
    assert not_square({"front": (1024, 1024), "back": (1280, 720), "left": (None, None)}) == ["back", "left"]
    check_profile(Profile(name="Chest", cls="prop", current="v1", versions=[_version(sides=s)]))
    with pytest.raises(ValueError, match="only a prop has side pictures"):
        check_profile(Profile(name="Mara", cls="character", current="v1", versions=[_version(sides=s)]))


def test_the_four_sided_model_is_offered_only_with_sides():
    v = _version(mesh=MeshSettings(model_id=FOUR, sides_lens_deg=25))
    r = mesh_recipe(v, "ast_ref", "full", {"front": "ast_f", "back": "ast_b"})
    assert r["asset_id"] == "ast_f" and r["sides"] == {"back": "ast_b"} and r["model_id"] == FOUR and r["sides_lens_deg"] == 25
    with pytest.raises(ValueError, match="makes no 3D model"):
        mesh_recipe(v, "ast_ref", "full")                                                          # a shell, a set's thing: one picture
    one = mesh_recipe(_version(), "ast_ref", "full", {})
    assert one["model_id"] == "pixal3d-int8" and one["sides"] == {}
    assert registry.default_model("mesh") == "pixal3d-int8"


def test_the_graph_reads_the_sides_as_framed(tmp_path: Path, object_info: dict):
    roster = _pin_review().full_roster(tmp_path)
    img = "alley-rain_s20261004.png"
    r = ImageToMesh(asset_id="ast_f", model_id=FOUR, sides=SIDES, sides_lens_deg=24)
    c = graphs.compile_recipe(r, roster, object_info, 7, "loom2/mesh", inputs={"image": img, "sides": {k: img for k in SIDES}})
    assert c.problems == [], c.problems
    kinds = [n["class_type"] for n in c.graph.values()]
    assert kinds.count("LoadImage") == 4 and "Pixal3DMultiViewConditioning" in kinds and "RenderMesh" in kinds
    for gone in ("Pixal3DConditioning", "LoadBackgroundRemovalModel", "RemoveBackground", "LoadMoGeModel", "MoGeInference", "ImageCropToMask"):
        assert gone not in kinds, gone
    cond = next(n["inputs"] for n in c.graph.values() if n["class_type"] == "Pixal3DMultiViewConditioning")
    assert cond["fov"] == 24 and set(cond) == {"clip_vision_model", "fov", "front", "left", "back", "right"}
    assert next(n for n in c.graph.values() if n["class_type"] == "UNETLoader")["inputs"]["unet_name"].endswith("pixal3d_multiview_int8_convrot.safetensors")
    assert c.summary["sides"] == ["front", "left", "back", "right"] and "pad" not in c.summary
    flat = graphs.compile_recipe(r.model_copy(update={"texture": False}), roster, object_info, 7, "loom2/mesh", inputs={"image": img, "sides": {k: img for k in SIDES}})
    assert flat.problems == [] and "Trellis2TextureStage" not in [n["class_type"] for n in flat.graph.values()]
    assert set(graphs.recipe_weights(r)) == {FOUR, "trellis2-shape-vae", "trellis2-texture-vae", "dinov3-l"}
    with pytest.raises(graphs.CompileError, match="at least one of"):
        graphs.compile_recipe(ImageToMesh(asset_id="a", model_id=FOUR), roster, object_info, 7, "x", inputs={"image": img})
    with pytest.raises(graphs.CompileError, match="reads one picture"):
        graphs.compile_recipe(ImageToMesh(asset_id="a", sides=SIDES), roster, object_info, 7, "x", inputs={"image": img, "sides": {k: img for k in SIDES}})
    assert preview_problems(r, roster, object_info) == []


def test_its_seconds_go_by_the_sides():
    secs = [plan(ImageToMesh(asset_id="f", model_id=FOUR, sides=dict(list(SIDES.items())[:n]))).estimate["seconds"] for n in (1, 2, 3)]
    assert secs == [420.0, 585.0, 750.0]
    p = plan(parse_recipe({"kind": "frame_sides", "sides": {"front": "a", "back": "b"}}))
    assert p.estimate["seconds"] == 5.0 and p.needs == ["source"] and p.engine


def test_a_quarter_turn_and_the_sides_words():
    r = Reangle(asset_id="a", move="right90")
    assert graphs.reangle_prompt(r) == "将镜头向右旋转90度"                                         # the angles LoRA, by the spec's moves
    assert "at the right of the input image now faces the camera" in graphs.reangle_prompt(r.model_copy(update={"method": "klein_prompt"}))
    words = {k: anim_ref_sentence("prop", f"side_{k}") for k in ("front", "left", "back", "right")}
    assert len(set(words.values())) == 4 and "a quarter turn round it to the right" in words["left"] and "a quarter turn round it to the left" in words["right"]


async def test_framing_end_to_end_on_the_fake_engine(tmp_path: Path, object_info: dict, monkeypatch):
    """Pictures → cut-outs → framed ones in the prop's slots, each keeping what it came from; a slot changed meanwhile keeps its new picture;
    then the model built from them knows its sides."""
    import test_lifecycle
    monkeypatch.setattr(test_lifecycle, "_tree", lambda root: _pin_review().full_roster(root))
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        def picture(name: str, w: int, h: int) -> str:
            Image.new("RGB", (w, h), (200, 120, 40)).save(tmp_path / f"{name}.png")
            return rig.catalogue.ingest_file(tmp_path / f"{name}.png", kind="image", move=False, suite="generate").id
        front, back, other = picture("front", 160, 90), picture("back", 90, 90), picture("other", 64, 64)
        from loom2.groups import GroupStore
        rig.queue.groups = GroupStore(rig.ws, rig.catalogue)
        store = StoryStore(rig.ws)
        prop = store.create_profile("Chest", "prop", rig.queue.groups)
        vid = prop.current
        store.change_sides(prop.id, vid, lambda s: s.model_copy(update={"front": SidePicture(asset_id=front), "back": SidePicture(asset_id=back), "left": SidePicture(asset_id=other)}))
        rig.queue.load()
        await rig.queue.start()
        payload = {"version": vid, "from": {"front": front, "back": back, "left": "ast_before"}}                    # the left was another when it was asked
        job = rig.queue.submit({"kind": "frame_sides", "sides": {"front": front, "back": back, "left": other}, "pad": 1.2},
                               origin={"suite": "story", "surface": "prop_sides", "ref": prop.id, "payload": payload})[0]   # type: ignore[arg-type]
        j = await rig.wait(job.id, timeout=60)
        assert j.status == "done", (j.error, j.log_tail[-5:])
        s = store.profile(prop.id).version(vid).sides
        assert s.front.from_asset_id == front and s.back.from_asset_id == back and s.left == SidePicture(asset_id=other)
        a = rig.catalogue.get(s.front.asset_id)
        assert (a.w, a.h) == (1024, 1024) and a.lineage_kind == "prop-side" and a.parents == [front] and a.params["side"] == "front" and len(j.result["asset_ids"]) == 3
        got = {k: box_of(Image.open(rig.catalogue.abs_path(rig.catalogue.get(getattr(s, k).asset_id)))) for k in ("front", "back")}
        assert got["front"][3] - got["front"][1] == pytest.approx(got["back"][3] - got["back"][1], abs=3)
        assert not list((rig.state / "engine_out" / "loom2").glob("*.png"))                         # the cut-outs are not kept
        built = {"front": s.front.asset_id, "back": s.back.asset_id}
        job = rig.queue.submit({"kind": "image_to_mesh", "asset_id": built["front"], "sides": {"back": built["back"]}, "model_id": FOUR},
                               origin={"suite": "story", "surface": "prop_model", "ref": prop.id, "payload": {"version": vid, "from": built["front"]}})[0]   # type: ignore[arg-type]
        j = await rig.wait(job.id, timeout=60)
        assert j.status == "done", (j.error, j.log_tail[-5:])
        v = store.profile(prop.id).version(vid)
        m = rig.catalogue.get(v.model_asset_id)
        assert v.model_sides == built and v.model_from == built["front"] and m.parents == [built["front"], built["back"]] and m.params["upright_deg"] is None
    finally:
        await rig.close()


def test_routes(tmp_path: Path):
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    _pin_review().full_roster(tmp_path / "models")
    app = create_app(state)
    H = {"X-Loom-Token": app.state.services.app.token}
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10}, headers=H)
        for name, size in (("wide", (128, 72)), ("sq", (96, 96)), ("sq2", (96, 96))):
            Image.new("RGB", size, (160, 40, len(name) * 20)).save(tmp_path / f"{name}.png")
        wide, sq, sq2 = (a["id"] for a in cl.post("/assets/import", json={"paths": [str(tmp_path / f"{n}.png") for n in ("wide", "sq", "sq2")]}, headers=H).json()["items"])
        prop = cl.post("/story/profiles", json={"name": "Chest", "cls": "prop"}, headers=H).json()
        who = cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}, headers=H).json()
        at = f"/story/profiles/{prop['id']}/versions/{prop['current']}"
        assert cl.put(f"/story/profiles/{who['id']}/versions/{who['current']}/sides", json={"front": sq}, headers=H).status_code == 422
        assert cl.put(f"{at}/sides", json={"front": "ast_gone"}, headers=H).status_code == 422
        assert cl.post(f"{at}/sides/frame", json={}, headers=H).status_code == 422                                  # nothing to frame yet
        p = cl.put(f"{at}/sides", json={"front": sq, "back": wide}, headers=H).json()
        assert p["versions"][0]["sides"]["front"] == {"asset_id": sq, "from_asset_id": None} and p["versions"][0]["sides"]["left"] is None
        p = cl.put(f"{at}/sides", json={"framing": {"pad": 1.3, "edge": "hard"}}, headers=H).json()
        assert p["versions"][0]["sides"]["framing"] == {"pad": 1.3, "scale": "height", "cut": 0.5, "edge": "hard"} and p["versions"][0]["sides"]["back"]["asset_id"] == wide
        body = {"model_id": FOUR, "resolution": 1024, "faces": 50000}
        r = cl.post(f"{at}/model", json=body, headers=H)
        assert r.status_code == 422 and "the back picture is not square" in r.json()["detail"]
        cl.put(f"{at}/sides", json={"back": None}, headers=H)
        r = cl.post(f"{at}/model", json=body, headers=H)
        assert r.status_code == 422 and "at least one other side" in r.json()["detail"]
        cl.put(f"{at}/sides", json={"back": sq2}, headers=H)
        r = cl.post(f"{at}/model", json=body, headers=H)
        assert r.status_code == 200, r.text
        assert r.json()["model_id"] == FOUR and r.json()["source_asset_id"] == sq
        r = cl.post(f"{at}/sides/frame", json={"only": ["front"]}, headers=H)
        assert r.status_code == 200, r.text
        mesh = cl.get("/capabilities", headers=H).json()["mesh"]
        assert mesh["model_id"] == "pixal3d-int8" and [(m["id"], m["sides"]) for m in mesh["models"]] == [("pixal3d-int8", False), (FOUR, True)]
        assert set(cl.get("/capabilities", headers=H).json()["story"]["references"]["prop"]) == {"front", "side_front", "side_left", "side_back", "side_right"}
        p = cl.post(f"/story/profiles/{prop['id']}/versions", json={"from": prop["current"]}, headers=H)
        assert p.status_code in (200, 201), p.text
        assert p.json()["versions"][-1]["sides"]["back"]["asset_id"] == sq2                                            # a new version carries them


async def test_reading_the_sides_may_be_quiet_for_as_long_as_it_takes():
    """The rig, 2026-12-27: the engine reads all four pictures in one node without a progress event, about eleven minutes; the 420 s watchdog
    took it for a hung GPU. The longer limit is that node's alone, and the job says what it does."""
    import asyncio
    from types import SimpleNamespace

    from loom2.engine.client import EngineEvent
    from loom2.engine.follow import EngineFollower
    from loom2.engine.pipeline import quiet_nodes
    spec = registry.get(FOUR)
    r = ImageToMesh(model_id=FOUR, asset_id="ast_f", sides=SIDES)
    graph = {"298": {"class_type": "Pixal3DMultiViewConditioning"}, "5": {"class_type": "KSampler"}}
    (node, (longest, says)), = quiet_nodes(r, graph).items()
    assert node == "298" and longest == 1.5 * 4 * spec.recipes.mesh_side_seconds and longest > 785 and "4 pictures" in says
    assert quiet_nodes(ImageToMesh(asset_id="ast_f"), graph) == {}

    sent: list[dict] = []

    class Follower(EngineFollower):
        async def recover(self, job, why):
            job.error = why

    async def nothing(_):
        return None
    f = Follower(SimpleNamespace(proc=SimpleNamespace(poll=lambda: None), client=SimpleNamespace(history=nothing)),
                 SimpleNamespace(broadcast=lambda t, d: sent.append(d)), lambda: SimpleNamespace(engine=None), lambda why: None)

    def job():
        return SimpleNamespace(id="job_x", prompt_id="p", error=None, node_times={}, progress=0.0, progress_text="", log_tail=[])

    def runs(n):
        f.events.put_nowait(EngineEvent(type="executing", prompt_id="p", data={"node": n}))
    quiet = {"298": (30.0, says)}
    a = job()
    runs("298")
    t = asyncio.create_task(f.follow(a, idle_timeout_s=0.4, quiet=quiet))
    await asyncio.sleep(1.4)
    assert not t.done() and a.progress_text == says and sent[-1]["text"] == says          # past the usual limit, and told so
    runs("5")                                                                               # the next node has the usual one
    assert await asyncio.wait_for(t, 5) is False and "stalled: no progress for 0 s" in a.error
    b = job()
    runs("298")
    assert await asyncio.wait_for(f.follow(b, idle_timeout_s=0.4), 5) is False              # nothing allowed: as before
