"""Spike E75c (2026-11-20): E75b found that a Refine over A at 0.2–0.5 keeps its joins (a straight edge is structure to the model), and that
E75's band repaint had changed only 3.6 levels — LanPaint's Fill starts from the pixels that are there. B's outpainting filled *grey*
seamlessly; so here each of A's joins is greyed out in a band (256 px) and Filled from both sides, on a 1024 window, then a light Refine
(0.2) over the whole row to even the light. Recorded: time, VRAM, the change inside the bands; the row, the joins close up, the scan.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e75c_strip_joins.py
Outputs under engine/spikes/out/e75/: strip_A_joined.png, strip_A_joined_r20.png, joins_c.jpg, scan_joined.mp4.
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
sys.path.insert(0, str(REPO / "orchestrator"))
from e12_angles import Engine  # noqa: E402
from e68a_h3 import ENGINE, engine_up  # noqa: E402
from e75_storefront_strip import OUT, TH, TW, Job, fill, log, scan, write_video  # noqa: E402
from e75b_strip_refine import WORDS  # noqa: E402
from loom2.engine.graphs import build_i2i  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import I2I  # noqa: E402
from loom2.roster import Roster  # noqa: E402

BAND = 256
JOIN_WORDS = ("Between the two shop fronts of this old European street, seen straight on: the narrow stretch of wall where the two houses meet — "
              "cream plaster, a drainpipe, a plain door — the eaves line and the pavement kerb continuing straight across from one house to the "
              "next; soft overcast daylight, no people.")


def main() -> int:
    registry.load()
    roster = Roster(Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models")), variant="full").scan()
    oi = json.loads((REPO / "engine" / "spikes" / "out" / "object_info_v0.39.0.json").read_text(encoding="utf-8"))
    oi = oi.get("object_info", oi)
    src = Image.open(OUT / "strip_A_raw.png").convert("RGB")
    strip = src.copy()
    if engine_up():
        print("an engine is already listening on 8188 — stop it first (one GPU job at a time)"); return 2
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=(OUT / "engine.log").open("a", encoding="utf-8"),
                           stderr=subprocess.STDOUT, text=True)
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        job = Job(Engine(ENGINE), oi)
        for k in range(1, 4):
            x0 = k * TW - TW // 2
            win = strip.crop((x0, 0, x0 + TW, TH))
            m = Image.new("L", (TW, TH), 0)
            ImageDraw.Draw(m).rectangle((TW // 2 - BAND // 2, 0, TW // 2 + BAND // 2, TH), fill=255)
            grey = Image.composite(Image.new("RGB", win.size, (128, 128, 128)), win, m)          # the hole neutralised, as B's grey
            out = fill(job, roster, grey, m.convert("RGB"), JOIN_WORDS, 700 + k, f"join {k}")
            d = np.abs(np.asarray(out, np.int16) - np.asarray(win, np.int16)).mean(axis=2)[np.asarray(m) > 127].mean()
            log(f"join {k}: the band changed by {d:.1f} levels against the stitched row")
            soft = m.filter(ImageFilter.GaussianBlur(10))
            strip.paste(Image.composite(out, win, soft), (x0, 0))
        strip.save(OUT / "strip_A_joined.png")
        model = registry.default_model("i2i", "full")
        name = job.e.upload(OUT / "strip_A_joined.png")
        c = build_i2i(I2I(model_id=model, prompt_text=WORDS, strength=0.2, seeds=[500]), roster, 500, "e75/joined_r20", name, strip.width, strip.height)
        refined = job.run(c.graph, c.output_node, "joined refine 0.2").resize(strip.size)
        refined.save(OUT / "strip_A_joined_r20.png")
    finally:
        try:
            subprocess.run(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        except Exception:
            pass
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    rows = [("A stitched (as made)", src), ("A, joins greyed and filled", strip), ("… then refined at 0.2", refined),
            ("B outpainted (for comparison)", Image.open(OUT / "strip_B.png").convert("RGB"))]
    cw, rh = 768, TH // 2
    js = Image.new("RGB", (cw * 3, (rh + 24) * 3), (18, 18, 20))
    for r, (n, im) in enumerate(rows[:3]):
        ImageDraw.Draw(js).text((6, r * (rh + 24) + 5), n, fill=(235, 235, 235))
        for k in range(1, 4):
            x0 = k * TW - cw // 2
            js.paste(im.crop((x0, 0, x0 + cw, TH)).resize((cw, rh), Image.LANCZOS), ((k - 1) * cw, r * (rh + 24) + 24))
    js.save(OUT / "joins_c.jpg", quality=90)
    W = 2048
    hh = round(W * TH / src.width)
    sh = Image.new("RGB", (W, (hh + 24) * len(rows)), (18, 18, 20))
    for r, (n, im) in enumerate(rows):
        ImageDraw.Draw(sh).text((6, r * (hh + 24) + 5), n, fill=(235, 235, 235))
        sh.paste(im.resize((W, hh), Image.LANCZOS), (0, r * (hh + 24) + 24))
    sh.save(OUT / "rows_c.jpg", quality=90)
    write_video(scan(refined), OUT / "scan_joined.mp4")
    write_video(scan(strip), OUT / "scan_joined_norefine.mp4")
    log(f"done: {OUT / 'joins_c.jpg'}, {OUT / 'rows_c.jpg'}, {OUT / 'scan_joined.mp4'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
