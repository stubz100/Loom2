"""proto05 wave 2, 2a (D295): the cast — a version's basis, who is in a picture, *made with an older one*, somebody cut out of a picture into
the cast, and a later save of a picture taking all of it along."""
from __future__ import annotations

import io
import sys
from pathlib import Path

import numpy as np
import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import cast  # noqa: E402
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.engine.graphs import serialize_prompt  # noqa: E402
from loom2.mentions import resolve_mentions  # noqa: E402
from loom2.recipes import Inpaint, T2I, Mention  # noqa: E402
from loom2.sentences import names_in, with_looks  # noqa: E402
from loom2.story import StoryStore  # noqa: E402

W, H = 320, 180


@pytest.fixture
def rig(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(state)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}).status_code == 200
        svc = app.state.services

        def picture(colour="navy", figure=None, **fields):
            im = Image.new("RGB", (W, H), colour)
            if figure:
                im.paste("yellow", figure)
            p = tmp_path / "p.png"
            im.save(p)
            return svc.catalogue.ingest_file(p, kind="image", suite="generate", **fields).id
        cl.svc, cl.picture, cl.tmp = svc, picture, tmp_path                    # type: ignore[attr-defined]
        yield cl


def ok(r, code=200):
    assert r.status_code == code, r.text
    return r.json()


def outline(box):
    m = np.zeros((H, W), np.uint8)
    l, t, r, b = box
    m[t:b, l:r] = 255
    return m


def opened(cl, aid, box=None):
    d = ok(cl.post("/documents", json={"from_asset": aid, "name": "x"}))
    if box:
        ok(cl.put(f"/documents/{d['id']}/selection?w={W}&h={H}", content=outline(box).tobytes()))
    return d["id"]


def member(cl, name="Mara", cls="character", **sheet):
    return ok(cl.post("/story/profiles", json={"name": name, "cls": cls, **sheet}))


def made_with(cl, p, colour="grey", **m):
    """A picture as a job leaves it: the recipe's names resolved and stamped."""
    svc = cl.svc
    r = resolve_mentions(T2I(prompt_mode="text", prompt_text=f"@{p['name']} walks", mentions=[Mention(profile_id=p["id"], name=p["name"], **m)]),
                         svc.groups, svc.catalogue, 8, StoryStore(svc.ws))
    return cl.picture(colour, params={"recipe": r.model_dump()}), r


def who(cl, aid):
    return ok(cl.get(f"/cast/pictures/{aid}"))["who"]


def test_cutting_somebody_out_makes_a_member_with_a_first_basis_picture(rig):
    aid = rig.picture(figure=(100, 40, 160, 160))
    did = opened(rig, aid, (100, 40, 160, 160))
    r = ok(rig.post("/cast/cut", json={"picture": aid, "document_id": did, "shows": "front", "ground": "#c8c8c8", "margin_pct": 10,
                                       "to": {"kind": "new", "name": "Mara", "cls": "character"}}))
    a, p = r["asset"], r["profile"]
    assert (a["w"], a["h"]) == (60 + 24, 120 + 24) and a["lineage_kind"] == "cast-cut" and a["parents"] == [aid]
    im = Image.open(io.BytesIO(rig.get(f"/assets/{a['id']}/file").content)).convert("RGB")
    assert im.getpixel((2, 2)) == (0xC8, 0xC8, 0xC8) and im.getpixel((40, 70)) == (255, 255, 0)
    v = p["versions"][0]
    assert v["basis"] == [{"asset_id": a["id"], "shows": "front", "cut_from": aid}] and v["hero_asset_id"] == a["id"]
    assert rig.svc.groups.parent[("asset", a["id"])] == v["group_id"]                              # it lives with her in the Bin
    [w] = who(rig, aid)
    assert (w["member"], w["version"], w["how"], w["older"]) == (p["id"], "v1", "said", []) and w["id"] == r["who"]
    assert w["box"] == pytest.approx([100 / W, 40 / H, 160 / W, 160 / H])
    page = ok(rig.get("/board/wall"))["items"]
    assert aid in {i["asset"]["id"] for i in page} and a["id"] not in {i["asset"]["id"] for i in page}   # a cut-out is the cast's, not a sketch


def test_a_cut_can_keep_its_surroundings_stand_on_nothing_and_ends_at_the_pictures_edge(rig):
    aid = rig.picture(figure=(0, 40, 60, 180))
    did = opened(rig, aid, (0, 40, 60, 180))
    to = {"kind": "new", "name": "Joe", "cls": "character"}
    around = ok(rig.post("/cast/cut", json={"picture": aid, "document_id": did, "surroundings": True, "margin_pct": 50, "to": to}))["asset"]
    assert (around["w"], around["h"]) == (60 + 70, H)                                              # nothing is invented past the picture
    im = Image.open(io.BytesIO(rig.get(f"/assets/{around['id']}/file").content))
    assert im.mode == "RGB" and im.getpixel((100, 100)) == (0, 0, 128)
    alone = ok(rig.post("/cast/cut", json={"picture": aid, "document_id": did, "ground": None, "margin_pct": 0, "to": {**to, "name": "Joe 2"}}))["asset"]
    im = Image.open(io.BytesIO(rig.get(f"/assets/{alone['id']}/file").content))
    assert im.mode == "RGBA" and im.size == (60, 140)


def test_a_cut_is_refused_before_anything_is_made(rig):
    aid = rig.picture()
    did = opened(rig, aid)
    n = rig.svc.catalogue.count()
    new = {"kind": "new", "name": "Mara", "cls": "character"}
    assert "nothing is selected" in rig.post("/cast/cut", json={"picture": aid, "document_id": did, "to": new}).text
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline((0, 0, 0, 0)).tobytes()))
    assert rig.post("/cast/cut", json={"picture": aid, "document_id": did, "to": new}).status_code == 422
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline((10, 10, 50, 50)).tobytes()))
    assert rig.post("/cast/cut", json={"picture": aid, "document_id": did, "to": {**new, "name": "  "}}).status_code == 422
    assert rig.post("/cast/cut", json={"picture": aid, "document_id": did, "to": {"kind": "member", "member": "prf_none"}}).status_code == 404
    assert rig.svc.catalogue.count() == n and not ok(rig.get("/cast"))["members"]


def test_the_basis_is_what_a_name_brings_in_its_order_with_what_each_shows(rig):
    p = member(rig, appearance="a young woman in a yellow raincoat")
    pics = [rig.picture(c) for c in ("red", "green", "blue")]
    ok(rig.post(f"/story/profiles/{p['id']}/versions/v1/add", json={"asset_ids": pics, "role": "reference"}))
    _, r = made_with(rig, p)
    assert [x.asset_id for x in r.refs] == pics                                                    # no basis yet: her reference pictures, as before
    v = ok(rig.get("/cast"))["members"][0]["versions"][0]
    assert v["chosen"] is False and [b["asset_id"] for b in v["basis"]] == pics
    other = rig.picture("white")                                                                  # from anywhere; it stays where it is
    ok(rig.put(f"/cast/{p['id']}/versions/v1/basis", json={"basis": [{"asset_id": other, "shows": "back"}, {"asset_id": pics[2], "shows": "her torn sleeve"}]}))
    assert rig.svc.groups.parent.get(("asset", other)) is None
    _, r = made_with(rig, p)
    assert [x.asset_id for x in r.refs] == [other, pics[2]]
    assert [x.note for x in r.refs] == ["Mara, seen from behind", "Mara, her torn sleeve"]                 # 2f: how she looks is said once, in the words
    assert r.mentions[0].in_words and serialize_prompt(r)[0].startswith("Mara, a young woman in a yellow raincoat, walks")
    _, r = made_with(rig, p, without=[other])
    assert [x.asset_id for x in r.refs] == [pics[2]] and r.mentions[0].without == [other]
    ok(rig.put(f"/cast/{p['id']}/versions/v1/basis", json={"basis": None}))
    assert [x.asset_id for x in made_with(rig, p)[1].refs] == pics


@pytest.mark.parametrize("words, told", [
    ("On the left @Mara reads", "On the left @Mara, a wiry courier, reads"),
    ("@Mara, soaked, waits for @Mara", "@Mara, a wiry courier, soaked, waits for @Mara"),                 # once, however often she is named
    ("the lamp falls on @Mara.", "the lamp falls on @Mara, a wiry courier."),
    ("a street, @Mara", "a street, @Mara, a wiry courier"),
    ("@Mara's coat on @Mara", "@Mara's coat on @Mara, a wiry courier"),                                  # behind the name, never inside "Mara's"
    ("@Mara's coat on a chair", "@Mara's coat on a chair. Mara is a wiry courier."),
    ("@Mara Vey and @Mara", "@Mara Vey, an old man, and @Mara, a wiry courier"),                         # one name begins the other
    ("nobody is here", "nobody is here"),
])
def test_how_they_look_is_said_once_behind_their_name(words, told):
    looks = {"Mara": "Mara, a wiry courier.", "Mara Vey": "an old man"}
    assert with_looks(words, looks, list(looks)) == told
    assert with_looks(words, {}, list(looks)) == words and with_looks(words, {"Mara": " ."}, ["Mara"]) == words


def test_a_name_in_the_words_is_only_that_name():
    assert names_in("@Mara Vey and @Marabou", ["Mara", "Mara Vey"]) == {"Mara Vey"} and names_in("@Mara", []) == set()


def test_where_the_words_do_not_name_them_the_pictures_say_how_they_look(rig):
    """2f moved the look into the words of a new picture; a change, and somebody the words leave out, keep it beside their pictures."""
    p = member(rig, appearance="a young woman in a yellow raincoat")
    ok(rig.post(f"/story/profiles/{p['id']}/versions/v1/add", json={"asset_ids": [rig.picture()], "role": "reference"}))
    m = {"mentions": [Mention(profile_id=p["id"], name="Mara")]}
    told = lambda r: resolve_mentions(r, rig.svc.groups, rig.svc.catalogue, 8, StoryStore(rig.svc.ws))
    for r in (T2I(prompt_mode="text", prompt_text="an empty street", **m), Inpaint(prompt_text="@Mara walks", **m)):
        r = told(r)
        assert r.refs[0].note == "Mara, a young woman in a yellow raincoat" and not r.mentions[0].in_words
    r = told(T2I(prompt_mode="text", prompt_text="@Mara walks", **m))
    assert Mention.model_validate({k: v for k, v in r.mentions[0].model_dump().items() if k != "in_words"}).in_words is False   # an older picture's recipe reads as it was


def test_a_basis_refuses_what_is_no_picture_twice_the_same_a_final_version_and_a_stale_page(rig):
    p = member(rig)
    a = rig.picture()
    url = f"/cast/{p['id']}/versions/v1/basis"
    assert rig.put(url, json={"basis": [{"asset_id": "ast_none"}]}).status_code == 422
    assert rig.put(url, json={"basis": [{"asset_id": a}, {"asset_id": a}]}).status_code == 422
    now = ok(rig.put(url, json={"basis": [{"asset_id": a}], "revision": p["revision"]}))
    assert rig.put(url, json={"basis": [], "revision": p["revision"]}).status_code == 409
    ok(rig.post("/assets/trash", json={"ids": [a]}))
    assert ok(rig.get("/cast"))["members"][0]["versions"][0]["basis"][0]["state"] == "trashed"
    assert made_with(rig, p)[1].refs == []                                                         # what is in the trash is not shown to a model
    ok(rig.put(url, json={"basis": [{"asset_id": a, "shows": "face"}], "revision": now["revision"]}))   # and may stay on the list
    ok(rig.post("/assets/restore", json={"ids": [a]}))
    ok(rig.post(f"/story/profiles/{p['id']}/versions/v1/add", json={"asset_ids": [a], "role": "hero"}))
    ok(rig.post(f"/story/profiles/{p['id']}/versions/v1/lock"))
    assert rig.put(url, json={"basis": []}).status_code == 423
    assert ok(rig.post(f"/story/profiles/{p['id']}/versions"))["versions"][1]["basis"][0]["asset_id"] == a   # the next version starts with it


def test_made_with_an_older_one(rig):
    p = member(rig, appearance="a young woman")
    a, b = rig.picture("red"), rig.picture("green")
    url = f"/cast/{p['id']}/versions/v1/basis"
    ok(rig.put(url, json={"basis": [{"asset_id": a, "shows": "face"}]}))
    pic, _ = made_with(rig, p)
    [k] = ok(rig.post("/board/keep", json={"ids": [pic]}))["keyframes"]

    def mark():
        [f] = ok(rig.get("/cast"))["keyframes"]
        [w] = f["who"]
        return w["older"], w["left"]
    assert mark() == ([], False) and who(rig, pic)[0]["how"] == "made"                              # known from its recipe, nothing written
    assert not (Path(rig.svc.ws.path) / "cast").exists()
    ok(rig.put(url, json={"basis": [{"asset_id": a, "shows": "face"}, {"asset_id": b, "shows": "back"}]}))
    assert mark() == ([], False)                                                                   # one more side of her marks nothing
    ok(rig.put(url, json={"basis": [{"asset_id": b, "shows": "back"}]}))
    assert mark() == (["basis"], False)
    e = who(rig, pic)[0]["id"]
    ok(rig.patch(f"/cast/pictures/{pic}/who/{e}?keyframe={k['id']}", json={"leave": True}))
    assert mark() == ([], True)
    ok(rig.patch(f"/story/profiles/{p['id']}", json={"versions": [{"id": "v1", "appearance": "a young woman, a scar"}]}))
    assert mark() == (["basis", "words"], False)                                                   # left as it was, not as it is now
    ok(rig.post(f"/story/profiles/{p['id']}/versions"))
    assert mark() == (["basis", "words"], False)                                                   # a new version alone changes nothing here
    ok(rig.patch(f"/board/keyframes/{k['id']}", json={"changes": {"cast": {p["id"]: "v2"}}}))
    assert mark() == (["version"], False)
    ok(rig.patch(f"/cast/pictures/{pic}/who/{e}", json={"leave": False}))
    assert mark() == (["version"], False)


def test_saying_who_somebody_is(rig):
    aid = rig.picture()
    mara, joe = member(rig), member(rig, "Joe")
    did = opened(rig, aid, (10, 10, 60, 170))
    url = f"/cast/pictures/{aid}/who"
    [w] = ok(rig.post(url, json={"member": mara["id"]}))["who"]
    assert w["box"] is None                                                                        # she is in it; where, nobody said
    [w2] = ok(rig.post(url, json={"member": mara["id"], "document_id": did}))["who"]
    assert w2["id"] == w["id"] and w2["box"] is not None                                           # the same Mara, with her outline
    m = rig.get(f"{url}/{w['id']}/outline")
    assert np.array_equal(np.frombuffer(m.content, np.uint8).reshape(H, W), outline((10, 10, 60, 170)))
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline((200, 10, 260, 170)).tobytes()))
    assert len(ok(rig.post(url, json={"member": mara["id"], "document_id": did}))["who"]) == 2      # she can stand there twice
    ok(rig.put(f"/documents/{did}/selection?w={W}&h={H}", content=outline((198, 10, 260, 172)).tobytes()))
    ws = ok(rig.post(url, json={"member": joe["id"], "document_id": did}))["who"]
    assert [x["member"] for x in ws] == [mara["id"], joe["id"]]                                     # no: that one is Joe
    t = rig.get(f"{url}/{w['id']}/tile?h=200&aspect=0.8")
    assert Image.open(io.BytesIO(t.content)).size == (160, 200)
    ok(rig.delete(f"{url}/{w['id']}"))
    assert [x["member"] for x in who(rig, aid)] == [joe["id"]] and rig.get(f"{url}/{w['id']}/outline").status_code == 404
    assert len(list((Path(rig.svc.ws.path) / "cast").glob("*.png"))) == 1
    small = ok(rig.post("/documents", json={"w": 100, "h": 100, "name": "y"}))["id"]
    ok(rig.put(f"/documents/{small}/selection?w=100&h=100", content=bytes([255]) * 10000))
    assert "save it first" in rig.post(url, json={"member": joe["id"], "document_id": small}).text


def test_a_later_save_takes_who_is_in_it_along(rig):
    aid = rig.picture()
    p = member(rig)
    did = opened(rig, aid, (10, 10, 60, 170))
    ok(rig.post(f"/cast/pictures/{aid}/who", json={"member": p["id"], "document_id": did}))
    second = ok(rig.post(f"/documents/{did}/flatten", json={"to_catalogue": True}))["asset"]["id"]
    third = ok(rig.post(f"/documents/{did}/flatten", json={"to_catalogue": True, "reuse_unchanged": False}))["asset"]["id"]
    assert second != third
    for x in (second, third):
        [w] = who(rig, x)
        assert w["member"] == p["id"] and w["box"] and rig.get(f"/cast/pictures/{x}/who/{w['id']}/outline").status_code == 200
    ok(rig.post("/assets/trash", json={"ids": [third]}))
    ok(rig.post("/assets/purge", json={"ids": [third]}))
    assert not list((Path(rig.svc.ws.path) / "cast").glob(f"{third}*")) and who(rig, second)


def test_a_new_version_out_of_a_picture_keeps_what_the_author_says_stays_true(rig):
    face, coat = rig.picture("red"), rig.picture("green")
    p = member(rig, appearance="a young woman")
    ok(rig.put(f"/cast/{p['id']}/versions/v1/basis", json={"basis": [{"asset_id": face, "shows": "face"}, {"asset_id": coat, "shows": "front"}]}))
    aid = rig.picture(figure=(50, 20, 110, 160))
    did = opened(rig, aid, (50, 20, 110, 160))
    r = ok(rig.post("/cast/cut", json={"picture": aid, "document_id": did, "shows": "front", "to": {"kind": "version", "member": p["id"], "label": "raincoat", "keep": [face]}}))
    old, new = r["profile"]["versions"]
    assert (new["id"], new["label"], r["profile"]["current"]) == ("v2", "raincoat", "v2")
    assert [b["asset_id"] for b in new["basis"]] == [r["asset"]["id"], face] and [b["asset_id"] for b in old["basis"]] == [face, coat]
    assert who(rig, aid)[0]["version"] == "v2" and new["appearance"] == "a young woman"
    more = ok(rig.post("/cast/cut", json={"picture": aid, "who": r["who"], "shows": "face", "to": {"kind": "member", "member": p["id"], "version": "v1"}, "say": False}))
    assert [b["asset_id"] for b in more["profile"]["versions"][0]["basis"]] == [face, coat, more["asset"]["id"]] and who(rig, aid)[0]["version"] == "v2"


def test_a_picture_made_from_the_basis_is_marked_in_it_and_a_deleted_member_is_nowhere(rig):
    a = rig.picture("red")
    p = member(rig)
    ok(rig.put(f"/cast/{p['id']}/versions/v1/basis", json={"basis": [{"asset_id": a}]}))
    pic, _ = made_with(rig, p)
    ok(rig.put(f"/cast/{p['id']}/versions/v1/basis", json={"basis": [{"asset_id": a}, {"asset_id": pic}]}))
    assert [b["copy_of_basis"] for b in ok(rig.get("/cast"))["members"][0]["versions"][0]["basis"]] == [False, True]
    ok(rig.post("/board/keep", json={"ids": [pic]}))
    assert ok(rig.get("/cast"))["keyframes"][0]["who"]
    ok(rig.delete(f"/story/profiles/{p['id']}"))
    c = ok(rig.get("/cast"))
    assert not c["members"] and not c["keyframes"][0]["who"]


def test_members_made_again_take_the_place_of_the_old_ones(rig):
    svc = rig.svc
    old, new = (svc.catalogue.get(rig.picture(c)) for c in ("red", "green"))
    st = cast.CastStore(svc.ws)
    _, mara = st.say(old, "prf_m", "v1", outline((10, 10, 60, 170)))
    _, joe = st.say(old, "prf_j", "v1", outline((200, 10, 260, 170)))
    again = cast.InPicture(id=mara.id, member="prf_m", version="v2", how="redone", basis=["ast_x"], words="w")
    c = st.carry(old, new, [(again, outline((12, 10, 66, 172)))])
    assert {(e.member, e.version, e.how, e.redone_from) for e in c.people} == {("prf_j", "v1", "said", None), ("prf_m", "v2", "redone", old.id)}
    assert st.outline(new.id, joe.id) is not None and next(e for e in c.people if e.member == "prf_m").box == [12, 10, 66, 172]


def test_the_view_has_the_words_field_by_field(rig):
    """2b: what the sheet at the right of the Cast shows and writes, and the page a mention names."""
    p = member(rig, appearance="a young woman")
    ok(rig.patch(f"/story/profiles/{p['id']}", json={"versions": [{"id": "v1", "outfit": "a raincoat", "marks": "a scar", "colours": [{"hex": "#141414", "object": "raincoat"}, {"hex": "", "object": ""}]}]}))
    [m] = ok(rig.get("/cast"))["members"]
    [v] = m["versions"]
    assert (v["appearance"], v["outfit"], v["marks"], len(v["colours"])) == ("a young woman", "a raincoat", "a scar", 2)
    assert "#141414 raincoat" in v["words"] and m["voice_id"] is None and v["height_m"] is None
    assert v["group"] == p["versions"][0]["group_id"]


def test_a_member_without_a_basis_is_known_by_a_picture_of_its_clay(rig):
    """3d (D300): the list of the cast has no empty boxes where the clay has a picture; the first of the basis goes before it."""
    p = member(rig, name="Bookshop", cls="place", appearance="an old bookshop")
    shown = lambda: next(m["picture"] for m in ok(rig.get("/cast"))["members"] if m["id"] == p["id"])  # noqa: E731
    assert shown() is None
    of_the_set, first = rig.picture("brown"), rig.picture("olive")
    ok(rig.put(f"/story/profiles/{p['id']}/versions/v1/anim-ref", json={"side": "front", "asset_id": of_the_set, "alone": True}))
    assert shown() == of_the_set
    ok(rig.put(f"/cast/{p['id']}/versions/v1/basis", json={"basis": [{"asset_id": first, "shows": ""}]}))
    assert shown() == first


def test_a_speck_far_away_does_not_stretch_the_box():
    """The engine's outline of somebody can leave a few pixels at the other side of the picture; the cut-out is still of the person."""
    m = outline((40, 30, 100, 150))                             # 60 × 120
    assert cast.box_of(m) == [40, 30, 100, 150]
    m[5:7, 300:303] = 255                                       # up right
    m[176:178, 2:4] = 255                                       # down left
    assert cast.box_of(m) == [40, 30, 100, 150]
    m[60:62, 100:140] = 255                                     # a thin arm, joined to the rest: it stays
    assert cast.box_of(m) == [40, 30, 140, 150]
    m[80:100, 200:210] = 255                                    # a separate piece of some size (a bag at arm's length) stays too
    assert cast.box_of(m) == [40, 30, 210, 150]


def test_a_speck_alone_is_still_a_box():
    m = np.zeros((H, W), np.uint8)
    m[10:12, 20:23] = 255
    assert cast.box_of(m) == [20, 10, 23, 12]
    m[100:102, 200:203] = 255                                   # two of the same size: neither is the stray one
    assert cast.box_of(m) == [20, 10, 203, 102]
    with pytest.raises(ValueError):
        cast.box_of(np.zeros((H, W), np.uint8))
