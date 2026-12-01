"""E81 (K5's study, proto03 07 / Q11): which installed model turns a mouse sketch into a picture on 16 GB — before the sketch layer is built.

Three sketches, black strokes on white at the Draft size (848×480), drawn by code the way a mouse draws (lines wobble, no pressure):

  traced0 / traced80   Followed's shot 2 at frames 0 and 80: the set's outlines from its clay pass, Nora as a stick figure from her
                       keypoints — a shot boarded over the blocking
  board                strokes only, no 3D: a street in perspective, the shop fronts, three stick figures — a shot boarded before 3D

Three ways to read them, each on two seeds, through the product's own jobs (a private orchestrator, the engine on 8188, one job at a time):

  klein   Klein 9B, t2i with the sketch as image 1 and a sketch lead (the way the stage still reads the clay)
  flux2   FLUX.2 dev at its Turbo settings, the same
  qwen    Qwen-Image-Edit 2509, edit by instruction on the sketch (Instruct)

  make    (no GPU)  the sketches
  run     (GPU)     the jobs
  score   (no GPU)  how much of the sketch the picture follows: the share of stroke pixels with an edge of the picture within 8 / 16 px
  sheet   (no GPU)  sketches and pictures side by side

    orchestrator/.venv/Scripts/python.exe engine/spikes/e81_scribble.py make|run|score|sheet
Outputs under engine/spikes/out/e81/ (git-ignored)."""
from __future__ import annotations

import json
import math
import random
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

OUT = ROOT / "engine" / "spikes" / "out" / "e81"
PROJ = OUT / "proj"
FIN = ROOT / "engine" / "spikes" / "out" / "e76" / "proj" / "finals" / "fin_3dfcdecf"
W, H = 848, 480
SEEDS = [1, 2]
LEAD = ("Image 1 is a rough sketch of this exact shot, drawn with a mouse: black lines on white. Render it as a finished cinematic photograph: "
        "keep image 1's camera, framing, composition, perspective and every figure's place and pose; the lines are outlines, not objects — "
        "draw no lines, no paper and no pencil marks.")
INSTRUCT = ("Turn this rough line sketch into a finished cinematic photograph. Keep its composition, perspective and every figure's place and "
            "pose exactly; draw no lines, no paper and no pencil marks.")
WORDS = {
    "traced": "A cobbled street of old stone shop fronts with striped awnings in soft morning light; a young woman in a long green coat walks "
              "towards the camera.",
    "board": "A cobbled street of old shops in soft morning light; three people walk towards the camera: an old man reading a newspaper, a "
             "young woman in a long green coat, an old woman in a red coat.",
}
BONES = [(0, 1), (1, 2), (2, 3), (3, 4), (1, 5), (5, 6), (6, 7), (1, 8), (8, 9), (9, 10), (1, 11), (11, 12), (12, 13)]


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


# ---- the sketches ----------------------------------------------------------------------------------------------------------------------

def wobble(pts: list[tuple[float, float]], rng: random.Random, amp: float = 1.6, step: float = 9.0) -> list[tuple[float, float]]:
    """A line as a mouse draws it: resampled every few pixels, each point nudged, the nudges smoothed (a hand, not noise)."""
    out: list[tuple[float, float]] = []
    for (x0, y0), (x1, y1) in zip(pts, pts[1:]):
        n = max(1, int(math.hypot(x1 - x0, y1 - y0) / step))
        for i in range(n):
            t = i / n
            out.append((x0 + (x1 - x0) * t, y0 + (y1 - y0) * t))
    out.append(pts[-1])
    dx = dy = 0.0
    res = []
    for x, y in out:
        dx = 0.7 * dx + 0.3 * rng.uniform(-amp, amp) * 2
        dy = 0.7 * dy + 0.3 * rng.uniform(-amp, amp) * 2
        res.append((x + dx, y + dy))
    return res


def stroke(d: ImageDraw.ImageDraw, pts: list[tuple[float, float]], rng: random.Random, width: int = 3) -> None:
    d.line(wobble(pts, rng), fill=0, width=width, joint="curve")


def ellipse(cx: float, cy: float, rx: float, ry: float, n: int = 18) -> list[tuple[float, float]]:
    return [(cx + rx * math.cos(2 * math.pi * i / n), cy + ry * math.sin(2 * math.pi * i / n)) for i in range(n + 1)]


def stick(d: ImageDraw.ImageDraw, kp: list[list[float]], rng: random.Random) -> None:
    """A stick figure from COCO-18 keypoints: the bones, an oval head about the nose and the ears."""
    for a, b in BONES:
        if kp[a][2] > 0 and kp[b][2] > 0:
            stroke(d, [(kp[a][0], kp[a][1]), (kp[b][0], kp[b][1])], rng)
    nose, neck = kp[0], kp[1]
    r = max(7.0, abs(neck[1] - nose[1]) * 0.75)
    stroke(d, ellipse(nose[0], nose[1] - r * 0.3, r * 0.8, r), rng)


def traced(frame: int) -> Image.Image:
    """The set's outlines (from its clay pass), thinned to sparse strokes, and Nora as a stick figure."""
    rng = random.Random(frame)
    clay = Image.open(FIN / "plate" / "clay" / f"{frame:04d}.png").convert("L").resize((W, H)).filter(ImageFilter.GaussianBlur(2.0))
    gy, gx = np.gradient(np.asarray(clay, np.float32))
    m = np.hypot(gx, gy)
    edge = m > np.percentile(m, 93)                                     # the clay's strongest outlines (where the shapes meet)
    im = Image.new("L", (W, H), 255)
    d = ImageDraw.Draw(im)
    # the outlines as short strokes along the edge pixels (row by row runs), so they read as drawn lines
    ys, xs = np.nonzero(edge[::3, ::3])
    pts = sorted(zip((xs * 3).tolist(), (ys * 3).tolist()))
    for x, y in pts:
        if rng.random() < 0.55:
            d.line([(x + rng.uniform(-1, 1), y + rng.uniform(-1, 1)), (x + 3 + rng.uniform(-1, 1), y + rng.uniform(-1, 1))], fill=0, width=2)
    kp = json.loads((FIN / "fig_7pe3mq4s" / "keypoints.json").read_text(encoding="utf-8"))["frames"][frame]
    stick(d, kp, rng)
    return im


def board() -> Image.Image:
    """Strokes only: a street in one-point perspective, shop fronts on both sides with windows and awnings, three stick figures."""
    rng = random.Random(7)
    im = Image.new("L", (W, H), 255)
    d = ImageDraw.Draw(im)
    vx, vy = 430, 215                                                   # the vanishing point
    for x0 in (60, 790):                                                # the street's edges and the pavements
        stroke(d, [(x0, H - 5), (vx + (x0 - vx) * 0.12, vy + 10)], rng)
    for x0 in (0, W):
        stroke(d, [(x0, 330), (vx, vy)], rng)                          # the shop fronts' feet
        stroke(d, [(x0, 20), (vx + (x0 - vx) * 0.25, 160)], rng)        # the roof lines
    for side, xs in ((-1, (40, 150, 240, 310)), (1, (820, 700, 610, 545))):
        for x in xs:                                                    # the fronts' verticals, windows and awnings
            k = abs(x - vx) / abs((0 if side < 0 else W) - vx)
            top, foot = vy - (vy - 20) * k + 10, vy + (330 - vy) * k
            stroke(d, [(x, top), (x, foot)], rng)
            stroke(d, [(x - side * 30 * k, top + (foot - top) * 0.35), (x - side * 30 * k, top + (foot - top) * 0.7),
                       (x - side * 70 * k, top + (foot - top) * 0.7), (x - side * 70 * k, top + (foot - top) * 0.35),
                       (x - side * 30 * k, top + (foot - top) * 0.35)], rng)
            stroke(d, [(x, top + (foot - top) * 0.3), (x - side * 85 * k, top + (foot - top) * 0.25)], rng)
    for cx, s in ((320, 1.0), (420, 1.05), (520, 0.95)):                 # three people walking towards the camera
        top, foot = 235, 235 + 210 * s
        head = 16 * s
        stroke(d, ellipse(cx, top + head, head * 0.8, head), rng)
        neck, hip = top + head * 2, top + 105 * s
        stroke(d, [(cx, neck), (cx, hip)], rng)
        stroke(d, [(cx - 28 * s, neck + 50 * s), (cx, neck + 6), (cx + 28 * s, neck + 50 * s)], rng)
        stroke(d, [(cx - 22 * s, foot), (cx, hip), (cx + 22 * s, foot)], rng)
    return im


def cmd_make() -> None:
    (OUT / "sketch").mkdir(parents=True, exist_ok=True)
    traced(0).save(OUT / "sketch" / "traced0.png")
    traced(80).save(OUT / "sketch" / "traced80.png")
    board().save(OUT / "sketch" / "board.png")
    log("make: traced0, traced80, board")


# ---- the jobs -------------------------------------------------------------------------------------------------------------------------

def reader_recipe(how: str, sketch_asset: str, words: str, seed: int) -> dict:
    """The t2i job a reader ran (klein, flux2) on a sketch asset — K5d's parity test compares Redraw's job on a sketch pass with klein's."""
    return {"kind": "t2i", "model_id": "klein-9b" if how == "klein" else "flux2-dev-fp8mixed", "prompt_mode": "text",
            "prompt_text": f"{LEAD} {words}", "width": W, "height": H, "seeds": [seed], "refs": [{"asset_id": sketch_asset}],
            **({"turbo": True} if how == "flux2" else {})}


def cmd_run() -> None:
    import e28_props as P
    from k0_graph import HttpBackend
    P.OUT = OUT
    app = P.App(PROJ)
    rows: list[dict] = []
    try:
        caps = P.api("GET", "/capabilities")
        be = HttpBackend(P)
        for name in ("traced0", "traced80", "board"):
            words = WORDS["board" if name == "board" else "traced"]
            src = be.import_file(OUT / "sketch" / f"{name}.png")
            for how in ("klein", "flux2", "qwen"):
                for seed in SEEDS:
                    t0 = time.time()
                    if how == "qwen":
                        doc = P.api("POST", "/documents", {"from_asset": src["id"], "name": f"e81 {name} {seed}"})
                        rec = {"kind": "instruct", "model_id": "qwen-edit-2509-fp8", "document_id": doc["id"], "source": "visible",
                               "prompt_text": f"{INSTRUCT} {words}", "seeds": [seed]}
                        j = be.run_job(rec)
                        flat = P.api("POST", f"/documents/{doc['id']}/flatten", {"to_catalogue": True, "name": f"e81 {name} qwen {seed}"})
                        aid = flat.get("asset_id") or (flat.get("asset") or {}).get("id")
                    else:
                        rec = reader_recipe(how, src["id"], words, seed)
                        j = be.run_job(rec)
                        aid = (j.get("result") or {}).get("asset_ids", [None])[0]
                    path = PROJ / P.api("GET", f"/assets/{aid}")["path"]
                    keep = OUT / "out" / f"{name}_{how}_{seed}.png"
                    keep.parent.mkdir(parents=True, exist_ok=True)
                    Image.open(path).convert("RGB").save(keep)
                    row = {"sketch": name, "how": how, "seed": seed, "job": j["id"], "s": round(time.time() - t0, 1), "vram_peak_gb": j.get("vram_peak_gb"),
                           "out": keep.name}
                    rows.append(row)
                    log(f"run: {row}")
                    (OUT / "runs.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    finally:
        app.close()
    cmd_score()


# ---- the score ------------------------------------------------------------------------------------------------------------------------

def edges(im: Image.Image) -> np.ndarray:
    g = np.asarray(im.convert("L").resize((W, H)).filter(ImageFilter.GaussianBlur(1.2)), np.float32)
    gy, gx = np.gradient(g)
    m = np.hypot(gx, gy)
    return m > np.percentile(m, 88)                                     # the picture's strongest eighth as its edges


def near(mask: np.ndarray, r: int) -> np.ndarray:
    return np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.MaxFilter(2 * r + 1)), np.uint8) > 0


def cmd_score() -> None:
    rows = json.loads((OUT / "runs.json").read_text(encoding="utf-8"))
    for r in rows:
        sk = np.asarray(Image.open(OUT / "sketch" / f"{r['sketch']}.png").convert("L")) < 128
        e = edges(Image.open(OUT / "out" / r["out"]))
        r["follows8"] = round(float((near(e, 8) & sk).sum() / max(1, sk.sum())), 3)
        r["follows16"] = round(float((near(e, 16) & sk).sum() / max(1, sk.sum())), 3)
        lines = np.asarray(Image.open(OUT / "out" / r["out"]).convert("L").resize((W, H)), np.float32)
        r["dark_lines"] = round(float(((lines < 40) & sk).sum() / max(1, sk.sum())), 3)   # strokes left drawn as black lines
    base = {}
    for name in ("traced0", "traced80", "board"):                       # a chance level: the strokes against a picture of another sketch
        sk = np.asarray(Image.open(OUT / "sketch" / f"{name}.png").convert("L")) < 128
        other = next(x for x in rows if x["sketch"] != name and x["how"] == "klein")
        e = edges(Image.open(OUT / "out" / other["out"]))
        base[name] = round(float((near(e, 8) & sk).sum() / max(1, sk.sum())), 3)
    summary: dict = {}
    for r in rows:
        s = summary.setdefault(r["how"], {"follows8": [], "follows16": [], "dark_lines": [], "s": []})
        for k in ("follows8", "follows16", "dark_lines", "s"):
            s[k].append(r[k])
    summary = {h: {k: round(sum(v) / len(v), 3) for k, v in s.items()} for h, s in summary.items()}
    (OUT / "runs.json").write_text(json.dumps(rows, indent=1), encoding="utf-8")
    (OUT / "score.json").write_text(json.dumps({"chance8": base, "by_model": summary}, indent=1), encoding="utf-8")
    log(f"score: chance {base}; {json.dumps(summary)}")


def cmd_sheet() -> None:
    rows = json.loads((OUT / "runs.json").read_text(encoding="utf-8"))
    tw, th = 424, 240
    names, hows = ("traced0", "traced80", "board"), ("klein", "flux2", "qwen")
    sheet = Image.new("RGB", ((tw + 6) * 4, (th + 22) * len(names) * 2), (20, 20, 20))
    d = ImageDraw.Draw(sheet)
    for i, name in enumerate(names):
        for s_i, seed in enumerate(SEEDS):
            y = (i * 2 + s_i) * (th + 22)
            sheet.paste(Image.open(OUT / "sketch" / f"{name}.png").convert("RGB").resize((tw, th)), (0, y + 22))
            d.text((4, y + 4), f"{name} · the sketch", fill=(230, 230, 230))
            for c, how in enumerate(hows):
                r = next((x for x in rows if x["sketch"] == name and x["how"] == how and x["seed"] == seed), None)
                if r is None:
                    continue
                sheet.paste(Image.open(OUT / "out" / r["out"]).convert("RGB").resize((tw, th)), ((c + 1) * (tw + 6), y + 22))
                d.text(((c + 1) * (tw + 6) + 4, y + 4), f"{how} · seed {seed} · follows {r.get('follows8')} · {r['s']} s", fill=(230, 230, 230))
    sheet.save(OUT / "e81_sheet.png")
    log(f"sheet: {OUT / 'e81_sheet.png'}")


if __name__ == "__main__":
    {"make": cmd_make, "run": cmd_run, "score": cmd_score, "sheet": cmd_sheet}[sys.argv[1]]()
