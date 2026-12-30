"""proto05 wave 2, 2g (D295): the look — its words, pictures and LoRA files in a new picture, its grade over the board, which look a keyframe
has and what its picture was made with, and keyframes made again in their look."""
from __future__ import annotations

import hashlib
import io
import json
import sys
import zipfile
from pathlib import Path

import numpy as np
import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import look, look_redo  # noqa: E402
from loom2.cast import CastStore  # noqa: E402
from loom2.compose import ADJUSTMENTS, srgb_delta  # noqa: E402
from loom2.engine import graphs  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import LOOK, LOOK_SENTENCE, T2I  # noqa: E402
from loom2.story import GradeStep, StoryStyle  # noqa: E402

from fake_comfy import list_loras  # noqa: E402
from test_lifecycle import _tree  # noqa: E402
from test_redo_d295 import cast_of, done, ok, rig  # noqa: E402,F401  (the stand-in engine's project)

DEV = registry.hero_model()
KLEIN = next(s.id for s in registry.image_specs() if s.recipes.t2i and s.inputs.refs_max == 4)
BARE = next(s.id for s in registry.image_specs() if s.recipes.t2i and s.inputs.refs_max == 0)
GRADE = [{"type": "exposure", "params": {"exposure": -0.4, "offset": 0.0, "gamma": 1.0}}, {"type": "color_balance", "params": {"shadows": [0, 5, 25], "midtones": [0, 0, 0], "highlights": [18, 6, -12]}, "opacity": 0.8},
         {"type": "hue_saturation", "params": {"hue": 0, "saturation": -20, "lightness": 0}, "on": False}, {"type": "curves", "params": {"rgb": [[0, 0], [64, 48], [190, 205], [255, 255]], "interp": "spline"}}]


def a_look(cl, pictures=0, words="ink and wash", board=True, **more):
    v = ok(cl.post("/looks", json={"name": more.pop("name", "Night")}))
    s = v["looks"][-1]
    pics = [cl.picture(f"rgb(20,{60 * i + 20},120)") for i in range(pictures)]
    ok(cl.patch(f"/looks/{s['id']}", json={"words": words, "pictures": pics, "shown": True, **more}))
    if board:
        ok(cl.put("/looks/board", json={"look": s["id"]}))
    return s["id"], pics


def lora(cl, rel="mine/light.safetensors"):
    p = cl.tmp / "models" / "loras" / rel
    p.parent.mkdir(parents=True, exist_ok=True)
    p.write_bytes(b"x" * 16)
    cl.svc.roster.scan()
    list_loras(cl.fake.object_info, cl.tmp / "models")
    return f"file:{rel}"


def preview(cl, **r):
    return ok(cl.post("/recipes/preview", json={"recipe": {"kind": "t2i", "model_id": DEV, "prompt_mode": "text", "prompt_text": "A bookshop.", "seeds": [1], **r}}))


# ---- without a look nothing changes (mark 1) -------------------------------------------------------------------------------------------------------

TREE = {"scene": "a bookshop at night", "subjects": [{"description": "a wiry courier", "action": "waits"}], "style": "film still", "lighting": "one lamp"}
REFS = [{"asset_id": "a1", "note": "Mara, seen from the front"}, {"asset_id": "a2"}]
MARA = [{"group_id": "g1", "name": "Mara", "revision": 1, "asset_ids": ["a1"], "profile_id": "p1", "version": "v1", "sheet": "a wiry courier", "in_words": True}]
# the engine's whole request as it was before 2g (read at b8fabcb6)
BEFORE = [
    ("66de8ab9636ec1d1", {"model_id": DEV, "prompt_mode": "text", "prompt_text": "A bookshop at night."}),
    ("76f89398d6b0bf07", {"model_id": DEV, "prompt_mode": "text", "prompt_text": "@Mara waits.", "refs": REFS, "mentions": MARA, "style_id": "s", "style_text": "ink and wash", "turbo": True}),
    ("2e474a418e453b27", {"model_id": DEV, "prompt_mode": "json", "prompt_json": TREE, "refs": REFS, "style_id": "s", "style_text": "ink and wash"}),
    ("1084a61f1aa2db77", {"model_id": "klein-9b", "prompt_mode": "tree", "prompt_json": TREE, "refs": REFS, "style_id": "s", "style_text": "ink and wash"}),
    ("51e3fb844f496300", {"model_id": "klein-9b", "prompt_mode": "text", "prompt_text": "@Mara waits", "refs": REFS, "mentions": MARA}),
    ("b29fc0db03b748d7", {"model_id": DEV, "prompt_mode": "text", "prompt_text": "@Mara waits.", "refs": [{"asset_id": "c", "mention": "clay"}, *REFS], "mentions": MARA, "clay": {"asset_id": "c"},
                          "style_id": "s", "style_text": "ink"}),
]


@pytest.mark.parametrize(("was", "fields"), BEFORE, ids=[f"{i}" for i in range(len(BEFORE))])
def test_without_a_looks_pictures_the_request_is_what_it_was(tmp_path, was, fields):
    r = T2I(**{"width": 1280, "height": 720, "seeds": [7], **fields})
    g = graphs.build_t2i(r, _tree(tmp_path / "models"), 7, "out", {x.asset_id: f"{x.asset_id}.png" for x in r.refs}).graph
    assert hashlib.sha256(json.dumps(g, sort_keys=True).encode()).hexdigest()[:16] == was


# ---- what goes into a new picture ------------------------------------------------------------------------------------------------------------------

def test_a_look_brings_its_words_its_pictures_last_and_its_lora_files(rig):
    mine = lora(rig)
    sid, pics = a_look(rig, 2, loras=[{"model_id": mine, "strength": 0.7}])
    hand = rig.picture("white")
    v = preview(rig, style_id=sid, refs=[{"asset_id": hand, "note": "the shop"}])
    assert [r["asset_id"] for r in v["ref_list"]] == [hand, *pics] and [r["mention"] for r in v["ref_list"]] == [None, LOOK, LOOK]
    assert v["serialized_prompt"] == "A bookshop. ink and wash. Image 1 shows the shop. " + LOOK_SENTENCE.replace("{pictures}", "images 2 and 3")
    assert v["look"]["pictures"] == pics and v["look"]["loras"] == [{"model_id": mine, "strength": 0.7}] and [x["model_id"] for x in v["loras"]] == [mine]
    v = preview(rig, style_id=sid, prompt_mode="json", prompt_json=TREE)                               # a JSON prompt says it in a field of its own
    tree = json.loads(v["serialized_prompt"])
    assert tree["look"] == LOOK_SENTENCE.replace("{pictures}", "images 1 and 2") and tree["style"] == "film still, ink and wash"
    j = done(rig, ok(rig.post("/jobs", json={"recipe": {"kind": "t2i", "model_id": DEV, "prompt_mode": "text", "prompt_text": "A bookshop.", "seeds": [1], "style_id": sid}}))["jobs"])[0]
    assert j.recipe["style_text"] == "ink and wash" and j.recipe["look"]["name"] == "Night" and [r["asset_id"] for r in j.recipe["refs"]] == pics
    # run again as it was: with what it had, whatever the look says now
    ok(rig.patch(f"/looks/{sid}", json={"words": "oil", "pictures": []}))
    again = preview(rig, **{k: x for k, x in j.recipe.items() if k != "seeds"})
    assert "ink and wash" in again["serialized_prompt"] and [r["asset_id"] for r in again["ref_list"]] == pics
    # read again (the making bar sends no `style_text`): nothing of the old one stays behind
    fresh = preview(rig, **{**j.recipe, "style_text": None})
    assert "oil" in fresh["serialized_prompt"] and fresh["ref_list"] == [] and [x["model_id"] for x in fresh["loras"]] == [mine]
    ok(rig.patch(f"/looks/{sid}", json={"loras": []}))
    assert preview(rig, **{**j.recipe, "style_text": None})["loras"] == []


def test_each_part_can_be_left_out(rig):
    sid, pics = a_look(rig, 1, loras=[{"model_id": lora(rig)}])
    say = lambda *parts: preview(rig, style_id=sid, style_without=list(parts))                           # noqa: E731
    assert "ink and wash" not in say("words")["serialized_prompt"] and len(say("words")["ref_list"]) == 1
    v = say("pictures")
    assert v["ref_list"] == [] and v["serialized_prompt"] == "A bookshop. ink and wash" and len(v["loras"]) == 1
    assert say("loras")["loras"] == [] and preview(rig)["serialized_prompt"] == "A bookshop." == say("words", "pictures", "loras")["serialized_prompt"]
    ok(rig.patch(f"/looks/{sid}", json={"sentence": "Light as in {pictures}. Grain."}))                   # the author's sentence; without a picture it says nothing
    assert say()["serialized_prompt"].endswith("Light as in image 1. Grain.") and "Grain" not in say("pictures")["serialized_prompt"]
    v = ok(rig.patch(f"/looks/{sid}", json={"propose_sentence": True}))
    assert v["looks"][0]["sentence"] == LOOK_SENTENCE and not v["looks"][0]["own_sentence"]


def test_its_pictures_go_to_the_models_only_when_the_author_says_so(rig):
    """D297: a model takes the place in them along with the light, so they stay on the look's page until it is switched on."""
    pic, basis = rig.picture(), rig.picture("green")
    s = ok(rig.post("/looks", json={"name": "Night"}))["looks"][0]
    v = ok(rig.patch(f"/looks/{s['id']}", json={"words": "ink and wash", "pictures": [pic]}))
    assert v["looks"][0]["shown"] is False and [p["asset_id"] for p in v["looks"][0]["pictures"]] == [pic]
    r = preview(rig, style_id=s["id"], refs=[{"asset_id": basis}])
    assert [x["asset_id"] for x in r["ref_list"]] == [basis] and "ink and wash" in json.dumps(r) and not r.get("look")
    kid = ok(rig.post("/board/keep", json={"ids": [basis], "after": None, "first": False, "again": False}))["board"]["order"][0]
    one = ok(rig.post("/looks/redo/plan", json={"keyframes": [kid]}))["items"][0]
    assert one["why"] is None and one["pictures"] == [] and "ink and wash" in one["told"] and "nothing else from there" not in one["told"]
    v = ok(rig.patch(f"/looks/{s['id']}", json={"shown": True}))
    r = preview(rig, style_id=s["id"], refs=[{"asset_id": basis}])
    assert v["looks"][0]["shown"] and [x["asset_id"] for x in r["ref_list"]] == [basis, pic]
    assert ok(rig.post("/looks/redo/plan", json={"keyframes": [kid]}))["items"][0]["pictures"] == [pic]


def test_its_pictures_keep_their_places_and_what_cannot_go_says_why(rig):
    p, basis, _, _ = cast_of(rig)
    sid, pics = a_look(rig, 2, loras=[{"model_id": "krea2-lora-neondrip"}])
    group = ok(rig.get(f"/story/profiles/{p['id']}"))["versions"][0]["group_id"]
    named = {"prompt_text": "@Mara waits.", "mentions": [{"group_id": group, "name": "Mara", "profile_id": p["id"]}], "style_id": sid}
    v = preview(rig, model_id=KLEIN, **named)                                                             # four places: two of Mara, two of the look
    assert [r["asset_id"] for r in v["ref_list"]] == [*basis[:2], *pics] and v["mentions"][0]["skipped"] == 1 and v["refs_dropped"] == 0
    assert [x["model_id"] for x in v["look"]["loras_out"]] == ["krea2-lora-neondrip"] and "trained for" in v["look"]["loras_out"][0]["why"]
    clay = rig.picture("grey")
    v = preview(rig, model_id=KLEIN, clay={"asset_id": clay}, **named)                                    # with a guide in front one of hers fits
    assert [r["asset_id"] for r in v["ref_list"]] == [clay, basis[0], *pics]
    hand = [{"asset_id": rig.picture(f"rgb({i},1,1)")} for i in (5, 6, 7)]                                # what was given by hand goes before the look
    v = preview(rig, model_id=KLEIN, refs=hand, style_id=sid)
    assert v["look"]["pictures"] == pics[:1] and v["look"]["no_room"] == pics[1:] and v["refs_dropped"] == 0
    v = preview(rig, model_id=KLEIN, refs=[{"asset_id": pics[0]}], style_id=sid)                          # given already: not twice
    assert [r["asset_id"] for r in v["ref_list"]] == pics and v["look"]["given"] == pics[:1]
    ok(rig.post("/assets/trash", json={"ids": pics[:1]}))
    assert [r["asset_id"] for r in preview(rig, style_id=sid)["ref_list"]] == pics[1:]
    s = StoryStyle(name="x", pictures=pics, shown=True)
    r = look.resolve(T2I(model_id=BARE, prompt_mode="text", prompt_text="x", style_id=s.id), s, registry.get(BARE), rig.svc.catalogue, rig.svc.roster)
    assert r.refs == [] and "takes no pictures" in r.look.why and look.state({**r.model_dump(), "kind": "t2i"}, s, pics[1:]) == "this"   # it could not: not older


def test_a_lora_file_that_is_in_a_slot_already_goes_in_once(rig):
    mine = lora(rig)
    sid, _ = a_look(rig, loras=[{"model_id": mine, "strength": 0.4}])
    v = preview(rig, style_id=sid, loras=[{"model_id": mine, "strength": 0.9}])
    assert [(x["model_id"], x["strength"]) for x in v["loras"]] == [(mine, 0.9)] and v["look"]["loras"] == [] and v["look"]["loras_out"][0]["why"] == "in a slot already"


# ---- the looks -------------------------------------------------------------------------------------------------------------------------------------

def test_looks_are_todays_styles_with_more_in_them(rig):
    ok(rig.put("/story/world", json={"revision": 0, "styles": [{"id": "ink", "name": "Ink", "fragment": "ink and wash"}], "default_style": "ink"}))
    v = ok(rig.get("/looks"))
    assert [(x["id"], x["words"], x["pictures"], x["grade_key"]) for x in v["looks"]] == [("ink", "ink and wash", [], "")] and v["board"] == "ink"
    pic = rig.picture()
    v = ok(rig.patch("/looks/ink", json={"pictures": [pic, pic], "grade": GRADE}))
    assert [p["asset_id"] for p in v["looks"][0]["pictures"]] == [pic] and v["looks"][0]["grade_key"]
    w = ok(rig.get("/story/world"))                                                                        # today's version saves its styles whole: nothing is lost
    w["styles"][0]["fragment"] = "ink"
    ok(rig.put("/story/world", json=w))
    v = ok(rig.get("/looks"))
    assert v["looks"][0]["words"] == "ink" and len(v["looks"][0]["grade"]) == 4 and v["looks"][0]["pictures"][0]["asset_id"] == pic
    v = ok(rig.post("/looks", json={"name": "Ink by day", "copy_of": "ink"}))
    assert len(v["looks"]) == 2 and v["looks"][1]["pictures"] == v["looks"][0]["pictures"] and v["looks"][1]["id"] != "ink" and v["board"] == "ink"
    assert rig.post("/looks", json={"name": "ink"}).status_code == 422 and rig.patch("/looks/ink", json={"pictures": ["ast_no"]}).status_code == 422
    p = rig.tmp / "m.png"
    Image.new("RGB", (64, 64)).save(p)
    other = rig.svc.catalogue.ingest_file(p, kind="document-render").id                                   # only what a model can be shown: a mask or a render would sit in it unseen
    assert rig.patch("/looks/ink", json={"pictures": [pic, other]}).status_code == 422
    assert rig.patch("/looks/nope", json={"words": "x"}).status_code == 404 and rig.put("/looks/board", json={"look": "nope"}).status_code == 404
    v = ok(rig.delete("/looks/ink"))
    assert v["board"] is None and [x["name"] for x in v["looks"]] == ["Ink by day"] and rig.svc.catalogue.get(pic) is not None
    assert ok(rig.put("/looks/board", json={"look": v["looks"][0]["id"]}))["board"] == v["looks"][0]["id"]


def test_the_first_look_is_the_boards_and_a_keyframe_may_have_another_or_none(rig):
    a, b, c = rig.picture("navy"), rig.picture("green"), rig.picture("teal")
    kids = ok(rig.post("/board/keep", json={"ids": [a, b, c]}))["board"]["order"]
    sid = ok(rig.post("/looks", json={"name": "Night"}))["looks"][0]["id"]
    day = ok(rig.post("/looks", json={"name": "Day"}))["looks"][1]["id"]
    ok(rig.patch(f"/board/keyframes/{kids[1]}", json={"changes": {"look": day}}))
    ok(rig.patch(f"/board/keyframes/{kids[2]}", json={"changes": {"look": "none"}}))
    v = ok(rig.get("/looks"))
    assert v["board"] == sid and [k["look"] for k in v["keyframes"]] == [sid, day, None] and [k["asked"] for k in v["keyframes"]] == [None, day, "none"]
    ok(rig.delete(f"/looks/{day}"))
    assert [k["look"] for k in ok(rig.get("/looks"))["keyframes"]] == [sid, sid, None]                    # a deleted one: the board's again


def test_what_a_keyframes_picture_was_made_with(rig):
    sid, pics = a_look(rig, 1)
    j = done(rig, ok(rig.post("/jobs", json={"recipe": {"kind": "t2i", "model_id": DEV, "prompt_mode": "text", "prompt_text": "A bookshop.", "seeds": [1], "style_id": sid}}))["jobs"])[0]
    made = j.result["asset_ids"][0]
    p = rig.tmp / "later.png"
    Image.new("RGB", (32, 32)).save(p)
    later = rig.svc.catalogue.ingest_file(p, kind="image", suite="edit", parents=[made], params={"recipe": {"kind": "inpaint"}}).id    # changed since: followed back
    ok(rig.post("/board/keep", json={"ids": [made, later, rig.picture()]}))
    states = lambda: [k["made"] for k in ok(rig.get("/looks"))["keyframes"]]                              # noqa: E731
    assert states() == ["this", "this", "without"] and ok(rig.get("/looks"))["keyframes"][0]["made_name"] == "Night"
    for change, back in ({"words": "oil"}, {"words": "ink and wash"}), ({"pictures": []}, {"pictures": pics}), ({"shown": False}, {"shown": True}), ({"sentence": "Like {pictures}."}, {"propose_sentence": True}), \
            ({"loras": [{"model_id": lora(rig)}]}, {"loras": []}):
        ok(rig.patch(f"/looks/{sid}", json=change))
        assert states() == ["older", "older", "without"], change
        ok(rig.patch(f"/looks/{sid}", json=back))
        assert states()[0] == "this", back
    ok(rig.patch(f"/looks/{sid}", json={"grade": GRADE}))                                                 # the grade is over the board: nothing gets older by it
    assert states()[0] == "this"
    other, _ = a_look(rig, name="Day", words="noon")
    assert states()[:2] == ["other", "other"]


# ---- the grade ----------------------------------------------------------------------------------------------------------------------------------------

def photo(seed=3, w=640, h=360):
    """Something like a photograph: soft light, colours, a little grain."""
    rng = np.random.default_rng(seed)
    y, x = np.mgrid[0:h, 0:w] / np.array([h, w]).reshape(2, 1, 1)
    im = np.stack([0.5 + 0.4 * np.sin(5 * x + 2 * y), 0.45 + 0.35 * np.cos(4 * y - x), 0.4 + 0.3 * np.sin(3 * x * y + 1)], -1) + rng.normal(0, 0.012, (h, w, 1))
    return Image.fromarray((np.clip(im, 0, 1) * 255).astype(np.uint8))


def test_the_grade_is_the_same_on_the_board_on_paper_and_as_layers(rig):
    """Mark 4: less than 1 of 255 on average between any two of them."""
    p = rig.tmp / "photo.png"
    photo().save(p)
    aid = rig.svc.catalogue.make_thumbs(rig.svc.catalogue.ingest_file(p, kind="image", suite="generate")).id
    kid = ok(rig.post("/board/keep", json={"ids": [aid]}))["board"]["order"][0]
    sid, _ = a_look(rig, grade=GRADE)
    key = ok(rig.get("/looks"))["looks"][0]["grade_key"]
    r = rig.get(f"/looks/{sid}/graded/{aid}/512?v={key}")
    board = Image.open(io.BytesIO(r.content)).convert("RGB")
    assert r.headers["cache-control"].endswith("immutable") and board.size == (512, 288)
    doc = ok(rig.post("/documents", json={"name": "photo", "from_asset": aid}))
    od = rig.svc.documents.get(doc["id"])
    from loom2.documents import AdjustmentLayer
    for g in GRADE:                                                                                       # each new layer goes on top
        if g.get("on", True):
            od.doc.layers.insert(0, AdjustmentLayer(type=g["type"], params=g["params"], opacity=g.get("opacity", 1.0)))
    layers = Image.fromarray(od.flatten()[..., :3])
    at = lambda im: np.asarray(im.resize((512, 288), Image.Resampling.LANCZOS))                           # noqa: E731
    z = zipfile.ZipFile(io.BytesIO(rig.post("/board/print", json={"as_pages": True, "columns": 1, "margin_mm": 0, "dpi": 72, "paper": "A4"}).content))
    page = Image.open(io.BytesIO(z.read(z.namelist()[0]))).convert("RGB")
    plain = Image.open(io.BytesIO(zipfile.ZipFile(io.BytesIO(rig.post("/board/print", json={"as_pages": True, "columns": 1, "margin_mm": 0, "dpi": 72, "grade": False}).content)).read("board 01.png"))).convert("RGB")
    differs = np.argwhere(np.abs(np.asarray(page).astype(int) - np.asarray(plain)).sum(-1) > 0)
    (t, l), (b, r_) = differs.min(0) - 1, differs.max(0) + 2                                               # where the picture is on the page, its thin edge with it
    paper = page.crop((l, t, r_, b))
    assert paper.size == (842, 474)
    want = np.asarray(layers.resize(paper.size, Image.Resampling.LANCZOS))
    a, c = srgb_delta(np.asarray(board), at(layers)), srgb_delta(np.asarray(paper)[2:-2, 2:-2], want[2:-2, 2:-2])
    assert a["mean"] < 1 and c["mean"] < 1, (a, c)
    whole = Image.open(io.BytesIO(rig.get(f"/looks/{sid}/graded/{aid}/0").content))
    assert (np.asarray(whole.convert("RGB")) == np.asarray(layers)).all()                                  # the whole picture: the very same
    assert srgb_delta(np.asarray(layers), np.asarray(photo()))["mean"] > 5                                 # and it is seen at all
    assert (np.asarray(Image.open(rig.svc.catalogue.abs_path(rig.svc.catalogue.get(aid)))) == np.asarray(photo())).all()   # the picture itself is untouched
    ok(rig.patch(f"/board/keyframes/{kid}", json={"changes": {"look": "none"}}))
    again = zipfile.ZipFile(io.BytesIO(rig.post("/board/print", json={"as_pages": True, "columns": 1, "margin_mm": 0, "dpi": 72}).content))
    assert (np.asarray(Image.open(io.BytesIO(again.read("board 01.png"))).convert("RGB")) == np.asarray(plain)).all()      # a keyframe without a look has no grade
    ok(rig.patch(f"/board/keyframes/{kid}", json={"changes": {"look": None, "graded": [aid]}}))
    third = zipfile.ZipFile(io.BytesIO(rig.post("/board/print", json={"as_pages": True, "columns": 1, "margin_mm": 0, "dpi": 72}).content))
    assert (np.asarray(Image.open(io.BytesIO(third.read("board 01.png"))).convert("RGB")) == np.asarray(plain)).all()      # a picture with the grade in it already gets none


def test_every_adjustment_can_be_in_a_grade_and_a_broken_one_is_refused(rig):
    steps = GradeStep.model_fields["type"].annotation.__args__
    assert set(steps) == set(ADJUSTMENTS)
    img = photo(w=64, h=36)
    assert look.graded(img, []) is img and look.grade_key([]) == "" == look.grade_key([GradeStep(type="invert", on=False)])
    assert (np.asarray(look.graded(img, [GradeStep(type="invert")])) == 255 - np.asarray(img)).all()
    assert look.grade_key([GradeStep(type="invert")]) != look.grade_key([GradeStep(type="invert", opacity=0.5)])
    clear = Image.new("RGBA", (8, 8), (10, 20, 30, 0))
    assert look.graded(clear, [GradeStep(type="invert")]).mode == "RGBA"
    sid, _ = a_look(rig)
    r = rig.patch(f"/looks/{sid}", json={"grade": [{"type": "exposure", "params": {"exposure": "a lot"}, "on": False}]})
    assert r.status_code == 422 and "cannot be drawn" in r.text and ok(rig.get("/looks"))["looks"][0]["grade"] == []


# ---- made again in its look --------------------------------------------------------------------------------------------------------------------------

def test_redo_in_this_look_offers_a_new_picture_beside_the_old_one(rig):
    p, _, pics, kids = cast_of(rig, 3)
    sid, seen = a_look(rig, 1)
    ok(rig.patch(f"/board/keyframes/{kids[2]}", json={"changes": {"look": "none"}}))
    body = {"keyframes": kids, "settings": {"seed": 5, "count": 2}}
    plan = ok(rig.post("/looks/redo/plan", json=body))
    assert [i["why"] for i in plan["items"]] == [None, None, "it has no look"] and plan["model_id"] == DEV and plan["estimate"]["seconds"] > 0
    one = plan["items"][0]
    assert one["pictures"] == seen and one["told"].startswith("Make image 1 again") and one["told"].endswith(LOOK_SENTENCE.replace("{pictures}", "image 2")) and "ink and wash" in one["told"]
    assert (one["w"], one["h"]) == (320, 180)
    r = ok(rig.post("/looks/redo", json=body))
    assert len(r["jobs"]) == 4 and [x["keyframe"] for x in r["left_out"]] == [kids[2]]
    js = done(rig, r["jobs"])
    assert [j.seed for j in js] == [5, 6, 5, 6] and [x["asset_id"] for x in js[0].recipe["refs"]] == [pics[0], *seen]
    made = [j.result["asset_ids"][0] for j in js]
    v = ok(rig.get("/looks"))["keyframes"]
    new = lambda k: [x["picture"] for x in k["redone"]]  # noqa: E731
    assert [k["picture"] for k in v] == pics and new(v[0]) == [made[1], made[0]] and new(v[1]) == [made[3], made[2]] and new(v[2]) == []
    assert {x["look"] for k in v for x in k["redone"]} == {sid}
    ok(rig.patch(f"/board/keyframes/{kids[0]}", json={"changes": {"passed": [made[1]]}}))                # not wanted: no longer offered, still a sketch
    k = ok(rig.get(f"/board/keyframes/{kids[0]}"))
    assert ok(rig.get("/looks"))["keyframes"][0]["redone"] == [{"picture": made[0], "look": sid}] and made[1] in k["sketches"]
    ok(rig.patch(f"/board/keyframes/{kids[0]}", json={"changes": {"picture": made[0]}}))                  # Use it
    now = ok(rig.get("/looks"))["keyframes"][0]
    assert now["made"] == "this" and now["redone"] == [] and pics[0] in ok(rig.get(f"/board/keyframes/{kids[0]}"))["sketches"]
    again = ok(rig.post("/looks/redo/plan", json={"keyframes": [kids[2]], "look": sid}))["items"][0]     # asked for by name, whatever it has
    assert again["why"] is None and again["look"] == sid


def test_who_is_in_it_goes_along_when_the_size_stays(rig, monkeypatch):
    p, _, pics, kids = cast_of(rig, 1)
    a_look(rig)
    j = done(rig, ok(rig.post("/looks/redo", json={"keyframes": kids}))["jobs"])[0]
    rec = rig.svc.catalogue.get(j.result["asset_ids"][0])
    old = rig.svc.catalogue.get(pics[0])
    cast = CastStore(rig.svc.ws)
    if (rec.w, rec.h) == (old.w, old.h):
        assert [e.member for e in cast.of(rec).people] == [p["id"]] and cast.of(rec).people[0].box
    else:
        assert cast.of(rec).people == []
    assert look_redo.size_of(1280, 720, 1_048_576) == (1280, 720) and look_redo.size_of(3840, 2160, 1_048_576) == (1365, 768)


def test_a_look_with_nothing_in_it_and_a_model_that_takes_no_pictures(rig):
    _, _, _, kids = cast_of(rig, 1)
    sid, _ = a_look(rig, words="")
    r = rig.post("/looks/redo", json={"keyframes": kids})
    assert r.status_code == 422 and "nothing of Night goes into it" in r.text
    assert ok(rig.post("/looks/redo/plan", json={"keyframes": kids, "settings": {"model_id": BARE}}))["model_id"] == DEV
    ok(rig.patch(f"/looks/{sid}", json={"words": "ink"}))
    told = ok(rig.post("/looks/redo/plan", json={"keyframes": kids, "settings": {"sentence": "Again. It shows {words}. Go.", "without": ["pictures"]}}))["items"][0]["told"]
    assert told == "Again. Go. ink"                                                                        # its picture has no words: that sentence goes
