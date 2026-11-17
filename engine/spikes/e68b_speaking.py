"""E68b (.docs/video_models 03 §3): Speaking — a still and a voiced line become a talking clip. InfiniteTalk and HuMo against S2V (loom2's
Speaking today) on the same portrait and lines, on the pinned engine's own nodes (v0.39.0), one job at a time; H3's numbers are E68a's.

  infinitetalk  Wan 2.1 I2V 14B fp8 + the InfiniteTalk single-speaker patch + the Chinese wav2vec2 base + the lightx2v I2V LoRA (ComfyUI's
                template: 6 steps, CFG 1, euler, 832×480, 25 fps); windows of 81 frames chained by their last 9 frames until the line is
                covered (one graph). Lines: en1, de1 and a long line (en1 + en2, ≈ 9 s).
  humo          HuMo 17B fp8 + Whisper large v3 + the lightx2v LoRA (the template: 6 steps, CFG 1, uni_pc, shift 8), 832×480, 97 frames at
                25 fps, the portrait as its reference image; en1, de1.
  humo17        HuMo 1.7B fp16 (no distillation LoRA fits it: 30 steps at CFG 5), en1.
  s2v           Wan 2.2 S2V at Fast (10 steps, E18's graph), 77 frames at 16 fps; en1, de1 — the same-day baseline.

Scores as E18: sync (mouth-crop motion against the line's RMS envelope, Pearson r at the best lag ±3, bar 0.5), FaceSim to the portrait every
8th frame, exec seconds, the VRAM peak. Clips with the line muxed, results.jsonl and sheet.jpg to engine/spikes/out/e68b/.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68b_speaking.py [--methods infinitetalk,humo,humo17,s2v] [--lines en1,de1,long]
"""
from __future__ import annotations

import argparse
import json
import math
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
import soundfile as sf
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import NEG_WAN, PROMPT, SPEC as E18SPEC, download_frames, largest_face, mouth_energy, mux, rms_envelope, s2v_graph, sync_score  # noqa: E402
from e68a_h3 import ENGINE, FACE, MODELS, VOICE, VramWatch, _copy, engine_up, facesims, log, pick, sheet  # noqa: E402
from loom2.tools.facesim import FaceSim  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e68b"
RESULTS = OUT / "results.jsonl"
SEED = 20261117
LINES = {"en1": ["en1_draft.wav"], "de1": ["de1_clone.wav"], "long": ["en1_draft.wav", "en2_draft.wav"]}
IT = {"unet": "wan2.1_i2v_480p_14B_fp8_scaled.safetensors", "patch": "wan2.1_infiniteTalk_single_fp16.safetensors", "audio": "wav2vec2-chinese-base_fp16.safetensors",
      "lora": "lightx2v_I2V_14B_480p_cfg_step_distill_rank64_bf16.safetensors", "w": 832, "h": 480, "fps": 25, "window": 81, "motion": 9, "steps": 6}
HUMO = {"unet": "humo_17B_fp8_e4m3fn.safetensors", "audio": "whisper_large_v3_fp16.safetensors", "lora": IT["lora"], "w": 832, "h": 480, "fps": 25, "frames": 97, "steps": 6, "cfg": 1.0}
HUMO17 = {**HUMO, "unet": "humo_1.7B_fp16.safetensors", "lora": None, "steps": 30, "cfg": 5.0}
TE, VAE = "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "wan_2.1_vae.safetensors"


def line_audio(lid: str, dest: Path) -> tuple[np.ndarray, int]:
    """The line (or lines, with 0.3 s between) as one mono WAV."""
    parts, sr = [], None
    for name in LINES[lid]:
        a, r = sf.read(VOICE / name, dtype="float32", always_2d=True)
        a = a.mean(axis=1)
        if sr is not None and r != sr:
            raise ValueError("lines at different sample rates")
        sr = r
        if parts:
            parts.append(np.zeros(int(0.3 * sr), dtype=np.float32))
        parts.append(a)
    a = np.concatenate(parts)
    sf.write(dest, a, sr)
    return a, sr


def fit(a: np.ndarray, sr: int, seconds: float, dest: Path) -> np.ndarray:
    n = int(round(seconds * sr))
    out = a[:n] if len(a) >= n else np.concatenate([a, np.zeros(n - len(a), dtype=np.float32)])
    sf.write(dest, out, sr)
    return out


def infinitetalk_graph(face: str, audio: str, total: int, prefix: str) -> tuple[dict, str, int]:
    """Windows of 81 frames, each after the first continuing from the frames so far (its last 9 as motion context, trimmed after)."""
    g: dict = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": IT["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": IT["lora"], "strength_model": 1.0}},
        "3": {"class_type": "ModelPatchLoader", "inputs": {"name": IT["patch"]}},
        "4": {"class_type": "CLIPLoader", "inputs": {"clip_name": TE, "type": "wan", "device": "default"}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": PROMPT, "clip": ["4", 0]}},
        "6": {"class_type": "ConditioningZeroOut", "inputs": {"conditioning": ["5", 0]}},
        "7": {"class_type": "VAELoader", "inputs": {"vae_name": VAE}},
        "8": {"class_type": "AudioEncoderLoader", "inputs": {"audio_encoder_name": IT["audio"]}},
        "9": {"class_type": "LoadAudio", "inputs": {"audio": audio}},
        "10": {"class_type": "AudioEncoderEncode", "inputs": {"audio_encoder": ["8", 0], "audio": ["9", 0]}},
        "11": {"class_type": "LoadImage", "inputs": {"image": face}},
        "12": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "euler"}},
    }
    windows = 1 + max(0, math.ceil((total - IT["window"]) / (IT["window"] - IT["motion"])))
    frames_so_far: list | None = None
    for k in range(windows):
        b = 100 + 10 * k
        inp = {"mode": "single_speaker", "model": ["2", 0], "model_patch": ["3", 0], "positive": ["5", 0], "negative": ["6", 0], "vae": ["7", 0],
               "width": IT["w"], "height": IT["h"], "length": IT["window"], "start_image": ["11", 0], "audio_encoder_output_1": ["10", 0],
               "motion_frame_count": IT["motion"], "audio_scale": 1.0}
        if frames_so_far is not None:
            inp["previous_frames"] = frames_so_far
        g[str(b)] = {"class_type": "WanInfiniteTalkToVideo", "inputs": inp}
        g[str(b + 1)] = {"class_type": "CFGGuider", "inputs": {"model": [str(b), 0], "positive": [str(b), 1], "negative": [str(b), 2], "cfg": 1.0}}
        g[str(b + 2)] = {"class_type": "BasicScheduler", "inputs": {"model": [str(b), 0], "scheduler": "normal", "steps": IT["steps"], "denoise": 1.0}}
        g[str(b + 3)] = {"class_type": "RandomNoise", "inputs": {"noise_seed": SEED + k}}
        g[str(b + 4)] = {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": [str(b + 3), 0], "guider": [str(b + 1), 0], "sampler": ["12", 0], "sigmas": [str(b + 2), 0], "latent_image": [str(b), 3]}}
        g[str(b + 5)] = {"class_type": "VAEDecode", "inputs": {"samples": [str(b + 4), 0], "vae": ["7", 0]}}
        if frames_so_far is None:
            frames_so_far = [str(b + 5), 0]
        else:
            g[str(b + 6)] = {"class_type": "ImageFromBatch", "inputs": {"image": [str(b + 5), 0], "batch_index": [str(b), 4], "length": 4096}}
            g[str(b + 7)] = {"class_type": "ImageBatch", "inputs": {"image1": frames_so_far, "image2": [str(b + 6), 0]}}
            frames_so_far = [str(b + 7), 0]
    g["99"] = {"class_type": "SaveImage", "inputs": {"images": frames_so_far, "filename_prefix": prefix}}
    return g, "99", windows


def humo_graph(face: str, audio: str, m: dict, prefix: str) -> tuple[dict, str]:
    g: dict = {"1": {"class_type": "UNETLoader", "inputs": {"unet_name": m["unet"], "weight_dtype": "default"}}}
    model: list = ["1", 0]
    if m["lora"]:
        g["2"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": model, "lora_name": m["lora"], "strength_model": 1.0}}
        model = ["2", 0]
    g.update({
        "3": {"class_type": "ModelSamplingSD3", "inputs": {"model": model, "shift": 8.0}},
        "4": {"class_type": "CLIPLoader", "inputs": {"clip_name": TE, "type": "wan", "device": "default"}},
        "5": {"class_type": "CLIPTextEncode", "inputs": {"text": PROMPT, "clip": ["4", 0]}},
        "6": {"class_type": "CLIPTextEncode", "inputs": {"text": NEG_WAN, "clip": ["4", 0]}},
        "7": {"class_type": "VAELoader", "inputs": {"vae_name": VAE}},
        "8": {"class_type": "AudioEncoderLoader", "inputs": {"audio_encoder_name": m["audio"]}},
        "9": {"class_type": "LoadAudio", "inputs": {"audio": audio}},
        "10": {"class_type": "AudioEncoderEncode", "inputs": {"audio_encoder": ["8", 0], "audio": ["9", 0]}},
        "11": {"class_type": "LoadImage", "inputs": {"image": face}},
        "12": {"class_type": "WanHuMoImageToVideo", "inputs": {"positive": ["5", 0], "negative": ["6", 0], "vae": ["7", 0], "width": m["w"], "height": m["h"],
                                                              "length": m["frames"], "batch_size": 1, "audio_encoder_output": ["10", 0], "ref_image": ["11", 0]}},
        "13": {"class_type": "KSampler", "inputs": {"model": ["3", 0], "seed": SEED, "steps": m["steps"], "cfg": m["cfg"], "sampler_name": "uni_pc", "scheduler": "simple",
                                                    "positive": ["12", 0], "negative": ["12", 1], "latent_image": ["12", 2], "denoise": 1.0}},
        "14": {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["7", 0]}},
        "15": {"class_type": "SaveImage", "inputs": {"images": ["14", 0], "filename_prefix": prefix}},
    })
    return g, "15"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--methods", default="infinitetalk,humo,humo17,s2v")
    ap.add_argument("--lines", default="en1,de1,long")
    a = ap.parse_args()
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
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
        hero = largest_face(fs, FACE)
        tag = time.strftime("%H%M%S")
        face = e.upload(_copy(FACE, tag))
        lines = [x for x in a.lines.split(",") if x in LINES]
        plan = []
        for m in a.methods.split(","):
            for lid in lines:
                if lid == "long" and m != "infinitetalk":
                    continue                                                        # the long line is InfiniteTalk's question (U3)
                if m == "humo17" and lid != "en1":
                    continue
                plan.append((m, lid))
        for m, lid in plan:
            name = f"{m}_{lid}"
            full = OUT / f"{lid}_{tag}_full.wav"
            audio, sr = line_audio(lid, full)
            secs = len(audio) / sr
            if m == "infinitetalk":
                fps = IT["fps"]
                total = max(IT["window"], int(math.ceil(secs * fps)))
                wav = full
                g, node, windows = infinitetalk_graph(face, e.upload(wav), total, f"e68b/{name}")
                info = {"windows": windows}
            elif m in ("humo", "humo17"):
                spec = HUMO if m == "humo" else HUMO17
                fps = spec["fps"]
                wav = OUT / f"{lid}_{tag}_{m}.wav"
                audio = fit(audio, sr, spec["frames"] / fps, wav)
                g, node = humo_graph(face, e.upload(wav), spec, f"e68b/{name}")
                info = {"steps": spec["steps"], "cfg": spec["cfg"]}
            else:
                sp = {**E18SPEC["wan_s2v"], "steps": 10}
                fps = sp["fps"]
                wav = OUT / f"{lid}_{tag}_s2v.wav"
                audio = fit(audio, sr, sp["frames"] / fps, wav)
                g, node = s2v_graph(face, e.upload(wav), sp, SEED, f"e68b/{name}")
                info = {"steps": 10}
            log(f"== {name} ({secs:.1f} s line)")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=5400)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set()
                log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:500]}")
                _write({"method": m, "line": lid, "error": f"{type(ex).__name__}: {str(ex)[:500]}"})
                continue
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                msg = json.dumps(h["status"].get("messages", []))[-700:]
                log(f"  FAILED {name}: {msg}")
                _write({"method": m, "line": lid, "error": msg})
                continue
            frames = download_frames(e, h, node, OUT / name)
            motion, ok = mouth_energy(fs, frames)
            env = rms_envelope(audio, sr, fps, len(frames))
            r, lag = sync_score(motion[1:], env[1:]) if ok else (None, 0)
            fsim = facesims(fs, hero, frames)
            w, hh = Image.open(frames[0]).size
            mux(frames, wav, OUT / f"{name}.mp4", fps, w, hh)
            row = {"method": m, "line": lid, "line_s": round(secs, 2), "frames": len(frames), "clip_s": round(len(frames) / fps, 2), "fps": fps,
                   "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb(), "sync_r": r, "sync_lag": lag, "mouth_found": bool(ok), "facesim": fsim,
                   "bar_sync": r is not None and r >= 0.5, **info}
            _write(row)
            log(f"  {name}: {len(frames)} f ({row['clip_s']} s) in {exec_s:.0f} s, VRAM {watch.peak_gb()} GB, sync r {r}, FaceSim {fsim['mean']}")
            rows.append((f"{name} · {row['clip_s']} s clip in {row['exec_s']} s · sync r {r} (bar 0.5) · FaceSim {fsim['mean']}", [Image.open(p) for p in pick(frames)]))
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
