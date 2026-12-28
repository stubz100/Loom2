"""proto05 wave 1 (D288–D290): the board and its keyframes — keep, take off without losing the words, the framing in a picture of any shape,
the order with its chapters, the wall of pictures, the board on paper; and the licence ticks that count as given until the alpha."""
from __future__ import annotations

import io
import sys
import zipfile
from pathlib import Path

import pytest
from fastapi.testclient import TestClient
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2 import config  # noqa: E402
from loom2.api import create_app  # noqa: E402
from loom2.config import AppState, Settings  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.storyboard import FRAMING_MIN, Framing, framed, framing_box, whole_framing  # noqa: E402

FILM = 16 / 9
SIZES = [(1920, 1080), (1024, 1536), (2400, 800), (512, 512)]


@pytest.fixture
def rig(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(state)
    with TestClient(app) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "film"), "name": "Film"}).status_code == 200
        cat = app.state.services.catalogue
        ids = []
        for i, size in enumerate(SIZES):
            p = tmp_path / f"p{i}.png"
            Image.new("RGB", size, (40 * i, 90, 160)).save(p)
            ids.append(cat.ingest_file(p, kind="image", suite="generate", prompt_text=f"picture {i}").id)
        cl.ids, cl.tmp = ids, tmp_path                                    # type: ignore[attr-defined]
        yield cl


def ok(r):
    assert r.status_code == 200, r.text
    return r.json()


def test_the_framing_is_the_films_in_a_picture_of_any_shape():
    for w, h in SIZES:
        l, t, r, b = framing_box(whole_framing(w, h, FILM), w, h, FILM)
        assert (r - l) / (b - t) == pytest.approx(FILM)
        assert l >= -1e-6 and t >= -1e-6 and r <= w + 1e-6 and b <= h + 1e-6                        # inside
        assert min(abs(r - l - w), abs(b - t - h)) < 1e-6                                           # and as large as it goes
        l, t, r, b = framing_box(whole_framing(w, h, FILM, "around"), w, h, FILM)
        assert (r - l) / (b - t) == pytest.approx(FILM) and l <= 1e-6 and t <= 1e-6 and r >= w - 1e-6 and b >= h - 1e-6


def test_what_the_film_sees_is_the_cut_with_bars_where_the_picture_ends():
    img = Image.new("RGB", (400, 400), "red")
    img.paste("lime", (200, 0, 400, 400))
    right = framed(img, Framing(x=0.5, y=0.25, width=0.5), (160, 90))
    assert right.getpixel((3, 45)) == right.getpixel((156, 45)) == (0, 255, 0)
    around = framed(img, whole_framing(400, 400, FILM, "around", "#0000ff"), (160, 90))
    assert around.getpixel((2, 45)) == around.getpixel((157, 45)) == (0, 0, 255)                     # bars at the sides
    assert around.getpixel((50, 45)) == (255, 0, 0) and around.getpixel((110, 45)) == (0, 255, 0)
    assert framed(img, Framing(x=3, y=3, width=0.5), (16, 9)).getpixel((8, 4)) == (0, 0, 0)          # nothing of the picture: only bars
    seen = framed(Image.new("RGBA", (160, 90), (255, 0, 0, 0)), Framing(bars="#00ff00"), (16, 9))
    assert seen.getpixel((8, 4)) == (0, 255, 0)                                                      # a see-through picture shows the bars


def test_keep_order_and_take_off_lose_nothing(rig):
    a, b, c, d = rig.ids
    v = ok(rig.post("/board/keep", json={"ids": [a, b, c]}))
    k1, k2, k3 = v["board"]["order"]
    assert [k["picture"] for k in v["keyframes"]] == [a, b, c] and v["aspect"] == pytest.approx(FILM)
    assert v["pictures"][b] == {"w": 1024, "h": 1536, "has_document": False, "state": "here"}
    v = ok(rig.patch(f"/board/keyframes/{k2}", json={"changes": {"happens": "He reads.", "lines": [{"who": "Walter", "text": "Late again."}], "seconds": 4.5}, "revision": 1}))
    assert v["keyframes"][1]["revision"] == 2
    assert rig.patch(f"/board/keyframes/{k2}", json={"changes": {"happens": "x"}, "revision": 1}).status_code == 409
    assert rig.patch(f"/board/keyframes/{k2}", json={"changes": {"off_at": "x"}}).status_code == 422
    v = ok(rig.put("/board", json={"order": [k3, k1, k2], "chapters": [{"name": "Night", "first": k1}], "sizes": {k3: "large", k1: "normal"}, "revision": v["board"]["revision"]}))
    assert v["board"]["order"] == [k3, k1, k2] and v["board"]["sizes"] == {k3: "large"}
    assert rig.put("/board", json={"order": [k3, k1]}).status_code == 422                            # an order never drops one
    v = ok(rig.post("/board/take-off", json={"ids": [k1]}))
    assert v["board"]["order"] == [k3, k2] and v["board"]["chapters"][0]["first"] == k2              # the chapter begins with the next one
    v = ok(rig.post("/board/take-off", json={"ids": [k2]}))
    assert v["board"]["chapters"] == []
    assert [k["id"] for k in ok(rig.get("/board/off"))["items"]] and {k["id"] for k in ok(rig.get("/board/off"))["items"]} == {k1, k2}
    v = ok(rig.post("/board/keep", json={"ids": [b, d], "first": True}))                             # kept again: its words are back
    assert v["board"]["order"][0] == k2 and v["keyframes"][0]["happens"] == "He reads." and v["board"]["order"][2] == k3
    v = ok(rig.post(f"/board/keyframes/{k1}/put-back", json={"after": k2}))
    assert v["board"]["order"][:2] == [k2, k1]
    v = ok(rig.post("/board/keep", json={"ids": [b], "again": True}))                                # two keyframes of one picture
    assert [k["picture"] for k in v["keyframes"]].count(b) == 2
    assert rig.post("/board/keep", json={"ids": ["ast_none"]}).status_code == 404
    assert rig.post("/board/take-off", json={"ids": ["kfr_none"]}).status_code == 404


def test_another_picture_keeps_the_framing_of_the_same_shape_only(rig):
    a, b, _, d = rig.ids
    big = rig.tmp / "big.png"
    Image.new("RGB", (3840, 2160)).save(big)
    larger = rig.app.state.services.catalogue.ingest_file(big, kind="image", suite="edit").id
    kid = ok(rig.post("/board/keep", json={"ids": [a]}))["board"]["order"][0]
    f = {"x": 0.25, "y": 0.1, "width": 0.4, "bars": "#112233"}
    ok(rig.patch(f"/board/keyframes/{kid}", json={"changes": {"framing": f}}))
    k = ok(rig.patch(f"/board/keyframes/{kid}", json={"changes": {"picture": larger}}))["keyframes"][0]
    assert k["framing"] == f and k["sketches"] == [a]                                                # the older one stays, as a sketch of it
    k = ok(rig.patch(f"/board/keyframes/{kid}", json={"changes": {"picture": d}}))["keyframes"][0]
    assert k["framing"]["width"] == 1 and k["framing"]["bars"] == "#112233" and k["sketches"] == [larger, a]
    assert rig.patch(f"/board/keyframes/{kid}", json={"changes": {"picture": "ast_none"}}).status_code == 404
    assert rig.patch(f"/board/keyframes/{kid}", json={"changes": {"framing": {"width": FRAMING_MIN / 2}}}).status_code == 422
    uses = ok(rig.get(f"/bin/things/{a}/uses"))
    assert [(u["kind"], u["id"], u["role"]) for u in uses] == [("keyframe", kid, "sketch")]


def test_a_picture_made_for_a_keyframe_joins_its_sketches(rig):
    from types import SimpleNamespace

    from loom2.engine.finishers import _keyframe_sketches
    a, b, c, d = rig.ids
    kid = ok(rig.post("/board/keep", json={"ids": [a]}))["board"]["order"][0]
    said: list = []
    q = SimpleNamespace(ws=rig.app.state.services.ws, hub=SimpleNamespace(broadcast=lambda kind, data: said.append((kind, data))))
    job = SimpleNamespace(log_tail=[])
    _keyframe_sketches(q, job, kid, [b, c])
    _keyframe_sketches(q, job, kid, [d, a, b])
    k = ok(rig.get(f"/board/keyframes/{kid}"))
    assert k["sketches"] == [d, b, c] and k["picture"] == a and [x[1]["kind"] for x in said] == ["keyframe", "keyframe"]
    _keyframe_sketches(q, job, "kfr_gone", [b])
    assert len(job.log_tail) == 1 and len(said) == 2                                                  # the pictures are there all the same


def test_the_wall_shows_every_finished_picture_with_its_numbers(rig):
    a, b, c, d = rig.ids
    cat = rig.app.state.services.catalogue
    p = rig.tmp / "pass.png"
    Image.new("RGB", (64, 64)).save(p)
    cat.ingest_file(p, kind="image", suite="stage", lineage_kind="stage-pass")
    ok(rig.post("/board/keep", json={"ids": [b, a]}))
    w = ok(rig.get("/board/wall"))
    assert {i["asset"]["id"]: i["numbers"] for i in w["items"]} == {a: [2], b: [1], c: [], d: []} and w["total"] == 4   # no depth picture
    assert {i["asset"]["id"] for i in ok(rig.get("/board/wall?sketches_only=true"))["items"]} == {c, d}
    first = ok(rig.get("/board/wall?limit=3"))
    rest = ok(rig.get("/board/wall", params={"limit": 3, "cursor": first["next_cursor"]}))
    assert len(first["items"]) == 3 and len(rest["items"]) == 1
    ok(rig.post("/assets/trash", json={"ids": [b]}))
    v = ok(rig.get("/board"))
    assert v["pictures"][b]["state"] == "trashed" and len(v["keyframes"]) == 2                       # it stays on the board, and says so
    assert rig.post("/board/keep", json={"ids": [b]}).status_code == 422


def test_the_board_on_paper(rig):
    v = ok(rig.post("/board/keep", json={"ids": [*rig.ids, *rig.ids], "again": True}))
    order = v["board"]["order"]
    ok(rig.patch(f"/board/keyframes/{order[0]}", json={"changes": {"happens": "word " * 790, "lines": [{"who": "", "text": "x" * 300}]}}))
    ok(rig.put("/board", json={"chapters": [{"name": "One", "first": order[0]}, {"name": "Two", "first": order[5]}]}))
    r = rig.post("/board/print", json={"dpi": 72})
    assert r.status_code == 200 and r.content.startswith(b"%PDF") and r.headers["content-type"] == "application/pdf"
    many = rig.post("/board/print", json={"dpi": 72, "as_pages": True, "columns": 1, "standing": True, "whole_picture": True, "show_notes": True, "chapters_on_new_pages": True})
    pages = zipfile.ZipFile(io.BytesIO(many.content)).namelist()
    assert len(pages) >= 3
    one = Image.open(io.BytesIO(zipfile.ZipFile(io.BytesIO(many.content)).read(pages[0])))
    assert one.height > one.width
    few = rig.post("/board/print", json={"dpi": 72, "as_pages": True, "ids": [order[1]]})
    assert len(zipfile.ZipFile(io.BytesIO(few.content)).namelist()) == 1
    assert rig.post("/board/print", json={"ids": []}).status_code == 422


def test_the_licence_ticks_count_as_given_until_the_alpha(rig, monkeypatch):
    spec = next(s for s in registry.load().values() if registry.unconfirmed(s, Settings(h3_licence_confirmed=False)))
    assert ok(rig.get("/capabilities"))["licences"]                                                  # the suite asks (conftest)
    monkeypatch.setattr(config, "LICENCES_GIVEN", True)
    assert registry.unconfirmed(spec, Settings(h3_licence_confirmed=False)) == [] and registry.unconfirmed(spec, None) == []
    caps = ok(rig.get("/capabilities"))
    assert caps["licences"] == [] and any("h3" in m["id"] for m in ok(rig.get("/models"))["items"])
