"""E68a (.docs/video_models 03 §3): MiniMax H3 beyond first + last frame, on the pinned engine's own H3 nodes (v0.39.0), one job at a time.

  ref    U1 — a character from two reference pictures, no start still (`MiniMaxH3ReferenceToVideo`, the Ref2VA transformer pruned fp8 scaled +
         its 4-step turbo): the bench's red-haired woman (portrait-grief for the face, alley-rain for the cloak) on a harbour quay. FaceSim to
         her face every 8th frame; the baseline is RS6i's Wan 2.2 Draft clip of bench 01 (from a still of her) scored the same way.
  beat   F3 — a keyframe beat: bench 03 (crouch → stand) from its start frame with the standing frame anchored at frame 62 by
         `MiniMaxH3AddGuide`, against the same seed without the anchor. Per frame: the distance to the anchor (grey 96×54, mean abs);
         where the clip comes closest and how close it is at 62.
  voice  F6 / U3 — a voiced line as an audio guide at frame 0 on the portrait (FL2VA, start frame only): E18's sync proxy (mouth-crop motion
         against the line's RMS envelope, Pearson r at the best lag ±3, bar 0.5) and FaceSim; English (E20 en1), German (de1) as an extra.
  long   U8 — a 10 s clip (243 frames) of bench 02 from its start frame: time, VRAM, FaceSim at the start, middle and end.

Starts the engine by hand (scripts/engine-start.ps1) and stops it after; the lowest free VRAM from /system_stats every 2 s. Clips, frames,
results.jsonl and sheet.jpg to engine/spikes/out/e68a/.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68a_h3.py [--parts ref,beat,voice,long] [--lines en1,de1]
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import threading
import time
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageDraw

for stream in (sys.stdout, sys.stderr):
    try:
        stream.reconfigure(encoding="utf-8")
    except Exception:
        pass
REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(REPO / "orchestrator"))
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames, fit_audio, largest_face, mouth_energy, mux, rms_envelope, sync_score  # noqa: E402
from loom2.tools.facesim import FaceSim  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e68a"
RESULTS = OUT / "results.jsonl"
FRAMES = REPO / "bench" / "i2v" / "frames"
VOICE = REPO / "engine" / "spikes" / "out" / "e20"
MODELS = Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models"))
ENGINE = "127.0.0.1:8188"
SEED = 20261114
W, H, FPS = 864, 480, 24
FL2VA = {"unet": "minimax_h3_fl2va_pruned_fp8_scaled.safetensors", "lora": "minimax_h3_fl2v_turbo_8step_v1.0_comfyui_bf16.safetensors", "steps": 8}
REF2VA = {"unet": "minimax_h3_ref2va_pruned_fp8_scaled.safetensors", "lora": "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors", "steps": 4}
FACE = FRAMES / "portrait-grief_s20261004.png"
LINES = {"en1": "en1_draft.wav", "de1": "de1_clone.wav"}
SPEAK = "a close-up of the woman speaking the line to the camera, calm, natural head motion, steady camera, soft light"
REF_PROMPT = ("The woman from <Picture 1>, wearing the green hooded cloak from <Picture 2>, walks slowly along a wooden harbour quay at dusk, "
              "lanterns glowing, light rain, the camera tracking beside her")


def log(msg: str) -> None:
    print(time.strftime("%H:%M:%S"), msg, flush=True)


def frames_for(seconds: float) -> int:
    n = max(5, round(seconds * FPS))
    return n + (5 - n % 17) % 17


def loaders(g: dict, m: dict) -> list:
    g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": m["unet"], "weight_dtype": "default"}}
    g["2"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": m["lora"], "strength_model": 1.0}}
    g["3"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3vl_32b_minimax_h3_bf16.safetensors", "type": "minimax", "device": "default"}}
    g["4"] = {"class_type": "VAELoader", "inputs": {"vae_name": "minimax_h3_video_vae_fp16.safetensors"}}
    g["5"] = {"class_type": "VAELoader", "inputs": {"vae_name": "minimax_h3_audio_vae_fp32.safetensors"}}
    return ["2", 0]


def sample(g: dict, model: list, cond: list, latent: list, steps: int, prefix: str) -> str:
    g["9"] = {"class_type": "RandomNoise", "inputs": {"noise_seed": SEED}}
    g["10"] = {"class_type": "BasicGuider", "inputs": {"model": model, "conditioning": cond}}
    g["11"] = {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "res_multistep"}}
    g["12"] = {"class_type": "BasicScheduler", "inputs": {"model": model, "scheduler": "simple", "steps": steps, "denoise": 1.0}}
    g["13"] = {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["9", 0], "guider": ["10", 0], "sampler": ["11", 0], "sigmas": ["12", 0], "latent_image": latent}}
    g["14"] = {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["4", 0]}}
    g["15"] = {"class_type": "SaveImage", "inputs": {"images": ["14", 0], "filename_prefix": prefix}}
    return "15"


def fl2v_graph(start: str, prompt: str, length: int, prefix: str, guide_image: str | None = None, guide_frame: int = 0, audio: str | None = None) -> tuple[dict, str]:
    g: dict = {}
    model = loaders(g, FL2VA)
    g["6"] = {"class_type": "LoadImage", "inputs": {"image": start}}
    g["8"] = {"class_type": "MiniMaxH3ImageToVideo", "inputs": {"clip": ["3", 0], "vae": ["4", 0], "prompt": prompt, "width": W, "height": H, "length": length, "first_frame": ["6", 0]}}
    cond: list = ["8", 0]
    if guide_image:
        g["20"] = {"class_type": "LoadImage", "inputs": {"image": guide_image}}
        g["21"] = {"class_type": "MiniMaxH3AddGuide", "inputs": {"positive": cond, "vae": ["4", 0], "latent": ["8", 1], "image": ["20", 0], "frame_idx": guide_frame}}
        cond = ["21", 0]
    if audio:
        g["22"] = {"class_type": "LoadAudio", "inputs": {"audio": audio}}
        g["23"] = {"class_type": "MiniMaxH3AddGuide", "inputs": {"positive": cond, "audio_vae": ["5", 0], "latent": ["8", 1], "audio": ["22", 0], "frame_idx": 0}}
        cond = ["23", 0]
    return g, sample(g, model, cond, ["8", 1], FL2VA["steps"], prefix)


def ref_graph(refs: list[str], prompt: str, length: int, prefix: str) -> tuple[dict, str]:
    g: dict = {}
    model = loaders(g, REF2VA)
    inputs: dict = {"clip": ["3", 0], "vae": ["4", 0], "audio_vae": ["5", 0], "prompt": prompt, "width": W, "height": H, "length": length, "ref_image_size": "match"}
    for i, r in enumerate(refs):
        g[f"3{i}"] = {"class_type": "LoadImage", "inputs": {"image": r}}
        inputs[f"ref_images.ref_image_{i}"] = [f"3{i}", 0]
    g["8"] = {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": inputs}
    return g, sample(g, model, ["8", 0], ["8", 1], REF2VA["steps"], prefix)


class VramWatch(threading.Thread):
    def __init__(self, e: Engine) -> None:
        super().__init__(daemon=True)
        self.e, self.low, self.total, self.stop = e, None, None, threading.Event()

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                d = (self.e.http.get("/system_stats", timeout=10).json().get("devices") or [{}])[0]
                self.total = d.get("vram_total")
                f = d.get("vram_free")
                if f is not None and (self.low is None or f < self.low):
                    self.low = f
            except Exception:
                pass
            self.stop.wait(2.0)

    def peak_gb(self) -> float | None:
        return round((self.total - self.low) / 2**30, 2) if self.total and self.low is not None else None


def facesims(fs: FaceSim, hero: np.ndarray | None, frames: list[Path], every: int = 8) -> dict:
    vals = []
    for p in frames[::every]:
        emb = largest_face(fs, p)
        if hero is not None and emb is not None:
            vals.append(fs.similarity(hero, emb))
    return {"mean": round(float(np.mean(vals)), 3) if vals else None, "min": round(float(np.min(vals)), 3) if vals else None,
            "with_face": len(vals), "sampled": len(frames[::every])}


def clip_frames(path: Path) -> list[Image.Image]:
    with av.open(str(path)) as c:
        return [f.to_image() for f in c.decode(video=0)]


def grey(img: Image.Image) -> np.ndarray:
    return np.asarray(img.convert("L").resize((96, 54)), dtype=np.float32)


def write_mp4(frames: list[Path], path: Path) -> None:
    with av.open(str(path), "w") as out:
        v = out.add_stream("libx264", rate=FPS)
        v.width, v.height, v.pix_fmt = W, H, "yuv420p"
        for p in frames:
            for pkt in v.encode(av.VideoFrame.from_image(Image.open(p).convert("RGB"))):
                out.mux(pkt)
        for pkt in v.encode():
            out.mux(pkt)


def sheet(rows: list[tuple[str, list[Image.Image]]], path: Path, n: int = 6) -> None:
    tw, th, lab = 288, 160, 24
    img = Image.new("RGB", (n * (tw + 4) + 4, len(rows) * (th + lab + 4) + 4), (18, 18, 20))
    d = ImageDraw.Draw(img)
    for r, (label, ims) in enumerate(rows):
        y = 4 + r * (th + lab + 4)
        d.text((8, y + 5), label, fill=(255, 215, 90))
        for k, im in enumerate(ims[:n]):
            img.paste(im.convert("RGB").resize((tw, th)), (4 + k * (tw + 4), y + lab))
    img.save(path, quality=88)


def pick(frames: list, n: int = 6) -> list:
    return [frames[i] for i in np.linspace(0, len(frames) - 1, n).astype(int)]


def engine_up() -> bool:
    try:
        import urllib.request
        urllib.request.urlopen(f"http://{ENGINE}/system_stats", timeout=2)
        return True
    except Exception:
        return False


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--parts", default="ref,beat,voice,long")
    ap.add_argument("--lines", default="en1,de1")
    a = ap.parse_args()
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    rows: list[tuple[str, list[Image.Image]]] = []
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)
        fs = FaceSim(MODELS)
        tag = time.strftime("%H%M%S")                                       # new input names each run: nothing answered from the engine's cache
        up = lambda p: e.upload(_copy(p, tag))                             # noqa: E731
        hero = largest_face(fs, FACE)

        def run(name: str, g: dict, node: str, extra: dict) -> list[Path] | None:
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=5400)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set()
                log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:400]}")
                _write({"part": name, "error": f"{type(ex).__name__}: {str(ex)[:400]}", **extra})
                return None
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                msg = json.dumps(h["status"].get("messages", []))[-600:]
                log(f"  FAILED {name}: {msg}")
                _write({"part": name, "error": msg, **extra})
                return None
            frames = download_frames(e, h, node, OUT / name)
            extra.update({"part": name, "frames": len(frames), "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()})
            log(f"  {name}: {len(frames)} frames in {exec_s:.0f} s, VRAM peak {watch.peak_gb()} GB")
            return frames

        parts = set(a.parts.split(","))
        if "ref" in parts:
            log("== ref (U1): two reference pictures, no start still")
            refs = [up(FACE), up(FRAMES / "alley-rain_s20261004.png")]
            g, node = ref_graph(refs, REF_PROMPT, frames_for(5), "e68a/ref")
            row: dict = {"refs": ["portrait-grief", "alley-rain"], "prompt": REF_PROMPT, "steps": REF2VA["steps"]}
            fr = run("ref", g, node, row)
            if fr:
                row["facesim"] = facesims(fs, hero, fr)
                base = sorted((REPO / "engine" / "spikes" / "out" / "rs6i").glob("preset_*.mp4"))
                if base:
                    tmp = OUT / "wan_base"; tmp.mkdir(exist_ok=True)
                    bf = []
                    for i, im in enumerate(clip_frames(base[-1])):
                        p = tmp / f"{i:06d}.png"; im.save(p); bf.append(p)
                    row["wan_baseline_facesim"] = facesims(fs, hero, bf)
                write_mp4(fr, OUT / "ref.mp4")
                rows.append((f"ref · H3 Ref2VA from 2 pictures, no start still · {row['exec_s']} s · FaceSim {row['facesim']['mean']} (Wan from a still {row.get('wan_baseline_facesim', {}).get('mean')})",
                             [Image.open(FACE), Image.open(FRAMES / 'alley-rain_s20261004.png')] + [Image.open(p) for p in pick(fr, 4)]))
                log(f"  ref FaceSim {row['facesim']} · Wan baseline {row.get('wan_baseline_facesim')}")
            _write(row)
        if "beat" in parts:
            log("== beat (F3): the standing frame anchored at 62")
            start, stand = up(FRAMES / "rooftop-night_s20261004.png"), up(FRAMES / "rooftop-standing_s20261004.png")
            task = next(t for t in json.loads((REPO / "bench" / "i2v" / "tasks.json").read_text(encoding="utf-8"))["tasks"] if t["id"].startswith("03"))
            guide = grey(Image.open(FRAMES / "rooftop-standing_s20261004.png"))
            for name, gi in (("beat_none", None), ("beat_62", stand)):
                g, node = fl2v_graph(start, task["prompt"], frames_for(5), f"e68a/{name}", guide_image=gi, guide_frame=62)
                row = {"guide_frame": 62 if gi else None}
                fr = run(name, g, node, row)
                if fr:
                    dist = [float(np.mean(np.abs(grey(Image.open(p)) - guide))) for p in fr]
                    k = int(np.argmin(dist))
                    row.update({"closest_frame": k, "closest_dist": round(dist[k], 1), "dist_at_62": round(dist[62], 1), "dist_first": round(dist[0], 1), "dist_last": round(dist[-1], 1)})
                    write_mp4(fr, OUT / f"{name}.mp4")
                    ims = [Image.open(fr[i]) for i in (0, 31, 62, 93, len(fr) - 1)]
                    rows.append((f"{name} · {'standing anchored at 62' if gi else 'no anchor'} · {row['exec_s']} s · closest to the stand at frame {k} ({row['closest_dist']}), at 62: {row['dist_at_62']}",
                                 ([Image.open(FRAMES / 'rooftop-standing_s20261004.png')] if gi else [Image.new('RGB', (W, H), (30, 30, 34))]) + ims))
                    log(f"  {name}: closest {k} ({dist[k]:.1f}), at 62 {dist[62]:.1f}")
                _write(row)
        if "voice" in parts:
            log("== voice (F6): a voiced line as an audio guide")
            face = up(FACE)
            length = frames_for(5)
            for lid in [x for x in a.lines.split(",") if x in LINES]:
                wav = OUT / f"{lid}_{tag}.wav"
                audio, sr = fit_audio(VOICE / LINES[lid], length / FPS, wav)
                g, node = fl2v_graph(face, SPEAK, length, f"e68a/voice_{lid}", audio=e.upload(wav))
                row = {"line": lid}
                fr = run(f"voice_{lid}", g, node, row)
                if fr:
                    motion, ok = mouth_energy(fs, fr)
                    env = rms_envelope(audio, sr, FPS, len(fr))
                    r, lag = sync_score(motion[1:], env[1:]) if ok else (None, 0)
                    row.update({"sync_r": r, "sync_lag": lag, "mouth_found": bool(ok), "facesim": facesims(fs, hero, fr), "bar_sync": r is not None and r >= 0.5})
                    mux(fr, wav, OUT / f"voice_{lid}.mp4", FPS, W, H)
                    rows.append((f"voice {lid} · audio guide on the portrait · {row['exec_s']} s · sync r {r} (bar 0.5) · FaceSim {row['facesim']['mean']}", [Image.open(p) for p in pick(fr)]))
                    log(f"  voice {lid}: sync r {r} lag {lag}, FaceSim {row['facesim']}")
                _write(row)
        if "long" in parts:
            log("== long (U8): 10 s from bench 02's start frame")
            task = next(t for t in json.loads((REPO / "bench" / "i2v" / "tasks.json").read_text(encoding="utf-8"))["tasks"] if t["id"].startswith("02"))
            src = FRAMES / Path(task["start"]).name
            g, node = fl2v_graph(up(src), task["prompt"], frames_for(10), "e68a/long")
            row = {"seconds": round(frames_for(10) / FPS, 2)}
            fr = run("long", g, node, row)
            if fr:
                start_face = largest_face(fs, src)
                row["facesim_vs_start"] = [round(fs.similarity(start_face, largest_face(fs, fr[i])), 3) if start_face is not None and largest_face(fs, fr[i]) is not None else None
                                           for i in (0, len(fr) // 2, len(fr) - 1)]
                write_mp4(fr, OUT / "long.mp4")
                rows.append((f"long · 10 s ({len(fr)} frames) from bench 02 · {row['exec_s']} s · VRAM {row['vram_peak_gb']} GB · FaceSim start/mid/end {row['facesim_vs_start']}", [Image.open(p) for p in pick(fr)]))
            _write(row)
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


def _copy(p: Path, tag: str) -> Path:
    dst = OUT / "inputs" / f"{p.stem}-{tag}.png"
    dst.parent.mkdir(parents=True, exist_ok=True)
    Image.open(p).convert("RGB").save(dst)
    return dst


def _write(row: dict) -> None:
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


if __name__ == "__main__":
    sys.exit(main())
