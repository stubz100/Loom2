"""proto05 wave 2, 2f (D295): a picture of the clay behind a new picture — as a guide or painted over — and the people in a picture counted."""
from __future__ import annotations

import hashlib
import io
import json
import sys
from pathlib import Path

import pytest
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import clay_picture, count  # noqa: E402
from loom2.cast import CastStore  # noqa: E402
from loom2.engine import graphs  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import CLAY, CLAY_SENTENCES, Clay, ClayWho, CountPeople, RefImage, T2I  # noqa: E402
from loom2.roster import Roster  # noqa: E402

from test_lifecycle import _tree  # noqa: E402
from test_redo_d295 import H, W, cast_of, done, ok, rig  # noqa: E402,F401  (the stand-in engine's project)

DEV = registry.hero_model()
SIZE = {"width": 1280, "height": 720}


def spec_of(f):
    return next(s for s in registry.image_specs() if f(s))


def dev(**kw) -> T2I:
    return T2I(**{"model_id": DEV, "prompt_mode": "text", "turbo": True, "seeds": [7], **SIZE, "prompt_text": "A bookshop at night.", **kw})


def built(r: T2I, tmp_path: Path, **kw):
    files = {x.asset_id: f"{x.asset_id}.png" for x in r.refs}
    return graphs.build_t2i(r, _tree(tmp_path / "models"), 7, "out", files, **kw).graph


# ---- what the model is told -----------------------------------------------------------------------------------------------------------------

def test_the_sentence_names_who_stands_where_only_when_it_is_asked_to():
    who = [ClayWho(name="Mara", turned="behind"), ClayWho(name="Old man", turned="side"), ClayWho(name="the pump")]
    row = "Keep it. From left to right in image 1: {who}."
    assert clay_picture.told(Clay(who=who, sentence=row)) == "Keep it. From left to right in image 1: Mara, seen from behind; Old man, seen from the side; the pump."
    assert clay_picture.told(Clay(sentence=row)) == "Keep it."                  # nobody: the sentence is left out
    # unasked, nobody is named: the words do that, and named twice people were drawn twice (the rig, 2026-12-29)
    assert clay_picture.told(Clay(who=who)) == clay_picture.told(Clay()) == CLAY_SENTENCES["guide"] and clay_picture.told(Clay(way="over", who=who)) == ""
    assert clay_picture.told(Clay(sentence="Just this.", who=who)) == "Just this." and clay_picture.told(Clay(sentence="")) == ""


def test_what_is_drawn_over_it_by_hand_has_a_sentence_of_its_own():
    """4e (D304): the lines with the clay, or alone; the author's own sentence stands whatever is shown, and painted over nothing is said."""
    assert clay_picture.told(Clay(shows="lines")) == CLAY_SENTENCES["lines"] and clay_picture.told(Clay(shows="both")) == CLAY_SENTENCES["both"]
    said = [s for s in CLAY_SENTENCES.values() if s]                                    # painted over and as a hold nothing is said
    assert len(set(said)) == len(said) == len(CLAY_SENTENCES) - 2 and "draw no lines" in CLAY_SENTENCES["lines"] and "draw no lines" in CLAY_SENTENCES["both"]
    # what is drawn is called what the model needs it called: by its record, and only where the clay is shown with it
    named = lambda mid, **kw: clay_picture.told(Clay(**kw), None, registry.get(mid))  # noqa: E731
    dev_, klein = "flux2-dev-fp8mixed", "klein-9b"
    assert named(dev_, shows="both") == CLAY_SENTENCES["both_outline"] and "line" not in CLAY_SENTENCES["both_outline"].replace("outline", "")
    assert named(klein, shows="both") == CLAY_SENTENCES["both"] and named(dev_, shows="lines") == named(klein, shows="lines") == CLAY_SENTENCES["lines"]
    assert named(dev_) == CLAY_SENTENCES["guide"] and named(dev_, shows="both", sentence="Mine.") == "Mine."
    assert clay_picture.told(Clay(shows="lines", sentence="Just this.")) == "Just this." and clay_picture.told(Clay(shows="lines", way="over")) == ""


def test_a_guide_is_the_first_picture_the_model_is_shown(rig):
    p, basis, _, _ = cast_of(rig)
    group = ok(rig.get(f"/story/profiles/{p['id']}"))["versions"][0]["group_id"]
    clay = rig.picture("grey", lineage_kind="clay-view")
    body = {"kind": "t2i", "model_id": DEV, "prompt_mode": "text", "prompt_text": "@Mara waits.", "seeds": [1], "mentions": [{"group_id": group, "name": "Mara", "profile_id": p["id"]}],
            "clay": {"asset_id": clay, "who": [{"name": "Mara", "turned": "front"}]}}
    v = ok(rig.post("/recipes/preview", json={"recipe": body}))
    assert [r["asset_id"] for r in v["ref_list"]] == [clay, *basis] and v["ref_list"][0]["mention"] == CLAY
    assert v["serialized_prompt"].startswith("Image 1 is a rough 3D arrangement") and v["serialized_prompt"].count("Mara waits.") == 1 and "in image 1: Mara" not in v["serialized_prompt"]
    assert v["clay"]["way"] == "guide" and v["serialized_prompt"].startswith(v["clay"]["told"])
    # … also before it is drawn, so that the form tells the truth about the places that are taken and the time
    early = ok(rig.post("/recipes/preview", json={"recipe": {**body, "clay": {"who": []}}}))
    assert early["ref_list"][0]["asset_id"] == "pending" and early["refs"] == 1 + len(basis)
    # made again from its own recipe, the clay is not there twice
    job = done(rig, ok(rig.post("/jobs", json={"recipe": body}))["jobs"])[0]
    again = rig.svc.queue.resolve_mentions(T2I.model_validate(job.recipe))
    assert [r.asset_id for r in again.refs] == [clay, *basis]
    made = rig.svc.catalogue.get(job.result["asset_ids"][0])
    assert made.parents[0] == clay


def test_the_clay_takes_a_place_and_the_names_get_the_rest(rig):
    klein = spec_of(lambda s: s.recipes.t2i and s.inputs.refs_max == 4)
    p, basis, _, _ = cast_of(rig, pictures=4)
    group = ok(rig.get(f"/story/profiles/{p['id']}"))["versions"][0]["group_id"]
    body = {"kind": "t2i", "model_id": klein.id, "prompt_mode": "text", "prompt_text": "@Mara waits.", "mentions": [{"group_id": group, "name": "Mara", "profile_id": p["id"]}]}
    assert ok(rig.post("/recipes/preview", json={"recipe": body}))["refs"] == 4
    v = ok(rig.post("/recipes/preview", json={"recipe": {**body, "clay": {}}}))
    assert [r["asset_id"] for r in v["ref_list"]] == ["pending", *basis[:3]] and v["mentions"][0]["skipped"] == 1 and v["refs_dropped"] == 0


# ---- the graphs, held against the trial's (D293) ------------------------------------------------------------------------------------------------

def test_a_guide_is_the_trials_request_for_way_c(tmp_path):
    basis = [RefImage(asset_id=f"b{i}", note=f"picture {i}") for i in range(3)]
    lead = clay_picture.told(Clay())
    trial = dev(prompt_text=f"{lead} A bookshop at night.", refs=[RefImage(asset_id="clay"), *basis])
    ours = clay_picture.with_clay(dev(refs=basis, clay=Clay(asset_id="clay")))
    assert built(trial, tmp_path) == built(ours, tmp_path)


def test_painted_over_starts_from_the_clay(tmp_path):
    g = built(dev(clay=Clay(asset_id="clay", way="over", strength=0.85), refs=[RefImage(asset_id="b0")]), tmp_path, clay_name="clay.png")
    assert g["8"] == {"class_type": "VAEEncode", "inputs": {"pixels": ["100", 0], "vae": g["10"]["inputs"]["vae"]}} and g["100"]["inputs"]["image"] == "clay.png"
    assert g["9"]["inputs"]["denoise"] == 0.85 and g["5"]["inputs"]["text"] == "A bookshop at night."
    assert sum(n["class_type"] == "ReferenceLatent" for n in g.values()) == 1          # the basis goes with it, the clay picture is not shown as well
    with pytest.raises(graphs.CompileError, match="not uploaded"):
        built(dev(clay=Clay(way="over")), tmp_path)


def test_what_the_basis_pictures_show_is_said_with_a_guide_and_not_when_painted_over():
    """Wording test on the card (11-the-cast.md): said when painted over, one picture of three came as three panels; unsaid, three of three were whole."""
    refs = [RefImage(asset_id="b0", note="Mara, seen from the front", mention="grp"), RefImage(asset_id="b1", note="the lamp")]
    said = lambda clay: graphs.serialize_prompt(dev(clay=clay, refs=refs))[0]
    assert all("Image 1 shows Mara, seen from the front. Image 2 shows the lamp." in said(c) for c in (None, Clay(), Clay(way="over", say_pictures=True)))
    assert all("Image " not in said(c).split("night.")[1] for c in (Clay(way="over"), Clay(say_pictures=False)))


@pytest.mark.parametrize("steps,strength", [(8, 0.85), (8, 0.9), (20, 0.85), (20, 0.3), (8, 1.0)])
def test_on_flux2s_own_schedule_the_last_steps_run(tmp_path, steps, strength):
    g = built(dev(turbo=False, steps=steps, scheduler="flux2", clay=Clay(asset_id="c", way="over", strength=strength)), tmp_path, clay_name="c.png")
    whole, cut = g["15"]["inputs"]["steps"], g.get("17", {"inputs": {"step": 0}})["inputs"]["step"]
    assert whole == int(steps / strength) and whole - cut == steps                      # as KSampler counts them
    assert g["9"]["inputs"]["sigmas"] == (["17", 1] if cut else ["15", 0])


def test_a_new_picture_without_clay_is_what_it_was(tmp_path):
    g = built(dev(), tmp_path)
    assert g["9"]["inputs"]["denoise"] == 1.0 and "100" not in g and g["8"]["class_type"] != "VAEEncode"
    f = built(dev(turbo=False, scheduler="flux2"), tmp_path)
    assert "17" not in f and f["9"]["inputs"]["sigmas"] == ["15", 0]


def test_the_sentence_leads_a_prompt_in_json_too():
    r = T2I(model_id=DEV, prompt_mode="json", prompt_json={"scene": "a bookshop"}, clay=Clay(sentence="Keep the clay."))
    text, mode = graphs.serialize_prompt(r)
    assert mode == "json" and list(json.loads(text).items())[0] == ("arrangement", "Keep the clay.")


# ---- what cannot be done ------------------------------------------------------------------------------------------------------------------------

def test_a_model_that_cannot_be_given_it_says_why(rig):
    clay = rig.picture("grey")
    distilled = spec_of(lambda s: s.recipes.t2i and s.inputs.refs_max and not s.recipes.i2i)
    blind = spec_of(lambda s: s.recipes.t2i and not s.inputs.refs_max and s.recipes.i2i)
    for spec, way, why in ((distilled, "over", "cannot start from a picture"), (blind, "guide", "takes no pictures beside the words")):
        r = {"kind": "t2i", "model_id": spec.id, "prompt_mode": "text", "prompt_text": "x", "clay": {"asset_id": clay, "way": way}}
        for url in ("/recipes/preview", "/jobs"):
            got = rig.post(url, json={"recipe": r})
            assert got.status_code == 422 and why in got.text, (spec.id, url, got.text)
    assert not rig.svc.queue.jobs


def test_a_picture_needs_the_clay_it_names(rig):
    r = {"kind": "t2i", "model_id": DEV, "prompt_mode": "text", "prompt_text": "x", "clay": {}}
    assert "not been drawn yet" in rig.post("/jobs", json={"recipe": r}).text
    assert "draw it again" in rig.post("/jobs", json={"recipe": {**r, "clay": {"asset_id": "ast_gone"}}}).text
    assert not rig.svc.queue.jobs


def test_the_clay_is_brought_to_the_pictures_own_size(rig):
    clay = rig.picture("grey")                                                       # 320 × 180
    r = {"kind": "t2i", "model_id": DEV, "prompt_mode": "text", "prompt_text": "x", "width": 512, "height": 512, "seeds": [3], "clay": {"asset_id": clay, "way": "over"}}
    done(rig, ok(rig.post("/jobs", json={"recipe": r}))["jobs"])
    sent = list((rig.svc.ws.temp_dir / "refs").glob("loom2clay-*.png"))
    assert len(sent) == 1 and Image.open(sent[0]).size == (512, 512)


# ---- the clay picture kept ------------------------------------------------------------------------------------------------------------------------

def blob(cl, colour="#a08060", size=(64, 36)) -> str:
    buf = io.BytesIO()
    Image.new("RGB", size, colour).save(buf, "PNG")
    sha = hashlib.sha256(buf.getvalue()).hexdigest()
    ok(cl.put(f"/blobs/{sha}", content=buf.getvalue()))
    return sha


def test_the_same_clay_picture_is_kept_once(rig):
    body = {"blob": blob(rig), "taken": {"stage_id": "stg_x", "camera_id": "cam_1", "frame": 12}, "who": [{"name": "Mara", "turned": "side"}], "name": "Shop"}
    a, b = ok(rig.post("/clay/pictures", json=body)), ok(rig.post("/clay/pictures", json=body))
    assert a["id"] == b["id"] and a["lineage_kind"] == "clay-view" and a["params"]["taken"]["frame"] == 12 and a["params"]["who"][0]["turned"] == "side"
    assert a["id"] not in {x["id"] for x in ok(rig.get("/board/wall"))["items"]}         # it is a working picture, not a sketch
    ok(rig.post("/assets/trash", json={"ids": [a["id"]]}))                              # in the trash: drawn again it is a new one
    c = ok(rig.post("/clay/pictures", json=body))
    assert c["id"] != a["id"] and c["sha256"] == a["sha256"]
    assert rig.post("/clay/pictures", json={**body, "blob": "0" * 64}).status_code == 422


def test_a_sketch_says_that_it_is_one(rig):
    r = ok(rig.post("/clay/pictures", json={"blob": blob(rig), "taken": {"stage_id": "stg_y"}, "shows": "lines", "name": "Sketch"}))
    assert r["params"].get("shows") == "lines" or r["params"]["taken"]["stage_id"] == "stg_x"           # the very same picture is kept once
    assert rig.post("/clay/pictures", json={"blob": blob(rig), "taken": {}, "shows": "pencil"}).status_code == 422


# ---- the people counted ----------------------------------------------------------------------------------------------------------------------------

def test_figures_leave_out_the_small_ones():
    b = lambda x, h: {"x": x, "y": 0, "width": 10, "height": h}                         # noqa: E731
    assert count.figures([[b(50, 100), b(0, 90), b(70, 12)]], 100, 200, 0.2) == [[0.0, 0.0, 0.1, 0.45], [0.5, 0.0, 0.6, 0.5]]
    assert len(count.figures([[b(50, 100), b(70, 12)]], 100, 200, 0.0)) == 2 and count.figures([], 10, 10, 0.2) == [] and count.figures([[]], 10, 10, 0.2) == []


def test_somebody_there_twice_is_noted_until_the_author_says_it_is_right(rig):
    p, _, pics, _ = cast_of(rig, n=3)
    nobody = rig.picture("olive")
    rig.fake.figures = [1, 2, 3, 4]
    job = done(rig, ok(rig.post("/jobs", json={"recipe": {"kind": "count_people", "pictures": [*pics, nobody]}}))["jobs"])[0]
    assert job.result["counts"] == {pics[0]: 1, pics[1]: 2, pics[2]: 3, nobody: 4}
    c = ok(rig.get("/cast/counts"))["counts"]
    assert [(c[a]["n"], c[a]["named"], c[a]["more"]) for a in (*pics, nobody)] == [(1, 1, False), (2, 1, True), (3, 1, True), (4, 0, False)]   # nobody named: a number, no note
    v = ok(rig.patch(f"/cast/pictures/{pics[1]}/counted", json={"right": True}))
    assert v["counted"]["right"] and not v["counted"]["more"] and [w["member"] for w in v["who"]] == [p["id"]]
    assert ok(rig.patch(f"/cast/pictures/{pics[1]}/counted", json={"right": False}))["counted"]["more"]
    assert rig.patch(f"/cast/pictures/{rig.picture('pink')}/counted", json={"right": True}).status_code == 422


def test_a_prop_that_is_named_is_not_a_person(rig):
    p, _, pics, _ = cast_of(rig, n=1)
    lamp = ok(rig.post("/story/profiles", json={"name": "Lamp", "cls": "prop"}))
    CastStore(rig.svc.ws).say(rig.svc.catalogue.get(pics[0]), lamp["id"], "v1")
    done(rig, ok(rig.post("/jobs", json={"recipe": {"kind": "count_people", "pictures": pics}}))["jobs"])       # the stand-in finds 2
    assert ok(rig.get(f"/cast/pictures/{pics[0]}"))["counted"] == {"n": 2, "words": "person", "named": 1, "right": False, "more": True}


def test_new_pictures_are_counted_together_when_the_last_is_done(rig):
    rig.fake.figures = [3]
    r = {"kind": "t2i", "model_id": DEV, "prompt_mode": "text", "prompt_text": "x", "width": 256, "height": 256, "seeds": [1, 2, 3], "count_after": {"least": 0.3}}
    made = done(rig, ok(rig.post("/jobs", json={"recipe": r}))["jobs"])
    pics = {a for j in made for a in j.result["asset_ids"]}
    after = [j for j in rig.svc.queue.jobs.values() if j.kind == "count_people"]
    assert len(after) == 1 and set(after[0].recipe["pictures"]) == pics and after[0].recipe["least"] == 0.3
    done(rig, [{"id": after[0].id}])
    assert {k: v["n"] for k, v in ok(rig.get("/cast/counts"))["counts"].items()} == dict.fromkeys(pics, 3)


def test_the_count_words_are_the_authors(tmp_path, object_info):
    from loom2.engine.contract import check_graph
    p = tmp_path / "models" / "sam3" / "sam3.pt"
    p.parent.mkdir(parents=True)
    p.write_bytes(b"x" * 16)
    c = graphs.build_count(CountPeople(pictures=["a", "b"], words="horse", most=3, threshold=0.4), Roster(tmp_path / "models").scan(), ["a.png", "b.png"])
    assert c.graph["2"]["inputs"]["text"] == "horse:3" and c.graph["s1"]["inputs"]["threshold"] == 0.4 and [k for k in c.graph if k.startswith("d")] == ["d0", "d1"]
    assert not [x for x in check_graph(object_info, c.graph) if "sam3.pt" not in x and ".png" not in x]
    assert not any("{who}" in s for s in CLAY_SENTENCES.values())
