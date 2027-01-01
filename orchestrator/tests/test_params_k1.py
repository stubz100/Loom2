"""K1 (D210; proto03 11): one declaration per parameter — every recipe kind declares, a field's type, range, choices and default come from
the field itself, its label and help from its declaration; the structural and the allowed are marked; /capabilities.params and
/params/{kind} serve them; ImageToMesh (K1b) is declared in full and /capabilities.mesh no longer repeats its numbers."""
from __future__ import annotations

from pathlib import Path

from fastapi.testclient import TestClient

from loom2.api import create_app
from loom2.config import AppState
from loom2.params import ALLOW, STRUCTURAL, all_params, declare, model_name, recipe_models
from loom2.recipes import ImageToMesh


def test_every_kind_declares_and_marks_its_roles():
    kinds = recipe_models()
    assert len(kinds) == 29 and "model_joints" in kinds and "take_apart" in kinds and "read_people" in kinds and "count_people" in kinds and "film_clip" in kinds and "panorama" in kinds and "frame_sides" in kinds and "frames_open" in kinds and "frames_words" in kinds and "image_to_mesh" in kinds and "i2v" in kinds
    for k in kinds:
        ps = declare(k)
        assert ps and all(x.key != "kind" for x in ps)
        for x in ps:
            if x.key in STRUCTURAL:
                assert x.role == "structural"
            elif f"{model_name(k)}.{x.key}" in ALLOW:
                assert x.role == "allowed" and x.reason
            else:
                assert x.role == "setting"


def test_type_range_choices_and_default_come_from_the_field():
    i2v = {x.key: x for x in declare("i2v")}
    assert (i2v["frames"].kind, i2v["frames"].min, i2v["frames"].max, i2v["frames"].default) == ("number", 9, 257, 81)
    assert i2v["preset"].kind == "choice" and [o.value for o in i2v["preset"].options] == ["draft", "motion", "quality", "fast"]
    assert i2v["steps"].default is None and i2v["steps"].min == 1                      # None: the preset's (K1f resolves it per model)
    assert i2v["lora_high"].kind == "toggle" and i2v["seeds"].kind == "seed" and i2v["seeds"].default == 0


def test_image_to_mesh_is_declared_in_full():
    ps = {x.key: x for x in declare("image_to_mesh")}
    assert all(ps[k].declared for k in ("model_id", "resolution", "faces", "seeds"))
    f = ImageToMesh.model_fields["faces"]
    assert (ps["faces"].default, ps["faces"].min, ps["faces"].max, ps["faces"].step) == (f.default, 2000, 700000, 1000)
    assert ps["faces"].help == f.description and "E14" in ps["faces"].help
    assert [(o.value, o.label, o.hint) for o in ps["resolution"].options] == [(1024, "1024", "the measured default"),
                                                                             (1536, "1536", "the template's own: finer, slower")]
    assert ps["seeds"].label == "seed" and ps["model_id"].label == "model"


def test_a_declaration_is_a_copy():
    a = declare("image_to_mesh")
    a[0].label = "changed"
    assert declare("image_to_mesh")[0].label != "changed"


def test_served_in_capabilities_and_by_kind(tmp_path: Path):
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"),
                                     "mounted_model_trees": [], "variant": "full"})
    app = create_app(state)
    with TestClient(app) as cl:
        caps = cl.get("/capabilities").json()
        from loom2.params import settings_models
        assert set(caps["params"]) == set(recipe_models()) | set(settings_models())          # K1c: the settings records too
        assert all(x["role"] != "structural" for ps in caps["params"].values() for x in ps)
        mine = all_params()
        assert {k: [x["key"] for x in v] for k, v in caps["params"].items()} == {k: [x["key"] for x in v] for k, v in mine.items()}
        faces = next(x for x in caps["params"]["image_to_mesh"] if x["key"] == "faces")
        assert (faces["default"], faces["min"], faces["max"], faces["step"], faces["declared"]) == (50000, 2000, 700000, 1000, True)
        assert not {"faces", "faces_min", "faces_max", "resolutions"} & set(caps["mesh"])      # K1b: no copy of ImageToMesh's numbers
        r = cl.get("/params/image_to_mesh")
        assert r.status_code == 200 and [x["key"] for x in r.json()] == ["asset_id", "model_id", "resolution", "faces", "seeds", "texture", "structure_steps", "structure_cfg", "shape_steps", "shape_cfg", "detail_steps", "detail_cfg", "texture_steps", "texture_cfg", "remesh", "pad", "refine", "sides", "sides_lens_deg"]
        assert r.json()[0]["role"] == "structural"
        assert cl.get("/params/no_such_kind").status_code == 404


def test_settings_records_are_declared_in_full():
    """K1c: the settings records the run forms keep (the plate's run, a layer's performance and its take's seed, the matte, the set's run,
    the turn test) are declared like recipes — every field with its label and help."""
    from loom2.params import settings_models
    names = set(settings_models())
    assert names == {"skeleton", "perform", "layer_run", "plate_run", "matte", "set_run", "anim_test", "pass", "render_settings", "body_fit", "guide", "shell_rig", "figure_motion", "edit_calc", "surface_paint", "cast_redo", "cast_find", "look_redo", "clay", "shot_clay", "count", "read", "pano", "pano_depth", "pano_stand"}   # K1d: + the pass, the render; D232: + the body fit; D234: + the guide, the shell weights
    for n in names:
        undeclared = [x.key for x in declare(n) if not x.declared]
        assert not undeclared, f"{n}: {undeclared}"
    assert [x.key for x in declare("layer_run")] == ["seed"]                                  # a request body: only its setting
    s = {x.key: x for x in declare("set_run")}
    assert (s["lens_deg"].none_as, s["lens_deg"].min) == (0, 20)                             # 0 shown for None: MoGe reads the lens
    assert (s["texel_m"].scale, s["texel_m"].unit, s["texel_m"].min, s["texel_m"].max) == (100, "cm", 0.005, 0.2)
    assert "loop_preset" not in s and "crowd_strength" not in s                              # D213: went with the crowd
    pr = {x.key: x for x in declare("perform")}
    assert pr["preset"].kind == "choice" and [o.value for o in pr["reference"].options] == ["auto", "front", "back", "side"]
    assert set(all_params()) >= names


def test_post_pass_and_render_settings_are_declared():
    """K1d: Post's pass request (PassBody) and the render settings are declared in full — the tiles in the form's order, each pass's own
    strength as what its choice sets, the scope a setting here (STRUCTURAL is the recipes'), the render's choices with their labels."""
    ps = {x.key: x for x in declare("pass")}
    assert all(x.declared and x.role == "setting" for x in ps.values())
    assert [(o.value, o.label, (o.sets or {}).get("strength")) for o in ps["preset"].options] == [
        ("cleanup", "Clean up", 0.1), ("creative", "Creative", 0.35), ("face", "Face", 0.5), ("detail", "Detail", 0.5), ("repair", "Repair", 0.1),
        ("widen", "Widen", 0.1), ("lipsync", "Lip-sync", 0.5)]
    assert (ps["strength"].min, ps["strength"].max, ps["strength"].step) == (0.02, 0.9, 0.05)
    assert [o.label for o in ps["scope"].options] == ["this layer", "everything below"]
    assert declare("layer_pass")[[x.key for x in declare("layer_pass")].index("scope")].role == "structural"   # the recipe's scope stays structural
    rs = {x.key: x for x in declare("render_settings")}
    assert all(x.declared for x in rs.values())
    assert [o.label for o in rs["depth"].options] == ["8 bits", "16 bits", "32 bits (float)"] and rs["alpha"].kind == "toggle"


def test_edit_ai_fields_declared_and_nothing_owed():
    """K1e: Edit's AI tab's twelve owed fields are declared (the encoder's device as fixed choices, the engine sizes shown in MP) and the
    Keypoints four allowed — the exposure audit's owed list is empty."""
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
    import exposure_audit
    assert exposure_audit.OWED == {}
    for kind, keys in (("i2i", ("steps", "loras", "te_device")), ("inpaint", ("loras", "max_pixels", "te_device")), ("upscale", ("steps", "te_device")),
                       ("segment", ("threshold", "refine_iterations", "max_size")), ("instruct", ("max_pixels",))):
        ps = {x.key: x for x in declare(kind)}
        for k in keys:
            assert ps[k].declared, f"{kind}.{k}"
    te = {x.key: x for x in declare("i2i")}["te_device"]
    assert te.kind == "choice" and [o.value for o in te.options] == ["default", "cpu"]
    mp = {x.key: x for x in declare("inpaint")}["max_pixels"]
    assert (mp.unit, round(mp.min * mp.scale, 4), round(mp.max * mp.scale, 4)) == ("MP", 0.0625, 4.0)
    assert all(x.role == "allowed" for x in declare("keypoints") if x.key in ("inset", "matte"))
    assert all(x.role == "setting" and x.declared for x in declare("keypoints") if x.key in ("model_id", "boxes"))   # D232: the body fit's run form


def test_mirrors_take_their_declaration_once():
    """K1f: a recipe field that mirrors a settings record's (LayerPass ← the pass request, MatteSequence ← the matte, ImageToSet ← the set's
    run) declares `same_as` and takes its label, help and choices from there — the text is written once."""
    lp, ps = {x.key: x for x in declare("layer_pass")}, {x.key: x for x in declare("pass")}
    for k in ("preset", "strength", "mouth", "area", "pick", "ref_asset"):
        assert lp[k].declared and (lp[k].label, lp[k].help) == (ps[k].label, ps[k].help), k
    assert [o.label for o in lp["preset"].options] == [o.label for o in ps["preset"].options if o.value in [x.value for x in lp["preset"].options]]
    ms, mr = {x.key: x for x in declare("matte_sequence")}, {x.key: x for x in declare("matte")}
    assert (ms["threshold"].help, ms["threshold"].step) == (mr["threshold"].help, mr["threshold"].step)
    its, sr = {x.key: x for x in declare("image_to_set")}, {x.key: x for x in declare("set_run")}
    assert (its["lens_deg"].label, its["lens_deg"].none_as, its["relief"].help) == (sr["lens_deg"].label, 0, sr["relief"].help)
    assert (its["lens_deg"].min, its["lens_deg"].max) == (20, 150)                               # the recipe's own range stays its own


def test_edit_recipes_and_the_movie_declared():
    """K1f-1: Edit's recipes (Refine, Inpaint, Upscale, Select, Instruct), the movie render and enhance words have every setting declared; the
    ranges are the fields' own as they were (no behaviour change)."""
    for kind in ("i2i", "inpaint", "upscale", "segment", "instruct", "render", "enhance_words", "layer_pass", "matte_sequence", "image_to_set"):
        missing = [x.key for x in declare(kind) if x.role == "setting" and not x.declared]
        assert not missing, f"{kind}: {missing}"
    up = {x.key: x for x in declare("upscale")}
    assert (up["strength"].min, up["strength"].max) == (0.05, 0.8)
    assert {x.key: x for x in declare("inpaint")}["ref_max_px"].min is None


def test_make_and_the_still_declared():
    """K1f-2: Make (T2I, Reangle) and Clay's still (StageShot) have every setting declared; the fields they share with Refine (the seed,
    the encoder and its device, the references and their size, the LoRAs) say it once (`same_as`); a required field stays required."""
    for kind in ("t2i", "reangle", "stage_shot"):
        missing = [x.key for x in declare(kind) if x.role == "setting" and not x.declared]
        assert not missing, f"{kind}: {missing}"
    t2i, i2i = {x.key: x for x in declare("t2i")}, {x.key: x for x in declare("i2i")}
    for k in ("seeds", "te_device", "te_id", "loras", "refs", "ref_max_px"):
        assert (t2i[k].label, t2i[k].help) == (i2i[k].label, i2i[k].help), k
    assert t2i["steps"].default is None and "Blank: the model's preset" in t2i["steps"].help
    assert (t2i["turbo_strength"].min, t2i["turbo_strength"].max, t2i["tile_size"].min, t2i["tile_size"].max) == (0, 2, 64, 4096)
    from loom2.recipes import Reangle
    assert Reangle.model_fields["move"].is_required()
    st = {x.key: x for x in declare("stage_shot")}
    assert [o.label for o in st["method"].options] == ["clay", "pose"] and "E10" in st["model_id"].help


def test_every_setting_is_declared_k1_closed():
    """K1f-3: the clip panel's I2V declared (its own ? texts moved word for word: the split, Lightning, the camera; the low expert's
    Lightning `same_as` the high one's, within the recipe) — every setting of every recipe is declared, nothing is owed, the ratchet is 0."""
    import sys
    from pathlib import Path
    sys.path.insert(0, str(Path(__file__).resolve().parents[2] / "scripts"))
    import exposure_audit
    assert exposure_audit.UNDECLARED_MAX == 0 and exposure_audit.OWED == {}
    undeclared = [f"{k}.{x.key}" for k in recipe_models() for x in declare(k) if x.role == "setting" and not x.declared]
    assert undeclared == []
    i2v = {x.key: x for x in declare("i2v")}
    assert i2v["split"].help.startswith("Wan 2.2 runs two experts") and "D156" in i2v["camera"].help
    assert (i2v["lora_low"].label, i2v["lora_low"].help) == ("Lightning on the low expert", i2v["lora_high"].help)
    assert [(k, i2v[k].min, i2v[k].max) for k in ("frames", "fps", "split")] == [("frames", 9, 257), ("fps", 8, 48), ("split", 1, 59)]
