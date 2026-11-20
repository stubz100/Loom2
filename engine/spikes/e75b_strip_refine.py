"""Spike E75b (2026-11-20, the author's ask after E75): A's row of shop fronts (made apart, stitched) has the colour and style the author
likes but shows its joins; B's outpainted row is one street. Here: a Refine (the product's i2i — Klein base, partial denoise) over the whole
of A in one pass at 0.2, 0.35 and 0.5, so the model sees every join at once and can smear the edges while keeping the shops.

Recorded: time and VRAM; the rows, the joins close up (A and each strength), the scans as in E75.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e75b_strip_refine.py
Outputs under engine/spikes/out/e75/ (git-ignored): strip_A_r20/35/50.png, joins.jpg, rows.jpg, scan_refine.mp4.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(REPO / "orchestrator"))
from e12_angles import Engine  # noqa: E402
from e68a_h3 import ENGINE, engine_up  # noqa: E402
from e75_storefront_strip import OUT, TW, Job, log, scan, write_video  # noqa: E402
from loom2.engine.contract import check_graph  # noqa: E402
from loom2.engine.graphs import build_i2i  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import I2I  # noqa: E402
from loom2.roster import Roster  # noqa: E402

WORDS = ("One row of old European shop fronts side by side along one street, seen straight on as a flat elevation: a blue-green bakery, a dark "
         "red bookshop, a dark green pharmacy, a cream café with a striped awning; the cream plaster first floors with shuttered windows, the "
         "eaves and the pavement kerb running straight across the whole row, the houses joined wall to wall; soft overcast daylight, no people.")
STRENGTHS = [0.2, 0.35, 0.5]


def main() -> int:
    registry.load()
    roster = Roster(Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models")), variant="full").scan()
    oi = json.loads((REPO / "engine" / "spikes" / "out" / "object_info_v0.39.0.json").read_text(encoding="utf-8"))
    oi = oi.get("object_info", oi)
    src = Image.open(OUT / "strip_A.png").convert("RGB")
    model = registry.default_model("i2i", "full")
    c = build_i2i(I2I(model_id=model, prompt_text=WORDS, strength=0.3), roster, 1, "x", "a.png", src.width, src.height)
    probs = [p for p in check_graph(oi, c.graph) if "not in enum" not in p]
    print("model", model, "contract:", probs or "ok")
    if probs:
        return 1
    if engine_up():
        print("an engine is already listening on 8188 — stop it first (one GPU job at a time)"); return 2
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    out: dict[float, Image.Image] = {}
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        job = Job(Engine(ENGINE), oi)
        name = job.e.upload(OUT / "strip_A.png")
        for s in STRENGTHS:
            c = build_i2i(I2I(model_id=model, prompt_text=WORDS, strength=s, seeds=[500]), roster, 500, f"e75/refine{int(s * 100)}", name, src.width, src.height)
            im = job.run(c.graph, c.output_node, f"refine {s}").resize(src.size)
            im.save(OUT / f"strip_A_r{int(s * 100)}.png")
            out[s] = im
    finally:
        try:
            subprocess.run(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        except Exception:
            pass
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    rows = [("A (stitched, joins repainted)", src)] + [(f"A refined at {s}", out[s]) for s in STRENGTHS]
    # the rows
    W = 2048
    hh = round(W * src.height / src.width)
    sh = Image.new("RGB", (W, (hh + 24) * len(rows)), (18, 18, 20))
    for k, (n, im) in enumerate(rows):
        ImageDraw.Draw(sh).text((6, k * (hh + 24) + 5), n, fill=(235, 235, 235))
        sh.paste(im.resize((W, hh), Image.LANCZOS), (0, k * (hh + 24) + 24))
    sh.save(OUT / "rows.jpg", quality=90)
    # the joins close up: a 512 px window on each join, per version
    cw = 512
    js = Image.new("RGB", (cw * 3, (cw * src.height // cw // 1 if False else src.height // 2 + 24) * len(rows)), (18, 18, 20))
    rh = src.height // 2
    for r, (n, im) in enumerate(rows):
        ImageDraw.Draw(js).text((6, r * (rh + 24) + 5), n, fill=(235, 235, 235))
        for k in range(1, 4):
            x0 = k * TW - cw // 2
            js.paste(im.crop((x0, 0, x0 + cw, src.height)).resize((cw, rh), Image.LANCZOS), ((k - 1) * cw, r * (rh + 24) + 24))
    js.save(OUT / "joins.jpg", quality=90)
    # how far each refine moved the picture (mean levels), and how much it changed at the joins against elsewhere
    for s in STRENGTHS:
        d = np.abs(np.asarray(out[s], np.int16) - np.asarray(src, np.int16)).mean(axis=2)
        band = np.zeros(src.width, bool)
        for k in range(1, 4):
            band[k * TW - 96:k * TW + 96] = True
        log(f"refine {s}: moved {d.mean():.1f} levels on average, {d[:, band].mean():.1f} at the joins, {d[:, ~band].mean():.1f} elsewhere")
    frames = [scan(im) for _, im in rows]
    write_video([Image.fromarray(np.vstack([np.vstack([np.asarray(f[i]) for f in frames[:2]]), np.vstack([np.asarray(f[i]) for f in frames[2:]])]))
                 if False else Image.fromarray(np.vstack([np.hstack([np.asarray(frames[0][i]), np.asarray(frames[1][i])]), np.hstack([np.asarray(frames[2][i]), np.asarray(frames[3][i])])]))
                 for i in range(len(frames[0]))], OUT / "scan_refine.mp4")
    log(f"done: {OUT / 'rows.jpg'}, {OUT / 'joins.jpg'}, {OUT / 'scan_refine.mp4'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
