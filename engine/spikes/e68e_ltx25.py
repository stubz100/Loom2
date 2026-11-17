"""E68e (.docs/video_models 03 §3): LTX-2.5 against LTX-2.3 on the rig, on the pinned engine's own LTX nodes, one job at a time.

  draft  bench 01 (start frame only) and bench 03 (first + last frame) at 1024×576, 121 f @ 24, one seed: LTX-2.3 runs loom2's own compiled
         graph (build_i2v, the Draft preset); LTX-2.5 runs the same graph with its own weights — the distilled transformer in bf16 cast to fp8
         at load (no fp8 is published; int8 convrot gives NaN on gfx1201, D30), the Gemma-4 12B encoder with its projection (one CLIPLoader),
         its video and audio VAEs, and its template's 8 sigmas with euler_ancestral.
  hd     LTX-2.5's two-stage route to 1080p on bench 01 (its template): 960×544, the ×2 latent upsampler, the start image in place again,
         3 refine sigmas, a tiled decode at 1920×1088.
Scores: exec seconds, the VRAM peak, FaceSim to the start frame's face (every 12th frame), and for bench 03 how near the last frame comes to the
end image (grey 96×54 mean abs). Clips, results.jsonl and sheet.jpg to engine/spikes/out/e68e/.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68e_ltx25.py [--cases draft,hd]
"""
from __future__ import annotations

import argparse
import copy
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames, largest_face  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, pick, sheet  # noqa: E402
from e68c_control import cover, write_video  # noqa: E402
from loom2.engine.graphs import build_i2v  # noqa: E402
from loom2.recipes import I2V  # noqa: E402
from loom2.roster import Roster  # noqa: E402
from loom2.tools.facesim import FaceSim  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e68e"
RESULTS = OUT / "results.jsonl"
FRAMES = REPO / "bench" / "i2v" / "frames"
MODELS = Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models"))
SEED = 20261117
W, H, N, FPS = 1024, 576, 121, 24
LTX25 = {"unet": "ltx-2.5-22b-distilled-transformer-bf16.safetensors", "te": "gemma4-12b-with-proj-ltx-2.5-bf16.safetensors",
         "vae": "ltx-2.5-video-vae-bf16.safetensors", "avae": "ltx-2.5-audio-vae-bf16.safetensors",
         "up": "ltx-2.5-latent-spatial-upscaler-x2-bf16-1.0.safetensors",
         "sigmas": "1.0, 0.99375, 0.9875, 0.98125, 0.975, 0.909375, 0.725, 0.421875, 0.0", "refine": "0.85, 0.7250, 0.4219, 0.0"}


def ltx23_graph(roster: Roster, prompt: str, start: str, end: str | None, w: int, h: int, prefix: str) -> tuple[dict, str]:
    rec = I2V(start_asset="a", end_asset="b" if end else None, model_id="ltx23-distilled-fp8", prompt_text=prompt, frames=N, fps=FPS, width=w, height=h, preset="draft")
    g = build_i2v(rec, roster, SEED, prefix, start, end).graph
    return g, next(k for k, n in g.items() if n["class_type"] == "SaveImage")


def to_ltx25(g23: dict) -> dict:
    """The same graph on LTX-2.5's weights, its single encoder and its sigmas."""
    g = copy.deepcopy(g23)
    g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": LTX25["unet"], "weight_dtype": "fp8_e4m3fn"}}
    g["2"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": LTX25["te"], "type": "ltxv", "device": "default"}}
    g["3"] = {"class_type": "VAELoader", "inputs": {"vae_name": LTX25["vae"]}}
    g["99"] = {"class_type": "VAELoader", "inputs": {"vae_name": LTX25["avae"]}}
    g["16"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler_ancestral"}}
    g["17"] = {"class_type": "ManualSigmas", "inputs": {"sigmas": LTX25["sigmas"]}}
    for n in g.values():
        if n["class_type"] == "SaveImage":
            n["inputs"]["filename_prefix"] = n["inputs"]["filename_prefix"].replace("ltx23", "ltx25")
    return g


def hd_graph(g_half: dict, start: str, prefix: str) -> tuple[dict, str]:
    """LTX-2.5's template route: the half-size pass, then the ×2 latent upsampler, the start image in place, 3 refine steps, a tiled decode."""
    g = copy.deepcopy(g_half)
    for k in [k for k, n in g.items() if n["class_type"] in ("VAEDecode", "SaveImage")]:
        del g[k]
    g["30"] = {"class_type": "LatentUpscaleModelLoader", "inputs": {"model_name": LTX25["up"]}}
    g["31"] = {"class_type": "LTXVLatentUpsampler", "inputs": {"samples": ["20", 2], "upscale_model": ["30", 0], "vae": ["3", 0]}}
    g["32"] = {"class_type": "LoadImage", "inputs": {"image": start}}
    g["33"] = {"class_type": "ImageScale", "inputs": {"image": ["32", 0], "upscale_method": "lanczos", "width": 2 * 960, "height": 2 * 544, "crop": "center"}}
    g["34"] = {"class_type": "LTXVImgToVideoInplace", "inputs": {"vae": ["3", 0], "image": ["33", 0], "latent": ["31", 0], "strength": 1.0, "bypass": False}}
    g["35"] = {"class_type": "LTXVConcatAVLatent", "inputs": {"video_latent": ["34", 0], "audio_latent": ["19", 1]}}
    g["36"] = {"class_type": "ManualSigmas", "inputs": {"sigmas": LTX25["refine"]}}
    g["37"] = {"class_type": "BasicGuider", "inputs": {"model": ["1", 0], "conditioning": ["20", 0]}}
    g["38"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": SEED + 1}}
    g["39"] = {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["38", 0], "guider": ["37", 0], "sampler": ["16", 0], "sigmas": ["36", 0], "latent_image": ["35", 0]}}
    g["40"] = {"class_type": "LTXVSeparateAVLatent", "inputs": {"av_latent": ["39", 0]}}
    g["41"] = {"class_type": "VAEDecodeTiled", "inputs": {"samples": ["40", 0], "vae": ["3", 0], "tile_size": 512, "overlap": 64, "temporal_size": 64, "temporal_overlap": 16}}
    g["42"] = {"class_type": "SaveImage", "inputs": {"images": ["41", 0], "filename_prefix": prefix}}
    return g, "42"


def grey_small(im: Image.Image) -> np.ndarray:
    return np.asarray(im.convert("L").resize((96, 54)), dtype=np.float32)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="draft,hd")
    a = ap.parse_args()
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    tag = time.strftime("%H%M%S")
    tasks = {t["id"][:2]: t for t in json.loads((REPO / "bench" / "i2v" / "tasks.json").read_text(encoding="utf-8"))["tasks"]}
    roster = Roster(MODELS, [], "full").scan()
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    rows: list = []
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)
        fs = FaceSim(MODELS)

        def up(p: Path, name: str) -> str:
            dst = OUT / "inputs" / f"{name}-{tag}.png"; dst.parent.mkdir(parents=True, exist_ok=True)
            Image.open(p).convert("RGB").save(dst)
            return e.upload(dst)

        def gen(name: str, g: dict, node: str) -> tuple[list[Image.Image] | None, dict]:
            log(f"== {name}")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=7200)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:600]}")
                return None, {"error": f"{type(ex).__name__}: {str(ex)[:600]}"}
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                msg = json.dumps(h["status"].get("messages", []))[-900:]; log(f"  FAILED {name}: {msg}")
                return None, {"error": msg}
            fr = [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / name)]
            write_video(fr, OUT / f"{name}.mp4", FPS)
            log(f"  {name}: {len(fr)} f {fr[0].size} in {exec_s:.0f} s, VRAM {watch.peak_gb()} GB")
            return fr, {"frames": len(fr), "size": list(fr[0].size), "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        def faces(frames: list[Image.Image], src: Path) -> float | None:
            hero = largest_face(fs, src)
            vals = []
            for k, im in enumerate(frames[::12]):
                p = OUT / "score" / f"fs-{tag}-{k}.png"; p.parent.mkdir(parents=True, exist_ok=True); im.save(p)
                emb = largest_face(fs, p)
                if hero is not None and emb is not None:
                    vals.append(fs.similarity(hero, emb))
            return round(float(np.mean(vals)), 3) if vals else None

        cases = set(a.cases.split(","))
        if "draft" in cases:
            for tid in ("01", "03"):
                t = tasks[tid]
                src = FRAMES / Path(t["start"]).name
                start = up(src, f"start{tid}")
                end = up(FRAMES / Path(t["end"]).name, f"end{tid}") if t.get("end") else None
                g23, node = ltx23_graph(roster, t["prompt"], start, end, W, H, f"e68e/ltx23_{tid}")
                for model, g in (("ltx23", g23), ("ltx25", to_ltx25(g23))):
                    name = f"{model}_{tid}"
                    fr, info = gen(name, g, node)
                    row = {"case": "draft", "model": model, "task": tid, **info}
                    if fr:
                        row["facesim"] = faces(fr, src)
                        if end:
                            e_im = cover(Image.open(FRAMES / Path(t["end"]).name).convert("RGB"), *fr[0].size)
                            row["end_dist"] = round(float(np.abs(grey_small(fr[-1]) - grey_small(e_im)).mean()), 1)
                        rows.append((f"{name} · {'LTX-2.5' if model == 'ltx25' else 'LTX-2.3 (the product)'} · bench {tid} · {info['exec_s']} s · VRAM {info['vram_peak_gb']} GB · "
                                     f"FaceSim {row['facesim']}" + (f" · last frame to the end {row['end_dist']}" if end else ""), pick(fr, 6)))
                    _write(row); log(f"  {name}: {row}")
        if "hd" in cases:
            t = tasks["01"]
            src = FRAMES / Path(t["start"]).name
            start = up(src, "start01hd")
            g_half, _ = ltx23_graph(roster, t["prompt"], start, None, 960, 544, "e68e/hd_half")
            g, node = hd_graph(to_ltx25(g_half), start, "e68e/ltx25_hd")
            fr, info = gen("ltx25_hd", g, node)
            row = {"case": "hd", "model": "ltx25", "task": "01", **info}
            if fr:
                row["facesim"] = faces(fr, src)
                rows.append((f"ltx25_hd · LTX-2.5 two-stage to {fr[0].size[0]}×{fr[0].size[1]} · {info['exec_s']} s · VRAM {info['vram_peak_gb']} GB · FaceSim {row['facesim']}", pick(fr, 6)))
            _write(row); log(f"  hd: {row}")
        if rows:
            sheet(rows, OUT / "sheet.jpg")
            log(f"sheet → {OUT / 'sheet.jpg'}")
    finally:
        try:
            subprocess.run(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        except Exception:
            pass
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    return 0


def _write(row: dict) -> None:
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


if __name__ == "__main__":
    sys.exit(main())
