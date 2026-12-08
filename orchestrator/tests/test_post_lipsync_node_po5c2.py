"""PO5c-2 (D218): Lip-sync as a node of the Post graph — A pass over frames speaking the shot's lines at Clay's places. The places as Clay's
Lines lane lays them (tracks.ts lineSpans' own case), the speaker (the only one with a voiced line, or named), the fingerprint seeing the
shot's lines (a line voiced again makes the node stale; the other presets' fingerprints unchanged), the plan's jobs, and the chain over a
node's frames on the fake engine for both mouths — the read, the talking head (or the model's mouth), the heads pasted into the node's folder."""
from __future__ import annotations

import asyncio
import sys
from pathlib import Path
from types import SimpleNamespace

import numpy as np
import pytest
from PIL import Image
from pydantic import BaseModel

from loom2 import shot_lines
from loom2.nodegraph import KINDS, Ctx, Graph, NodeKind, Value, run
from loom2.nodegraph import kinds as K
from loom2.nodegraph.compile import fingerprints
from loom2.recipes import parse_recipe
from loom2.roster import ROSTER_BY_ID

L = lambda text, speaker=None, aid=None: SimpleNamespace(text=text, speaker=speaker, audio_asset_id=aid)   # noqa: E731


def test_clay_places_are_the_lines_lane_s():
    """tracks.test.ts: the first line voiced 2.5 s from the shot's start (frames 0–59 at 24), a blank line no place, the third by its nine
    words after six frames of breath."""
    lines = [L("Do you know whose seal this is?", "prf_ines", "ast_a"), L("", None, None), L("A heron. I have not seen it in years.", "prf_tomas", None)]
    got = shot_lines.clay_places(lines, {"ast_a": 2.5}, 24)
    assert [(g["index"], round(g["t_in"] * 24), g["voiced"]) for g in got] == [(0, 0, True), (2, 60 + shot_lines.LINE_GAP_FRAMES, False)]
    assert got[0]["seconds"] == 2.5 and abs(got[1]["seconds"] - 9 / 2.6) < 1e-9
    assert shot_lines._round(2.5) == 3 and shot_lines._round(3.5) == 4                       # JavaScript's rounding, not Python's


def _scene(monkeypatch, lines, fps=16, names=None):
    monkeypatch.setattr(shot_lines, "_scene", lambda ws, gid: (None, None, SimpleNamespace(lines=lines), fps) if gid == "grf_lips" else (_ for _ in ()).throw(ValueError("no shot")))
    import loom2.story as story
    people = [SimpleNamespace(id=k, name=v) for k, v in (names or {}).items()]
    monkeypatch.setattr(story, "StoryStore", lambda ws: SimpleNamespace(profiles=lambda: people))


def test_whose_lines(tmp_path: Path, monkeypatch):
    root = tmp_path / "p"
    (root / "assets").mkdir(parents=True)
    ws = SimpleNamespace(path=root)
    path_of = lambda aid: root / "assets" / f"{aid}.wav"                                         # noqa: E731
    secs = {"ast_m1": 1.0, "ast_n1": 0.5, "ast_m2": 2.0}.get
    lines = [L("Over here.", "prf_mara", "ast_m1"), L("No.", "prf_nora", "ast_n1"), L("Come on, now.", "prf_mara", "ast_m2"), L("Later.", "prf_mara", None)]
    _scene(monkeypatch, lines, 16, {"prf_mara": "Mara", "prf_nora": "Nora"})
    with pytest.raises(ValueError, match="2 speakers"):
        shot_lines.speaker_lines(ws, "grf_lips", None, secs, path_of)
    sp, got, left = shot_lines.speaker_lines(ws, "grf_lips", "mara", secs, path_of)              # by name, any case
    assert sp == "prf_mara" and left == ["Later."]                                               # not voiced yet: said, not spoken
    assert [(g["path"], g["t_in"], g["t_out"], g["asset_id"]) for g in got] == [("assets/ast_m1.wav", 0.0, 1.0, "ast_m1"),
                                                                                ("assets/ast_m2.wav", round((16 + 6 + 8 + 6) / 16, 4), round((16 + 6 + 8 + 6) / 16 + 2.0, 4), "ast_m2")]
    assert shot_lines.speaker_lines(ws, "grf_lips", "prf_nora", secs, path_of)[1][0]["t_in"] == round(22 / 16, 4)
    with pytest.raises(ValueError, match="no voiced line"):
        shot_lines.speaker_lines(ws, "grf_lips", "Kai", secs, path_of)
    _scene(monkeypatch, [L("Over here.", "prf_mara", "ast_m1")])
    assert shot_lines.speaker_lines(ws, "grf_lips", None, secs, path_of)[0] == "prf_mara"       # the only speaker
    _scene(monkeypatch, [L("Over here.", "prf_mara", None)])
    with pytest.raises(ValueError, match="voiced yet"):
        shot_lines.speaker_lines(ws, "grf_lips", None, secs, path_of)
    with pytest.raises(ValueError, match="no shot"):
        shot_lines.speaker_lines(ws, "grf_other", None, secs, path_of)


def _graph(preset: str, **props) -> Graph:
    return Graph.model_validate({"id": "grf_lips", "name": "post", "nodes": [
        {"id": "src", "kind": "frames_here"},
        {"id": "lips", "kind": "video_pass", "props": {"preset": preset, "pick": [10, 10, 0], **props}, "inputs": {"frames": {"node": "src"}}}]})


class _None(BaseModel):
    pass


def test_the_fingerprint_sees_the_shot_s_lines(tmp_path: Path, monkeypatch):
    make = lambda ctx, p, ins, here: ({"out": Value(type="frames", paths=["a.png"], meta={"rate": 16})}, {})   # noqa: E731
    monkeypatch.setitem(KINDS, "frames_here", NodeKind("frames_here", "Frames", {}, {"out": "frames"}, _None, make=make))
    lines = [L("Over here.", "prf_mara", "ast_m1")]
    _scene(monkeypatch, lines)
    ctx = Ctx(root=tmp_path)
    face_before = fingerprints(_graph("face"), ctx)["lips"]
    a = fingerprints(_graph("lipsync"), ctx)["lips"]
    lines[0].audio_asset_id = "ast_m1b"                                                          # voiced again
    b = fingerprints(_graph("lipsync"), ctx)["lips"]
    assert a != b and fingerprints(_graph("face"), ctx)["lips"] == face_before                    # Face's fingerprint as before
    assert fingerprints(_graph("lipsync", mouth="model"), ctx)["lips"] != b
    # JF3: a pass made before PO5c-2 (no speaker, no mouth written) fingerprints as it did — the two settings at their defaults are not seen
    assert K.props_key(_graph("face").nodes[1]) == K.props_key(_graph("face", mouth="head").nodes[1])


def test_the_plan_s_jobs():
    frames = Value(type="frames", paths=[""] * 161, meta={"size": [64, 64]})
    prep = {"frames": [f"x/{i:04d}.png" for i in range(161)], "rate": 16, "into": "graphs/grf_lips/lips/out", "lines": [{"path": "a/l.wav", "t_in": 0.0, "t_out": 1.0}] * 2, "speaker": "prf_mara"}
    p = K.VideoPassProps(preset="lipsync", pick=[1, 1, 0])
    jobs = K.video_pass_recipes(p, {"frames": frames}, prep)
    assert [j["step"]["stage"] for j in jobs] == ["read", "face_video", "face_video", "head", "head", "head"]
    r = parse_recipe(jobs[0])
    assert r.preset == "lipsync" and r.scope == "below" and r.lines and r.speaker == "prf_mara" and r.mouth == "head" and r.frames
    jobs = K.video_pass_recipes(p.model_copy(update={"mouth": "model"}), {"frames": frames}, prep)
    assert [j["step"]["stage"] for j in jobs] == ["read", "head", "head", "head", "mouth"]
    ph = K._pass_placeholders(p, {"frames": frames})                                              # the plan's stand-in line keeps the recipe valid
    parse_recipe(K.video_pass_recipe(p, {"frames": frames}, ph))


@pytest.mark.parametrize("mouth", ["head", "model"])
async def test_the_chain_runs_over_a_node_s_frames(tmp_path: Path, object_info: dict, monkeypatch, mouth: str):
    import test_lifecycle
    from test_compositions_ae1 import N, S
    from test_layer_pass_ae4 import _wav
    from loom2.models import registry
    from loom2.nodegraph.backend import InProcessBackend
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        if mouth == "model":
            ck = tmp_path / "lipsync" / "checkpoints"
            ck.mkdir(parents=True)
            (ck / "latentsync_unet.pt").write_bytes(b"x")
            rig.app.update_settings({"lipsync": {"python": sys.executable, "run": str(Path(__file__).parent / "fake_lipsync.py"), "checkout": str(ck.parent)}})
        reader = next(s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector"))
        animate, s2v = registry.animate_specs()[0], registry.lipsync_specs()[0]
        for rids in (reader.weights(), [reader.roles.extra["detector"]], animate.weights(), s2v.weights(), ["sam3"]):
            for rid in rids:
                e = ROSTER_BY_ID[rid]
                (tmp_path / "models" / e.folder).mkdir(parents=True, exist_ok=True)
                (tmp_path / "models" / e.folder / e.name).write_bytes(b"x" * 16)
        a = rig.catalogue.ingest_file(_wav(tmp_path / "line.wav", seconds=0.5), kind="audio", move=False, duration_s=0.5)
        _scene(monkeypatch, [L("Over here.", "prf_mara", a.id)], 16, {"prf_mara": "Mara"})
        src = rig.ws.path / "graphs" / "grf_lips" / "src"
        src.mkdir(parents=True)
        for i in range(N):
            Image.fromarray(np.full((S, S, 3), 90 + i, np.uint8)).save(src / f"{i:04d}.png")
        frames = [f"graphs/grf_lips/src/{i:04d}.png" for i in range(N)]
        make = lambda ctx, p, ins, here: ({"out": Value(type="frames", paths=frames, meta={"size": [S, S], "rate": 16})}, {})   # noqa: E731
        monkeypatch.setitem(KINDS, "frames_here", NodeKind("frames_here", "Frames", {}, {"out": "frames"}, _None, make=make))
        rig.queue.load()
        await rig.queue.start()
        g = _graph("lipsync", mouth=mouth, speaker="Mara")
        g.node("lips").props["pick"] = [S * 0.3, S * 0.15, 1]
        be = InProcessBackend(rig.ws, rig.catalogue, rig.queue, asyncio.get_running_loop(), g.id, poll_s=0.05)
        rep = await asyncio.to_thread(run, g, Ctx(root=rig.ws.path, backend=be), lambda x: None, log=lambda s: None)
        made = next(r for r in rep if r["node"] == "lips")
        assert made["state"] == "made", made
        stages = [rig.queue.jobs[j].recipe["step"]["stage"] for j in made["job_ids"]]
        first = rig.queue.jobs[made["job_ids"][0]].recipe
        assert first["speaker"] == "prf_mara" and first["lines"][0]["asset_id"] == a.id and first["lines"][0]["t_out"] == 0.5
        if mouth == "head":
            assert stages[:2] == ["read", "face_video"] and set(stages[2:]) == {"head"}
        else:
            assert stages[0] == "read" and stages[-1] == "mouth" and set(stages[1:-1]) == {"head"}
        out = g.node("lips").takes[-1].outputs["out"]
        assert len(out.paths) == N and all(p.startswith("graphs/grf_lips/lips/") for p in out.paths)
        assert not ((rig.ws.path / out.paths[0]).parent.parent / "work").exists()                    # the work folder gone, the frames kept
        assert not list((rig.ws.path / "finals").glob("*/final.json"))                               # no Final made or touched
    finally:
        await rig.close()


def test_the_shot_found_from_its_post_graph(tmp_path: Path):
    """No stand-ins: a shot made as the app makes it, a voiced line on its own node, its version's Post graph named — the node's graph
    finds the shot, the lines come at the scene's rate (a new scene's 24), the salt moves when the line is voiced again."""
    from fastapi.testclient import TestClient
    from loom2.api import create_app
    from loom2.config import AppState
    from loom2.story import StoryStore
    from loom2.workspace import Workspace
    state = tmp_path / "state"
    AppState(state).update_settings({"engine": {"python": str(tmp_path / "missing.exe"), "health_timeout_s": 1}, "models_root": str(tmp_path / "models"), "mounted_model_trees": []})
    app = create_app(state)
    with TestClient(app, headers={"X-Loom-Token": app.state.services.app.token}) as cl:
        assert cl.post("/project", json={"path": str(tmp_path / "p"), "name": "p", "size_cap_gb": 10}).status_code == 200
        ws = Workspace(tmp_path / "p")
        a = cl.post("/story/flow/shots", json={"title": "Gate", "scene": "new"}).json()
        prof = cl.post("/story/profiles", json={"name": "Mara", "cls": "character"}).json()
        ss = StoryStore(ws)
        ss.patch_node(a["id"], {"lines": [{"speaker": prof["id"], "text": "Over here.", "audio_asset_id": "ast_m1"}, {"speaker": prof["id"], "text": "Come on.", "audio_asset_id": "ast_m2"}]})
        shot = ss.shot(a["shot_id"])
        ss.set_shot_post(shot.id, shot.current, "grf_lips")
        assert shot_lines.shot_of_graph(ws, "grf_lips")[0].id == shot.id and shot_lines.shot_of_graph(ws, "grf_none") is None
        sp, got, _ = shot_lines.speaker_lines(ws, "grf_lips", None, {"ast_m1": 1.0, "ast_m2": 0.5}.get, lambda aid: ws.path / "assets" / f"{aid}.wav")
        assert sp == prof["id"] and [(g["t_in"], g["t_out"]) for g in got] == [(0.0, 1.0), (round(30 / 24, 4), round(30 / 24 + 0.5, 4))]
        s0 = shot_lines.salt(ws, "grf_lips")
        ss.patch_node(a["id"], {"lines": [{"speaker": prof["id"], "text": "Over here.", "audio_asset_id": "ast_m1b"}, {"speaker": prof["id"], "text": "Come on.", "audio_asset_id": "ast_m2"}]})
        assert shot_lines.salt(ws, "grf_lips") != s0 and shot_lines.salt(ws, "grf_none") == "lines:none"
