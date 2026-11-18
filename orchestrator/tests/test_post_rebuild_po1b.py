"""PO1b (D204, proto02 08 §7.2–7.3): the shot's one layered build made again in place — the same final: a layer whose part of the scene
kept its stamp keeps what it was made with (the plate's frames), a changed figure takes its new passes and owes its performance (its
earlier takes retired), a prop gone from the scene goes, a new figure comes, the assembly is owed; once assembled, the composition takes
the new build — the edits on a kept layer (a mask) stay, the gone prop's layer goes, the new figure arrives over her matte."""
from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from tests.test_compositions_ae1 import FAKE, N, S, _final_assembled, _img


def _client(tmp_path: Path):
    from loom2.api import create_app
    from loom2.config import AppState
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "effectcraft": {"cli": str(FAKE)}})
    app = create_app(state)
    return app, {"X-Loom-Token": app.state.services.app.token}


def test_the_layered_build_is_made_again_in_place(tmp_path: Path):
    from loom2 import final_assembly
    from loom2.finals import FinalLayer, FinalStore
    app, H = _client(tmp_path)
    svc = app.state.services
    with TestClient(app) as cl:
        cl.post("/project", json={"path": str(tmp_path / "proj"), "name": "S", "size_cap_gb": 10}, headers=H)
        st = cl.post("/stages", json={"name": "Room"}, headers=H).json()
        f, _ = _final_assembled(svc.ws, st["id"], st["cameras"][0]["id"], tmp_path / "src")
        store = FinalStore(svc.ws)
        stamps = {"camera": "cam", "set": "room", "object:fig_1": "pose_a", "object:box": "box_a"}
        store.save(store.get(f.id).model_copy(update={"stamps": stamps}))
        store.add_take(f.id, "fig", {"id": "take_1", "preset": "face", "strength": 0.3, "model_id": "m", "job_id": "j", "frames": N, "seed": 0, "made_at": "now"}, use=False)
        url = f"/finals/{f.id}/composition"
        c0 = cl.post(url, headers=H).json()
        fig_layer = next(x["layer"] for x in c0["layers"] if x["id"] == "fig")
        plate_layer = next(x["layer"] for x in c0["layers"] if x["id"] == "plate")
        r = cl.post(f"{url}/command", json={"id": "layer.addMask", "params": {"layer": plate_layer, "rect": [2, 2, 20, 20]}}, headers=H)
        assert r.status_code == 200, r.text
        # the scene changed: Mara re-keyed, the box taken out, Ines added — the camera and the set as they were
        src = tmp_path / "src"
        grey, fig_d = src / "grey.png", src / "fig_d.png"
        ines_d = _img(src / "ines_d.png", 100, (90, 30, 115, 118), 200)
        layers = [FinalLayer(id="plate", kind="plate", name="Room", method="projected"), FinalLayer(id="fig", kind="figure", name="Mara", object_id="fig_1", method="move"),
                  FinalLayer(id="ines", kind="figure", name="Ines", object_id="fig_2", method="move"), FinalLayer(id="shadows", kind="shadows", name="Shadows", method="stage")]
        data = {"stage_id": st["id"], "camera_id": st["cameras"][0]["id"], "stage_revision": 2, "range": {"start": 0, "end": 3}, "rate": 16, "size": {"w": S, "h": S},
                "frames": N, "depth": None, "layers": [x.model_dump() for x in layers],
                "stamps": {"camera": "cam", "set": "room", "object:fig_1": "pose_b", "object:fig_2": "ines_a"}}
        passes = {"plate": {"depth": [src / "bare_d.png"] * N, "clay": [grey] * N}, "fig": {"pose": [grey] * N, "depth": [fig_d] * N},
                  "ines": {"pose": [grey] * N, "depth": [ines_d] * N}, "shadows": {"clay": [src / "shade.png"] * N}}
        g, redo = store.rebuild(f.id, data, passes, {})
        assert g.id == f.id and g.name == f.name and g.draft_rev == 1 and g.assembled_at is None
        assert sorted(redo) == ["fig", "ines", "shadows"]                                     # the plate kept: its part of the scene did not move
        by = {x.id: x for x in g.layers}
        assert by["plate"].frames_done == N and (store.pass_dir(f.id, "plate", "frames") / "0000.png").is_file()
        assert by["fig"].status == "passes" and by["fig"].frames_done == 0 and not store.pass_dir(f.id, "fig", "frames").exists()
        assert by["fig"].takes[0]["id"] == "take_1" and by["fig"].takes[0]["stale"] is True    # retired, kept
        assert "box" not in by and not (store.folder(f.id) / "box").exists()
        assert len([x for x in store.list() if x.stage_id == st["id"]]) == 1                    # never a second final
        # before it is assembled the Post cannot take it
        assert "not assembled" in cl.post(f"/finals/{f.id}/draft", json={}, headers=H).json()["detail"]
        # performed and matted again, assembled
        matte = _img(src / "ines_matte.png", 0, (92, 32, 113, 116), 255)
        for lid, m in (("fig", src / "matte.png"), ("ines", matte)):
            store.set_frames(f.id, lid, [grey] * N)
            md = store.pass_dir(f.id, lid, "matte")
            md.mkdir(parents=True, exist_ok=True)
            for i in range(N):
                (md / f"{i:04d}.png").write_bytes(m.read_bytes())
        stats = final_assembly.assemble_frames(store, store.get(f.id), tmp_path / "assembled2", None, store.folder(f.id) / "comp")
        store.set_result(f.id, "clip_fake2", stats)
        assert sorted(stats["stack"]) == ["fig", "ines"]
        # the Post takes the new build: the mask on the plate kept, the box gone, Ines over her matte
        r = cl.post(f"/finals/{f.id}/draft", json={}, headers=H)
        assert r.status_code == 200, r.text
        c = r.json()["composition"]
        assert [x["id"] for x in c["layers"]][:2] == ["plate", "shadows"] and sorted(x["id"] for x in c["layers"][2:]) == ["fig", "ines"]
        assert c["stack"] == stats["stack"] and c["stale"] is False and c["revision"] > c0["revision"]
        assert next(x["layer"] for x in c["layers"] if x["id"] == "fig") == fig_layer           # the same layer, its footage replaced
        ines = next(x for x in c["layers"] if x["id"] == "ines")
        assert ines["matte"] and ines["offset_px"] == stats["offsets_px"]["ines"]
        proj = json.loads((tmp_path / "proj" / "finals" / f.id / "comp.ecproj").read_text(encoding="utf-8"))
        comp = next(iter(proj["comps"].values()))
        names = [x["name"] for x in comp["layers"]]
        assert "Box" not in names and "Ines" in names and "Ines · matte" in names
        plate = next(x for x in comp["layers"] if x["id"] == plate_layer)
        assert plate["masks"]                                                                   # the edit on a kept layer stays
        paths = [it["path"] for it in proj["items"].values() if it.get("type") == "Footage"]
        assert "comp/ines_matte/0000.png" in paths and "ines/frames/0000.png" in paths


def test_what_a_rebuild_keeps():
    """Nothing is kept when the frames themselves move (the range, the rate, the size, the camera); a figure or prop by its own stamp; the
    plate by the set's and its figures on the plate."""
    from loom2.finals import Final, FinalLayer, FinalStore
    base = {"stage_id": "s", "camera_id": "c", "stage_revision": 0, "range": {"start": 0, "end": 3}, "rate": 16, "size": {"w": S, "h": S}, "frames": N}
    lay = [FinalLayer(id="plate", kind="plate", name="P", method="projected"), FinalLayer(id="a", kind="figure", name="A", object_id="oa", method="move"),
           FinalLayer(id="shadows", kind="shadows", name="S", method="stage")]
    old = Final.model_validate({**base, "layers": [x.model_dump() for x in lay], "stamps": {"camera": "1", "set": "1", "object:oa": "1"}})
    same = old.model_copy(deep=True)
    assert FinalStore.kept_layers(old, same) == {"plate", "a"}
    assert FinalStore.kept_layers(old, same.model_copy(update={"stamps": {**old.stamps, "object:oa": "2"}})) == {"plate"}
    assert FinalStore.kept_layers(old, same.model_copy(update={"stamps": {**old.stamps, "set": "2"}})) == {"a"}
    assert FinalStore.kept_layers(old, same.model_copy(update={"stamps": {**old.stamps, "camera": "2"}})) == set()
    assert FinalStore.kept_layers(old, same.model_copy(update={"rate": 24})) == set()
    assert FinalStore.kept_layers(old.model_copy(update={"stamps": {}}), same) == set()           # a final made before RC1 reads nothing
