"""PO6 (F10, proto02 08 §7.18): colour at the shot. PO6b — a match to another shot: per channel the source's 2nd / 50th / 98th percentiles
carried onto the target's by a *Levels (Individual Controls)* (out = in^(1/gamma), as EffectCraft 0.12 draws it), written onto the
Colour layer — added once, updated on a second match; the shots offered are those with a Post, else a clip in use; refused for the shot itself and for a shot with nothing to match to."""
from __future__ import annotations

import sys
from pathlib import Path

import numpy as np
from fastapi.testclient import TestClient

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.compositions import MATCH_EFFECT, match_levels  # noqa: E402
from loom2.story import StoryStore  # noqa: E402
from loom2.workspace import Workspace  # noqa: E402
from test_frames_bench_fb0 import _app  # noqa: E402


def _levels(a: np.ndarray, v: dict, ch: str) -> np.ndarray:
    x = np.clip((a - v[f"{ch}/{ch}InBlack"]) / (v[f"{ch}/{ch}InWhite"] - v[f"{ch}/{ch}InBlack"]), 0, 1)
    return v[f"{ch}/{ch}OutBlack"] + (v[f"{ch}/{ch}OutWhite"] - v[f"{ch}/{ch}OutBlack"]) * x ** (1 / v[f"{ch}/{ch}Gamma"])


def test_the_match_carries_blacks_middles_and_whites():
    rng = np.random.default_rng(1)
    src = (rng.random((80, 80, 3)) ** np.array([1.6, 1.0, 0.7]) * 190 + 30).astype(np.uint8)     # each channel its own spread and middle
    tgt = (rng.random((60, 90, 3)) * np.array([150, 200, 120]) + np.array([60, 20, 90])).astype(np.uint8)
    v = match_levels(src, tgt)
    assert len(v) == 15 and all(0.1 <= v[f"{c}/{c}Gamma"] <= 10 for c in ("red", "green", "blue"))
    for i, ch in enumerate(("red", "green", "blue")):
        out = _levels(src[..., i] / 255.0, v, ch) * 255
        for q in (2, 50, 98):                                                                  # each carried within a level or two
            assert abs(np.percentile(out, q) - np.percentile(tgt[..., i], q)) < 2.5, (ch, q)
    flat = np.full((10, 10, 3), 128, np.uint8)
    f = match_levels(flat, tgt)
    ident = (0.0, 1.0, 1.0, 0.0, 1.0)                                                             # a flat channel, either side: left as it is
    keys = ("InBlack", "InWhite", "Gamma", "OutBlack", "OutWhite")
    assert all(tuple(f[f"{c}/{c}{k}"] for k in keys) == ident for c in ("red", "green", "blue"))
    g = match_levels(tgt, flat)
    assert tuple(g[f"green/green{k}"] for k in keys) == ident


def test_the_route_writes_the_levels_on_the_colour_layer(tmp_path: Path):
    from test_post_face_po5 import _clip
    app = _app(tmp_path)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        st = StoryStore(ws)
        a = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()["shot_id"]
        b = cl.post("/story/flow/shots", json={"title": "Quay", "scene": "new"}).json()["shot_id"]
        empty = cl.post("/story/flow/shots", json={"title": "Empty", "scene": "new"}).json()["shot_id"]
        st.add_take(a, "v1", "clip", _clip(ws, tmp_path / "a", 5).id, use=True)
        st.add_take(b, "v1", "clip", _clip(ws, tmp_path / "b", 7).id, use=True)
        fid = cl.post("/finals/from-take", json={"shot_id": a, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fid}/composition").status_code == 200
        # Match to lists the other shots with a Post or a clip in use: Quay (its clip), not this shot, not Empty
        offered = cl.get(f"/finals/{fid}/composition/match").json()["items"]
        assert [(x["shot_id"], x["source"]) for x in offered] == [(b, "clip")]
        colour = cl.post(f"/finals/{fid}/composition/layer", json={"kind": "adjustment", "name": "Colour"}).json()["result"]
        r = cl.post(f"/finals/{fid}/composition/match", json={"layer": colour, "shot_id": b})
        assert r.status_code == 200, r.text
        assert len(r.json()["result"]) == 15
        props = cl.get(f"/finals/{fid}/composition/layers/{colour}").json()["properties"]
        gam = [p for p in props if p["path"].endswith("/red/redGamma")]
        assert len(gam) == 1 and abs(gam[0]["value"] - r.json()["result"]["red/redGamma"]) < 1e-6
        # matched again: the same Levels updated, not a second one
        assert cl.post(f"/finals/{fid}/composition/match", json={"layer": colour, "shot_id": b}).status_code == 200
        props = cl.get(f"/finals/{fid}/composition/layers/{colour}").json()["properties"]
        assert len([p for p in props if p["path"].endswith("/red/redGamma")]) == 1
        # refused: the shot itself, a shot with nothing to match to, a layer that is not there
        assert cl.post(f"/finals/{fid}/composition/match", json={"layer": colour, "shot_id": a}).status_code == 422
        bad = cl.post(f"/finals/{fid}/composition/match", json={"layer": colour, "shot_id": empty})
        assert bad.status_code == 422 and "no Post and no clip" in bad.text
        assert cl.post(f"/finals/{fid}/composition/match", json={"layer": 999, "shot_id": b}).status_code in (404, 422)
        # Quay given a Post: offered as its Post from now on
        fb = cl.post("/finals/from-take", json={"shot_id": b, "version": "v1"}).json()["id"]
        assert cl.post(f"/finals/{fb}/composition").status_code == 200
        assert [(x["shot_id"], x["source"]) for x in cl.get(f"/finals/{fid}/composition/match").json()["items"]] == [(b, "post")]
        assert cl.post(f"/finals/{fid}/composition/match", json={"layer": colour, "shot_id": b}).status_code == 200
        assert MATCH_EFFECT == "Levels (Individual Controls)"
