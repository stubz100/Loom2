"""D306: *Take apart* — a picture into layers: the recipe and its graph on Qwen-Image-Layered, the layers cut from the picture's own pixels, and the
whole way through the queue against the stand-in engine."""
from __future__ import annotations

import io
import sys
import time
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import take_apart  # noqa: E402
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.edit_ai import sized_plan  # noqa: E402
from loom2.engine import graphs, pipeline  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import TakeApart, parse_recipe  # noqa: E402
from loom2.roster import ROSTER_BY_ID  # noqa: E402

from fake_comfy import FakeComfy  # noqa: E402
from test_instruct_d151 import _pin_review  # noqa: E402

W, H = 320, 180


def test_the_recipe_runs_the_model_that_takes_pictures_apart():
    r = parse_recipe({"kind": "take_apart"})
    assert isinstance(r, TakeApart) and r.model_id == registry.default_model("take_apart") and (r.source, r.parts, r.size, r.pixels, r.keep_place) == ("visible", 4, 1024, "picture", True)
    spec = registry.get(r.model_id)
    assert spec is not None and spec in registry.apart_specs() and all(x in ROSTER_BY_ID for x in graphs.apart_weights(spec)) and graphs.recipe_weights(r) == graphs.apart_weights(spec)
    for bad in ({"parts": 1}, {"size": 200}, {"source": "selection"}, {"pixels": "both"}):
        with pytest.raises(ValueError):
            parse_recipe({"kind": "take_apart", **bad})


def test_the_graph_and_what_words_cost(tmp_path: Path, object_info: dict):
    roster = _pin_review().full_roster(tmp_path)
    img = {"image": "alley-rain_s20261004.png", "w": 1024, "h": 576}
    c = graphs.compile_recipe(TakeApart(document_id="d", parts=3), roster, object_info, 7, "loom2/t", inputs=img)
    by = {n["class_type"]: n["inputs"] for n in c.graph.values()}
    assert by["EmptyQwenImageLayeredLatentImage"] == {"width": 1024, "height": 576, "layers": 3, "batch_size": 1}
    assert by["LatentCut"]["index"] == 1 and by["LatentCutToBatch"]["slice_size"] == 1                   # the whole picture comes first and is cut off
    assert by["KSampler"]["cfg"] == 1.0 == c.summary["cfg"] and by["KSampler"]["seed"] == 7              # nothing said, nothing to compare
    assert not [p for p in c.problems if "not in enum" not in p]
    worded = graphs.compile_recipe(TakeApart(document_id="d", prompt_text="a man at a counter", steps=30, shift=2.0), roster, object_info, 7, "loom2/t", inputs=img)
    k = next(n["inputs"] for n in worded.graph.values() if n["class_type"] == "KSampler")
    assert (k["cfg"], k["steps"], worded.summary["model_shift"]) == (registry.get(registry.default_model("take_apart")).sampling.cfg, 30, 2.0)
    assert graphs.compile_recipe(TakeApart(document_id="d", negative="blur", cfg=4.0), roster, object_info, 7, "loom2/t", inputs=img).summary["cfg"] == 4.0
    with pytest.raises(graphs.CompileError):
        graphs.compile_recipe(TakeApart(document_id="d", sampler="nope"), roster, object_info, 1, "loom2/t", inputs=img)
    with pytest.raises(graphs.CompileError):
        graphs.compile_recipe(TakeApart(document_id="d"), roster, object_info, 1, "loom2/t")              # no upload


def test_the_estimate_grows_with_the_layers_the_size_and_the_words():
    s = lambda **k: pipeline.plan(TakeApart(document_id="d", **k)).estimate["seconds"]  # noqa: E731
    assert s(parts=2) < s() < s(parts=6) and s(size=640) < s() < s(size=1536) and s() < s(prompt_text="a man")
    assert (s(parts=3, size=640, prompt_text="a man"), s(parts=3, size=640, prompt_text="a man", steps=50)) == (145, 362)                                   # T7: 150, 366
    assert (s(parts=3), s(parts=4)) == (104, 124)                                                       # W8, through loom2: 110, 125; without words there is one look at each step, not two
    assert s(parts=3, prompt_text="a man", cfg=1.0) == 104 + 55                                         # nor with guidance at 1
    assert "document" in pipeline.plan(TakeApart(document_id="d")).needs


def test_a_small_picture_is_worked_on_large_and_a_large_one_small():
    assert (sized_plan(0, 0, 320, 180, 1024).ew, sized_plan(0, 0, 320, 180, 1024).eh) == (1024, 576)
    assert (sized_plan(5, 6, 1920, 1080, 1024).ew, sized_plan(5, 6, 1920, 1080, 1024).x) == (1024, 5)


def _scene():
    """A place, a pump, and a man who stands before half of it; the model's layers are a shade off, as a model's are."""
    rng = np.random.default_rng(3)
    place = rng.integers(60, 200, (H, W, 3), np.uint8)
    pic = place.copy()
    pic[60:160, 140:220] = (200, 30, 30)
    pic[30:170, 100:180] = (30, 60, 200)
    whole = np.dstack([pic, np.full((H, W), 255, np.uint8)])

    def layer(box, colour):
        out = np.zeros((H, W, 4), np.uint8)
        out[..., 3] = 5                                                                                  # not quite clear
        l, t, r, b = box
        out[t:b, l:r] = (*colour, 255)
        return out
    return whole, place, [np.dstack([place, np.full((H, W), 255, np.uint8)]), layer((140, 60, 220, 160), (190, 40, 40)), layer((100, 30, 180, 170), (40, 70, 190)), layer((0, 0, 2, 2), (1, 1, 1))]


def test_a_layer_has_the_pictures_pixels_where_it_is_seen_and_the_models_where_it_is_covered():
    whole, place, given = _scene()
    got = take_apart.parts(whole, given)
    assert len(got) == 3                                                                                 # the fourth held nothing
    ground, pump, man = got
    assert tuple(man[100, 150]) == (30, 60, 200, 255) and tuple(pump[100, 205]) == (200, 30, 30, 255)      # what the picture shows
    assert tuple(pump[100, 150]) == (190, 40, 40, 255)                                                   # the half behind him: the model's
    assert np.abs(ground[100, 150, :3].astype(int) - place[100, 150]).max() <= 1 and ground[100, 150, 3] == 255 and man[5, 300, 3] == 0
    assert np.abs(take_apart.together(got) * 255 - whole[..., :3]).mean() < 0.5                          # over each other they are the picture
    cut, x, y = take_apart.boxed(man)
    assert (cut.shape[:2], x, y) == ((140, 80), 100, 30)
    models = take_apart.parts(whole, given, own_pixels=False)
    assert tuple(models[2][100, 150]) == (40, 70, 190, 255)
    holed = whole.copy()
    holed[:, :150, 3] = 0
    assert take_apart.parts(holed, given)[2][100, 120, 3] == 0                                           # a clear part of the picture stays clear


# ---- the whole way ----------------------------------------------------------------------------------------------------------------------
@pytest.fixture
def rig(tmp_path: Path, object_info: dict):
    state = tmp_path / "state"
    fake = FakeComfy(object_info, state / "engine_out")
    port = fake.start()
    for rid in graphs.apart_weights(registry.apart_specs()[0]):
        p = tmp_path / "models" / ROSTER_BY_ID[rid].folder / ROSTER_BY_ID[rid].name
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x" * 16)
    AppState(state).update_settings({"engine": {"port": port, "health_timeout_s": 5, "stall_timeout_s": 5}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}).status_code == 200
        cl.svc, cl.fake = app.state.services, fake                                                        # type: ignore[attr-defined]
        im = Image.effect_noise((W, H), 80).convert("RGB")
        im.save(tmp_path / "p.png")
        cl.picture = cl.svc.catalogue.ingest_file(tmp_path / "p.png", kind="image", suite="generate").id   # type: ignore[attr-defined]
        try:
            yield cl
        finally:
            fake.stop()


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def run(cl, did: str, status="done", **fields):
    jobs = ok(cl.post(f"/documents/{did}/ai", json={"recipe": {"kind": "take_apart", **fields}}))["jobs"]
    t0 = time.time()
    while time.time() - t0 < 30:
        js = [cl.svc.queue.get(j["id"]) for j in jobs]
        if all(j.status in ("done", "failed", "cancelled") for j in js):
            assert all(j.status == status for j in js), [j.error for j in js]
            return js
        time.sleep(0.03)
    raise AssertionError([j.status for j in js])


def test_a_picture_becomes_a_group_of_layers_and_looks_as_before(rig):
    did = ok(rig.post("/documents", json={"from_asset": rig.picture}))["id"]
    before = rig.svc.documents.get(did).flatten()
    [j] = run(rig, did, seeds=[1])
    doc = ok(rig.get(f"/documents/{did}"))
    group = doc["layers"][0]
    assert (group["name"], group["visible"], group["id"]) == ("Taken apart", True, j.result["group"]) and not group["name"].startswith("AI ")   # none of a strip to pick from
    assert [c["name"] for c in group["children"]] == ["Part 3", "Part 2", "Part 1", "Place"] and len(doc["layers"]) == 2
    one, place = group["children"][2], group["children"][3]
    assert (place["x"], place["y"], place["w"], place["h"]) == (0, 0, W, H) and abs(one["x"] - W / 10) <= 2 and abs(one["w"] - W / 5) <= 3 and one["y"] > 0   # each in its own box
    assert one["recipe"]["kind"] == "take_apart" and one["recipe"]["seed"] == 1 and one["recipe"]["job_id"] == j.id
    px = np.asarray(Image.open(io.BytesIO(rig.get(f"/documents/{did}/layers/{one['id']}/pixels").content)))
    src = before[one["y"]:one["y"] + one["h"], one["x"]:one["x"] + one["w"]]
    assert np.array_equal(px[20:-6, 14:-14, :3], src[20:-6, 14:-14, :3])                                  # sharp: the picture's own, but for the edges
    assert (j.result["asked"], j.result["found"]) == (4, 4)


def test_a_second_seed_is_a_second_group_that_waits_and_sees_the_picture_as_it_was(rig):
    did = ok(rig.post("/documents", json={"from_asset": rig.picture}))["id"]
    a, b = run(rig, did, seeds=[1, 2], parts=2)
    doc = ok(rig.get(f"/documents/{did}"))
    assert [(g["name"], g["visible"], len(g.get("children") or [])) for g in doc["layers"]] == [("Taken apart 2", False, 2), ("Taken apart", True, 2), (doc["layers"][2]["name"], True, 0)]
    first, second = (rig.fake.uploaded(n["inputs"]["image"])[-1] for g in rig.fake.prompts[-2:] for n in g["graph"].values() if n["class_type"] == "LoadImage")
    assert np.array_equal(np.asarray(Image.open(io.BytesIO(first))), np.asarray(Image.open(io.BytesIO(second))))
    assert a.result["group"] != b.result["group"]


def test_a_layers_parts_stand_over_that_layer_and_the_place_can_be_left_out(rig):
    did = ok(rig.post("/documents", json={"from_asset": rig.picture}))["id"]
    base = ok(rig.get(f"/documents/{did}"))["layers"][0]["id"]
    run(rig, did, seeds=[1], parts=2)                                                                       # something over it
    run(rig, did, seeds=[1], parts=3, source="active", layer_id=base, keep_place=False)
    layers = ok(rig.get(f"/documents/{did}"))["layers"]
    assert [x["id"] == base for x in layers] == [False, False, True] and [c["name"] for c in layers[1]["children"]] == ["Part 2", "Part 1"]
    [bad] = run(rig, did, status="failed", seeds=[1], source="active", layer_id="gone")
    assert "active layer" in bad.error


def test_nobody_found_is_said(rig):
    did = ok(rig.post("/documents", json={"from_asset": rig.picture}))["id"]
    rig.fake.stand_out = 0
    [j] = run(rig, did, seeds=[1])
    assert j.result["found"] == 1 and any("nothing stood out" in x for x in j.log_tail)
    [bad] = run(rig, did, status="failed", seeds=[1], keep_place=False)
    assert "nothing stood out" in bad.error and len(ok(rig.get(f"/documents/{did}"))["layers"]) == 2


def test_the_capabilities_offer_it_with_its_health(rig):
    caps = ok(rig.get("/capabilities"))["take_apart"]
    m = caps["models"][caps["default"]]
    assert caps["default"] == registry.default_model("take_apart") and m["health"] in ("present", "verified") and m["seconds"] and m["license"] == "apache-2.0" and not m["missing"]
