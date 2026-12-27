"""E-W1 · a place all round, from words or from a picture (PW5, D274; .docs/proto04_world/07-spikes.md, candidate A).

Klein 9B with crafiq's 360° panorama LoRA makes an equirectangular picture (2:1); ComfyUI's own MoGePanoramaInference reads its distance from
twelve views; MoGePointMapToMesh makes the relief all round. Nothing in the app changes: the graphs run on a hand-started engine.

Cases: two places from words (a bookshop, a desert), three from a picture (a bookshop, E30's empty room, E30's alley).
Methods: `base` = Klein 9B base, 20 steps, CFG 3.5 (what the LoRA was made on) · `dist` = Klein 9B distilled, 4 steps, the same LoRA ·
`plain` = Klein 9B base without the LoRA (is it needed?), on one case of each sort.

Pass bars (set 2026-12-26, before the first run):
  1. fits 16 GB; the picture ≤ 240 s warm, its depth and mesh ≤ 120 s.
  2. it closes: the step across the wrap ≤ 2.0 × the picture's usual step between neighbouring columns, in 4 of 5.
  3. it is a real panorama: the top and the bottom row are one point each, so their spread ≤ 0.35 × the middle rows'; and by eye, flat views
     cut out of it have straight walls and a level horizon, in 4 of 5.
  4. from a picture: the picture is found again in it — the best flat view's correlation ≥ 0.60, and by eye the same place, in 2 of 3.
  5. the relief: from the middle and from a step aside (0.6 m at an eye height of 1.6 m) the place holds, by eye, in 4 of 5; the ground under
     the camera is flat to 5 cm (median).

Second round (`fix`, set after the first: the pictures did not close and a picture was only resembled): the photograph laid into the panorama at
its own lens (MoGe's) and only the rest painted, `keep` (4 steps) and `keepb` (20); then of the 4-step panoramas and `keep` the seam alone
painted again, turned to the middle, `<method>x` (with the place's words) and `<method>y` (third round, `seam`: words for the strip alone and no
reference — the place's words painted a second window and a second alley into it; `keepy` starts from `keepb`). Bars: closed ≤ 2.0 in 4 of 5 (`distx`); `keep`: the photograph's lines go on past its edge
and its edge does not show, by eye, in 2 of 3. The mesh is closed by its own last column of triangles (`close_mesh`).

  orchestrator/.venv/Scripts/python.exe engine/spikes/ew1_panorama.py sources | run [--methods base,dist,plain] [--cases …] | fix | score | sheet
(`score` writes shots.json for frontend/e2e/spikes/pw5.run.mjs, which renders the reliefs; `sheet` lays them out.)
"""
from __future__ import annotations

import argparse
import json
import struct
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw, ImageFilter

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine, flux2_loaders, klein_t2i  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
BENCH = REPO / "bench" / "world"
SETS = REPO / "bench" / "sets"
OUT = REPO / "engine" / "spikes" / "out" / "ew1"
RESULTS = OUT / "results.jsonl"
LORA = "flux-2-klein-9b-360-panorama-lora.safetensors"
MOGE = "moge_2_vitl_normal_fp16.safetensors"
W, H, SEED = 2048, 1024, 20261226
EYE = 1.6                                                   # metres: the panorama's camera over its ground (the relief has no scale of its own)

BOOKSHOP = ("the inside of an old second-hand bookshop, tall dark wooden shelves full of books along every wall, a reading table with a brass lamp, "
            "a worn wooden floor, a window onto the street, warm afternoon light, no people")
CASES: dict[str, dict] = {
    "w_bookshop": {"words": BOOKSHOP,
               "seam": "a wall of tall dark wooden shelves full of old books, the shelves running on unbroken, a worn wooden floor"},
    "w_desert": {"words": "a wide sand desert with long dunes and a few dry shrubs, a low sun, long shadows, a clear sky, no people",
               "seam": "sand dunes and a clear sky, the horizon running on unbroken"},
    "p_bookshop": {"picture": BENCH / "bookshop.jpg", "words": "an old second-hand bookshop, shelves of books along every wall, a wooden floor",
               "seam": "a wall of tall dark wooden shelves full of old books, the shelves running on unbroken, a worn wooden floor"},
    "p_room": {"picture": SETS / "room_empty.jpg", "words": "an empty room, bare walls and floor",
               "seam": "one bare white wall and a wooden floor, running on unbroken"},
    "p_street": {"picture": SETS / "street.jpg", "words": "an empty narrow cobbled alley at night after rain, old brick walls, a few neon signs",
               "seam": "one old brick wall at night and a wet cobbled ground, running on unbroken"},
}
METHODS = {
    "base": dict(unet="flux-2-klein-base-9b.safetensors", steps=20, cfg=3.5, lora=1.0),
    "dist": dict(unet="flux-2-klein-9b.safetensors", steps=4, cfg=1.0, lora=1.0),
    "plain": dict(unet="flux-2-klein-base-9b.safetensors", steps=20, cfg=3.5, lora=0.0),
}
PLAIN_CASES = ("w_bookshop", "p_bookshop")
FIXED = ("keep", "keepb", "distx", "keepx", "disty", "keepy")
SEAM = 192                                                  # px of the 2048 painted again across the wrap, half of it each side


def pano_graph(case: dict, m: dict, image_name: str | None, tag: str) -> dict:
    g: dict = {}
    flux2_loaders(g, m["unet"])
    model = ["1", 0]
    if m["lora"]:
        g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": LORA, "strength_model": m["lora"]}}
        model = ["4", 0]
    lead = "Convert to an Equirectangular 360 panorama, " if image_name else "Equirectangular 360 panorama, "
    g["5"] = {"class_type": "CLIPTextEncode", "inputs": {"text": lead + case["words"], "clip": ["2", 0]}}
    g["6"] = {"class_type": "CLIPTextEncode", "inputs": {"text": "", "clip": ["2", 0]}}
    pos, neg = ["5", 0], ["6", 0]
    if image_name:
        g["100"] = {"class_type": "LoadImage", "inputs": {"image": image_name}}
        g["101"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {"image": ["100", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}}
        g["102"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["101", 0], "vae": ["3", 0]}}
        g["103"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": pos, "latent": ["102", 0]}}
        g["104"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": neg, "latent": ["102", 0]}}
        pos, neg = ["103", 0], ["104", 0]
    g["7"] = {"class_type": "EmptyFlux2LatentImage", "inputs": {"width": W, "height": H, "batch_size": 1}}
    g["8"] = {"class_type": "KSampler", "inputs": {"model": model, "seed": SEED, "steps": m["steps"], "cfg": m["cfg"], "sampler_name": "euler",
                                                   "scheduler": "simple", "positive": pos, "negative": neg, "latent_image": ["7", 0], "denoise": 1.0}}
    g["9"] = {"class_type": "VAEDecode", "inputs": {"samples": ["8", 0], "vae": ["3", 0]}}
    g["10"] = {"class_type": "SaveImage", "inputs": {"images": ["9", 0], "filename_prefix": f"ew1/{tag}"}}
    return g


def relief_graph(image_name: str, tag: str) -> dict:
    """The panorama's distance and its mesh, whole (`sheet`) and torn at its edges (`cut`) — the two kinds a set's relief has today."""
    g = {
        "1": {"class_type": "LoadImage", "inputs": {"image": image_name}},
        "2": {"class_type": "LoadMoGeModel", "inputs": {"model_name": MOGE}},
        "3": {"class_type": "MoGePanoramaInference", "inputs": {"moge_model": ["2", 0], "image": ["1", 0], "resolution_level": 9, "split_resolution": 512,
                                                                "merge_resolution": 1920, "batch_size": 4, "refine_steps": 0}},
    }
    for i, (kind, thr) in enumerate((("sheet", 0.0), ("cut", 0.04))):
        g[f"4{i}"] = {"class_type": "MoGePointMapToMesh", "inputs": {"moge_geometry": ["3", 0], "batch_index": 0, "decimation": 2,
                                                                     "discontinuity_threshold": thr, "texture": True}}
        g[f"5{i}"] = {"class_type": "SaveGLB", "inputs": {"mesh": [f"4{i}", 0], "filename_prefix": f"ew1/{tag}_{kind}"}}
    return g


# ---------------------------------------------------------------- reading a panorama
def flat_view(pano: np.ndarray, yaw: float, pitch: float, fov: float, w: int, h: int) -> np.ndarray:
    """A flat (perspective) view cut out of an equirectangular picture: yaw to the right, pitch up, a horizontal field of view, degrees."""
    ph, pw = pano.shape[:2]
    f = 0.5 * w / np.tan(np.radians(fov) / 2)
    x, y = np.meshgrid(np.arange(w) + 0.5 - w / 2, np.arange(h) + 0.5 - h / 2)
    d = np.stack([x, -y, np.full_like(x, f)], -1)
    d /= np.linalg.norm(d, axis=-1, keepdims=True)
    p, a = np.radians(pitch), np.radians(yaw)
    dy, dz = d[..., 1] * np.cos(p) + d[..., 2] * np.sin(p), -d[..., 1] * np.sin(p) + d[..., 2] * np.cos(p)
    dx, dz = d[..., 0] * np.cos(a) + dz * np.sin(a), -d[..., 0] * np.sin(a) + dz * np.cos(a)
    u = (np.arctan2(dx, dz) / (2 * np.pi) + 0.5) * pw - 0.5
    v = (0.5 - np.arcsin(np.clip(dy, -1, 1)) / np.pi) * ph - 0.5
    u0, v0 = np.floor(u).astype(int), np.clip(np.floor(v).astype(int), 0, ph - 1)
    fu, fv = (u - u0)[..., None], np.clip(v - v0, 0, 1)[..., None]
    u1, v1 = (u0 + 1) % pw, np.clip(v0 + 1, 0, ph - 1)
    u0 = u0 % pw
    s = pano.astype(np.float32)
    return ((s[v0, u0] * (1 - fu) + s[v0, u1] * fu) * (1 - fv) + (s[v1, u0] * (1 - fu) + s[v1, u1] * fu) * fv)


def wrap_ratio(pano: np.ndarray) -> float:
    """The step from the last column to the first against the usual step between neighbours (1 = the picture closes)."""
    s = pano.astype(np.float32).mean(-1)
    steps = np.abs(np.diff(s, axis=1)).mean(0)
    return float(np.abs(s[:, 0] - s[:, -1]).mean() / max(1e-6, np.median(steps)))


def pole_ratio(pano: np.ndarray) -> tuple[float, float]:
    """The top and the bottom row's spread along the row against the middle rows' (0 = one point, as a panorama's poles are)."""
    s = pano.astype(np.float32).mean(-1)
    h = s.shape[0]
    mid = float(np.median(s[h // 4: 3 * h // 4].std(1)))
    return float(s[:4].std(1).mean() / max(1e-6, mid)), float(s[-4:].std(1).mean() / max(1e-6, mid))


def ncc(a: np.ndarray, b: np.ndarray) -> float:
    a, b = a - a.mean(), b - b.mean()
    return float((a * b).sum() / max(1e-6, np.sqrt((a * a).sum() * (b * b).sum())))


def find_picture(pano: np.ndarray, pic: Image.Image) -> dict:
    """Where the picture sits in the panorama: the flat view that agrees with it best (small, grey), over heading, tilt and lens."""
    w, h = 96, round(96 * pic.height / pic.width)
    ref = np.asarray(pic.convert("L").resize((w, h), Image.LANCZOS), np.float32)
    small = np.asarray(Image.fromarray(pano).convert("L").resize((512, 256), Image.LANCZOS), np.float32)[..., None]
    def probe(yaws, pitches, fovs):
        return sorted(({"ncc": ncc(flat_view(small, y, p, fov, w, h)[..., 0], ref), "yaw": float(y), "pitch": float(p), "fov": float(fov)}
                       for fov in fovs for p in pitches for y in yaws), key=lambda b: -b["ncc"])
    starts: list[dict] = []                                                      # several starts: one coarse winner settled behind the camera (the alley)
    for b in probe(range(-180, 180, 8), (-16, -8, 0, 8, 16), (40, 55, 70, 85, 100, 115)):
        if len(starts) < 5 and all(abs((b["yaw"] - o["yaw"] + 180) % 360 - 180) > 16 for o in starts):
            starts.append(b)
    best = max((probe(np.arange(b["yaw"] - 8, b["yaw"] + 8.1, 2), np.arange(b["pitch"] - 6, b["pitch"] + 6.1, 2), np.arange(b["fov"] - 10, b["fov"] + 10.1, 4))[0]
                for b in starts), key=lambda b: b["ncc"])
    return {k: round(v, 3) for k, v in best.items()}


def ground(pos: np.ndarray) -> dict:
    """The ground under the camera (rays more than 30° down): its height below the camera in the relief's own unit, and how flat it is at a
    1.6 m eye height (the median distance from its best plane, metres)."""
    r = np.linalg.norm(pos, axis=1)
    p = pos[(pos[:, 1] < -0.5 * r) & np.isfinite(r)]
    A = np.c_[p[:, 0], p[:, 2], np.ones(len(p))]
    keep = np.ones(len(p), bool)
    for _ in range(4):
        sol, *_ = np.linalg.lstsq(A[keep], p[keep, 1], rcond=None)
        d = np.abs(A @ sol - p[:, 1])
        keep = d <= 2.5 * np.median(d)
    drop = abs(float(sol[2]))
    return {"drop": round(drop, 4), "slope_deg": round(float(np.degrees(np.arctan(np.hypot(sol[0], sol[1])))), 2),
            "flat_cm": round(float(np.median(d)) / max(drop, 1e-6) * EYE * 100, 2)}


def cases_of(method: str, wanted: list[str]) -> list[str]:
    return [c for c in wanted if (method != "plain" or c in PLAIN_CASES) and (not method.startswith("keep") or CASES[c].get("picture"))]


def lay_in(pic: Image.Image, fov: float) -> tuple[np.ndarray, np.ndarray]:
    """The photograph laid into an empty panorama at its lens, straight ahead; and where it is (1), 0 elsewhere."""
    lon, lat = np.meshgrid(((np.arange(W) + 0.5) / W - 0.5) * 2 * np.pi, (0.5 - (np.arange(H) + 0.5) / H) * np.pi)
    x, y, z = np.cos(lat) * np.sin(lon), np.sin(lat), np.cos(lat) * np.cos(lon)
    f = 0.5 * pic.width / np.tan(np.radians(fov) / 2)
    ok = z > 1e-3
    u, v = np.where(ok, f * x / np.where(ok, z, 1) + pic.width / 2, -1), np.where(ok, pic.height / 2 - f * y / np.where(ok, z, 1), -1)
    ok &= (u >= 0) & (u < pic.width) & (v >= 0) & (v < pic.height)
    src = np.asarray(pic.convert("RGB"), np.float32)
    out = np.full((H, W, 3), 127.0, np.float32)
    out[ok] = src[np.clip(v[ok].astype(int), 0, pic.height - 1), np.clip(u[ok].astype(int), 0, pic.width - 1)]
    return out, ok.astype(np.float32)


def soft(mask: np.ndarray, px: int) -> np.ndarray:
    return np.asarray(Image.fromarray((mask * 255).astype(np.uint8)).filter(ImageFilter.BoxBlur(px)), np.float32) / 255


def paint_graph(words: str, m: dict, canvas: str, mask: str, refs: list[str], tag: str) -> dict:
    """The panorama LoRA painting only where the mask is white, on what is there; the canvas and the pictures as references."""
    g = pano_graph({"words": words}, m, None, tag)
    pos, neg = ["5", 0], ["6", 0]
    g["200"] = {"class_type": "LoadImage", "inputs": {"image": canvas}}
    g["201"] = {"class_type": "LoadImageMask", "inputs": {"image": mask, "channel": "red"}}
    g["202"] = {"class_type": "VAEEncode", "inputs": {"pixels": ["200", 0], "vae": ["3", 0]}}
    g["203"] = {"class_type": "SetLatentNoiseMask", "inputs": {"samples": ["202", 0], "mask": ["201", 0]}}
    g["204"] = {"class_type": "DifferentialDiffusion", "inputs": {"model": g["8"]["inputs"]["model"]}}
    for i, r in enumerate(refs):
        g[f"21{i}"] = {"class_type": "LoadImage", "inputs": {"image": r}}
        g[f"22{i}"] = {"class_type": "ImageScaleToTotalPixels", "inputs": {"image": [f"21{i}", 0], "upscale_method": "lanczos", "megapixels": 1.0, "resolution_steps": 16}}
        g[f"23{i}"] = {"class_type": "VAEEncode", "inputs": {"pixels": [f"22{i}", 0], "vae": ["3", 0]}}
        g[f"24{i}"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": pos, "latent": [f"23{i}", 0]}}
        g[f"25{i}"] = {"class_type": "ReferenceLatent", "inputs": {"conditioning": neg, "latent": [f"23{i}", 0]}}
        pos, neg = [f"24{i}", 0], [f"25{i}", 0]
    g["8"]["inputs"].update(model=["204", 0], positive=pos, negative=neg, latent_image=["203", 0])
    return g


def close_mesh(path: Path) -> None:
    """The relief's missing strip: the grid's last column joined to its first (MoGePointMapToMesh stops at the picture's edge). The joining
    vertices are the first column's again with u = 1, so the picture runs on. The GLB rewritten in place, a plain one-primitive file."""
    from loom2.relief import glb_read, mesh_arrays
    doc, binary = glb_read(path)
    pos, uv, idx = mesh_arrays(doc, binary)
    n = W // 2
    if len(pos) % n or (idx.max() + 1) != len(pos):
        return                                                                   # torn at its edges: not a whole grid
    rows = len(pos) // n
    first = np.arange(rows, dtype=np.uint32) * n
    extra = np.arange(rows, dtype=np.uint32) + len(pos)
    a, b, c, d = first[:-1] + n - 1, extra[:-1], first[1:] + n - 1, extra[1:]
    p2, u2 = np.concatenate([pos, pos[first]]), np.concatenate([uv, np.c_[np.ones(rows, np.float32), uv[first, 1]]]).astype(np.float32)
    i2 = np.concatenate([idx.astype(np.uint32), np.stack([a, c, b], 1), np.stack([b, c, d], 1)]).astype(np.uint32)
    im = doc["images"][0]
    bv = doc["bufferViews"][im["bufferView"]]
    png = binary[bv.get("byteOffset", 0):bv.get("byteOffset", 0) + bv["byteLength"]]
    chunks = [p2.astype("<f4").tobytes(), u2.astype("<f4").tobytes(), i2.astype("<u4").tobytes(), png + b"\0" * (-len(png) % 4)]
    views, off = [], 0
    for ch, size in zip(chunks, [len(x) for x in chunks[:3]] + [len(png)]):
        views.append({"buffer": 0, "byteOffset": off, "byteLength": size})
        off += len(ch)
    new = {"asset": {"version": "2.0"}, "scene": 0, "scenes": [{"nodes": [0]}], "nodes": [{"mesh": 0}],
           "meshes": [{"primitives": [{"attributes": {"POSITION": 0, "TEXCOORD_0": 1}, "indices": 2, "material": 0}]}],
           "materials": [{"pbrMetallicRoughness": {"baseColorTexture": {"index": 0}, "metallicFactor": 0.0, "roughnessFactor": 1.0}, "doubleSided": True}],
           "textures": [{"source": 0}], "images": [{"bufferView": 3, "mimeType": im.get("mimeType", "image/png")}], "buffers": [{"byteLength": off}], "bufferViews": views,
           "accessors": [{"bufferView": 0, "componentType": 5126, "count": len(p2), "type": "VEC3", "min": p2.min(0).tolist(), "max": p2.max(0).tolist()},
                         {"bufferView": 1, "componentType": 5126, "count": len(u2), "type": "VEC2"}, {"bufferView": 2, "componentType": 5125, "count": int(i2.size), "type": "SCALAR"}]}
    js = json.dumps(new).encode()
    js += b" " * (-len(js) % 4)
    body = b"".join(chunks)
    path.write_bytes(struct.pack("<III", 0x46546C67, 2, 28 + len(js) + len(body)) + struct.pack("<II", len(js), 0x4E4F534A) + js + struct.pack("<II", len(body), 0x004E4942) + body)


def relief(eng: Engine, tag: str) -> float:
    h, _, ex = eng.run(relief_graph(eng.upload(OUT / f"{tag}.png"), tag), timeout=1800)
    if h["status"].get("status_str") != "success":
        raise RuntimeError(json.dumps(h["status"].get("messages", [])[-1:])[:600])
    for i, kind in enumerate(("sheet", "cut")):
        f = next(f for v in h["outputs"][f"5{i}"].values() for f in v if isinstance(f, dict))
        r = eng.http.get("/view", params={"filename": f["filename"], "subfolder": f.get("subfolder", ""), "type": f.get("type", "output")})
        r.raise_for_status()
        (OUT / f"{tag}_{kind}.glb").write_bytes(r.content)
    close_mesh(OUT / f"{tag}_sheet.glb")
    return ex


def painter(eng: Engine):
    def paint(tag: str, words: str, m: dict, canvas: np.ndarray, mask: np.ndarray, refs: list[Path]) -> np.ndarray:
        Image.fromarray(canvas.clip(0, 255).astype(np.uint8)).save(OUT / f"in_{tag}.png")
        Image.fromarray((mask * 255).astype(np.uint8)).convert("RGB").save(OUT / f"in_{tag}_mask.png")
        h, _, ex = eng.run(paint_graph(words, m, eng.upload(OUT / f"in_{tag}.png"), eng.upload(OUT / f"in_{tag}_mask.png"), [eng.upload(f) for f in refs], tag), timeout=1800)
        if h["status"].get("status_str") != "success":
            raise RuntimeError(json.dumps(h["status"].get("messages", [])[-1:])[:600])
        with RESULTS.open("a", encoding="utf-8") as fh:
            fh.write(json.dumps({"method": tag.split("_", 1)[0], "case": tag.split("_", 1)[1], "pano_s": round(ex, 1), "at": time.strftime("%Y-%m-%d %H:%M:%S")}) + "\n")
        print(f"[{tag}] {ex:.1f}", flush=True)
        return np.asarray(eng.image(h, "10"), np.float32)
    return paint


def fix(eng: Engine, cases: list[str]) -> None:
    """The second round (see the top)."""
    from loom2.relief import lens_of_glb
    paint = painter(eng)
    for c in cases:
        if not CASES[c].get("picture"):
            continue
        pic = Image.open(CASES[c]["picture"]).convert("RGB")
        lens = OUT / f"lens_{c}.glb"
        if not lens.is_file():
            g = {"1": {"class_type": "LoadImage", "inputs": {"image": eng.upload(CASES[c]["picture"])}}, "2": {"class_type": "LoadMoGeModel", "inputs": {"model_name": MOGE}},
                 "3": {"class_type": "MoGeInference", "inputs": {"moge_model": ["2", 0], "image": ["1", 0], "resolution_level": 9, "fov_x_degrees": 0.0, "batch_size": 1,
                                                                 "force_projection": True, "apply_mask": True, "refine_steps": 0}},
                 "4": {"class_type": "MoGePointMapToMesh", "inputs": {"moge_geometry": ["3", 0], "batch_index": 0, "decimation": 4, "discontinuity_threshold": 0.0, "texture": True}},
                 "5": {"class_type": "SaveGLB", "inputs": {"mesh": ["4", 0], "filename_prefix": "ew1/lens"}}}
            h, _, _ = eng.run(g)
            f = next(f for v in h["outputs"]["5"].values() for f in v if isinstance(f, dict))
            lens.write_bytes(eng.http.get("/view", params={"filename": f["filename"], "subfolder": f.get("subfolder", ""), "type": f.get("type", "output")}).content)
        fov = lens_of_glb(lens)["fov_x"]
        print(f"[{c}] the photograph's lens {fov} deg", flush=True)
        canvas, there = lay_in(pic, fov)
        inner = 1 - np.clip(soft(1 - there, 12) * 2, 0, 1)                       # 1 well inside the photograph, 0 at its edge and beyond
        for tag, m in ((f"keep_{c}", METHODS["dist"]), (f"keepb_{c}", METHODS["base"])):
            got = paint(tag, CASES[c]["words"], m, canvas, 1 - inner, [CASES[c]["picture"]])
            Image.fromarray((canvas * inner[..., None] + got * (1 - inner[..., None])).clip(0, 255).astype(np.uint8)).save(OUT / f"{tag}.png")
    seams(eng, cases, (("dist", "distx"), ("keep", "keepx")), paint)


def seams(eng: Engine, cases: list[str], ways: tuple, paint) -> None:
    for src, tagged in ways:
        own = tagged.endswith("y")
        for c in cases_of(src, cases):
            pano = np.roll(np.asarray(Image.open(OUT / f"{src}_{c}.png").convert("RGB"), np.float32), W // 2, axis=1)
            band = np.zeros((H, W), np.float32)
            band[:, W // 2 - SEAM // 2: W // 2 + SEAM // 2] = 1
            m = np.clip(soft(band, 24), 0, 1)
            Image.fromarray(pano.astype(np.uint8)).save(OUT / f"in_{tagged}_{c}_ref.png")
            got = paint(f"{tagged}_{c}", CASES[c]["seam" if own else "words"], METHODS["dist"], pano, m, [] if own else [OUT / f"in_{tagged}_{c}_ref.png"])
            Image.fromarray(np.roll(pano * (1 - m[..., None]) + got * m[..., None], -(W // 2), axis=1).clip(0, 255).astype(np.uint8)).save(OUT / f"{tagged}_{c}.png")
    for m in [t for _, t in ways]:
        for c in cases_of(m, cases):
            ex = relief(eng, f"{m}_{c}")
            print(f"[{m}_{c} relief] {ex:.1f}", flush=True)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=["sources", "run", "fix", "seam", "score", "sheet"])
    ap.add_argument("--server", default="127.0.0.1:8188")
    ap.add_argument("--methods", default="base,dist,plain")
    ap.add_argument("--cases", default=",".join(CASES))
    a = ap.parse_args()
    OUT.mkdir(parents=True, exist_ok=True)
    sys.path.insert(0, str(REPO / "orchestrator"))
    if a.step == "seam":
        eng = Engine(a.server)
        seams(eng, a.cases.split(","), (("dist", "disty"), ("keepb", "keepy")), painter(eng))
        return 0
    if a.step == "fix":
        fix(Engine(a.server), a.cases.split(","))
        return 0
    if a.step == "sources":
        eng = Engine(a.server)
        BENCH.mkdir(parents=True, exist_ok=True)
        prompt = "Photograph of " + BOOKSHOP + ", eye level, wide shot."
        h, _, ex = eng.run(klein_t2i(prompt, SEED))
        eng.image(h, "10").save(BENCH / "bookshop.jpg", quality=92)
        (BENCH / "world.json").write_text(json.dumps({"made_by": "engine/spikes/ew1_panorama.py sources", "model": "flux-2-klein-9b", "seed": SEED,
                                                      "images": {"bookshop": prompt}}, indent=1) + "\n", encoding="utf-8")
        print(f"bookshop {ex:.1f} s")
        return 0
    if a.step == "run":
        eng = Engine(a.server)
        for method in a.methods.split(","):
            m = METHODS[method]
            first = True
            for cid in cases_of(method, a.cases.split(",")):
                tag, case = f"{method}_{cid}", CASES[cid]
                row: dict = {"method": method, "case": cid, "cold": first}
                try:
                    name = eng.upload(case["picture"]) if case.get("picture") else None
                    h, _, ex = eng.run(pano_graph(case, m, name, tag), timeout=1800)
                    if h["status"].get("status_str") != "success":
                        raise RuntimeError(json.dumps(h["status"].get("messages", [])[-1:])[:600])
                    row["pano_s"] = round(ex, 1)
                    eng.image(h, "10").save(OUT / f"{tag}.png")
                except Exception as e:  # noqa: BLE001 — an OOM is a result
                    row["error"] = str(e)[:600]
                first = False
                row["at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                with RESULTS.open("a", encoding="utf-8") as fh:
                    fh.write(json.dumps(row) + "\n")
                print(f"[{tag}] {row.get('pano_s', row.get('error'))}", flush=True)
        # the reliefs after the pictures: MoGe is loaded once
        for method in a.methods.split(","):
            for cid in cases_of(method, a.cases.split(",")):
                tag = f"{method}_{cid}"
                if not (OUT / f"{tag}.png").is_file():
                    continue
                row = {"method": method, "case": cid, "relief": True}
                try:
                    h, _, ex = eng.run(relief_graph(eng.upload(OUT / f"{tag}.png"), tag), timeout=1800)
                    if h["status"].get("status_str") != "success":
                        raise RuntimeError(json.dumps(h["status"].get("messages", [])[-1:])[:600])
                    row["relief_s"] = round(ex, 1)
                    for i, kind in enumerate(("sheet", "cut")):
                        f = next(f for v in h["outputs"][f"5{i}"].values() for f in v if isinstance(f, dict))
                        r = eng.http.get("/view", params={"filename": f["filename"], "subfolder": f.get("subfolder", ""), "type": f.get("type", "output")})
                        r.raise_for_status()
                        (OUT / f"{tag}_{kind}.glb").write_bytes(r.content)
                except Exception as e:  # noqa: BLE001
                    row["error"] = str(e)[:600]
                row["at"] = time.strftime("%Y-%m-%d %H:%M:%S")
                with RESULTS.open("a", encoding="utf-8") as fh:
                    fh.write(json.dumps(row) + "\n")
                print(f"[{tag} relief] {row.get('relief_s', row.get('error'))}", flush=True)
        return 0
    tags = [(m, c) for m in (*METHODS, *FIXED) for c in cases_of(m, list(CASES)) if (OUT / f"{m}_{c}.png").is_file()]
    if a.step == "score":
        from loom2.relief import glb_read, mesh_arrays
        scored, jobs = {}, []
        for m, c in tags:
            tag = f"{m}_{c}"
            pano = np.asarray(Image.open(OUT / f"{tag}.png").convert("RGB"))
            top, bottom = pole_ratio(pano)
            s = {"wrap": round(wrap_ratio(pano), 2), "top": round(top, 2), "bottom": round(bottom, 2)}
            if CASES[c].get("picture"):
                s["found"] = find_picture(pano, Image.open(CASES[c]["picture"]))
            glb = OUT / f"{tag}_sheet.glb"
            if glb.is_file():
                pos, _, idx = mesh_arrays(*glb_read(glb))
                s["ground"] = ground(pos)
                s["faces"] = int(idx.shape[0])
                k = s["ground"]["drop"] / EYE                                     # relief units per metre
                shots = [{"name": f"mid{y}", "pos": [0, 0, 0], "yaw": y, "pitch": -5} for y in (0, 90, 180, 270)]
                shots += [{"name": f"aside{y}", "pos": [0.6 * k * np.cos(np.radians(y)), 0, 0.6 * k * np.sin(np.radians(y))], "yaw": y, "pitch": -5} for y in (0, 90, 180, 270)]
                for kind in ("sheet", "cut") if m in FIXED else ():                 # the first round's are rendered already
                    jobs.append({"tag": f"{tag}_{kind}", "path": str(OUT / f"{tag}_{kind}.glb"), "unlit": True, "w": 480, "h": 320, "fov": 65,
                                 "shots": shots if kind == "sheet" else shots[4:6]})
            scored[tag] = s
            print(tag, json.dumps(s))
        (OUT / "scored.json").write_text(json.dumps(scored, indent=1), encoding="utf-8")
        (OUT / "shots.json").write_text(json.dumps(jobs, indent=1), encoding="utf-8")
        return 0
    # sheets: one per tag — the panorama, the picture and where it was found, flat views, the relief from the middle and from a step aside
    for m, c in tags:
        tag = f"{m}_{c}"
        pano = Image.open(OUT / f"{tag}.png").convert("RGB")
        arr = np.asarray(pano)
        cw, ch, gap = 360, 240, 6
        rows: list[tuple[str, list[Image.Image]]] = []
        flats = [Image.fromarray(flat_view(arr, y, 0, 80, cw, ch).clip(0, 255).astype(np.uint8)) for y in (0, 90, 180, 270)]
        rows.append(("flat views", flats))
        for label, names in (("relief · middle", [f"{tag}_sheet_mid{y}" for y in (0, 90, 180, 270)]), ("relief · a step aside", [f"{tag}_sheet_aside{y}" for y in (0, 90, 180, 270)])):
            rows.append((label, [Image.open(OUT / "views" / f"{n}.png").convert("RGB").resize((cw, ch)) for n in names if (OUT / "views" / f"{n}.png").is_file()]))
        width = 4 * cw + 3 * gap
        ph = width // 2
        extra = ch + 24 if CASES[c].get("picture") else 0
        sheet = Image.new("RGB", (width, ph + extra + len(rows) * (ch + 24)), (24, 24, 24))
        dr = ImageDraw.Draw(sheet)
        sheet.paste(pano.resize((width, ph), Image.LANCZOS), (0, 0))
        y0 = ph
        if extra:
            pic = Image.open(CASES[c]["picture"]).convert("RGB")
            f = json.loads((OUT / "scored.json").read_text(encoding="utf-8"))[tag]["found"]
            dr.text((4, y0 + 6), f"the picture · where it was found (correlation {f['ncc']}, lens {f['fov']:.0f} deg)", fill=(240, 180, 60))
            hh = round(cw * pic.height / pic.width)
            sheet.paste(pic.resize((cw, hh)), (0, y0 + 22))
            sheet.paste(Image.fromarray(flat_view(arr, f["yaw"], f["pitch"], f["fov"], cw, hh).clip(0, 255).astype(np.uint8)), (cw + gap, y0 + 22))
            y0 += extra
        for label, ims in rows:
            dr.text((4, y0 + 6), label, fill=(240, 180, 60))
            for i, im in enumerate(ims):
                sheet.paste(im, (i * (cw + gap), y0 + 22))
            y0 += ch + 24
        sheet.save(OUT / f"sheet_{tag}.jpg", quality=86)
    print(f"sheets: {OUT}")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
