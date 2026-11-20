"""Spike E75 (2026-11-20, the author's step 1 of the street): one long, consistent row of shop fronts as a single picture, and a camera scan
along it. Two ways, both with the product's own Klein 9B graphs (graphs.build_t2i, build_inpaint's LanPaint Fill), one job at a time:

  A  stitched — four shop fronts made apart as flat, square-on elevations (the same storeys, eaves and kerb lines, the same light), placed
     side by side (4 × 1024 = 4096 × 768), then each join repainted in a 192 px band (Fill on a 1024 window centred on the join)
  B  outpainted — the first shop front of A, then three times: the last 1024 px beside 1024 px of grey, the grey filled with the next shop
     (Fill on the 2048 window, a 48 px overlap), so each shop is painted on from the one before

The scan: a 16:9 window slid along each row over 8 s (24 fps, eased) — a pan along a still picture, consistent by construction; what is
judged is the picture: do the shops read as one row (eaves, kerb, plaster, light), are the joins visible. Recorded: time and VRAM per job.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e75_storefront_strip.py [--check]
Outputs under engine/spikes/out/e75/ (git-ignored): strip_A.png, strip_B.png, the tiles, scan.mp4 (A over B), sheet.jpg.
"""
from __future__ import annotations

import argparse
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
from e18_lipsync import download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up  # noqa: E402
from loom2.engine.contract import check_graph  # noqa: E402
from loom2.engine.graphs import build_inpaint, build_t2i  # noqa: E402
from loom2.models import registry  # noqa: E402
from loom2.recipes import T2I, Inpaint  # noqa: E402
from loom2.roster import Roster  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")
OUT = REPO / "engine" / "spikes" / "out" / "e75"
MODEL = "klein-9b"
TW, TH = 1024, 768
SEAM, OVERLAP = 192, 48
STYLE = ("A photograph of an old European town house seen straight on from across a narrow street, square to the camera, a flat front "
         "elevation filling the picture from edge to edge: {shop}. The ground floor is the shop's painted wooden front with its window, its door "
         "and its sign; above it the first floor in warm cream plaster with two tall shuttered windows; the eaves run straight across near the "
         "top edge and the pavement kerb straight across the bottom edge. Soft overcast daylight, no shadows across the front, no people, no "
         "cars, no perspective, no street corner, no sky.")
SHOPS = ["a bakery with a blue-green front", "a bookshop with a dark red front", "a pharmacy with a dark green front and a green cross sign",
         "a café with a cream front and a striped awning"]
SEAM_WORDS = ("Two neighbouring shop fronts of one old European street side by side, seen straight on: the cream plaster, the eaves line and "
              "the pavement kerb continue straight across between them; soft overcast daylight.")
NEXT_WORDS = ("The next house along the same old European street, seen straight on like its neighbour on the left: {shop}. The same cream "
              "plaster first floor with tall shuttered windows, the eaves line and the pavement kerb continuing straight across at the same "
              "heights, the same soft overcast daylight, no people, no perspective.")


def log(m: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {m}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def record(row: dict) -> None:
    with (OUT / "results.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


class Job:
    def __init__(self, e: Engine, oi: dict) -> None:
        self.e, self.oi = e, oi

    def run(self, g: dict, out_node: str, what: str) -> Image.Image:
        probs = [p for p in check_graph(self.oi, g) if "not in enum" not in p]
        if probs:
            raise RuntimeError(f"{what}: the graph does not fit the engine: {probs}")
        w = VramWatch(self.e); w.start()
        try:
            h, wall, exec_s = self.e.run(g, timeout=1800)
        finally:
            w.stop.set()
        if h.get("status", {}).get("status_str") == "error":
            raise RuntimeError(f"{what} failed: {json.dumps(h['status'].get('messages', []))[-800:]} — stopping")
        p = download_frames(self.e, h, out_node, OUT / "dl" / what.replace(" ", "_"))[0]
        record({"what": what, "s": round(exec_s, 1), "vram_peak_gb": w.peak_gb()})
        log(f"{what}: {exec_s:.1f} s · {w.peak_gb()} GB")
        return Image.open(p).convert("RGB")


def fill(job: Job, roster: Roster, img: Image.Image, mask: Image.Image, words: str, seed: int, what: str) -> Image.Image:
    (OUT / "work").mkdir(parents=True, exist_ok=True)
    ip, mp = OUT / "work" / f"{what}_in.png", OUT / "work" / f"{what}_mask.png"
    img.save(ip); mask.save(mp)
    rec = Inpaint(model_id=MODEL, mode="fill", prompt_text=words, seeds=[seed])
    c = build_inpaint(rec, roster, seed, f"e75/{what}", job.e.upload(ip), job.e.upload(mp), img.width, img.height)
    return job.run(c.graph, c.output_node, what).resize(img.size)


def scan(strip: Image.Image, n: int = 192, out_w: int = 1024) -> list[Image.Image]:
    h = strip.height
    w = round(h * 16 / 9)
    frames = []
    for i in range(n):
        t = i / (n - 1)
        t = t * t * (3 - 2 * t)                                                  # eased in and out
        x = round(t * (strip.width - w))
        frames.append(strip.crop((x, 0, x + w, h)).resize((out_w, round(out_w * 9 / 16)), Image.LANCZOS))
    return frames


def write_video(frames: list[Image.Image], path: Path, fps: int = 24) -> None:
    import av
    with av.open(str(path), "w") as c:
        s = c.add_stream("libx264", rate=fps)
        s.width, s.height, s.pix_fmt = frames[0].width, frames[0].height, "yuv420p"
        s.options = {"crf": "16"}
        for im in frames:
            for p in s.encode(av.VideoFrame.from_image(im)):
                c.mux(p)
        for p in s.encode():
            c.mux(p)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--check", action="store_true")
    a = ap.parse_args()
    registry.load()
    roster = Roster(Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models")), variant="full").scan()
    oi = json.loads((REPO / "engine" / "spikes" / "out" / "object_info_v0.39.0.json").read_text(encoding="utf-8"))
    oi = oi.get("object_info", oi)
    c = build_t2i(T2I(model_id=MODEL, prompt_mode="text", prompt_text=STYLE.format(shop=SHOPS[0]), width=TW, height=TH), roster, 1, "x")
    probs = [p for p in check_graph(oi, c.graph) if "not in enum" not in p]
    print("contract:", probs or "ok")
    if a.check or probs:
        return 1 if probs else 0
    if engine_up():
        print("an engine is already listening on 8188 — stop it first (one GPU job at a time)"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        job = Job(Engine(ENGINE), oi)
        # the four shop fronts, made apart
        tiles = []
        for k, shop in enumerate(SHOPS):
            c = build_t2i(T2I(model_id=MODEL, prompt_mode="text", prompt_text=STYLE.format(shop=shop), width=TW, height=TH, seeds=[100 + k]), roster, 100 + k, f"e75/tile{k}")
            im = job.run(c.graph, c.output_node, f"tile {k + 1}").resize((TW, TH))
            im.save(OUT / f"tile_{k + 1}.png")
            tiles.append(im)
        # A: stitched, each join repainted in a band
        a_strip = Image.new("RGB", (TW * len(tiles), TH))
        for k, im in enumerate(tiles):
            a_strip.paste(im, (k * TW, 0))
        a_strip.save(OUT / "strip_A_raw.png")
        for k in range(1, len(tiles)):
            x0 = k * TW - TW // 2
            win = a_strip.crop((x0, 0, x0 + TW, TH))
            m = Image.new("L", (TW, TH), 0)
            ImageDraw.Draw(m).rectangle((TW // 2 - SEAM // 2, 0, TW // 2 + SEAM // 2, TH), fill=255)
            out = fill(job, roster, win, m.convert("RGB"), SEAM_WORDS, 200 + k, f"seam {k}")
            soft = m.filter(ImageFilter.GaussianBlur(12))
            a_strip.paste(Image.composite(out, win, soft), (x0, 0))
        a_strip.save(OUT / "strip_A.png")
        # B: outpainted, each shop painted on from the last
        b_strip = tiles[0].copy()
        for k in range(1, len(SHOPS)):
            win = Image.new("RGB", (2 * TW, TH), (128, 128, 128))
            win.paste(b_strip.crop((b_strip.width - TW, 0, b_strip.width, TH)), (0, 0))
            m = Image.new("L", (2 * TW, TH), 0)
            ImageDraw.Draw(m).rectangle((TW - OVERLAP, 0, 2 * TW, TH), fill=255)
            out = fill(job, roster, win, m.convert("RGB"), NEXT_WORDS.format(shop=SHOPS[k]), 300 + k, f"next {k + 1}")
            grown = Image.new("RGB", (b_strip.width + TW, TH))
            grown.paste(b_strip, (0, 0))
            soft = m.filter(ImageFilter.GaussianBlur(8))
            grown.paste(Image.composite(out, win, soft), (b_strip.width - TW, 0))
            b_strip = grown
        b_strip.save(OUT / "strip_B.png")
    finally:
        try:
            subprocess.run(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        except Exception:
            pass
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    # the scan and the sheet (CPU)
    fa, fb = scan(a_strip), scan(b_strip)
    write_video([Image.fromarray(np.vstack([np.asarray(x), np.asarray(y)])) for x, y in zip(fa, fb)], OUT / "scan.mp4")
    write_video(fa, OUT / "scan_A.mp4"); write_video(fb, OUT / "scan_B.mp4")
    W = 2048
    rows = [("A raw — four shop fronts made apart, side by side", Image.open(OUT / "strip_A_raw.png")), ("A — the joins repainted", a_strip), ("B — each shop outpainted from the last", b_strip)]
    sh = Image.new("RGB", (W, sum(round(W * r.height / r.width) + 24 for _, r in rows)), (18, 18, 20))
    y = 0
    for name, r in rows:
        hh = round(W * r.height / r.width)
        ImageDraw.Draw(sh).text((6, y + 5), name, fill=(235, 235, 235))
        sh.paste(r.resize((W, hh), Image.LANCZOS), (0, y + 24))
        y += hh + 24
    sh.save(OUT / "sheet.jpg", quality=90)
    log(f"done: {OUT / 'sheet.jpg'}, {OUT / 'scan.mp4'}")
    return 0


if __name__ == "__main__":
    sys.exit(main())
