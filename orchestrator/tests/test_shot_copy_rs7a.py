"""RS7a (D225, proto02 08 §7.21): *Copy to other shots…*, the Post's own work — the source Post's layers by hand (its Colour grade with its
look) on top of the target's in their order, each draft layer's effects onto the target's matching layer (replacing the target's own), the
target's own layers by hand gone, a copy of the source's own frames dropped and listed, the output settings copied, a snapshot kept first;
a target with no Post gets one from its take in use; the source itself and a shot with nothing to receive the copy skipped."""
from __future__ import annotations

import sys
from pathlib import Path

from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.compositions import CompositionStore  # noqa: E402
from loom2.finals import FinalStore  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def _layers(cl: TestClient, fid: str) -> list[dict]:
    return sorted(cl.get(f"/finals/{fid}/composition/layers").json()["items"], key=lambda l: l["index"])


def _fx(cl: TestClient, fid: str, lid: int) -> dict[str, object]:
    return {p["path"]: p["value"] for p in cl.get(f"/finals/{fid}/composition/layers/{lid}").json()["properties"] if p["path"].startswith("effects/")}


def test_the_posts_own_work_is_copied_into_other_shots(tmp_path: Path):
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st = StoryStore(ws)
        a, b, c, d = (cl.post("/story/flow/shots", json={"title": t, "scene": "new"}).json()["shot_id"] for t in ("Gate", "Quay", "Empty", "Pier"))
        for sid, tag in ((a, "a"), (b, "b"), (d, "d")):
            st.add_take(sid, "v1", "clip", _clip(ws, tmp_path / tag, 5).id, use=True)
        fa = cl.post("/finals/from-take", json={"shot_id": a, "version": "v1"}).json()["id"]
        fb = cl.post("/finals/from-take", json={"shot_id": b, "version": "v1"}).json()["id"]
        for fid in (fa, fb):
            assert cl.post(f"/finals/{fid}/composition").status_code == 200

        def cmd(fid: str, cid: str, params: dict) -> object:
            r = cl.post(f"/finals/{fid}/composition/command", json={"id": cid, "params": params})
            assert r.status_code == 200, r.text
            return r.json()["result"]

        # the source: the footage blurred, a duplicate of it (its own frames), then the Colour grade on top with a look
        foot_a = _layers(cl, fa)[-1]["id"]
        cmd(fa, "effect.apply", {"effect": "Gaussian Blur", "layers": [foot_a]})
        assert cl.post(f"/finals/{fa}/composition/property", json={"layer": foot_a, "path": "effects/#1/blurriness", "value": 7}).status_code == 200
        assert cl.post(f"/finals/{fa}/composition/layer", json={"kind": "duplicate", "layer": foot_a}).status_code == 200
        colour = cl.post(f"/finals/{fa}/composition/layer", json={"kind": "adjustment", "name": "Colour"}).json()["result"]
        cmd(fa, "effect.apply", {"effect": "Lumetri Color", "layers": [colour]})
        assert cl.post(f"/finals/{fa}/composition/property", json={"layer": colour, "path": "effects/#1/creative/look", "value": 5}).status_code == 200
        FinalStore(ws).set_render(fa, FinalStore(ws).get(fa).render.model_copy(update={"rate": 25}))
        # the target's own work: a layer by hand and an effect on its footage — both replaced
        foot_b = _layers(cl, fb)[-1]["id"]
        cmd(fb, "effect.apply", {"effect": "Sharpen", "layers": [foot_b]})
        cl.post(f"/finals/{fb}/composition/layer", json={"kind": "solid", "name": "Old", "color": "#000000"})

        r = cl.post(f"/story/shots/{a}/copy", json={"to": [b, c, a, d], "post": True})
        assert r.status_code == 200, r.text
        rep = {x["shot_id"]: x for x in r.json()["items"]}
        assert rep[a]["skipped"] == "the shot copied from" and "no take in use" in rep[c]["skipped"]
        assert rep[b]["copied"] and not rep[b]["skipped"] and not rep[b]["post_made"]
        assert any("own frames" in x for x in rep[b]["listed"])                      # the duplicate of the source's footage: dropped, listed
        names = [l["name"] for l in _layers(cl, fb)]
        assert names[0] == "Colour" and "Old" not in names and len(names) == 2       # the grade on top, the target's own layer by hand gone
        top = _layers(cl, fb)[0]["id"]
        assert _fx(cl, fb, top)["effects/#1/creative/look"] == 5
        foot = _fx(cl, fb, _layers(cl, fb)[-1]["id"])
        assert foot.get("effects/#1/blurriness") == 7 and not any(k.startswith("effects/#2") for k in foot)   # Sharpen replaced by the blur
        assert FinalStore(ws).get(fb).render.rate == 25
        cs = CompositionStore(ws)
        assert cs.get(FinalStore(ws).get(fb)).copied_from["shot_id"] == a
        assert any(x.why == "before a copy from Gate" for x in cs.snapshots(fb))
        # Pier had no Post: one made from its take in use, the copy in it
        assert rep[d]["post_made"] and not rep[d]["skipped"]
        fd = next(f for f in FinalStore(ws).list() if f.shot_id == d)
        assert [l["name"] for l in _layers(cl, fd.id)][0] == "Colour"
        # refused: the Draft (RS7c), nothing ticked, a source without a Post
        assert cl.post(f"/story/shots/{a}/copy", json={"to": [b], "draft": True}).status_code == 422
        assert cl.post(f"/story/shots/{a}/copy", json={"to": [b], "post": False}).status_code == 422
        assert cl.post(f"/story/shots/{c}/copy", json={"to": [b]}).status_code == 422
