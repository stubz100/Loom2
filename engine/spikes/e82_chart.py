"""E82 part 2 (proto03_frames 03 §2.2, D222 FQ5 — the World way first): Nora's mouth chart from her hero picture with Edit's AI.

Her hero picture (E76's ast_5a39c904) is full length at 960×544: the head is about 70 px tall, the mouth about 10 px wide — too small to
paint shapes on. So:

  closeup (GPU, one job)   her head cropped (128 px square) and made a close-up by Edit's Upscale: Real-ESRGAN ×4 with the detailed
                           refine (Klein base 9B, tiled) → 512 px
  chart   (GPU, one job a shape, in turn)   each shape painted on the close-up's mouth with Edit's AI Fill (Klein + LanPaint, the
                           selection a box on the mouth), the same seed — rest, M-B-P, A-I, E, O, U-W, F-V, L-Th, C-D-G-K-N-S-T
  sheet   (no GPU)         the close-up and the nine shapes, the mouth crops under them

    orchestrator/.venv/Scripts/python.exe engine/spikes/e82_chart.py closeup|chart|sheet
Outputs under engine/spikes/out/e82/chart/ (a project of its own; git-ignored)."""
from __future__ import annotations

import json
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

OUT = ROOT / "engine" / "spikes" / "out" / "e82" / "chart"
PROJ = OUT / "proj"
HERO = ROOT / "engine" / "spikes" / "out" / "e76" / "proj" / "assets" / "2026-11" / "ast_5a39c904.png"
CROP = (413, 0, 541, 128)                                         # her head in the hero picture (x0, y0, x1, y1)
LOOKS = "close-up portrait of a young woman with dark brown hair pulled back, pale skin, a cream knit scarf, soft daylight"
MOUTH = (210, 304, 302, 372)                                      # the mouth's box on the 512 close-up, set after looking at it
SEED = 82
SHAPES = {
    "rest": "her lips gently closed and relaxed, a neutral mouth",
    "MBP": "her lips pressed firmly together, closed mouth, as when saying m or b",
    "AI": "her mouth wide open saying ah, the jaw dropped, teeth and tongue visible",
    "E": "her mouth stretched wide saying ee, lips apart, upper and lower teeth showing",
    "O": "her lips rounded into an open oval saying oh",
    "UW": "her lips pushed forward into a small tight round pucker saying oo",
    "FV": "her upper front teeth resting on her lower lip, as when saying f",
    "LTh": "her mouth slightly open with the tip of her tongue touching her upper teeth, as when saying l or th",
    "CDG": "her lips slightly parted with her teeth close together, as when saying s or t",
}


def raw_put(P, path: str, data: bytes) -> dict:
    import urllib.request
    req = urllib.request.Request(f"http://127.0.0.1:{P.PORT}{path}", data=data, method="PUT", headers={"X-Loom-Token": P.TOKEN, "Content-Type": "application/octet-stream"})
    with urllib.request.urlopen(req, timeout=600) as r:
        return json.loads(r.read().decode("utf-8") or "null")


def _asset_file(P, aid: str) -> Path:
    return PROJ / P.api("GET", f"/assets/{aid}")["path"]


def cmd_closeup() -> None:
    import e28_props as P
    OUT.mkdir(parents=True, exist_ok=True)
    P.OUT = OUT
    crop = OUT / "head_crop.png"
    Image.open(HERO).convert("RGB").crop(CROP).save(crop)
    app = P.App(PROJ)
    made: dict = {}
    try:
        aid = P.api("POST", "/assets/import", {"paths": [str(crop)]})["items"][0]["id"]
        doc = P.api("POST", "/documents", {"from_asset": aid, "name": "E82 head"})
        t0 = time.time()
        sub = P.api("POST", f"/documents/{doc['id']}/ai", {"recipe": {"kind": "upscale", "model_id": "realesrgan-x4", "source": "visible", "as_layer": False, "refine": True,
                                                                      "refine_model_id": "klein-base-9b", "strength": 0.35, "tile": 512, "overlap": 64,
                                                                      "prompt_text": LOOKS, "seeds": [SEED]}, "stage": False})
        j = P.wait_job(sub["jobs"][0]["id"], timeout=1800)
        if j["status"] != "done":
            raise SystemExit(f"the close-up {j['id']} {j['status']}: {j.get('error')}")
        up = j["result"]["asset_ids"][0]
        Image.open(_asset_file(P, up)).save(OUT / "closeup.png")
        made = {"crop": CROP, "closeup_asset": up, "job": j["id"], "wall_s": j.get("wall_s"), "total_s": round(time.time() - t0, 1)}
        print(made)
    finally:
        (OUT / "closeup.json").write_text(json.dumps(made, indent=1), encoding="utf-8")
        app.close()


def cmd_chart() -> None:
    import e28_props as P
    P.OUT = OUT
    up = json.loads((OUT / "closeup.json").read_text(encoding="utf-8"))["closeup_asset"]
    (OUT / "shapes").mkdir(exist_ok=True)
    app = P.App(PROJ)
    runs = {}
    try:
        w, h = Image.open(OUT / "closeup.png").size
        sel = np.zeros((h, w), np.uint8)
        x0, y0, x1, y1 = MOUTH
        sel[y0:y1, x0:x1] = 255
        for name, words in SHAPES.items():
            doc = P.api("POST", "/documents", {"from_asset": up, "name": f"E82 mouth {name}"})
            raw_put(P, f"/documents/{doc['id']}/selection?w={w}&h={h}", sel.tobytes())
            t0 = time.time()
            sub = P.api("POST", f"/documents/{doc['id']}/ai", {"recipe": {"kind": "inpaint", "mode": "fill", "prompt_text": f"{LOOKS}, {words}", "seeds": [SEED],
                                                                          "feather": 6, "margin_pct": 60}, "stage": False})
            j = P.wait_job(sub["jobs"][0]["id"], timeout=1800)
            if j["status"] != "done":
                raise SystemExit(f"{name}: {j['id']} {j['status']}: {j.get('error')} — stopping (one GPU job at a time)")
            flat = P.api("POST", f"/documents/{doc['id']}/flatten", {"to_catalogue": True, "name": f"E82 mouth {name}"})
            P.api("POST", f"/documents/{doc['id']}/close")
            Image.open(_asset_file(P, flat["asset"]["id"])).convert("RGB").save(OUT / "shapes" / f"{name}.png")
            runs[name] = {"job": j["id"], "model": j["recipe"].get("model_id"), "wall_s": j.get("wall_s"), "total_s": round(time.time() - t0, 1)}
            print(name, runs[name], flush=True)
    finally:
        (OUT / "chart.json").write_text(json.dumps(runs, indent=1), encoding="utf-8")
        app.close()


def cmd_sheet() -> None:
    cu = Image.open(OUT / "closeup.png").convert("RGB")
    x0, y0, x1, y1 = MOUTH
    pad = 40
    box = (x0 - pad, y0 - pad, x1 + pad, y1 + pad)
    tiles = [("the close-up", cu)] + [(n, Image.open(OUT / "shapes" / f"{n}.png").convert("RGB")) for n in SHAPES if (OUT / "shapes" / f"{n}.png").is_file()]
    tw = 300
    sheet = Image.new("RGB", (tw * 5, (tw + tw // 2 + 30) * 2), (20, 20, 20))
    d = ImageDraw.Draw(sheet)
    for i, (n, im) in enumerate(tiles):
        cx, cy = (i % 5) * tw, (i // 5) * (tw + tw // 2 + 30)
        face = im.resize((tw, tw))
        if i == 0:
            ImageDraw.Draw(face).rectangle([v * tw / im.width for v in MOUTH], outline=(255, 210, 0), width=2)
        sheet.paste(face, (cx, cy + 22))
        sheet.paste(im.crop(box).resize((tw, tw // 2)), (cx, cy + 22 + tw + 4))
        d.text((cx + 6, cy + 5), n, fill=(230, 230, 230))
    sheet.save(OUT / "e82_chart_sheet.jpg", quality=88)
    print(OUT / "e82_chart_sheet.jpg")


if __name__ == "__main__":
    {"closeup": cmd_closeup, "chart": cmd_chart, "sheet": cmd_sheet}[sys.argv[1]]()
