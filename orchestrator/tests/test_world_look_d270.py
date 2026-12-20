"""D270 (proto04_world PW0): a place's Set tab draws its bench as a look through the set picture's camera — the camera follows the set as it
is built again (the bench is made once and kept, its other cameras the author's)."""
from __future__ import annotations


def test_a_place_bench_looks_through_the_current_picture_camera(tmp_path):
    from fastapi.testclient import TestClient
    from test_graphs_k2b import _app
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        place = cl.post("/story/profiles", json={"name": "Quay", "cls": "place"}).json()

        def put_set(pos: list[float], rev: int) -> None:
            cam = {"pos": pos, "target": [0, 1.3, -3], "roll": 0, "focal_mm": 24, "sensor_mm": 36}
            r = cl.put(f"/story/profiles/{place['id']}/versions/v1/set", json={"revision": rev, "place_set": {"kind": "room", "sizes": {"width": 5, "depth": 6, "height": 2.8},
                       "parts": {}, "faces": [], "sources": [{"asset_id": "ast_x", "camera": cam, "relief_asset_id": None, "assumed": [], "lens_deg": 70}]}})
            assert r.status_code == 200, r.text

        put_set([0.3, 1.6, 2.0], place["revision"])
        b1 = cl.post("/stages/bench", json={"profile_id": place["id"], "version": "v1"}).json()
        cam1 = next(c for c in b1["stage"]["cameras"] if c["name"] == "The picture's camera")
        assert cam1["pos"] == [0.3, 1.6, 2.0] and b1["made"] is True
        again = cl.post("/stages/bench", json={"profile_id": place["id"], "version": "v1"}).json()
        assert again["made"] is False and again["stage"]["id"] == b1["stage"]["id"]          # unchanged: kept as it is
        put_set([0.5, 1.7, 2.5], cl.get(f"/story/profiles/{place['id']}").json()["revision"])   # the set built again from a new fit
        b2 = cl.post("/stages/bench", json={"profile_id": place["id"], "version": "v1"}).json()
        assert b2["stage"]["id"] == b1["stage"]["id"] and b2["made"] is True
        cams = [c for c in b2["stage"]["cameras"] if c["name"] == "The picture's camera"]
        assert len(cams) == 1 and cams[0]["pos"] == [0.5, 1.7, 2.5]
        assert b2["stage"]["revision"] == b1["stage"]["revision"] + 1
