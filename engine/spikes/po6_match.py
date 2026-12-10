"""PO6b on the real EffectCraft (CPU, no GPU job): a frame matched to another by match_levels' Levels (Individual Controls) on an
adjustment layer; the rendered frame's per-channel 2nd / 50th / 98th percentiles against the target's. Writes out/po6/."""
from __future__ import annotations

import io
import sys
import tempfile
from pathlib import Path

import numpy as np
from PIL import Image

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT / "orchestrator"))
from loom2.compositions import MATCH_EFFECT, match_levels  # noqa: E402
from loom2.config import AppState  # noqa: E402
from loom2.effectcraft import EffectCraft  # noqa: E402

OUT = ROOT / "engine/spikes/out/po6"
SRC = Path(sys.argv[1]) if len(sys.argv) > 1 else ROOT / "engine/spikes/out/ae4a/before.png"
TGT = Path(sys.argv[2]) if len(sys.argv) > 2 else ROOT / "engine/spikes/out/ce4/1-dusk-comp.png"


def pct(a: np.ndarray) -> list[list[float]]:
    return [[round(float(np.percentile(a[..., i], q)), 1) for q in (2, 50, 98)] for i in range(3)]


def main() -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    src = np.asarray(Image.open(SRC).convert("RGB"))
    tgt = np.asarray(Image.open(TGT).convert("RGB"))
    h, w = src.shape[:2]
    tmp = Path(tempfile.mkdtemp())
    Image.fromarray(src).save(tmp / "src.png")
    values = match_levels(src, tgt)
    ec = EffectCraft(AppState(tmp / "state"))
    try:
        ec.new_project()
        ec.command("comp.new", {"name": "m", "width": w, "height": h, "frameRate": 16, "duration": 1})
        item = ec.command("file.import", {"paths": [str(tmp / "src.png")]})
        ec.command("layer.addItem", {"item": int(item["items"][0]), "time": 0})
        adj = int(ec.command("layer.newAdjustment", {"comp": "m", "name": "Colour"})["layer"])
        path = ec.command("effect.apply", {"effect": MATCH_EFFECT, "layers": [adj], "comp": "m"})["paths"][0]
        for pid, v in values.items():
            ec.tool("set_property", {"comp": "m", "layer": adj, "path": f"{path}/{pid}", "value": float(v)})
        out = np.asarray(Image.open(io.BytesIO(ec.frame(0.0, 0, comp="m"))).convert("RGB"))
    finally:
        ec.stop()
    Image.fromarray(out).save(OUT / "matched.png")
    rows = [("source", pct(src)), ("target", pct(tgt)), ("matched", pct(out))]
    for name, p in rows:
        print(f"{name:8s}", "  ".join(f"{c}:{v}" for c, v in zip("RGB", p)))
    err = np.abs(np.array(pct(out)) - np.array(pct(tgt)))
    print("max |matched - target| over RGB x 2/50/98:", round(float(err.max()), 1), "levels; mean", round(float(err.mean()), 1))
    th = 360
    tiles = [Image.fromarray(a).resize((int(a.shape[1] * th / a.shape[0]), th)) for a in (src, out, tgt)]
    sheet = Image.new("RGB", (sum(t.width for t in tiles) + 20, th), (20, 20, 20))
    x = 0
    for t in tiles:
        sheet.paste(t, (x, 0)); x += t.width + 10
    sheet.save(OUT / "po6_match_sheet.jpg", quality=88)
    print(OUT / "po6_match_sheet.jpg")


if __name__ == "__main__":
    main()
