"""PO5c-1 (D218): Lip-sync over everything below — the column step. The speaker's lines as laid on the composition's lanes handed to the chain
(LayerPass.lines), the recipe's rules (a person picked, the lines, the talking head's mouth; lines only here; inside the project), the line
windows cut from them, the route's speaker (the only one by default, refused among several) and the chain through the fake engine: the read,
the talking head per window, the head batches with the face video, the paste over the stack below — a processing step that keeps its speaker."""
from __future__ import annotations

import sys
from pathlib import Path
from types import SimpleNamespace

import pytest
from fastapi import HTTPException
from PIL import Image
from pydantic import ValidationError

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))
from loom2.recipes import LayerPass  # noqa: E402

BASE = {"kind": "layer_pass", "final_id": "fin_1", "layer_id": "fig", "preset": "lipsync", "model_id": "x", "scope": "below",
        "step": {"take_id": "take_00ab12cd", "stage": "read", "k": 0}, "pick": [40.0, 30.0, 1], "mouth": "head"}
LINE = {"path": "finals/fin_1/comp/audio/a.wav", "t_in": 0.0, "t_out": 0.5, "start": 0.0, "text": "Hello", "asset_id": "ast_a"}


def test_the_recipe():
    ok = LayerPass.model_validate(BASE | {"lines": [LINE], "speaker": "prf_mara"})
    LayerPass.model_validate(BASE | {"lines": [LINE], "mouth": "model"})                    # AE4d's switch below too: the lip-sync model on the heads
    assert ok.lines and ok.lines[0].path == LINE["path"] and ok.speaker == "prf_mara"
    for bad, why in ((BASE, "lines"),                                                     # no line laid
                     (BASE | {"lines": [LINE], "pick": None}, "person"),                   # nobody picked
                     (BASE | {"lines": [LINE | {"path": "C:/elsewhere/a.wav"}]}, "inside the project"),
                     (BASE | {"lines": [LINE | {"path": "../a.wav"}]}, "inside the project"),
                     (BASE | {"lines": [LINE | {"loud": 1}]}, "extra"),
                     (BASE | {"preset": "face", "lines": [LINE]}, "Lip-sync's"),           # lines only on Lip-sync below
                     (BASE | {"preset": "face", "speaker": "prf_mara"}, "Lip-sync's"),
                     (BASE | {"lines": [LINE], "scope": "layer", "pick": None}, "Lip-sync's")):
        with pytest.raises(ValidationError, match=why):
            LayerPass.model_validate(bad)


def test_the_windows(tmp_path: Path):
    from loom2.engine.finishers import lipsync_windows
    from test_layer_pass_ae4 import _wav
    root = tmp_path / "p"
    (root / "finals").mkdir(parents=True)
    _wav(root / "finals" / "a.wav", seconds=1.0)
    work = tmp_path / "work"
    work.mkdir()
    rec = LayerPass.model_validate(BASE | {"lines": [LINE | {"path": "finals/a.wav", "t_in": 0.25, "t_out": 0.75, "start": 0.25}]})
    wins = lipsync_windows(rec, root, 16, 32, work)
    assert len(wins) == 1 and wins[0]["f0"] == 4 and "path" not in wins[0] and wins[0]["text"] == "Hello"
    assert (work / "line_0.wav").is_file() and (work / "line_0.wav").stat().st_size > 44
    with pytest.raises(ValueError, match="plays over"):                                   # past the shot's end
        lipsync_windows(LayerPass.model_validate(BASE | {"lines": [LINE | {"path": "finals/a.wav", "t_in": 5.0, "t_out": 6.0}]}), root, 16, 32, work)
    with pytest.raises(ValueError, match="missing"):
        lipsync_windows(LayerPass.model_validate(BASE | {"lines": [LINE | {"path": "finals/gone.wav"}]}), root, 16, 32, work)


def test_the_laid_lines(tmp_path: Path):
    from loom2.routes.finals import laid_lines
    root = tmp_path / "p"
    a = root / "finals" / "fin_1" / "comp" / "audio"
    a.mkdir(parents=True)
    t = [{"in": 0.0, "out": 0.5, "start": 0.0, "path": str(a / "m1.wav"), "speaker": "prf_mara", "text": "Hi", "asset_id": "ast_1"},
         {"in": 1.0, "out": 1.5, "start": 0.1, "path": str(a / "m2.wav"), "speaker": "prf_mara", "text": "Go", "asset_id": "ast_2"},
         {"in": 0.5, "out": 1.0, "start": 0.0, "path": str(a / "n1.wav"), "speaker": "prf_nora", "text": "No", "asset_id": "ast_3"}]
    ws = SimpleNamespace(path=root)

    def cs(rows):
        return SimpleNamespace(audio_timing=lambda f, c: rows)
    sp, lines = laid_lines(ws, cs(t[:2]), None, None, None)                                # one speaker: theirs by default
    assert sp == "prf_mara" and [x["path"] for x in lines] == ["finals/fin_1/comp/audio/m1.wav", "finals/fin_1/comp/audio/m2.wav"]
    assert lines[1] == {"path": "finals/fin_1/comp/audio/m2.wav", "t_in": 1.0, "t_out": 1.5, "start": 0.1, "text": "Go", "asset_id": "ast_2"}
    LayerPass.model_validate(BASE | {"lines": lines, "speaker": sp})                       # what the route hands the chain passes the recipe
    with pytest.raises(HTTPException, match="2 speakers"):
        laid_lines(ws, cs(t), None, None, None)
    sp, lines = laid_lines(ws, cs(t), None, None, "prf_nora")
    assert sp == "prf_nora" and [x["text"] for x in lines] == ["No"]
    with pytest.raises(HTTPException, match="no line laid"):
        laid_lines(ws, cs(t), None, None, "prf_kai")
    with pytest.raises(HTTPException, match="no line is laid"):
        laid_lines(ws, cs([]), None, None, None)
    with pytest.raises(HTTPException, match="no speaker"):
        laid_lines(ws, cs([t[0] | {"speaker": None}]), None, None, None)


@pytest.mark.parametrize("mouth", ["head", "model"])
async def test_the_chain_over_everything_below(tmp_path: Path, object_info: dict, mouth: str):
    """The read, one talking head for the line's window (S2V), the head batches with the face video (Wan Animate), the heads pasted over the
    stack below: a processing step named Lip-sync with its speaker, `in/` and `work/` gone. `model`: no talking head — the head batches
    rendered calm, then the lip-sync model (the fake runner) redraws the mouth from the step's lines before the paste."""
    import test_lifecycle
    from test_compositions_ae1 import FAKE as EC_FAKE, N, S, _final_assembled
    from test_layer_pass_ae4 import _wav
    from loom2.compositions import CompositionStore
    from loom2.effectcraft import EffectCraft
    from loom2.finals import FinalStore
    from loom2.models import registry
    from loom2.origin import JobOrigin
    from loom2.roster import ROSTER_BY_ID
    from loom2.routes.finals import laid_lines
    from loom2.stages import StageStore
    rig = test_lifecycle.Rig(tmp_path, object_info)
    try:
        rig.app.update_settings({"effectcraft": {"cli": str(EC_FAKE)}})
        if mouth == "model":
            ck = tmp_path / "lipsync" / "checkpoints"
            ck.mkdir(parents=True)
            (ck / "latentsync_unet.pt").write_bytes(b"x")
            rig.app.update_settings({"lipsync": {"python": sys.executable, "run": str(Path(__file__).parent / "fake_lipsync.py"), "checkout": str(ck.parent)}})
        st = StageStore(rig.ws).create("Room")
        f, _ = _final_assembled(rig.ws, st.id, st.cameras[0].id, tmp_path / "src")
        ec = EffectCraft(rig.app)
        cs = CompositionStore(rig.ws)
        c = cs.make(f, ec)
        store = FinalStore(rig.ws)
        wav = _wav(tmp_path / "line.wav", seconds=0.5)
        meta = {"final_layer": None, "asset_id": "ast_line1", "node_id": None, "index": None, "speaker": "prf_mara", "text": "Hello there", "duration_s": 0.5}
        c = cs.add_audio(store.get(f.id), ec, wav, meta, 0.0625, "Mara · Hello there")
        ec.stop()
        speaker, lines = laid_lines(rig.ws, cs, f, c, None)
        assert speaker == "prf_mara" and len(lines) == 1
        reader = next(s for s in registry.SPECS.values() if s.recipes.keypoints and s.roles.extra.get("detector"))
        animate = registry.animate_specs()[0]
        s2v = registry.lipsync_specs()[0]
        for rids in (reader.weights(), [reader.roles.extra["detector"]], animate.weights(), s2v.weights(), ["sam3"]):
            for rid in rids:
                e = ROSTER_BY_ID[rid]
                p = tmp_path / "models" / e.folder / e.name
                p.parent.mkdir(parents=True, exist_ok=True)
                p.write_bytes(b"x" * 16)
        rig.queue.load()
        await rig.queue.start()
        data = {"kind": "layer_pass", "final_id": f.id, "layer_id": "fig", "preset": "lipsync", "strength": 0.1, "model_id": reader.id, "scope": "below",
                "step": {"take_id": "take_00ab12cd", "stage": "read", "k": 0}, "pick": [S * 0.3, S * 0.15, 1], "lines": lines, "speaker": speaker, "mouth": mouth}
        job = rig.queue.submit(data, origin=JobOrigin(suite="stage", surface="final_layer", ref=f.id, payload={"layer": "fig", "pass": "lipsync", "scope": "below"}))[0]
        j = await rig.wait(job.id, timeout=120)
        assert j.status == "done", (j.error, j.log_tail[-5:])
        assert any(("line window(s) to speak" if mouth == "head" else "the mouth by the lip-sync model") in line for line in j.log_tail)
        stages = []
        nxt = j.result["next_job_id"]
        while nxt:
            jn = await rig.wait(nxt, timeout=120)
            assert jn.status == "done", (jn.error, jn.log_tail[-5:])
            stages.append((jn.recipe["step"]["stage"], jn.recipe["step"]["k"], jn.recipe["model_id"]))
            if jn.recipe["step"]["stage"] == "head":
                assert jn.result["compiled"]["face"] is True                          # the talking heads ride the head batches (the model's mouth: the reference head, calm)
            nxt = jn.result.get("next_job_id")
        if mouth == "head":
            assert stages[0] == ("face_video", 0, s2v.id) and all(s[0] == "head" and s[2] == animate.id for s in stages[1:]) and len(stages) >= 2
        else:
            assert stages[-1][:2] == ("mouth", 0) and all(s[0] == "head" for s in stages[:-1]) and len(stages) >= 2
            assert any("mouth by the model" in line for line in jn.log_tail)
        assert any("lip-sync over the stack" in line for line in jn.log_tail)
        f2 = store.get(f.id)
        rec = next(p for p in f2.processing if p.id == "proc_00ab12cd")
        assert rec.preset == "lipsync" and rec.speaker == "prf_mara" and rec.mouth == mouth and rec.frames == N and rec.pick == data["pick"]
        d = store.processing_dir(f.id, "proc_00ab12cd")
        assert len(list((d / "frames").glob("*.png"))) == N and Image.open(d / "frames" / "0000.png").size == (S, S)
        assert not (d / "in").exists() and not (d / "work").exists()
    finally:
        await rig.close()
