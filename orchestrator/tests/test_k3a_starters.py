"""K3a (D210; proto03 13): the starters' nodes make the jobs the product makes. Three jobs recorded on Followed (E76's copy,
`fixtures/k3_followed_jobs.json`): From a still's Fun-Camera clip (`for_shot`), One pass's still (`shot`: Clay's still from the clay pass,
every pass named) and its clip (`clip`: LTX-2.3 on the scene's depth sequence). Each is rebuilt from nodes fed by Bin assets — the recipes
equal as the queue parses them, the job's own seed named for a 0. Also the kinds' catalogue, with every node setting declared."""
from __future__ import annotations

import json
from pathlib import Path

from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState
from loom2.nodegraph import KINDS, Ctx, Value
from loom2.params import declare
from loom2.recipes import parse_recipe

FX = json.loads((Path(__file__).parent / "fixtures" / "k3_followed_jobs.json").read_text(encoding="utf-8"))


class Assets:
    """A backend that knows the recorded assets (no file, no job)."""
    def asset_record(self, aid: str) -> dict:
        a = FX["assets"][aid]
        return {**a, "id": aid, "path": f"assets/{aid}.bin"}

    def import_file(self, path: Path) -> dict:
        raise AssertionError("a Bin asset is not imported again")


CTX = Ctx(root=Path("."), backend=Assets())


def _value(kind: str, aid: str) -> Value:
    k = KINDS[kind]
    return k.make(CTX, k.props.model_validate({"asset_id": aid}), {}, Path("."))[0]["out"]


def _normal(recipe: dict, seed: int | None = None) -> dict:
    r = dict(recipe)
    if seed is not None and r.get("seeds") == [0]:
        r["seeds"] = [seed]
    return parse_recipe(r).model_dump()


def _rebuilt(kind: str, props: dict, inputs: dict[str, Value]) -> dict:
    k = KINDS[kind]
    p = k.props.model_validate(props)
    return k.recipe(p, inputs, k.prepare(CTX, p, inputs, Path(".")), "full")


def test_from_a_still_is_a_picture_to_clip():
    rec = FX["jobs"]["for_shot"]
    r = rec["recipe"]
    settings = {k: v for k, v in r.items() if k in KINDS["picture_to_clip"].props.model_fields}
    mine = _rebuilt("picture_to_clip", settings, {"start": _value("picture_asset", r["start_asset"])})
    assert _normal(mine, rec["seed"]) == _normal(r, rec["seed"])            # both "0: a new seed" — the job's drawn seed named on both
    assert (mine["model_id"], mine["camera"]) == (r["model_id"], {"move": "zoom_in", "speed": 1.0})


def test_one_pass_still_is_a_redraw_of_every_pass():
    rec = FX["jobs"]["shot"]
    r = rec["recipe"]
    ins = {"picture" if k == "clay" else k: _value("picture_asset", a) for k, a in r["passes"].items()}
    assert ins["picture"].meta["stage_id"] == r["stage_id"] and ins["picture"].meta["camera_id"] == r["camera_id"]   # the scene, from the pass (G4)
    mine = _rebuilt("redraw", {"prompt": r["prompt_text"], "refs": r["refs"], "mentions": r["mentions"], "width": r["width"], "height": r["height"]}, ins)
    assert _normal(mine, rec["seed"]) == _normal(r, rec["seed"])            # both "0: a new seed" — the job's drawn seed named on both


def test_one_pass_clip_runs_on_the_scene_s_depth_sequence():
    rec = FX["jobs"]["clip"]
    r = rec["recipe"]
    guide = _value("sequence_asset", r["guide"]["asset_id"])
    assert (guide.meta["frames"], guide.meta["rate"], guide.meta["size"], guide.paths) == (241, 24, [1024, 576], [])
    mine = _rebuilt("clip_from_depth", {"prompt": r["prompt_text"]}, {"start": _value("picture_asset", r["start_asset"]), "guide": guide})
    assert mine["guide"]["asset_id"] == r["guide"]["asset_id"]                                  # the sequence as rendered, not encoded again
    assert _normal(mine, rec["seed"]) == _normal(r, rec["seed"])            # both "0: a new seed" — the job's drawn seed named on both


def test_an_asset_of_the_wrong_kind_is_named():
    import pytest
    with pytest.raises(ValueError, match="is a video, not a picture"):
        _value("picture_asset", FX["jobs"]["clip"]["recipe"]["guide"]["asset_id"])


def test_every_node_setting_is_declared_and_shared_where_a_recipe_says_it():
    for name in KINDS:
        assert [x.key for x in declare(f"node.{name}") if not x.declared] == [], name
    ptc, i2v = {x.key: x for x in declare("node.picture_to_clip")}, {x.key: x for x in declare("i2v")}
    for k in ("camera", "preset", "split", "lora_high", "frames"):                                 # the I2V recipe's own fields
        assert (ptc[k].label, ptc[k].help, ptc[k].min, ptc[k].max) == (i2v[k].label, i2v[k].help, i2v[k].min, i2v[k].max), k
    cfd = {x.key: x for x in declare("node.clip_from_depth")}
    assert cfd["preset"].kind == "choice" and [o.value for o in cfd["preset"].options] == ["draft", "motion", "quality", "fast"]   # lent by i2v.preset


def test_the_kinds_route(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    with TestClient(create_app(state)) as cl:
        kinds = {k["name"]: k for k in cl.get("/graphs/kinds").json()}
        assert set(kinds) == set(KINDS)
        ptc = kinds["picture_to_clip"]
        assert ptc["inputs"] == {"start": "picture", "end": "picture", "keys": "keys", "more_keys": "keys"} and ptc["optional"] == ["end", "keys", "more_keys", "start"] and ptc["keyed"] == "picture" and ptc["gpu"]   # D250: keys, the start then optional
        assert "D156" in next(p for p in ptc["props"] if p["key"] == "camera")["help"]
