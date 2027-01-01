"""proto05 (D302): the runs — each press of *Make* read back from its pictures, joined with the one it equals, named, kept in front and taken
off the row; and what the model is told for a name: the name, its picture, or words of one's own, the colours as words."""
from __future__ import annotations

import copy
import sys
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import colour_names, runs  # noqa: E402
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.engine.graphs import inpaint_words, serialize_prompt  # noqa: E402
from loom2.mentions import resolve_mentions  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.origin import JobOrigin  # noqa: E402
from loom2.recipes import Clay, ClayWho, Inpaint, Mention, T2I  # noqa: E402
from loom2.sentences import called, called_alone, renamed, with_looks  # noqa: E402
from loom2.story import StoryStore  # noqa: E402

DEV = "flux2-dev-fp8mixed"
IN = "the place in {pictures}"


@pytest.fixture
def rig(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(state)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}).status_code == 200
        svc, n = app.state.services, [0]

        def picture(recipe: T2I | dict | None = None, making: str | None = "picture", at: str | None = None, surface: str = "sketch", **f):
            n[0] += 1
            p = tmp_path / "p.png"
            Image.new("RGB", (64, 36), (n[0] * 7 % 255, 60, 90)).save(p)
            r = recipe.model_dump() if isinstance(recipe, T2I) else recipe
            a = svc.catalogue.ingest_file(p, kind="image", suite="generate", params={"recipe": r} if r else {}, prompt_text=(r or {}).get("prompt_text"), batch_id=f.pop("batch", None), job_id=f"job_{n[0]}",
                                          origin=JobOrigin(suite="generate", surface=surface, payload={"making": making} if making else {}), created_at=at or f"2026-12-30T10:{n[0]:02d}:00+00:00", **f)
            return a.id
        cl.svc, cl.picture = svc, picture                    # type: ignore[attr-defined]
        yield cl


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def row(cl, kind="picture", **q):
    return ok(cl.get("/board/runs", params={"kind": kind, **q}))


def said(words: str, seeds=(0, 0), **kw) -> T2I:
    return T2I(model_id=DEV, prompt_mode="text", prompt_text=words, seeds=list(seeds), **kw)


# ---- the runs -----------------------------------------------------------------------------------------------------------------------------
def test_every_press_is_one_run_of_its_kind_the_newest_first(rig):
    a, b = rig.picture(said("a street"), batch="bat_1"), rig.picture(said("a street"), batch="bat_1")
    c = rig.picture(said("a man"), "character", batch="bat_2")
    d = rig.picture(said("a street at night"))
    rig.picture(said("from another room"), surface="redo")
    rig.picture(None)                                                                              # painted or brought in: nothing was made
    r = row(rig)
    assert [(x["words"], x["pictures"], x["last"]) for x in r["runs"]] == [("a street at night", [d], "job_4"), ("a street", [b, a], "bat_1")]
    assert r["runs"][1]["picture"] == b and (r["runs"][1]["w"], r["runs"][1]["h"]) == (960, 544) and r["runs"][1]["model_id"] == DEV
    assert [x["pictures"] for x in row(rig, "character")["runs"]] == [[c]] and row(rig, "place")["runs"] == []
    old = rig.picture(said("from before the four kinds"), None)
    assert row(rig)["runs"][0]["pictures"] == [old]
    assert rig.get("/board/runs", params={"kind": "sky"}).status_code == 422
    v = row(rig, limit=1)
    assert len(v["runs"]) == 1 and v["total"] == 3


def test_the_same_again_joins_and_anything_else_is_another_run(rig):
    first = rig.picture(said("a street", (0, 0)))
    rig.picture(said("a street", (0,)))                                                            # one instead of two
    rig.picture(said("a street", (0, 0, 0), count_after={"words": "person"}))
    assert len(row(rig)["runs"]) == 1 and len(row(rig)["runs"][0]["pictures"]) == 3
    assert ok(rig.get(f"/board/runs/{row(rig)['runs'][0]['id']}"))["count"] == 3                       # how many the last press asked for
    others = [said("a street."), said("a street", steps=30), said("a street", width=1024), said("a street", (7,)), said("a street", (8, 8)), said("a street", refs=[{"asset_id": first}]),
              said("a street", mentions=[Mention(name="Bakery", profile_id="p", revision=1)]), said("a street", mentions=[Mention(name="Bakery", profile_id="p", revision=1, called=IN)])]
    for o in others:
        rig.picture(o)
    assert len(row(rig)["runs"]) == 1 + len(others)
    assert runs.key(said("x", mentions=[Mention(name="B", profile_id="p", revision=1)]).model_dump(), "place") == runs.key(said("x", mentions=[Mention(name="B", profile_id="p", revision=4, skipped=2)]).model_dump(), "place")
    assert runs.key(said("x").model_dump(), "place") != runs.key(said("x").model_dump(), "prop")


def test_a_field_added_later_does_not_split_an_old_run():
    old = said("x").model_dump()
    assert runs.key({**old, "something_new": None, "another": False, "more": {"a": None}}, "picture") == runs.key(old, "picture")
    for k in ("clay", "look", "style_without"):
        old.pop(k, None)
    assert runs.key(old, "picture") == runs.key(said("x").model_dump(), "picture")


def test_the_clay_is_drawn_anew_for_every_press_and_still_the_same():
    def with_clay(asset: str, revision: int = 3) -> dict:
        r = said("x").model_dump()
        r["clay"] = {**Clay(asset_id=asset, way="guide").model_dump(), "taken": {"stage_id": "stg_1", "revision": revision}}
        r["refs"] = [{"asset_id": asset, "mention": "clay"}, {"asset_id": "ast_b"}]
        return r
    assert runs.key(with_clay("ast_1"), "picture") == runs.key(with_clay("ast_2"), "picture")
    assert runs.key(with_clay("ast_1"), "picture") != runs.key(with_clay("ast_1", 4), "picture")
    hand = said("x").model_dump()
    hand["clay"] = Clay(asset_id="ast_1", way="guide").model_dump()
    assert runs.key(hand, "picture") != runs.key({**hand, "clay": {**hand["clay"], "asset_id": "ast_2"}}, "picture")


def test_a_run_goes_with_its_last_picture_and_comes_back(rig):
    a, b = rig.picture(said("a street"), batch="bat_1"), rig.picture(said("a street"), batch="bat_1")
    ok(rig.post("/assets/trash", json={"ids": [b]}))
    [r] = row(rig)["runs"]
    assert (r["picture"], r["pictures"], r["thrown"]) == (a, [a], 1)
    ok(rig.post("/assets/trash", json={"ids": [a]}))
    v = row(rig)
    assert v["runs"] == [] and v["thrown"] == 1
    [t] = row(rig, thrown=True)["runs"]
    assert t["picture"] in (a, b) and t["pictures"] == [] and t["thrown"] == 2 and ok(rig.get(f"/board/runs/{t['id']}"))["recipe"]["prompt_text"] == "a street"
    ok(rig.post("/assets/restore", json={"ids": [a]}))
    assert row(rig)["runs"][0]["picture"] == a


def test_named_and_in_front_it_outlives_its_pictures(rig):
    a = rig.picture(said("a street", steps=31))
    rig.picture(said("a man"))
    rid = row(rig)["runs"][1]["id"]
    ok(rig.patch(f"/board/runs/{rid}", json={"name": " Wet street ", "front": True}))
    [f, _] = row(rig)["runs"]
    assert (f["id"], f["name"], f["front"]) == (rid, "Wet street", True)
    ok(rig.post("/assets/trash", json={"ids": [a]}))
    rig.svc.catalogue.purge([a])
    [f, _] = row(rig)["runs"]
    assert f["id"] == rid and f["picture"] is None and f["words"] == "a street"
    m = ok(rig.get(f"/board/runs/{rid}"))
    assert m["recipe"]["steps"] == 31 and m["kind"] == "picture" and m["count"] == 2
    ok(rig.patch(f"/board/runs/{rid}", json={"name": "", "front": False}))                          # nothing holds it any more
    assert [x["words"] for x in row(rig, thrown=True)["runs"]] == ["a man"]
    assert rig.get(f"/board/runs/{rid}").status_code == 404 and rig.patch("/board/runs/run_none", json={"front": True}).status_code == 404
    assert rig.patch(f"/board/runs/{row(rig)['runs'][0]['id']}", json={"recipe": {}}).status_code == 422


def test_taken_off_the_row_its_pictures_stay_and_the_next_press_brings_it_back(rig):
    a = rig.picture(said("a street"))
    rid = row(rig)["runs"][0]["id"]
    ok(rig.patch(f"/board/runs/{rid}", json={"front": True}))
    ok(rig.patch(f"/board/runs/{rid}", json={"off": True}))
    v = row(rig)
    assert v["runs"] == [] and v["off"] == 1 and [x["id"] for x in row(rig, off=True)["runs"]] == [rid] and not row(rig, off=True)["runs"][0]["front"]
    assert ok(rig.get(f"/assets/{a}"))["trashed_at"] is None
    ok(rig.patch(f"/board/runs/{rid}", json={"off": False}))
    assert [x["id"] for x in row(rig)["runs"]] == [rid]
    ok(rig.patch(f"/board/runs/{rid}", json={"off": True}))
    rig.picture(said("a street"), at="2099-01-01T00:00:00+00:00")
    assert [x["id"] for x in row(rig)["runs"]] == [rid] and row(rig)["off"] == 0


def test_the_tree_is_shown_by_what_is_seen(rig):
    rig.picture(T2I(model_id=DEV, prompt_mode="tree", prompt_text="", prompt_json={"scene": "a yard", "subjects": [{"description": "a woman"}, {"description": "a dog"}], "composition": "from afar"}))
    assert row(rig)["runs"][0]["words"] == "a yard; a woman; a dog; from afar"


# ---- what the model is told for a name ------------------------------------------------------------------------------------------------------
@pytest.mark.parametrize("words, told", [
    ("he waits by the @Bakery , smoking", "he waits by the place in image 3 , smoking"),                 # not "the the place"
    ("@Bakery at night", "The place in image 3 at night"),
    ("He waits. @Bakery is behind him", "He waits. The place in image 3 is behind him"),
    ("@Bakery's door", "The place in image 3's door"),
    ("@Bakery Two and @Peter", "@Bakery Two and @Peter".replace("@", "")),
    ("a bakery", "a bakery"),
])
def test_a_place_is_pointed_at_in_its_picture(words, told):
    assert renamed(words, {"Bakery": called(IN, "Bakery", [3]), "Bakery Two": "Bakery Two", "Peter": "Peter"}) == told


def test_without_a_picture_there_is_nothing_to_point_at():
    assert called(IN, "Bakery", []) == "Bakery" and called(IN, "Bakery", [2, 3]) == "the place in images 2 and 3" and called("the old bakery", "Bakery", []) == "the old bakery"
    assert called_alone(IN, "Bakery") == "the place" and called_alone("the old bakery", "Bakery") == "the old bakery" and called_alone("{pictures}", "Bakery") == "Bakery" and called_alone(None, "Bakery") == "Bakery"
    assert with_looks("@Mara's coat", {"Bakery": "x", "Mara": "a courier"}, ["Mara"], {"Mara": "the woman in image 1"}) == "@Mara's coat. The woman in image 1 is a courier."


def cast(rig, **place):
    svc = rig.svc
    peter = ok(rig.post("/story/profiles", json={"name": "Peter", "cls": "character", "appearance": "a stocky man", "colours": [{"hex": "#2F7192", "object": "track suite"}]}))
    entrance = ok(rig.post("/story/profiles", json={"name": "BlockEntrance", "cls": "place"}))
    for p in (peter, entrance):
        ok(rig.post(f"/story/profiles/{p['id']}/versions/v1/add", json={"asset_ids": [rig.picture(None)], "role": "reference"}))
    M = [Mention(profile_id=peter["id"], name="Peter", colours=place.pop("colours", "words")), Mention(profile_id=entrance["id"], name="BlockEntrance", **place)]
    return M, lambda r: resolve_mentions(r, svc.groups, svc.catalogue, 8, StoryStore(svc.ws))


def test_the_name_of_a_place_is_nowhere_in_what_the_model_reads(rig):
    M, resolved = cast(rig, called=IN)
    r = resolved(said("@Peter is waiting by the @BlockEntrance , smoking", mentions=M))
    text, how = serialize_prompt(r)
    assert how == "text" and text == "Peter, a stocky man, steel blue track suite, is waiting by the place in image 2 , smoking. Image 1 shows Peter. Image 2 shows the place."
    assert r.mentions[1].called == IN and "#2F7192" in r.mentions[0].sheet                                   # the sheet is stamped as it is: *made with an older one* compares it
    plain = resolved(said("@Peter is waiting by the @BlockEntrance , smoking", mentions=[m.model_copy(update={"called": None, "colours": "codes"}) for m in M]))
    assert serialize_prompt(plain)[0] == "Peter, a stocky man, #2F7192 track suite, is waiting by the BlockEntrance , smoking. Image 1 shows Peter. Image 2 shows BlockEntrance."
    assert serialize_prompt(resolve_mentions(r, rig.svc.groups, rig.svc.catalogue, 8, StoryStore(rig.svc.ws)))[0] == text


def test_the_words_about_somebody_can_be_left_out_of_one_picture(rig):
    """D311: a long description can pull a picture out of shape; his name and his pictures still go."""
    M, resolved = cast(rig, called=IN)
    r = resolved(said("@Peter is waiting by the @BlockEntrance , smoking", mentions=[M[0].model_copy(update={"unsaid": True}), M[1]]))
    assert serialize_prompt(r)[0] == "Peter is waiting by the place in image 2 , smoking. Image 1 shows Peter. Image 2 shows the place."
    assert r.mentions[0].unsaid and r.mentions[0].sheet is None and len(r.mentions[0].asset_ids) == 1       # no words to be older than
    unnamed = resolved(said("A man waits", mentions=[M[0].model_copy(update={"unsaid": True})]))             # not said in the words: the note beside his picture has none either
    assert "stocky" not in serialize_prompt(unnamed)[0] and "stocky" in serialize_prompt(resolved(said("A man waits", mentions=[M[0]])))[0]
    from loom2.runs import key
    d = said("@Peter waits", mentions=[M[0]]).model_dump(mode="json")
    old = {**d, "mentions": [{k: v for k, v in m.items() if k != "unsaid"} for m in d["mentions"]]}
    assert key(d, "picture") == key(old, "picture") != key({**d, "mentions": [{**d["mentions"][0], "unsaid": True}]}, "picture")


def test_the_same_from_the_fields_in_a_masked_change_and_with_the_clay(rig):
    M, resolved = cast(rig, called="the entrance of the tower block")
    tree = resolved(T2I(model_id=DEV, prompt_mode="tree", prompt_json={"scene": "@BlockEntrance in the rain", "subjects": [{"description": "@Peter, smoking"}]}, mentions=M))
    text, _ = serialize_prompt(tree)
    assert "BlockEntrance" not in text and "The entrance of the tower block in the rain" in text and "steel blue track suite" in text and "#2F7192" not in text
    M[1] = M[1].model_copy(update={"called": IN})
    change = resolved(Inpaint(document_id="doc_1", layer_id="l1", prompt_text="@BlockEntrance behind him", mentions=[M[1]]))
    assert inpaint_words(change, registry.get(DEV)) == "The place in image 2 behind him. Image 2 shows the place."      # the picture itself is image 1
    clay = resolved(said("@Peter waits", mentions=[M[0].model_copy(update={"called": "the man in {pictures}"})], clay=Clay(way="guide", sentence="From left to right: {who}.", who=[ClayWho(name="Peter", turned="behind")])))
    assert "the man in image 1, seen from behind" in serialize_prompt(clay)[0] and "Peter" not in serialize_prompt(clay)[0]


def test_a_colour_is_called_what_somebody_would_call_it():
    assert [colour_names.name_of(c) for c in ("#2f7192", "#FF0000", "#A0A0A0", "#FFFFFF", "#40E0D0", "#8B0000")] == ["steel blue", "bright red", "light grey", "white", "turquoise", "dark red"]
    assert colour_names.in_words("a #C0392B cap, #12345 no") == "a red cap, #12345 no"
    assert all(colour_names.name_of(c) == n for n, c in colour_names.NAMES.items())
