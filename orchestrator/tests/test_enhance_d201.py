"""D201: LTX's prompt enhancer — a job that stops loom2's engine and runs on its own engine on the plain eager path, never on loom2's engine."""
from __future__ import annotations

import asyncio
from pathlib import Path

import pytest

from fake_comfy import FakeComfy
from PIL import Image

from loom2 import enhance
from loom2.engine.client import ComfyClient
from loom2.engine.pipeline import plan
from loom2.models import registry
from loom2.recipes import EnhanceWords
from test_lifecycle import Rig


def test_plain_argv_drops_dynamic_vram_and_takes_its_own_port_and_folders(tmp_path: Path):
    base = ["py", "main.py", "--listen", "127.0.0.1", "--port", "8188", "--disable-auto-launch", "--reserve-vram", "1.5", "--vram-headroom", "5.0",
            "--async-offload", "--lowvram", "--log-stdout", "--output-directory", "S/engine_out", "--temp-directory", "S/engine_tmp",
            "--user-directory", "S/engine_user", "--input-directory", "S/engine_in"]
    out = enhance.EnhancerEngine.plain_argv(base, 8189, tmp_path)
    assert out[out.index("--port") + 1] == "8189"
    for flag in ("--reserve-vram", "--vram-headroom", "--async-offload", "--lowvram", "1.5", "5.0"):
        assert flag not in out, flag
    for flag in enhance.PLAIN_FLAGS:
        assert out.count(flag) == 1, flag
    assert out[out.index("--output-directory") + 1] == str(tmp_path / "enhancer_out")
    assert out[out.index("--input-directory") + 1] == str(tmp_path / "enhancer_in")
    assert "--disable-auto-launch" in out and "--log-stdout" in out


def test_first_copy_keeps_one_paragraph():
    para = "A medium close-up frames a young woman with bright red hair in braids, standing in a wet alley."
    assert enhance.first_copy(f"{para} {para} {para[:30]}") == para
    assert enhance.first_copy("  short text  ") == "short text"


def test_the_enhancer_is_planned_as_a_gpu_job_off_the_engine():
    p = plan(EnhanceWords(words="a woman turns", asset_id="ast_x"))
    assert p.engine is False and p.gpu is True and p.model_id is None
    assert p.params["model_id"] == registry.default_model("enhance_words") and "source" in p.needs and p.estimate["seconds"] > 0
    ltx = [s for s in registry.video_specs() if s.recipes.enhancer]
    assert ltx and all(registry.get(s.recipes.enhancer).recipes.enhance for s in ltx)        # every LTX spec names an enhancer


class _FakeEnhancer:
    """The enhancer's engine in a test: a second FakeComfy, already up; start / stop recorded."""
    fake: FakeComfy | None = None
    started = 0
    stopped = 0

    def __init__(self, app, base_argv, cwd):
        self.client = ComfyClient("127.0.0.1", _FakeEnhancer.fake.port)

    async def start(self):
        _FakeEnhancer.started += 1

    async def stop(self):
        _FakeEnhancer.stopped += 1
        await self.client.aclose()

    def alive(self):
        return True

    def log_text(self):
        return ""


def _picture(rig: Rig, tmp: Path) -> str:
    src = tmp / "start.png"
    Image.new("RGB", (64, 36), (120, 80, 60)).save(src)
    return rig.catalogue.ingest_file(src, kind="image").id


def _enhancer(rig: Rig, tmp: Path, monkeypatch, **kw) -> FakeComfy:
    w = tmp / "models" / "text_encoders" / "gemma4_e2b_it_bf16.safetensors"
    w.parent.mkdir(parents=True, exist_ok=True)
    w.write_bytes(b"x" * 16)
    rig.roster.scan()
    fake = FakeComfy(rig.fake.object_info, tmp / "enh_out", **kw)
    fake.port = fake.start()
    _FakeEnhancer.fake, _FakeEnhancer.started, _FakeEnhancer.stopped = fake, 0, 0
    monkeypatch.setattr(enhance, "EnhancerEngine", _FakeEnhancer)
    return fake


async def test_enhance_runs_on_its_own_engine_and_leaves_the_text(tmp_path: Path, object_info, monkeypatch):
    rig = Rig(tmp_path, object_info)
    fake = _enhancer(rig, tmp_path, monkeypatch)
    try:
        rig.queue.load()
        await rig.queue.start()
        job = rig.queue.submit({"kind": "enhance_words", "words": "she turns to the camera", "asset_id": _picture(rig, tmp_path)})[0]
        j = await rig.wait(job.id)
        assert j.status == "done", j.error
        assert j.result["text"].startswith("A medium shot: she turns to the camera") and j.result["words_out"] > j.result["words_in"]
        assert _FakeEnhancer.started == 1 and _FakeEnhancer.stopped == 1
        assert len(fake.prompts) == 1 and not rig.fake.prompts                              # loom2's engine was sent nothing
        g = fake.prompts[0]["graph"]
        gen = next(n for n in g.values() if n["class_type"] == "TextGenerateLTX2Prompt")
        assert gen["inputs"]["prompt"] == "she turns to the camera" and gen["inputs"]["use_default_template"] is True
        assert next(n for n in g.values() if n["class_type"] == "CLIPLoader")["inputs"]["type"] == "ltxv"
        assert gen["inputs"]["image"] and any(n["class_type"] == "LoadImage" for n in g.values())      # read against the start picture
    finally:
        fake.stop()
        await rig.close()


async def test_a_fault_in_the_enhancer_halts_the_queue(tmp_path: Path, object_info, monkeypatch):
    rig = Rig(tmp_path, object_info)
    fake = _enhancer(rig, tmp_path, monkeypatch, behaviour="fault")
    try:
        rig.queue.load()
        await rig.queue.start()
        a = rig.queue.submit({"kind": "enhance_words", "words": "she turns", "asset_id": _picture(rig, tmp_path)})[0]
        b = rig.queue.submit({"kind": "t2i", "prompt_text": "a cat", "seeds": [1], "width": 64, "height": 64})[0]
        j = await rig.wait(a.id)
        assert j.status == "failed" and j.error.startswith("GPU fault") and "queue paused" in j.error, j.error
        await asyncio.sleep(0.5)
        st = rig.queue.state()
        assert st["paused"] and st["halted"].startswith("GPU fault"), st
        assert rig.queue.get(b.id).status == "queued" and not rig.fake.prompts                # nothing more went to the card
        assert _FakeEnhancer.stopped == 1
    finally:
        fake.stop()
        await rig.close()


async def test_an_ordinary_enhancer_error_fails_the_job_only(tmp_path: Path, object_info, monkeypatch):
    rig = Rig(tmp_path, object_info)
    fake = _enhancer(rig, tmp_path, monkeypatch, behaviour="error")
    try:
        rig.queue.load()
        await rig.queue.start()
        j = await rig.wait(rig.queue.submit({"kind": "enhance_words", "words": "she turns", "asset_id": _picture(rig, tmp_path)})[0].id)
        assert j.status == "failed" and "the enhancer failed" in j.error and not rig.queue.state()["halted"], j.error
    finally:
        fake.stop()
        await rig.close()


@pytest.mark.parametrize("words", ["", "x" * 4001])
def test_the_words_are_bounded(words):
    with pytest.raises(ValueError):
        EnhanceWords(words=words, asset_id="ast_x")


def test_the_start_picture_is_required():
    """2026-11-18 on the rig: without a picture the enhancer made up another person (light brown hair, a white t-shirt)."""
    with pytest.raises(ValueError):
        EnhanceWords(words="she turns")
