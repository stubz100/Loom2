"""PO4b (D224) on the real EffectCraft (CPU, no GPU job): a Widen step's layer — the grown canvas, the picture in it at (left, top) — placed as
compositions._place_widened does (anchor in its middle, position = middle − (left, top)); the comp's frame must be the picture exactly."""
from __future__ import annotations

import io
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "orchestrator"))
from loom2.config import AppState  # noqa: E402
from loom2.effectcraft import EffectCraft  # noqa: E402

SRC = ROOT / "engine/spikes/out/ae4a/before.png"


def main() -> None:
    pic = Image.open(SRC).convert("RGB")
    W, H = pic.size
    tmp = Path(tempfile.mkdtemp())
    ec = EffectCraft(AppState(tmp / "state"))
    worst = 0.0
    try:
        ec.new_project()
        for sides in ([144, 0, 144, 0], [200, 60, 0, 10], [0, 0, 100, 120]):
            l, t, r, b = sides
            cw, ch = W + l + r, H + t + b
            canvas = Image.new("RGB", (cw, ch), (255, 0, 255))
            canvas.paste(pic, (l, t))
            name = f"m{l}_{t}_{r}_{b}"
            canvas.save(tmp / f"{name}.png")
            ec.command("comp.new", {"name": name, "width": W, "height": H, "frameRate": 16, "duration": 1})
            item = ec.command("file.import", {"paths": [str(tmp / f"{name}.png")]})
            lid = int(ec.command("layer.addItem", {"item": int(item["items"][0]), "time": 0})["layer"])
            ec.tool("set_property", {"comp": name, "layer": lid, "path": "transform/anchor", "value": [cw / 2, ch / 2]})
            ec.tool("set_property", {"comp": name, "layer": lid, "path": "transform/position", "value": [cw / 2 - l, ch / 2 - t]})
            out = np.asarray(Image.open(io.BytesIO(ec.frame(0.0, 0, comp=name))).convert("RGB"), dtype=np.int16)
            d = np.abs(out - np.asarray(pic, dtype=np.int16))
            magenta = int(((out[..., 0] > 240) & (out[..., 1] < 15) & (out[..., 2] > 240)).sum())
            print(f"sides {sides}: mean |frame - picture| {d.mean():.2f} levels, max {int(d.max())}, room pixels in the frame {magenta}")
            worst = max(worst, float(d.mean()))
    finally:
        ec.stop()
    print("worst mean", round(worst, 2))


if __name__ == "__main__":
    main()
