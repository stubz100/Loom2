"""RS6e (D197 P16, proto02 05 A30 · A43): the finished shot is delivered at the shot's rate — its scene's, unless the Output names one; an F16
final is conformed by RIFE from 16 to that rate (24 as before when the scene is at 24), the same span first to last frame; the conform's
rates reach RIFE only when they are not D27's 16 → 24."""
from __future__ import annotations

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parents[1]))


def test_the_shots_rate_is_the_delivery_rate(tmp_path: Path):
    from loom2.engine.finishers import out_rate
    from loom2.final_assembly import conformed_frames
    from loom2.finals import Final
    from loom2.recipes import RenderSettings
    from loom2.stages import StageStore
    from loom2.workspace import Workspace
    ws = Workspace.create(tmp_path / "p", name="P")
    stages = StageStore(ws)
    st = stages.create("Room", {"w": 1920, "h": 1080, "fps": 25})
    f = Final(stage_id=st.id, camera_id=st.cameras[0].id, stage_revision=0, range={"start": 0, "end": 3}, size={"w": 128, "h": 128}, frames=4)
    assert out_rate(ws, f) == 25                                                                   # the scene's rate
    assert out_rate(ws, f.model_copy(update={"render": RenderSettings(rate=30)})) == 30           # the Output's, when named
    assert out_rate(ws, f.model_copy(update={"stage_id": "stg_gone"})) == 24                       # no scene: 24, as before
    assert [conformed_frames(81, 16, 24), conformed_frames(81, 16, 25), conformed_frames(81, 16, 30), conformed_frames(9, 16, 24)] == [121, 126, 151, 13]


def test_the_conform_names_another_rate_to_rife(tmp_path: Path, monkeypatch):
    from loom2 import final_assembly
    seen: list[tuple] = []

    def fake(src, dst, n, cancelled=None, **kw):
        seen.append((n, kw))
        dst.mkdir(parents=True, exist_ok=True)
        return []
    monkeypatch.setattr(final_assembly, "conform_24", fake)
    src = tmp_path / "in"
    src.mkdir()
    from PIL import Image
    Image.new("RGBA", (8, 8), (10, 20, 30, 255)).save(src / "0000.png")
    final_assembly.conform_24_alpha(src, tmp_path / "out", 1)
    final_assembly.conform_24_alpha(src, tmp_path / "out2", 1, rate_in=16, rate_out=25)
    assert seen == [(1, {}), (1, {"rate_in": 16, "rate_out": 25})]                                # D27's default unnamed; another rate named
