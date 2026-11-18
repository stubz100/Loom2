"""E70 (2026-11-18, D202): DFR as a post step on an existing take — the take keeps its motion, DFR adds the detail.

E68h's DFR is a generator (stage 1 makes the motion anew from the start picture); as a post step that would re-perform the shot. Here only
DFR's later stages run, on the take itself — the pixel IC-LoRA's own v2v use (its card: the low-resolution clip as the in-context reference,
"carries over composition, motion and subject identity"): the take scaled to half the output size and encoded with LTX-2.5's VAE (the
reference), upsampled ×2 by the spatial upscaler, the first frame in place, the reference added as a latent guide, 3 steps with the IC-LoRA at
0.5 (Lightricks' DFR strength; E68h third run), decoded tiled; optionally the temporal ×2 (48 fps from 24) as the template's stage 3.

Takes: an LTX-2.3 Draft (bench 05's close-up, 1024×576 × 121 @ 24, D201's acceptance), a Wan 2.2 Draft (bench 01, 832×480 × 81 @ 16, RS6i),
a Wan Animate performance (E19's walk with a dolly, 832×480 × 77 @ 16 — 73 frames used: LTX wants 8n + 1). Output ≈ 0.9 MP (1280×704,
1216×704). Scored: how closely the result follows the take (the output brought back to the take's size, grey levels of difference over the
frames, FaceSim at the same frames), detail (edge variance against the take upscaled with Lanczos to the same size), time, VRAM; a 100 % crop
and a sheet. One job at a time; the first fault, error or timeout stops the run and the engine.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e70_dfr_v2v.py [--cases ltx_s2,ltx_s23,wan_s2,animate_s2] [--check]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageDraw, ImageFilter

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames, largest_face  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, sheet  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68e_ltx25 import LTX25  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault, IC_LORA, TEMPORAL  # noqa: E402
from loom2.engine.contract import check_graph  # noqa: E402
from loom2.tools.facesim import FaceSim  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e70"
RESULTS = OUT / "results.jsonl"
SPIKES = REPO / "engine" / "spikes" / "out"
MODELS = Path("F:/loom2-models")
SEED = 20261118
TAKES = {   # name: (file, frames used, fps, output size, the take's words)
    "ltx": (SPIKES / "d201" / "clip_plain_clp_5cb86d99.mp4", 121, 24, (1280, 704),
            "she takes a breath, blinks, looks down and then back up at the camera, a single tear runs down her cheek"),
    "wan": (SPIKES / "rs6i" / "preset_clp_8fadc121.mp4", 81, 16, (1216, 704),
            "she slowly turns to face the camera and lowers the compass, rain keeps falling, neon flickers, subtle handheld camera"),
    "animate": (SPIKES / "e19" / "walk_dolly.mp4", 73, 16, (1216, 704), "a young woman walks along the street, the camera dollies with her"),
}
CASES = {"ltx_s2": ("ltx", False), "ltx_s23": ("ltx", True), "wan_s2": ("wan", False), "animate_s2": ("animate", False)}
LORA = 0.5


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def take_frames(path: Path, n: int) -> list[Image.Image]:
    with av.open(str(path)) as c:
        out = [f.to_image().convert("RGB") for f in c.decode(video=0)]
    return out[:n]


def v2v_graph(video: str, n: int, fps: int, size: tuple[int, int], words: str, prefix: str, temporal: bool) -> tuple[dict, str]:
    w, h = size

    def N(cls: str, **inp) -> dict:
        return {"class_type": cls, "inputs": inp}
    g = {
        "unet": N("UNETLoader", unet_name=LTX25["unet"], weight_dtype="fp8_e4m3fn"),
        "te": N("CLIPLoader", clip_name=LTX25["te"], type="ltxv", device="default"),
        "vae": N("VAELoader", vae_name=LTX25["vae"]), "avae": N("VAELoader", vae_name=LTX25["avae"]),
        "ups": N("LatentUpscaleModelLoader", model_name=LTX25["up"]),
        "lora": N("LoraLoaderModelOnly", model=["unet", 0], lora_name=IC_LORA, strength_model=LORA),
        "vid": N("LoadVideo", file=video), "comp": N("GetVideoComponents", video=["vid", 0]),
        "cut": N("ImageFromBatch", image=["comp", 0], batch_index=0, length=n),
        "half": N("ImageScale", image=["cut", 0], upscale_method="lanczos", width=w // 2, height=h // 2, crop="center"),
        "ref": N("VAEEncode", pixels=["half", 0], vae=["vae", 0]),                      # the take as the IC-LoRA's half-size reference
        "up": N("LTXVLatentUpsampler", samples=["ref", 0], upscale_model=["ups", 0], vae=["vae", 0]),
        "first": N("ImageFromBatch", image=["half", 0], batch_index=0, length=1),
        "i2v": N("LTXVImgToVideoInplace", vae=["vae", 0], image=["first", 0], latent=["up", 0], strength=1.0, bypass=False),
        "pos": N("CLIPTextEncode", text=words, clip=["te", 0]), "neg": N("CLIPTextEncode", text="", clip=["te", 0]),
        "cond": N("LTXVConditioning", positive=["pos", 0], negative=["neg", 0], frame_rate=float(fps)),
        "lg": N("LTXVAddLatentGuide", positive=["cond", 0], negative=["cond", 1], vae=["vae", 0], latent=["i2v", 0], guiding_latent=["ref", 0], latent_idx=0, strength=1.0),
        "alat": N("LTXVEmptyLatentAudio", frames_number=n, frame_rate=fps, batch_size=1, audio_vae=["avae", 0]),
        "av": N("LTXVConcatAVLatent", video_latent=["lg", 2], audio_latent=["alat", 0]),
        "g": N("CFGGuider", model=["lora", 0], positive=["lg", 0], negative=["lg", 1], cfg=1.0),
        "smp": N("KSamplerSelect", sampler_name="euler"), "noise": N("RandomNoise", noise_seed=SEED),
        "sig": N("ManualSigmas", sigmas="0.909375, 0.725, 0.421875, 0.0"),
        "s": N("SamplerCustomAdvanced", noise=["noise", 0], guider=["g", 0], sampler=["smp", 0], sigmas=["sig", 0], latent_image=["av", 0]),
        "sep": N("LTXVSeparateAVLatent", av_latent=["s", 0]),
        "crop": N("LTXVCropGuides", positive=["lg", 0], negative=["lg", 1], latent=["sep", 0]),
    }
    last = ["crop", 2]
    if temporal:                                                     # the template's stage 3: 2× frames, RoPE at twice the rate, 4 steps
        g |= {
            "upt": N("LatentUpscaleModelLoader", model_name=TEMPORAL),
            "tup": N("LTXVLatentUpsampler", samples=["crop", 2], upscale_model=["upt", 0], vae=["vae", 0]),
            "i2v3": N("LTXVImgToVideoInplace", vae=["vae", 0], image=["first", 0], latent=["tup", 0], strength=1.0, bypass=False),
            "cond3": N("LTXVConditioning", positive=["crop", 0], negative=["crop", 1], frame_rate=float(fps * 2)),
            "frz": N("LTXVFreezeLatent", latent=["sep", 1]),
            "av3": N("LTXVConcatAVLatent", video_latent=["i2v3", 0], audio_latent=["frz", 0]),
            "g3": N("CFGGuider", model=["lora", 0], positive=["cond3", 0], negative=["cond3", 1], cfg=1.0),
            "noise3": N("RandomNoise", noise_seed=SEED + 2), "sig3": N("ManualSigmas", sigmas="0.975, 0.909375, 0.725, 0.421875, 0.0"),
            "s3": N("SamplerCustomAdvanced", noise=["noise3", 0], guider=["g3", 0], sampler=["smp", 0], sigmas=["sig3", 0], latent_image=["av3", 0]),
            "sep3": N("LTXVSeparateAVLatent", av_latent=["s3", 0]),
        }
        last = ["sep3", 0]
    g["dec"] = N("VAEDecodeTiled", samples=last, vae=["vae", 0], tile_size=512, overlap=64, temporal_size=64, temporal_overlap=8)
    g["save"] = N("SaveImage", images=["dec", 0], filename_prefix=prefix)
    return g, "save"


def edges(im: Image.Image) -> float:
    return round(float(np.asarray(im.convert("L").filter(ImageFilter.FIND_EDGES), dtype=np.float32).var()), 1)


def grey(im: Image.Image, size: tuple[int, int]) -> np.ndarray:
    return np.asarray(im.convert("L").resize(size, Image.LANCZOS), dtype=np.float32)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default=",".join(CASES))
    ap.add_argument("--check", action="store_true", help="contract-check the graphs against the pinned engine's capture and stop")
    a = ap.parse_args()
    cases = [c for c in a.cases.split(",") if c in CASES]
    oi = json.loads((SPIKES / "object_info_v0.39.0.json").read_text(encoding="utf-8"))["object_info"]
    bad = 0
    for c in cases:
        t, temporal = CASES[c]
        f, n, fps, size, words = TAKES[t]
        g, _ = v2v_graph(f.name, n, fps, size, words, f"e70/{c}", temporal)
        probs = [p for p in check_graph(oi, g) if "not in enum" not in p]          # the file names are the rig's, not the capture's
        print(c, "contract:", probs or "ok"); bad += len(probs)
    if a.check or bad:
        return 1 if bad else 0
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    rows: list[tuple[str, list[Image.Image]]] = []
    crops: list[tuple[str, Image.Image]] = []
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)
        fs = FaceSim(MODELS)
        for c in cases:
            t, temporal = CASES[c]
            f, n, fps, size, words = TAKES[t]
            src = take_frames(f, n)
            name = e.upload(f)
            g, node = v2v_graph(name, n, fps, size, words, f"e70/{c}", temporal)
            log(f"== {c} ({f.name}, {n} f @ {fps} → {size[0]}×{size[1]}{' @ ' + str(fps * 2) if temporal else ''})")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=1800)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {c}: {type(ex).__name__}: {str(ex)[:500]} — stopping"); write({"case": "abort", "name": c, "error": str(ex)[:500]})
                raise GpuFault(c) from ex
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                full = json.dumps(h["status"].get("messages", []))
                log(f"  FAILED {c}: {full[-800:]} — stopping"); write({"case": "abort", "name": c, "error": full[-800:], "gpu_fault": any(m in full for m in GPU_FAULT)})
                raise GpuFault(c)
            out = [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / c)]
            write_video(out, OUT / f"{c}.mp4", fps * 2 if temporal else fps)
            step = 2 if temporal else 1                                  # the result's frame k*step is the take's frame k
            idx = list(range(0, min(len(src), len(out) // step), 6))
            drift = [float(np.abs(grey(out[k * step], src[0].size) - grey(src[k], src[0].size)).mean()) for k in idx]
            mid = len(src) // 2
            up_src = src[mid].resize(out[0].size, Image.LANCZOS)
            face = []
            for k in idx[::2]:
                pa, pb = OUT / "score" / f"{c}-t{k}.png", OUT / "score" / f"{c}-o{k}.png"
                pa.parent.mkdir(parents=True, exist_ok=True)
                src[k].save(pa); out[k * step].save(pb)
                ea, eb = largest_face(fs, pa), largest_face(fs, pb)
                if ea is not None and eb is not None:
                    face.append(fs.similarity(ea, eb))
            row = {"case": c, "take": f.name, "frames_in": n, "frames_out": len(out), "size": list(out[0].size), "exec_s": round(exec_s, 1),
                   "vram_peak_gb": watch.peak_gb(), "drift_to_take": round(float(np.mean(drift)), 2), "drift_max": round(float(np.max(drift)), 2),
                   "facesim_to_take": round(float(np.mean(face)), 3) if face else None,
                   "edges_take_upscaled": edges(up_src), "edges_dfr": edges(out[mid * step])}
            write(row); log(f"  {c}: {row}")
            rows.append((f"{c} — the take", [src[i] for i in np.linspace(0, len(src) - 1, 5).astype(int)]))
            rows.append((f"{c} — DFR on it · {row['exec_s']} s · VRAM {row['vram_peak_gb']} GB · drift {row['drift_to_take']} · face {row['facesim_to_take']} · edges {row['edges_take_upscaled']} → {row['edges_dfr']}",
                         [out[i * step] for i in np.linspace(0, len(src) - 1, 5).astype(int)]))
            W, H = out[0].size
            box = (W // 2 - 240, H // 2 - 200, W // 2 + 240, H // 2 + 200)
            pair = Image.new("RGB", (980, 430), (28, 28, 28)); d = ImageDraw.Draw(pair)
            pair.paste(up_src.crop(box), (0, 30)); pair.paste(out[mid * step].crop(box), (500, 30))
            d.text((6, 8), f"{c}: the take, Lanczos-upscaled (100 %)", fill=(240, 240, 240)); d.text((506, 8), "DFR stages 2–3 on the take (100 %)", fill=(240, 240, 240))
            pair.save(OUT / f"crop_{c}.png"); crops.append((c, pair))
        sheet(rows, OUT / "sheet.jpg", n=5)
        log(f"sheet → {OUT / 'sheet.jpg'}")
    except GpuFault:
        if rows:
            sheet(rows, OUT / "sheet.jpg", n=5)
        return 3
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


if __name__ == "__main__":
    sys.exit(main())
