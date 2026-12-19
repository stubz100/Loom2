"""D263 (proto04_UI UQ5): Clay's Process's last own methods as Draft nodes — Speaking (a picture speaking one of the shot's voiced lines, the
recipe Process's Speaking sent: S2V's rate and size, the length from the voice, the audio named) and Extend (a clip continued on its own
model, rate and size, its last frame the start and its lead named). Pure parts: the recipes, the plan's stand-ins; the route test runs the
prepare's refusals (no shot, no voiced line, a clip that cannot be continued) without a GPU."""
from __future__ import annotations

from loom2.models import registry
from loom2.nodegraph.kinds import KINDS, ExtendProps, SpeakingProps, extend_recipe, speaking_recipe
from loom2.nodegraph.model import Value


def test_the_kinds_are_offered():
    assert KINDS["speaking"].gpu and KINDS["extend"].gpu
    assert KINDS["speaking"].inputs == {"start": "picture"} and KINDS["extend"].inputs == {"clip": "clip"}
    assert KINDS["speaking"].outputs == {"out": "clip"} == KINDS["extend"].outputs


def test_speaking_recipe_is_process_s():
    spec = next(s for s in registry.lipsync_specs() if registry.offered(s, "full"))
    fps, cap = int(spec.geometry.fps or 16), int(spec.geometry.frames or 77)
    p = SpeakingProps()
    r = speaking_recipe(p, {}, {"start": "ast_still", "audio": "ast_line", "secs": 2.0}, "full")
    assert r["kind"] == "i2v" and r["model_id"] == spec.id and r["start_asset"] == "ast_still" and r["audio"] == {"asset_id": "ast_line"}
    assert r["fps"] == fps and r["frames"] % 4 == 1 and r["frames"] <= cap and r["frames"] >= 2 * fps - 1   # the voice's length, on S2V's 4k+1 grid
    long = speaking_recipe(p, {}, {"start": "a", "audio": "b", "secs": 60.0}, "full")
    assert long["frames"] == cap                                                                    # one window at most
    unknown = speaking_recipe(p, {}, {"start": "a", "audio": "b", "secs": None}, "full")
    assert unknown["frames"] == cap and unknown["prompt_text"] == p.prompt_text and unknown["preset"] == "draft"


def test_extend_recipe_continues_the_clip():
    prepared = {"start": "ast_last", "clip_id": "clp_1", "model_id": registry.default_model("i2v"), "lead": 9, "prompt": "she walks", "fps": 24, "frames": 121,
                "width": 1216, "height": 704, "preset": "draft", "extra": {"steps": 8}}
    r = extend_recipe(ExtendProps(), {}, prepared)
    assert r["extend_from"] == {"clip_id": "clp_1", "lead": 9} and r["start_asset"] == "ast_last" and r["prompt_text"] == "she walks"
    assert (r["frames"], r["fps"], r["width"], r["height"], r["steps"]) == (121, 24, 1216, 704, 8)
    assert extend_recipe(ExtendProps(prompt_text="she turns"), {}, prepared)["prompt_text"] == "she turns"      # its own words win


def test_extend_plan_stands_in_with_the_clip_s_meta():
    clip = Value(type="clip", clip_id="clp_1", paths=[""] * 33, meta={"rate": 16, "size": [832, 480]})
    ph = KINDS["extend"].placeholders(ExtendProps(), {"clip": clip})
    assert (ph["frames"], ph["fps"], ph["width"], ph["height"]) == (33, 16, 832, 480) and ph["model_id"]
    r = extend_recipe(ExtendProps(), {"clip": clip}, ph)
    assert r["kind"] == "i2v" and r["frames"] == 33


def test_the_speaking_starter(tmp_path):
    """D263: Draft's *Speaking* starter — the shot's still into a Speaking node (its first voiced line); refused without a still."""
    from fastapi.testclient import TestClient
    from test_graphs_k2b import _app
    with TestClient(_app(tmp_path)) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        s = cl.post("/story/shots", json={"name": "Talk"}).json()
        r = cl.post(f"/story/shots/{s['id']}/versions/v1/draft", json={"starter": "speaking"})
        assert r.status_code == 422 and "no still" in r.json()["detail"]
