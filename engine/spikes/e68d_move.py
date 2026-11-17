"""E68d (.docs/video_models 03 §3): motion drawn as a path — Wan-Move (14B 480P on Wan 2.1 I2V, Kijai's fp8 repack, ComfyUI's template:
lightx2v LoRA, 6 steps, CFG 1, er_sde, shift 8, clip_vision_h), on the pinned engine's own nodes (GenerateTracks → WanMoveTrackToVideo), one job
at a time, 832×480, 81 f at 16 fps.

Three paths, each run with the path (strength 1) and without it (strength 0 — the same model, words and seed: what the path adds):
  hand    bench 01: the compass at (0.52, 0.65) raised toward her face (0.58, 0.40)
  walk    bench 01: her body at (0.66, 0.55) walked left across the alley to (0.45, 0.55)
  camera  bench 04: the clock, the porthole and the lamp all shifted left by 0.08 (a pan to the right)
Score: a 32-pixel patch at each path's start tracked frame to frame (normalised cross-correlation, ±24 px search) — its distance to where
the path says it should be, averaged over the frames, and at the last frame; the start image's patch must still be found (NCC ≥ 0.5).

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68d_move.py [--cases hand,walk,camera]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import NEG_WAN, download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, pick, sheet  # noqa: E402
from e68c_control import cover, write_video  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e68d"
RESULTS = OUT / "results.jsonl"
FRAMES = REPO / "bench" / "i2v" / "frames"
W, H, N, SEED = 832, 480, 81, 20261117
CASES = {
    "hand": {"image": "alley-rain_s20261004.png", "prompt": "she slowly raises the compass toward her face, rain keeps falling",
             "paths": [((0.52, 0.65), (0.58, 0.40))]},
    "walk": {"image": "alley-rain_s20261004.png", "prompt": "she walks to the left across the wet alley, rain keeps falling",
             "paths": [((0.66, 0.55), (0.45, 0.55))]},
    "camera": {"image": "captain-cabin_s20261004.png", "prompt": "the camera pans slowly to the right across the cabin, the lamp flame flickers",
               "paths": [((0.32, 0.20), (0.24, 0.20)), ((0.52, 0.30), (0.44, 0.30)), ((0.13, 0.55), (0.05, 0.55))]},
}


def graph(image: str, prompt: str, paths: list, strength: float, prefix: str) -> tuple[dict, str]:
    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": "Wan21-WanMove_fp8_scaled_e4m3fn_KJ.safetensors", "weight_dtype": "default"}},
        "2": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": "lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors", "strength_model": 1.0}},
        "3": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["2", 0], "shift": 8.0}},
        "4": {"class_type": "CLIPLoader", "inputs": {"clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "default"}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["4", 0]}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": NEG_WAN, "clip": ["4", 0]}},
        "7": {"class_type": "VAELoader", "inputs": {"vae_name": "wan_2.1_vae.safetensors"}},
        "8": {"class_type": "CLIPVisionLoader", "inputs": {"clip_name": "clip_vision_h.safetensors"}},
        "9": {"class_type": "LoadImage", "inputs": {"image": image}},
        "10": {"class_type": "CLIPVisionEncode", "inputs": {"clip_vision": ["8", 0], "image": ["9", 0], "crop": "center"}},
    }
    prev = None
    for k, ((x0, y0), (x1, y1)) in enumerate(paths):
        nid = str(20 + k)
        g[nid] = {"class_type": "GenerateTracks", "inputs": {"width": W, "height": H, "start_x": x0, "start_y": y0, "end_x": x1, "end_y": y1, "num_frames": N,
                                                            "num_tracks": 5, "track_spread": 0.012, "bezier": False, "mid_x": 0.5, "mid_y": 0.5, "interpolation": "linear"}}
        if prev is None:
            prev = [nid, 0]
        else:
            cid = str(40 + k)
            g[cid] = {"class_type": "WanMoveConcatTrack", "inputs": {"tracks_1": prev, "tracks_2": [nid, 0]}}
            prev = [cid, 0]
    g["11"] = {"class_type": "WanMoveTrackToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["7", 0], "tracks": prev, "strength": strength,
                                                               "width": W, "height": H, "length": N, "batch_size": 1, "start_image": ["9", 0], "clip_vision_output": ["10", 0]}}
    g["12"] = {"class_type": "KSampler", "inputs": {"model": ["3", 0], "seed": SEED, "steps": 6, "cfg": 1.0, "sampler_name": "er_sde", "scheduler": "simple",
                                                    "positive": ["11", 0], "negative": ["11", 1], "latent_image": ["11", 2], "denoise": 1.0}}
    g["13"] = {"class_type": "VAEDecode", "inputs": {"samples": ["12", 0], "vae": ["7", 0]}}
    g["14"] = {"class_type": "SaveImage", "inputs": {"images": ["13", 0], "filename_prefix": prefix}}
    return g, "14"


def grey(im: Image.Image) -> np.ndarray:
    return np.asarray(im.convert("L"), dtype=np.float32)


def ncc_track(frames: list[np.ndarray], x: float, y: float, half: int = 16, search: int = 24) -> tuple[list[tuple[float, float]], list[float]]:
    """The patch at (x, y) of frame 0 followed frame to frame: the best normalised cross-correlation within ±search of where it was."""
    h, w = frames[0].shape
    cx, cy = int(round(x)), int(round(y))
    tpl = frames[0][cy - half:cy + half, cx - half:cx + half].copy()
    tpl = (tpl - tpl.mean()) / (tpl.std() + 1e-6)
    pos, scores = [(float(cx), float(cy))], [1.0]
    for f in frames[1:]:
        best, bx, by = -2.0, cx, cy
        for yy in range(max(half, cy - search), min(h - half, cy + search) + 1, 2):
            for xx in range(max(half, cx - search), min(w - half, cx + search) + 1, 2):
                p = f[yy - half:yy + half, xx - half:xx + half]
                s = float(((p - p.mean()) / (p.std() + 1e-6) * tpl).mean())
                if s > best:
                    best, bx, by = s, xx, yy
        cx, cy = bx, by
        pos.append((float(cx), float(cy))); scores.append(best)
    return pos, scores


def path_error(frames: list[Image.Image], paths: list) -> dict:
    gs = [grey(f) for f in frames]
    errs, ends, lost = [], [], 0
    for (x0, y0), (x1, y1) in paths:
        pos, sc = ncc_track(gs, x0 * W, y0 * H)
        want = [(x0 * W + (x1 - x0) * W * i / (len(gs) - 1), y0 * H + (y1 - y0) * H * i / (len(gs) - 1)) for i in range(len(gs))]
        d = [float(np.hypot(p[0] - q[0], p[1] - q[1])) for p, q in zip(pos, want)]
        errs.append(float(np.mean(d))); ends.append(d[-1])
        lost += int(min(sc) < 0.5)
        moved = float(np.hypot(pos[-1][0] - pos[0][0], pos[-1][1] - pos[0][1]))
        errs_moved = moved
    path_len = float(np.mean([np.hypot((x1 - x0) * W, (y1 - y0) * H) for (x0, y0), (x1, y1) in paths]))
    return {"mean_err_px": round(float(np.mean(errs)), 1), "end_err_px": round(float(np.mean(ends)), 1), "path_px": round(path_len, 1), "patches_lost": lost,
            "moved_px_last_path": round(errs_moved, 1)}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="hand,walk,camera")
    a = ap.parse_args()
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    rows: list = []
    tag = time.strftime("%H%M%S")
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)
        for case in [c for c in a.cases.split(",") if c in CASES]:
            spec = CASES[case]
            start = cover(Image.open(FRAMES / spec["image"]).convert("RGB"), W, H)
            p = OUT / "inputs" / f"{case}-{tag}.png"; p.parent.mkdir(parents=True, exist_ok=True); start.save(p)
            name = e.upload(p)
            for strength in (1.0, 0.0):
                run = f"{case}_{'path' if strength else 'none'}"
                log(f"== {run}")
                g, node = graph(name, spec["prompt"], spec["paths"], strength, f"e68d/{run}")
                watch = VramWatch(e); watch.start()
                try:
                    h, wall, exec_s = e.run(g, timeout=5400)
                except Exception as ex:  # noqa: BLE001
                    watch.stop.set()
                    log(f"  FAILED {run}: {type(ex).__name__}: {str(ex)[:500]}")
                    _write({"case": case, "strength": strength, "error": f"{type(ex).__name__}: {str(ex)[:500]}"})
                    continue
                watch.stop.set()
                if h.get("status", {}).get("status_str") == "error":
                    msg = json.dumps(h["status"].get("messages", []))[-700:]
                    log(f"  FAILED {run}: {msg}")
                    _write({"case": case, "strength": strength, "error": msg})
                    continue
                fr = download_frames(e, h, node, OUT / run)
                ims = [Image.open(x).convert("RGB") for x in fr]
                score = path_error(ims, spec["paths"])
                write_video(ims, OUT / f"{run}.mp4", 16)
                row = {"case": case, "strength": strength, "frames": len(fr), "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb(), **score}
                _write(row)
                log(f"  {run}: {exec_s:.0f} s, VRAM {watch.peak_gb()} GB, {score}")
                rows.append((f"{run} · {'the path drawn' if strength else 'no path (words only)'} · {exec_s:.0f} s · off the path by {score['mean_err_px']} px "
                             f"(end {score['end_err_px']} px; the path {score['path_px']} px)", pick(ims, 6)))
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
