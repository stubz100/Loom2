"""E-W2 · a prop's model from two or four pictures (PW5, D274; .docs/proto04_world/07-spikes.md, candidate A).

Pixal3D's multi-view transformer (int8) with ComfyUI's Pixal3DMultiViewConditioning, in the app's own image → mesh graph (graphs.build_mesh at
its defaults) with the one-picture conditioning swapped for the four-view rig: front, left, back, right a quarter turn apart, 20° lens, the same
scale in each, on black.

Two questions, two sorts of pictures:
  R · right pictures — the views are rendered from a model that exists (three of E14's), so what comes back can be measured from every side:
      `r_one` (today's one-picture model on the front view), `r_two` (front + back), `r_four`.
  K · Klein's pictures — as an author would have them: E14's five prop photographs, Klein 9B drawing the front, the Angle
      tool (Qwen + the angles LoRA) the sides, the back from whichever is right (`pick`): `k_four`, set beside E14's one-picture model of the same photograph.

Pass bars (set 2026-12-26, before the first run):
  1. no OOM; warm ≤ 300 s, cold ≤ 420 s; ≤ 50 000 triangles.
  2. R: silhouettes from eight sides (four given, four between): r_four's mean IoU ≥ 0.90 and ≥ r_one's + 0.05, on 3 of 3.
  3. R: the back's colours: r_four's difference from the real back ≤ 0.6 × r_one's, on 2 of 3.
  4. K: k_four's silhouettes against the four pictures it was given: mean IoU ≥ 0.85 on 4 of 5; by eye the back is the back in its picture, no
     doubled or crumpled parts, on 4 of 5.

  orchestrator/.venv/Scripts/python.exe engine/spikes/ew2_views.py truth | views | run [--only r,k] | shots | score
(`truth` and `shots` write shots.json for frontend/e2e/spikes/pw5.run.mjs ew2, which renders them.)
"""
from __future__ import annotations

import argparse
import json
import math
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import ROSTER, Engine, flux2_loaders, qwen_angles  # noqa: E402
from e14_mesh import PROPS, bbox, iou_aligned, mask_graph  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
BENCH = REPO / "bench" / "mesh"
E14 = REPO / "engine" / "comfyui_out" / "e14"
OUT = REPO / "engine" / "spikes" / "out" / "ew2"
VIEWS = OUT / "views"
RESULTS = OUT / "results.jsonl"
MULTI = "pixal3d_multiview_int8_convrot.safetensors"
SIDES = {"front": 0, "left": 90, "back": 180, "right": 270}                  # the node's own rig: the object's left is on the front picture's right
R_PROPS = ("02", "03", "05")
SEED, SIZE, PAD, FOV = 20261226, 1024, 1.1, 20.0

LOOK = ("The very same object, the same shape, proportions, materials, colours, wear and parts, on a plain light grey background, soft even studio "
        "light, a long lens at the object's middle height, the whole object in frame, centred, no perspective distortion.")
ASK = {
    "front": "Show this object seen exactly from the front, square on. ",
    "left": "Show this object seen exactly from its side: the camera has gone a quarter turn round it to the right, so the side at the right of the front view now faces the camera. ",
    "back": "Show this object seen exactly from behind, square on: the camera has gone half a turn round it, only its back is visible. ",
    "right": "Show this object seen exactly from its side: the camera has gone a quarter turn round it to the left, so the side at the left of the front view now faces the camera. ",
}


def rig_shots(names: dict[str, int]) -> list[dict]:
    d = PAD * 0.5 / math.tan(math.radians(FOV) / 2)
    return [{"name": n, "pos": [d * math.sin(math.radians(a)), 0, d * math.cos(math.radians(a))], "target": [0, 0, 0]} for n, a in names.items()]


EIGHT = {f"az{a}": a for a in range(0, 360, 45)}


def view_graph(side: str, refs: list[str], tag: str) -> dict:
    g: dict = {}
    flux2_loaders(g, "flux-2-klein-9b.safetensors")
    g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": ASK[side] + LOOK, "clip": ["2", 0]}}
    g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["2", 0]}}
    pos = ["5", 0]
    for i, r in enumerate(refs):
        g[f"1{i}0"] = {"class_type": "LoadImage", "inputs": {"image": r}}
        g[f"1{i}1"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {"image": [f"1{i}0", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}}
        g[f"1{i}2"] = {"class_type": "VAEEncode", "inputs": {"pixels": [f"1{i}1", 0], "vae": ["3", 0]}}
        g[f"1{i}3"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": pos, "latent": [f"1{i}2", 0]}}
        pos = [f"1{i}3", 0]
    g["7"] = {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": SIZE, "height": SIZE, "batch_size": 1}}
    g["8"] = {"class_type": "KSampler", "inputs": {"model": ["1", 0], "seed": SEED, "steps": 4, "cfg": 1.0, "sampler_name": "euler", "scheduler": "simple",
                                                   "positive": pos, "negative": ["6", 0], "latent_image": ["7", 0], "denoise": 1.0}}
    g["9"] = {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["3", 0]}}
    g["10"] = {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": f"ew2/{tag}"}}
    return g


TURN = {"left": ("front", "将镜头向右旋转90度"), "back": ("left", "将镜头向右旋转90度"), "right": ("front", "将镜头向左旋转90度")}   # the camera's way round


def angle_views(eng: Engine, p: str) -> None:
    """The other way to the same views: the app's Angle tool (Qwen-Image-Edit 2509 + the angles LoRA) turning Klein's front picture by quarter
    turns, the back from the left. Written beside Klein's as q_<prop>_<side>.png: an author keeps the better set."""
    raw: dict[str, tuple[Image.Image, np.ndarray]] = {}
    names = {"front": eng.upload(OUT / "in" / f"raw_{p}_front.png")}
    for side in SIDES:
        if side != "front":
            src, words = TURN[side]
            g = qwen_angles(names[src], "left45", SEED)
            g["7"]["inputs"]["prompt"] = words
            g["12"]["inputs"]["filename_prefix"] = f"ew2/q_{p}_{side}"
            h, _, ex = eng.run(g)
            path = OUT / "in" / f"rawq_{p}_{side}.png"
            eng.image(h, "12").save(path)
            names[side] = eng.upload(path)
            print(f"[{p} {side} angle] {ex:.1f} s", flush=True)
        im = Image.open(OUT / "in" / (f"raw_{p}_front.png" if side == "front" else f"rawq_{p}_{side}.png")).convert("RGB")
        h2, _, _ = eng.run(mask_graph(names[side]))
        raw[side] = (im, np.asarray(eng.image(h2, "5").convert("L").resize(im.size)))
    for side, im in frame_views(raw).items():
        im.save(OUT / "in" / f"q_{p}_{side}.png")


KLEIN_BACKS = ("01", "04", "05")                                                # picked by eye 2026-12-26: the Angle tool's back was wrong there


def pick(p: str) -> None:
    """The set an author would keep, framed anew as one: the front Klein's, the sides the Angle tool's, the back whichever is right. (Klein asked
    in words alone drew the chest's and the wheel's front four times and swapped the compass's sides.)"""
    raw = {}
    for side in SIDES:
        im = Image.open(OUT / "in" / f"{'k' if side == 'front' or (side == 'back' and p in KLEIN_BACKS) else 'q'}_{p}_{side}.png").convert("RGB")
        raw[side] = (im, ((np.asarray(im).max(-1) > 8) * 255).astype(np.uint8))
    for side, im in frame_views(raw).items():
        im.save(OUT / "in" / f"p_{p}_{side}.png")


def frame_views(raw: dict[str, tuple[Image.Image, np.ndarray]]) -> dict[str, Image.Image]:
    """The cut-outs framed as the rig wants them: one height in every view, the widest reaching 1/1.1 of the frame, centred, on black."""
    boxes = {k: bbox(m > 127) for k, (_, m) in raw.items()}
    aspect = max((b[2] - b[0]) / (b[3] - b[1]) for b in boxes.values())
    tall = SIZE / PAD / max(1.0, aspect)
    out = {}
    for k, (im, m) in raw.items():
        b = boxes[k]
        s = tall / (b[3] - b[1])
        cut = Image.new("RGB", im.size)
        cut.paste(im, (0, 0), Image.fromarray(m))
        piece = cut.crop(b).resize((max(1, round((b[2] - b[0]) * s)), max(1, round((b[3] - b[1]) * s))), Image.LANCZOS)
        f = Image.new("RGB", (SIZE, SIZE))
        f.paste(piece, ((SIZE - piece.width) // 2, (SIZE - piece.height) // 2))
        out[k] = f
    return out


def mesh_graph(images: dict[str, str], tag: str) -> dict:
    """The app's graph at its defaults; several views swap the conditioning and the transformer, and drop the one-picture cut-out and lens."""
    from loom2.engine.graphs import _reached, build_mesh
    from loom2.recipes import ImageToMesh
    g = build_mesh(ImageToMesh(model_id="pixal3d-int8", asset_id="x"), ROSTER, SEED, f"ew2/{tag}", images["front"]).graph
    if len(images) > 1:
        cond = {"clip_vision_model": g["298"]["inputs"]["clip_vision_model"], "fov": FOV}
        for i, (side, name) in enumerate(images.items()):
            g[f"95{i}"] = {"class_type": "LoadImage", "inputs": {"image": name}}
            cond[side] = [f"95{i}", 0]
        g["298"] = {"class_type": "Pixal3DMultiViewConditioning", "inputs": cond}
        g["319"]["inputs"]["unet_name"] = MULTI
        for k in ("902", "903"):
            g.pop(k, None)
        keep = _reached(g, "322") | _reached(g, "901")
        g = {k: v for k, v in g.items() if k in keep}
    return g


def glb_of(h: dict) -> dict:
    return next(f for o in h["outputs"].values() for key in ("3d", "result", "meshes", "files") for f in (o.get(key) or []) if isinstance(f, dict) and str(f.get("filename", "")).endswith(".glb"))


def log(row: dict) -> None:
    row["at"] = time.strftime("%Y-%m-%d %H:%M:%S")
    with RESULTS.open("a", encoding="utf-8") as fh:
        fh.write(json.dumps(row) + "\n")


def on_black(p: Path) -> Image.Image:
    im = Image.open(p).convert("RGBA")
    f = Image.new("RGB", im.size)
    f.paste(im.convert("RGB"), (0, 0), im.getchannel("A"))
    return f


def sil(p: Path) -> np.ndarray:
    return np.asarray(Image.open(p).convert("RGBA").getchannel("A").resize((512, 512))) > 127


def colour_gap(a: Path, b: Path) -> float:
    """Mean colour difference where both views show the object (0–255), coarse: wear and placing, not pixels."""
    A, B = (np.asarray(Image.open(p).convert("RGBA").resize((64, 64), Image.BOX), np.float32) for p in (a, b))
    m = (A[..., 3] > 200) & (B[..., 3] > 200)
    return float(np.abs(A[..., :3] - B[..., :3])[m].mean()) if m.any() else 255.0


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=["truth", "views", "angles", "pick", "run", "shots", "score"])
    ap.add_argument("--server", default="127.0.0.1:8188")
    ap.add_argument("--only", default="r,k")
    ap.add_argument("--props", default=",".join(PROPS))
    a = ap.parse_args()
    VIEWS.mkdir(parents=True, exist_ok=True)
    (OUT / "in").mkdir(exist_ok=True)
    sys.path.insert(0, str(REPO / "orchestrator"))
    wanted = a.props.split(",")
    if a.step == "truth":
        jobs = [{"tag": f"truth_{p}", "path": str(E14 / f"pixal3d_{p}_00001.glb"), "w": SIZE, "h": SIZE, "fov": FOV, "unit": True, "alpha": True, "shots": rig_shots(EIGHT)}
                for p in R_PROPS]
        (OUT / "shots.json").write_text(json.dumps(jobs, indent=1), encoding="utf-8")
        return 0
    if a.step == "views":
        eng = Engine(a.server)
        for p in wanted:
            photo = eng.upload(BENCH / f"{p}.jpg")
            raw: dict[str, tuple[Image.Image, np.ndarray]] = {}
            front = None
            for side in SIDES:
                h, _, ex = eng.run(view_graph(side, [photo] if front is None else [front, photo], f"{p}_{side}"))
                im = eng.image(h, "10")
                path = OUT / "in" / f"raw_{p}_{side}.png"
                im.save(path)
                up = eng.upload(path)
                front = front or up
                h2, _, _ = eng.run(mask_graph(up))
                raw[side] = (im, np.asarray(eng.image(h2, "5").convert("L").resize(im.size)))
                print(f"[{p} {side}] {ex:.1f} s", flush=True)
            for side, im in frame_views(raw).items():
                im.save(OUT / "in" / f"k_{p}_{side}.png")
        return 0
    if a.step == "pick":
        for p in wanted:
            pick(p)
        return 0
    if a.step == "angles":
        eng = Engine(a.server)
        for p in wanted:
            angle_views(eng, p)
        return 0
    if a.step == "run":
        eng = Engine(a.server)
        todo: list[tuple[str, str, dict[str, Path]]] = []
        if "r" in a.only.split(","):
            for p in [x for x in R_PROPS if x in wanted]:
                for side, az in SIDES.items():
                    on_black(VIEWS / f"truth_{p}_az{az}.png").save(OUT / "in" / f"r_{p}_{side}.png")
                g = Image.new("RGB", (SIZE, SIZE), (205, 205, 205))                  # the one-picture way takes a photograph on a plain ground
                t = Image.open(VIEWS / f"truth_{p}_az0.png").convert("RGBA")
                g.paste(t.convert("RGB"), (0, 0), t.getchannel("A"))
                g.save(OUT / "in" / f"r_{p}_photo.png")
            r = [x for x in R_PROPS if x in wanted]
            todo += [("r_one", p, {"front": OUT / "in" / f"r_{p}_photo.png"}) for p in r]
            todo += [("r_two", p, {s: OUT / "in" / f"r_{p}_{s}.png" for s in ("front", "back")}) for p in r]
            todo += [("r_four", p, {s: OUT / "in" / f"r_{p}_{s}.png" for s in SIDES}) for p in r]
        if "k" in a.only.split(","):
            todo += [("k_four", p, {s: OUT / "in" / f"p_{p}_{s}.png" for s in SIDES}) for p in wanted]
        last = None
        for method, p, files in todo:
            cold, last = (last is None or (last == "r_one") != (method == "r_one")), method
            row: dict = {"method": method, "prop": p, "cold": cold}
            try:
                h, _, ex = eng.run(mesh_graph({s: eng.upload(f) for s, f in files.items()}, f"{method}_{p}"), timeout=3600)
                if h["status"].get("status_str") != "success":
                    raise RuntimeError(json.dumps(h["status"].get("messages", [])[-1:])[:600])
                f = glb_of(h)
                r = eng.http.get("/view", params={"filename": f["filename"], "subfolder": f.get("subfolder", ""), "type": f.get("type", "output")})
                r.raise_for_status()
                (OUT / f"{method}_{p}.glb").write_bytes(r.content)
                row.update(ok=True, exec_s=round(ex, 1))
            except Exception as e:  # noqa: BLE001 — an OOM is a result
                row.update(ok=False, error=str(e)[:600])
            log(row)
            print(f"[{method} {p}] {row.get('exec_s', row.get('error'))}", flush=True)
            if not row["ok"] and "device" in row["error"].lower() and "memory" not in row["error"].lower():
                print("a device error: stopping (rule 10)")
                return 1
        return 0
    if a.step == "shots":
        jobs = [{"tag": f.stem, "path": str(f), "w": 512, "h": 512, "fov": FOV, "unit": True, "alpha": True, "shots": rig_shots(EIGHT)} for f in sorted(OUT.glob("[rk]_*.glb"))]
        jobs += [{"tag": f"e14_{p}", "path": str(E14 / f"pixal3d_{p}_00001.glb"), "w": 512, "h": 512, "fov": FOV, "unit": True, "alpha": True, "shots": rig_shots(EIGHT)} for p in PROPS]
        (OUT / "shots.json").write_text(json.dumps(jobs, indent=1), encoding="utf-8")
        return 0
    # score
    rows = {(r["method"], r["prop"]): r for r in (json.loads(x) for x in RESULTS.read_text(encoding="utf-8").splitlines() if x.strip())}
    info = json.loads((VIEWS / "views.json").read_text(encoding="utf-8"))
    out: dict[str, dict] = {}
    for (method, p), r in sorted(rows.items()):
        tag = f"{method}_{p}"
        if not r.get("ok") or info.get(tag, {}).get("error") or tag not in info:
            print(tag, "failed", r.get("error"))
            continue
        s: dict = {"exec_s": r["exec_s"], "cold": r["cold"], "faces": info[tag]["faces"]}
        if method.startswith("r_"):
            per = {k: iou_aligned(sil(VIEWS / f"truth_{p}_{k}.png"), sil(VIEWS / f"{tag}_{k}.png")) for k in EIGHT}
            s.update(iou=round(float(np.mean(list(per.values()))), 3), worst=min((round(v, 3), k) for k, v in per.items()),
                     colour={side: round(colour_gap(VIEWS / f"truth_{p}_az{az}.png", VIEWS / f"{tag}_az{az}.png"), 1) for side, az in SIDES.items()})
        else:
            per = {}
            for side, az in SIDES.items():
                given = np.asarray(Image.open(OUT / "in" / f"p_{p}_{side}.png").convert("L").resize((512, 512))) > 8
                per[side] = round(iou_aligned(given, sil(VIEWS / f"{tag}_az{az}.png")), 3)
            s.update(iou=round(float(np.mean(list(per.values()))), 3), per=per)
        out[tag] = s
        print(tag, json.dumps(s))
    (OUT / "scored.json").write_text(json.dumps(out, indent=1), encoding="utf-8")
    # sheets: R — the real model over each way, from its four sides; K — the pictures given, the four-view model, E14's one-picture model
    c, gap = 230, 4
    def strip(sheet: Image.Image, dr: ImageDraw.ImageDraw, y: int, label: str, files: list[Path]) -> None:
        dr.text((4, y + c // 2), label, fill=(240, 180, 60))
        for i, f in enumerate(files):
            if f.is_file():
                im = Image.open(f).convert("RGBA").resize((c, c), Image.LANCZOS)
                bg = Image.new("RGB", (c, c), (64, 64, 66))
                bg.paste(im.convert("RGB"), (0, 0), im.getchannel("A"))
                sheet.paste(bg, (90 + i * (c + gap), y))
    az = [f"az{x}" for x in SIDES.values()]
    for p in R_PROPS:
        lines = [("the model", "truth"), ("one picture", "r_one"), ("front + back", "r_two"), ("four", "r_four")]
        sheet = Image.new("RGB", (90 + 4 * (c + gap), len(lines) * (c + gap)), (24, 24, 24))
        for i, (label, m) in enumerate(lines):
            strip(sheet, ImageDraw.Draw(sheet), i * (c + gap), label, [VIEWS / f"{m}_{p}_{k}.png" for k in az])
        sheet.save(OUT / f"sheet_r_{p}.jpg", quality=86)
    for p in PROPS:
        sheet = Image.new("RGB", (90 + 4 * (c + gap), 3 * (c + gap)), (24, 24, 24))
        dr = ImageDraw.Draw(sheet)
        strip(sheet, dr, 0, "the pictures", [OUT / "in" / f"p_{p}_{s}.png" for s in SIDES])
        strip(sheet, dr, c + gap, "four", [VIEWS / f"k_four_{p}_{k}.png" for k in az])
        strip(sheet, dr, 2 * (c + gap), "one (today)", [VIEWS / f"e14_{p}_{k}.png" for k in az])
        sheet.save(OUT / f"sheet_k_{p}.jpg", quality=86)
    print(f"sheets: {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
