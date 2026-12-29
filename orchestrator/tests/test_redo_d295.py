"""proto05 wave 2, 2e (D295): somebody painted again in the picked keyframes or in the open picture, from their basis pictures; their
outline looked for; and names from the cast in the words of a masked change. Run through the queue against the stand-in engine."""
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
from loom2 import redo  # noqa: E402
from loom2.api import create_app  # noqa: E402
from loom2.cast import CastStore  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.engine import graphs, pipeline  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import Inpaint, Mention, RefImage  # noqa: E402
from loom2.storyboard import BoardStore  # noqa: E402

from fake_comfy import FakeComfy  # noqa: E402
from test_lifecycle import _tree  # noqa: E402

W, H = 320, 180
HIS = (20, 40, 80, 160)
HERS = (100, 40, 160, 160)                                                     # where she stands in every picture here


@pytest.fixture
def rig(tmp_path: Path, object_info: dict):
    state = tmp_path / "state"
    fake = FakeComfy(object_info, state / "engine_out", color=(255, 0, 255, 255))
    port = fake.start()
    _tree(tmp_path / "models")
    for rel in ("sam3/sam3.pt",):
        p = tmp_path / "models" / rel
        p.parent.mkdir(parents=True, exist_ok=True)
        p.write_bytes(b"x" * 16)
    AppState(state).update_settings({"engine": {"port": port, "health_timeout_s": 5, "stall_timeout_s": 5}, "models_root": str(tmp_path / "models"), "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}).status_code == 200
        svc = app.state.services

        def picture(colour="navy", **fields):
            im = Image.new("RGB", (W, H), colour)
            im.paste("yellow", HERS)
            p = tmp_path / "p.png"
            im.save(p)
            return svc.catalogue.ingest_file(p, kind="image", suite="generate", **fields).id
        cl.svc, cl.picture, cl.fake, cl.tmp = svc, picture, fake, tmp_path     # type: ignore[attr-defined]
        try:
            yield cl
        finally:
            fake.stop()


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def outline(box):
    m = np.zeros((H, W), np.uint8)
    l, t, r, b = box
    m[t:b, l:r] = 255
    return m


def done(cl, jobs, status="done"):
    t0 = time.time()
    ids = [j["id"] for j in jobs]
    while time.time() - t0 < 30:
        js = [cl.svc.queue.get(i) for i in ids]
        if all(j is not None and j.status in ("done", "failed", "cancelled") for j in js):
            assert all(j.status == status for j in js), [j.error for j in js]
            return js
        time.sleep(0.03)
    raise AssertionError([j.status for j in js])


def pixels(cl, aid):
    return np.asarray(Image.open(io.BytesIO(cl.get(f"/assets/{aid}/file").content)).convert("RGB"))


def cast_of(cl, n=2, pictures=3, **sheet):
    """Mara with a basis, in `n` keyframes, her outline known in each."""
    p = ok(cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}))
    if sheet:
        p = ok(cl.patch(f"/story/profiles/{p['id']}", json={"versions": [{"id": "v1", **sheet}]}))
    ids = [cl.picture(f"rgb({40 * i + 20},90,90)") for i in range(pictures)]
    ok(cl.put(f"/cast/{p['id']}/versions/v1/basis", json={"basis": [{"asset_id": a} for a in ids]}))
    pics = [cl.picture(c) for c in ("navy", "green", "maroon", "teal")[:n]]
    v = ok(cl.post("/board/keep", json={"ids": pics}))
    store = CastStore(cl.svc.ws)
    for a in pics:
        store.say(cl.svc.catalogue.get(a), p["id"], "v1", outline(HERS))
    return p, ids, pics, v["board"]["order"]


def frames(cl):
    return {k["keyframe"]: k for k in ok(cl.get("/cast"))["keyframes"]}


def test_the_sentence_says_what_there_is_to_say():
    assert redo.images(2, 0) == "" and redo.images(2, 1) == "image 2" and redo.images(2, 3) == "images 2, 3 and 4"
    assert redo.told("{who}: {looks}. As in {pictures}. Same pose.", "Mara", "a red coat.", 2) == "Mara: a red coat. As in images 2 and 3. Same pose."
    assert redo.told("{who}: {looks}. As in {pictures}. Same pose.", "Mara", "", 0) == "Same pose."          # nothing to say: the whole sentence goes
    assert redo.told("Paint {who} there!", "Mara", "", 0) == "Paint Mara there!"


def test_redo_puts_a_new_picture_beside_the_old_one_in_each_keyframe(rig):
    p, basis, pics, kids = cast_of(rig, 3, appearance="a wiry courier", outfit="a red coat")
    other = ok(rig.post("/story/profiles", json={"name": "Joe", "cls": "character"}))
    CastStore(rig.svc.ws).say(rig.svc.catalogue.get(pics[0]), other["id"], "v1", outline((200, 40, 240, 160)))
    body = {"member": p["id"], "keyframes": kids[:2], "settings": {"look_after": False, "expand": 0, "feather": 0, "min_size": 128, "seed": 5}}
    plan = ok(rig.post("/cast/redo/plan", json=body))
    assert [i["why"] for i in plan["items"]] == [None, None] and plan["items"][0]["basis"] == basis and plan["estimate"]["seconds"] > 0
    assert "images 2, 3 and 4" in plan["items"][0]["words"] and "red coat" in plan["items"][0]["words"] and plan["items"][0]["words"].startswith("Mara: ")
    r = ok(rig.post("/cast/redo", json=body))
    assert len(r["jobs"]) == 2 and r["left_out"] == []
    js = done(rig, r["jobs"])
    assert js[0].recipe["prompt_text"] == plan["items"][0]["words"] and js[0].seed == 5                    # what was shown is what ran
    news = [j.result["asset_ids"][0] for j in js]
    at = frames(rig)
    assert [at[k]["picture"] for k in kids] == pics                                                       # the board shows the old ones until the author says so
    assert [[x["picture"] for x in at[k]["redone"].get(p["id"], [])] for k in kids] == [[news[0]], [news[1]], []]
    was, now = pixels(rig, pics[0]), pixels(rig, news[0])
    inside = outline(HERS) > 0
    assert (was[~inside] == now[~inside]).all() and (now[60:140, 110:150] == (255, 0, 255)).all()        # nothing outside the outline is touched
    who = {w["member"]: w for w in ok(rig.get(f"/cast/pictures/{news[0]}"))["who"]}
    mine = who[p["id"]]
    assert mine["how"] == "redone" and mine["version"] == "v1" and mine["older"] == [] and mine["box"] == pytest.approx([100 / W, 40 / H, 160 / W, 160 / H])
    assert who[other["id"]]["how"] == "said" and who[other["id"]]["box"]                                  # everybody else goes along
    e = next(x for x in CastStore(rig.svc.ws).of(rig.svc.catalogue.get(news[0])).people if x.member == p["id"])
    assert e.basis == basis and "red coat" in e.words and e.redone_from == pics[0]
    assert rig.svc.documents.list() == []                                                                 # the working copies are gone
    page = {i["asset"]["id"] for i in ok(rig.get("/board/wall"))["items"]}
    assert set(news) <= page
    one = at[kids[0]]["redone"][p["id"]][0]                                                               # not wanted: no longer offered, still a sketch
    assert one["version"] == "v1" and rig.get(f"/cast/pictures/{one['picture']}/who/{one['who']}/tile").status_code == 200
    ok(rig.patch(f"/cast/pictures/{one['picture']}/who/{one['who']}", json={"offer": False}))
    assert p["id"] not in frames(rig)[kids[0]]["redone"] and news[0] in ok(rig.get(f"/board/keyframes/{kids[0]}"))["sketches"]


def test_the_version_is_the_one_asked_for_and_what_cannot_be_done_says_why(rig):
    p, basis, pics, kids = cast_of(rig, 4)
    ok(rig.post(f"/story/profiles/{p['id']}/versions"))                                                    # v2, now what her name means
    ok(rig.patch(f"/board/keyframes/{kids[1]}", json={"changes": {"cast": {p["id"]: "v2"}}}))
    store = CastStore(rig.svc.ws)
    rec = rig.svc.catalogue.get(pics[2])
    store.set_outline(rec, store.of(rec).people[0].id, None)
    rec = rig.svc.catalogue.get(pics[3])
    store.not_there(rec, store.of(rec).people[0].id)
    ask = lambda **kw: ok(rig.post("/cast/redo/plan", json={"member": p["id"], "keyframes": kids, **kw}))["items"]   # noqa: E731
    assert [(i["version"], i["why"]) for i in ask()] == [("v1", None), ("v2", None), ("v1", "nobody has said where Mara is in it yet"), ("v2", "Mara is not in it")]
    assert [i["version"] for i in ask(version="v2")] == ["v2"] * 4
    assert ask(without=[basis[0]])[0]["basis"] == basis[1:]
    r = rig.post("/cast/redo", json={"member": p["id"], "keyframes": kids[2:]})
    assert r.status_code == 422 and "where Mara is" in r.text and "not in it" in r.text
    r = ok(rig.post("/cast/redo", json={"member": p["id"], "keyframes": kids[1:3], "settings": {"look_after": False}}))
    assert len(r["jobs"]) == 1 and [x["keyframe"] for x in r["left_out"]] == [kids[2]]
    done(rig, r["jobs"])


def test_a_model_takes_only_so_many_and_the_hero_runs_its_own_way(rig):
    p, basis, pics, kids = cast_of(rig, 1, pictures=6)
    hero = registry.hero_model()
    few = ok(rig.post("/cast/redo/plan", json={"member": p["id"], "keyframes": kids}))
    assert (few["items"][0]["basis"], few["items"][0]["no_room"], few["max_refs"]) == (basis[:4], basis[4:], 4)
    many = ok(rig.post("/cast/redo/plan", json={"member": p["id"], "keyframes": kids, "settings": {"model_id": hero}}))
    assert many["items"][0]["basis"] == basis and many["max_refs"] == 10 and many["model_id"] == hero
    [j] = done(rig, ok(rig.post("/cast/redo", json={"member": p["id"], "keyframes": kids, "settings": {"model_id": hero, "look_after": False}}))["jobs"])
    assert j.recipe["mode"] == "fill_hero" and len(j.recipe["refs"]) == 6
    g = rig.fake.prompts[-1]["graph"]
    assert sum(1 for n in g.values() if n["class_type"] == "ReferenceLatent") == 7                       # the picture itself and all six
    # …and the same through Edit's Fill Hero, whose panel names another model: every reference it takes is uploaded (it kept four)
    did = ok(rig.post("/documents", json={"from_asset": pics[0], "name": "x"}))["id"]
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline(HERS).tobytes()))
    r = ok(rig.post(f"/documents/{did}/ai", json={"recipe": {"kind": "inpaint", "mode": "fill_hero", "prompt_text": "x", "seeds": [1], "refs": [{"asset_id": a} for a in basis]}}))
    done(rig, r["jobs"])


def test_several_new_ones_are_pictures_of_their_own_and_the_outline_is_found_again(rig):
    p, basis, pics, kids = cast_of(rig, 1)
    [a, b] = done(rig, ok(rig.post("/cast/redo", json={"member": p["id"], "keyframes": kids, "settings": {"count": 2}, "find": {"grow": 10}}))["jobs"])
    assert a.recipe["document_id"] != b.recipe["document_id"] and a.seed != b.seed
    done(rig, [{"id": a.result["find_job_id"]}, {"id": b.result["find_job_id"]}])
    news = [a.result["asset_ids"][0], b.result["asset_ids"][0]]
    assert {x["picture"] for x in frames(rig)[kids[0]]["redone"][p["id"]]} == set(news)
    seg = rig.svc.queue.get(a.result["find_job_id"])
    assert seg.recipe["mode"] == "box" and seg.recipe["box"] == [90, 30, 170, 170] and seg.result["found"] is True
    box = ok(rig.get(f"/cast/pictures/{news[0]}"))["who"][0]["box"]
    assert box != pytest.approx([100 / W, 40 / H, 160 / W, 160 / H]) and box == pytest.approx([98 / W, 44 / H, 162 / W, 156 / H], abs=0.02)   # the stand-in's: four fifths of the box
    assert rig.svc.documents.list() == []


def test_a_new_page_takes_the_pictures_and_a_keyframe_gone_meanwhile_loses_nothing(rig):
    p, basis, pics, kids = cast_of(rig, 1)
    page = rig.svc.groups.create("Pile").id
    ok(rig.post("/queue/pause"))
    r = ok(rig.post("/cast/redo", json={"member": p["id"], "keyframes": kids, "group_id": page, "settings": {"look_after": False}}))
    BoardStore(rig.svc.ws)._path(kids[0]).unlink()
    ok(rig.post("/queue/unpause"))
    [j] = done(rig, r["jobs"])
    aid = j.result["asset_ids"][0]
    assert rig.svc.groups.parent[("asset", aid)] == page and rig.svc.catalogue.get(aid) is not None


def test_find_them_by_words_or_inside_the_outline_there_is(rig):
    p, basis, pics, kids = cast_of(rig, 2)
    store = CastStore(rig.svc.ws)
    rec = rig.svc.catalogue.get(pics[0])
    ok(rig.patch(f"/cast/pictures/{pics[0]}/who/{store.of(rec).people[0].id}", json={"outline": False}))    # That is not them
    [w] = ok(rig.get(f"/cast/pictures/{pics[0]}"))["who"]
    assert w["box"] is None and not list((rig.svc.ws.path / "cast").glob(f"{pics[0]}*.png"))
    js = done(rig, ok(rig.post("/cast/find", json={"member": p["id"], "keyframes": kids}))["jobs"])
    assert [(j.recipe["mode"], j.recipe.get("text")) for j in js] == [("text", "person"), ("box", "")]
    assert [bool(k["who"][0]["box"]) for k in frames(rig).values()] == [True, True] and rig.svc.documents.list() == []
    # nothing found changes nothing
    before = store.of(rig.svc.catalogue.get(pics[1])).people[0].box
    ok(rig.patch(f"/cast/pictures/{pics[0]}/who/{w['id']}", json={"outline": False}))
    [j] = done(rig, ok(rig.post("/cast/find", json={"member": p["id"], "keyframes": kids[:1], "settings": {"words": "nobody here"}}))["jobs"])
    assert j.result["found"] is False and ok(rig.get(f"/cast/pictures/{pics[0]}"))["who"][0]["box"] is None
    assert store.of(rig.svc.catalogue.get(pics[1])).people[0].box == before
    assert redo.looked_for("", type("M", (), {"cls": "prop", "name": "The pump"})) == "The pump"


def test_a_failed_one_leaves_its_working_copy_only_until_the_next_request(rig):
    p, basis, pics, kids = cast_of(rig, 1)
    ok(rig.post("/queue/pause"))
    [j] = ok(rig.post("/cast/redo", json={"member": p["id"], "keyframes": kids}))["jobs"]
    ok(rig.post(f"/jobs/{j['id']}/cancel"))
    assert len(rig.svc.documents.list()) == 1
    [k] = ok(rig.post("/cast/redo", json={"member": p["id"], "keyframes": kids}))["jobs"]
    assert [d["id"] for d in rig.svc.documents.list()] == [k["recipe"]["document_id"]]


def test_make_this_one_is_a_layer_and_the_save_says_who_it_is(rig):
    p, basis, pics, kids = cast_of(rig, 1, outfit="a red coat")
    ok(rig.post(f"/story/profiles/{p['id']}/versions"))
    did = ok(rig.post("/documents", json={"from_asset": pics[0], "name": "x"}))["id"]
    ask = {"member": p["id"], "version": "v2", "document_id": did, "picture": pics[0], "settings": {"count": 2, "feather": 0, "expand": 0}}
    assert ok(rig.post("/cast/redo/plan", json=ask))["items"][0]["why"] is None              # planned while the author still draws; only a run needs it
    assert "nothing is picked in the picture" in ok(rig.post("/cast/redo", json=ask), 422)["detail"]
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline(HERS).tobytes()))
    js = done(rig, ok(rig.post("/cast/redo", json=ask))["jobs"])
    assert len(js) == 2 and js[0].batch_id == js[1].batch_id and all("asset_ids" not in j.result for j in js)
    saved = ok(rig.post(f"/documents/{did}/flatten", json={"to_catalogue": True}))["asset"]
    [w] = ok(rig.get(f"/cast/pictures/{saved['id']}"))["who"]
    assert (w["how"], w["version"]) == ("redone", "v2") and w["box"] == pytest.approx([100 / W, 40 / H, 160 / W, 160 / H])
    # what the author says afterwards stands at the next save
    joe = ok(rig.post("/story/profiles", json={"name": "Joe", "cls": "character"}))
    CastStore(rig.svc.ws).say(rig.svc.catalogue.get(saved["id"]), joe["id"], "v1", outline(HERS))
    od = rig.svc.documents.get(did)
    od.doc.meta["save_seq"] = (od.doc.meta.get("save_seq") or 0) + 1
    again = ok(rig.post(f"/documents/{did}/flatten", json={"to_catalogue": True}))["asset"]
    assert again["id"] != saved["id"] and [x["member"] for x in ok(rig.get(f"/cast/pictures/{again['id']}"))["who"]] == [joe["id"]]


def test_the_new_place_goes_to_the_one_whose_place_was_not_known(rig):
    """She was only known to be in the picture: made again there she is not a second one; Joe, whose place is known, stays as he is."""
    p, _, pics, _ = cast_of(rig, 1, outfit="a red coat")
    joe = ok(rig.post("/story/profiles", json={"name": "Joe", "cls": "character"}))
    casts, rec = CastStore(rig.svc.ws), rig.svc.catalogue.get(pics[0])
    casts.set_outline(rec, casts.of(rec).people[0].id, None)
    casts.say(rec, joe["id"], "v1", outline(HIS))
    did = ok(rig.post("/documents", json={"from_asset": pics[0], "name": "x"}))["id"]
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline(HERS).tobytes()))
    done(rig, ok(rig.post("/cast/redo", json={"member": p["id"], "document_id": did, "picture": pics[0]}))["jobs"])
    saved = ok(rig.post(f"/documents/{did}/flatten", json={"to_catalogue": True}))["asset"]
    assert [(w["member"], w["how"]) for w in ok(rig.get(f"/cast/pictures/{saved['id']}"))["who"]] == [(joe["id"], "said"), (p["id"], "redone")]


def test_a_name_in_the_words_of_a_masked_change_brings_the_basis(rig):
    p, basis, pics, kids = cast_of(rig, 1, outfit="a red coat")
    did = ok(rig.post("/documents", json={"from_asset": pics[0], "name": "x"}))["id"]
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline(HERS).tobytes()))
    recipe = {"kind": "inpaint", "mode": "fill", "prompt_text": "@Mara, seen from behind", "seeds": [1], "refs": [{"asset_id": pics[0]}],
              "mentions": [{"profile_id": p["id"], "name": "Mara", "without": [basis[1]]}]}
    pv = ok(rig.post("/recipes/preview", json={"recipe": {**recipe, "document_id": did}}))["params"]
    assert pv["refs"] == 3 and pv["words"].startswith("Mara, seen from behind. Image 3 shows Mara") and "red coat" in pv["words"] and "Image 2" not in pv["words"]
    [j] = done(rig, ok(rig.post(f"/documents/{did}/ai", json={"recipe": recipe}))["jobs"])
    assert [r["asset_id"] for r in j.recipe["refs"]] == [pics[0], basis[0], basis[2]] and j.recipe["mentions"][0]["asset_ids"] == [basis[0], basis[2]]
    g = rig.fake.prompts[-1]["graph"]
    assert g["5"]["inputs"]["text"] == pv["words"]
    saved = ok(rig.post(f"/documents/{did}/flatten", json={"to_catalogue": True}))["asset"]
    assert ok(rig.get(f"/cast/pictures/{saved['id']}"))["who"][0]["how"] == "redone"


def test_the_time_counts_the_basis_pictures_and_goes_by_what_was_measured():
    say = lambda refs, history=None, **kw: graphs.doc_estimate_seconds(Inpaint(document_id="d", refs=[RefImage(asset_id=f"a{i}") for i in range(refs)], **kw), "full", history)  # noqa: E731
    est = registry.get(registry.default_model("inpaint")).estimates
    assert say(0)["seconds"] == est.doc_seconds
    three = say(3)
    assert three["seconds"] == round(est.doc_seconds + 12 * est.doc_ref_seconds, 1) and three["refs_seconds"] == round(12 * est.doc_ref_seconds, 1)
    assert say(3, ref_max_px=512)["seconds"] < three["seconds"]
    like = graphs.painted_like(Inpaint(document_id="d", refs=[RefImage(asset_id="a")] * 3))
    ran = [{**like, "wall_s": 50.0}, {**like, "wall_s": 70.0}]
    assert say(3, ran) == {"seconds": 60.0, "source": "measured (2 jobs)"}
    assert say(3, ran[:1]) == three and say(1, ran)["source"] != "measured (2 jobs)" and say(3, ran, max_pixels=262144)["source"] != "measured (2 jobs)"


def test_the_words_without_a_name_are_the_words():
    spec = registry.get(registry.default_model("inpaint"))
    plain = Inpaint(document_id="d", prompt_text=" a lamp @ night ", refs=[RefImage(asset_id="a", note="a lamp")])
    assert graphs.inpaint_words(plain, spec) == "a lamp @ night" and "words" not in pipeline.plan(plain).params
    named = plain.model_copy(update={"mentions": [Mention(group_id="g", name="Mara", revision=1)], "prompt_text": "@Mara"})
    assert graphs.inpaint_words(named, spec) == "Mara"
