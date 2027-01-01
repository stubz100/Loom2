"""S0 (c), a fourth model (D315; the marks stand in .docs/proto05/18-the-movement-trials.md (c), written before the first run): LTX-2.5 with the
control file trained on LTX-2.3, the way Lightricks' own guide has it (docs.ltx.io, Union Control, read 2027-01-01), on the same drawings, the
same first pictures, the same words, the same size and the same scorer as the other three.

    orchestrator/.venv/Scripts/python.exe engine/spikes/s0c_ltx25.py run [names …] | films | sheet
"""
from __future__ import annotations

import sys

import numpy as np
import s0c_openpose as s0
from PIL import Image, ImageDraw

SCENES = ("plain_walk", "plain_jog", "plain_crouch", "talk2", "cross2")
NAMES = {f"ltx25_{s}": {"model": "ltx", "scene": s, "v": 25} for s in SCENES}
THREE, FIVE = s0.e11.LTX, "ltx25-distilled-bf16"
_jobs, _graph = s0.jobs, s0.graph
s0.jobs = lambda: {**_jobs(), **NAMES}


def graph(job: dict, e, name: str, seed: int) -> tuple[dict, str]:
    """loom2's own graph of the model, its control file and the drawing put in as the trial did for 2.3 (e11.ltx_graph)."""
    s0.e11.LTX = FIVE if job.get("v") == 25 else THREE
    try:
        return _graph(job, e, name, seed)
    finally:
        s0.e11.LTX = THREE


s0.graph = graph


def films() -> None:
    """Each movement: the drawing, LTX-2.3, LTX-2.5 side by side, as they run."""
    for s in SCENES:
        rows = [sorted((s0.OUT / d).glob("*.png")) for d in (f"guides/{s}_ltx", f"made/ltx_{s}", f"made/ltx25_{s}")]
        if not all(rows):
            continue
        out = s0.OUT / "beside" / s; out.mkdir(parents=True, exist_ok=True)
        for i in range(min(map(len, rows))):
            S = Image.new("RGB", (3 * 640 + 8, 360), "#1c1c1c")
            for c, r in enumerate(rows):
                S.paste(Image.open(r[i]).convert("RGB").resize((640, 360), Image.LANCZOS), (c * 644, 0))
            S.save(out / f"{i:04d}.png")
        s0.film(sorted(out.glob("*.png")), s0.OUT / f"beside_{s}.mp4", 24); print(s0.OUT / f"beside_{s}.mp4")


def sheet() -> None:
    done = s0.kept(); W, H = 300, 169; rows = [s for s in SCENES if f"ltx25_{s}" in done]
    S = Image.new("RGB", (7 * (W + 6) + 6, len(rows) * (3 * H + 30) + 6), "#1c1c1c"); d = ImageDraw.Draw(S)
    for r, s in enumerate(rows):
        x, was = done[f"ltx25_{s}"], done.get(f"ltx_{s}", {}); y = 6 + r * (3 * H + 30)
        d.text((8, y), f"{s} · the drawing, LTX-2.3, LTX-2.5 · 2.5: {x['s']} s, {x['gb']} GB, joints {x['pck']}, worst {x['worst']}, found {x['found']} · 2.3: {was.get('s')} s, joints {was.get('pck')}", fill="#eee")
        for k, where in enumerate((f"guides/{s}_ltx", f"made/ltx_{s}", f"made/ltx25_{s}")):
            pics = sorted((s0.OUT / where).glob("*.png"))
            for c, i in enumerate(np.linspace(0, len(pics) - 1, 7).round().astype(int) if pics else []):
                S.paste(Image.open(pics[i]).convert("RGB").resize((W, H)), (6 + c * (W + 6), y + 16 + k * (H + 2)))
    S.save(s0.OUT / "sheet_ltx25.jpg", quality=88); print(s0.OUT / "sheet_ltx25.jpg")


if __name__ == "__main__":
    {"run": lambda: s0.run(sys.argv[2:] or list(NAMES)), "films": films, "sheet": sheet}[sys.argv[1]]()
