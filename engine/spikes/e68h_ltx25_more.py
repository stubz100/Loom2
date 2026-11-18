"""E68h (.docs/video_models 04): what else LTX-2.5 brings, on the pinned engine's own nodes, one job at a time (the model card's list, the
author's ask 2026-11-17; native multishot measured as a way to finish an episode — the author opted in).

  enhance    the prompt enhancer (TextGenerateLTX2Prompt, LTX's own I2V system prompt) on Gemma-4 E2B-it bf16 — and whether the 12B LTX encoder
             can write text itself; bench 01, bench 05 and the multishot prompt, the start still given as the image; the rewritten text kept
  duration   the duration head (LTXVDurationPredictor) on bench 01–05's prompts: the length it would choose
  draft      LTX-2.5 at Draft (1024×576, 121 f): bench 01 plain again (the model now warm), with the conv VAE, with the enhanced prompt;
             bench 05 plain and enhanced
  multishot  three of the episode's shots of the red-haired woman (alley 01, market 02, close-up 05), 241 f (10 s): three separate clips (the
             product's way, 81 f each), one pass from the first still with a screenplay prompt, and one pass with each shot's still placed at its
             cut (LTXVAddGuide at 80 and 160)
  dfr        LTX's Diffusion Fidelity Rendering (Comfy-Org's video_ltx2_5_dfr_i2v, switches resolved): 960×544 + detailing keyframes → spatial ×2
             with the pixel IC-LoRA → temporal ×2 (48 fps), 1920×1088; needs the gated IC-LoRA (skipped while it is missing)
Scores: exec seconds, VRAM peak, FaceSim (to the start; per shot to its still, and to the close-up's face across the cuts), cuts found from the
frame difference, sharpness (Laplacian variance of the middle frame). engine/spikes/out/e68h/.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68h_ltx25_more.py [--cases enhance,duration,draft,multishot,dfr]
"""
from __future__ import annotations

import argparse
import copy
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageFilter

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames, largest_face  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, pick, sheet  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68e_ltx25 import LTX25, MODELS, ltx23_graph, to_ltx25  # noqa: E402
from loom2.roster import Roster  # noqa: E402
from loom2.tools.facesim import FaceSim  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e68h"
RESULTS = OUT / "results.jsonl"
FRAMES = REPO / "bench" / "i2v" / "frames"
SEED = 20261117
E2B = "gemma4_e2b_it_bf16.safetensors"
CONV_VAE = "ltx-2.5-video-vae-conv-bf16.safetensors"
DUR_HEAD = "ltx-2.5-duration-head-bf16.safetensors"
TEMPORAL = "ltx-2.5-latent-temporal-upscaler-x2-bf16-1.0.safetensors"
IC_LORA = "ltx-2.5-22b-ic-lora-pixel-spatial-upscaler-x2-1.0.safetensors"
SHOTS = [("alley-rain_s20261004.png", "In a rainy neon-lit alley at night she slowly turns to face the camera and lowers a brass compass, rain keeps falling."),
         ("fish-market_s20261004.png", "In a crowded fish market she walks toward the camera through the crowd, the camera holds still."),
         ("portrait-grief_s20261004.png", "A close-up of her face: she takes a breath, looks down and then back up at the camera, a single tear runs down her cheek.")]
MS_PROMPT = ("Three shots of the same young woman with long red braids and a dark green hooded cloak. Shot 1, wide: " + SHOTS[0][1] +
             " Cut to shot 2, medium: " + SHOTS[1][1] + " Cut to shot 3, close-up: " + SHOTS[2][1][len("A close-up of her face: "):])
CUTS = (80, 160)
# What the engine reports once the GPU has faulted (ROCm): nothing more may be sent to it.
GPU_FAULT = ("launch failure", "hipError", "AcceleratorError", "aimdo memory", "device-side", "out of resources")


class GpuFault(RuntimeError):
    pass


def textgen(clip: str, prompt: str, image: str | None) -> dict:
    g = {"1": {"class_type": "CLIPLoader", "inputs": {"clip_name": clip, "type": "ltxv", "device": "default"}},
         "4": {"class_type": "TextGenerateLTX2Prompt", "inputs": {
             "clip": ["1", 0], "prompt": prompt, "max_length": 600, "sampling_mode": "on", "sampling_mode.temperature": 0.01, "sampling_mode.top_k": 0,
             "sampling_mode.top_p": 1.0, "sampling_mode.min_p": 0.0, "sampling_mode.repetition_penalty": 1.15, "sampling_mode.seed": 0,
             "sampling_mode.presence_penalty": 0.0, "thinking": False, "use_default_template": True, "mtp": "auto"}},
         "5": {"class_type": "PreviewAny", "inputs": {"source": ["4", 0]}}}
    if image:
        g["2"] = {"class_type": "LoadImage", "inputs": {"image": image}}
        g["3"] = {"class_type": "ImageScale", "inputs": {"image": ["2", 0], "upscale_method": "area", "width": 256, "height": 144, "crop": "center"}}
        g["4"]["inputs"]["image"] = ["3", 0]
    return g


def preview_text(h: dict, node: str) -> str:
    out = h.get("outputs", {}).get(node, {})
    for k in ("text", "string", "value"):
        v = out.get(k)
        if v:
            return v[0] if isinstance(v, list) else str(v)
    return json.dumps(out)[:2000]


def duration_graph(prompts: list[str]) -> tuple[dict, list[str]]:
    g = {"1": {"class_type": "UNETLoader", "inputs": {"unet_name": LTX25["unet"], "weight_dtype": "fp8_e4m3fn"}},
         "2": {"class_type": "CLIPLoader", "inputs": {"clip_name": LTX25["te"], "type": "ltxv", "device": "default"}},
         "3": {"class_type": "ModelPatchLoader", "inputs": {"name": DUR_HEAD}}}
    outs = []
    for k, p in enumerate(prompts):
        b = 10 + 10 * k
        g[str(b)] = {"class_type": "CLIPTextEncode", "inputs": {"text": p, "clip": ["2", 0]}}
        g[str(b + 1)] = {"class_type": "LTXVDurationPredictor", "inputs": {"model": ["1", 0], "positive": [str(b), 0], "duration_head": ["3", 0],
                                                                         "frame_rate": 24.0, "min_seconds": 1.0, "max_seconds": 20.0}}
        g[str(b + 2)] = {"class_type": "PreviewAny", "inputs": {"source": [str(b + 1), 1]}}
        outs.append(str(b + 2))
    return g, outs


def draft25(roster: Roster, prompt: str, start: str, prefix: str, n: int = 121, w: int = 1024, h: int = 576) -> tuple[dict, str]:
    g, node = ltx23_graph(roster, prompt, start, None, w, h, prefix)
    g = to_ltx25(g)
    g["8"]["inputs"]["length"] = n
    g["12"]["inputs"]["frames_number"] = n
    return g, node


def with_cut_guides(g: dict, stills: list[str]) -> dict:
    """Each later shot's still placed at its cut (LTXVAddGuide, strength 1); Crop Guides already follows the sampler."""
    return with_guides(g, list(zip(stills, CUTS)))


def with_guides(g: dict, guides: list[tuple[str, int]]) -> dict:
    """Single frames placed at their pass frame (LTXVAddGuide, strength 1; a single frame takes any frame_idx)."""
    g = copy.deepcopy(g)
    prev = "8"
    for k, (still, frame) in enumerate(guides):
        b = 30 + 5 * k
        g[str(b)] = {"class_type": "LoadImage", "inputs": {"image": still}}
        g[str(b + 1)] = {"class_type": "ImageScale", "inputs": {"image": [str(b), 0], "upscale_method": "lanczos", "width": 1024, "height": 576, "crop": "center"}}
        g[str(b + 2)] = {"class_type": "LTXVPreprocess", "inputs": {"image": [str(b + 1), 0], "img_compression": 35}}
        g[str(b + 3)] = {"class_type": "LTXVAddGuide", "inputs": {"positive": [prev, 0], "negative": [prev, 1], "vae": ["3", 0], "latent": [prev, 2],
                                                                 "image": [str(b + 2), 0], "frame_idx": frame, "strength": 1.0}}
        prev = str(b + 3)
    g["13"]["inputs"]["video_latent"] = [prev, 2]
    g["14"]["inputs"]["conditioning"] = [prev, 0]
    g["20"]["inputs"]["positive"] = [prev, 0]
    g["20"]["inputs"]["negative"] = [prev, 1]
    return g


def dfr_graph(prompt: str, start: str, prefix: str, w: int = 1920, h: int = 1088, n: int = 121, lora: float = 1.0, img_div: int = 4) -> tuple[dict, str]:
    """Comfy-Org's video_ltx2_5_dfr_i2v with its switches resolved (I2V, no enhancer, stage 3 on, tiled decode); the transformer bf16 cast to fp8."""
    def N(cls: str, **inp) -> dict:
        return {"class_type": cls, "inputs": inp}
    g = {
        "unet": N("UNETLoader", unet_name=LTX25["unet"], weight_dtype="fp8_e4m3fn"),
        "te": N("CLIPLoader", clip_name=LTX25["te"], type="ltxv", device="default"),
        "vae": N("VAELoader", vae_name=LTX25["vae"]), "avae": N("VAELoader", vae_name=LTX25["avae"]),
        "ups": N("LatentUpscaleModelLoader", model_name=LTX25["up"]), "upt": N("LatentUpscaleModelLoader", model_name=TEMPORAL),
        "lora": N("LoraLoaderModelOnly", model=["unet", 0], lora_name=IC_LORA, strength_model=lora),   # template 1.0; Lightricks' DFR pipeline fixes 0.5
        "img": N("LoadImage", image=start),
        "imgq": N("ImageScale", image=["img", 0], upscale_method="area", width=w // img_div, height=h // img_div, crop="center"),   # template: a quarter
        "pre": N("LTXVPreprocess", image=["imgq", 0], img_compression=18),
        "pos": N("CLIPTextEncode", text=prompt, clip=["te", 0]), "neg": N("CLIPTextEncode", text="", clip=["te", 0]),
        "cond": N("LTXVConditioning", positive=["pos", 0], negative=["neg", 0], frame_rate=24.0),
        "lat": N("EmptyLTXVLatentVideo", width=w // 2, height=h // 2, length=n, batch_size=1),
        "alat": N("LTXVEmptyLatentAudio", frames_number=n, frame_rate=24, batch_size=1, audio_vae=["avae", 0]),
        "i2v1": N("LTXVImgToVideoInplace", vae=["vae", 0], image=["pre", 0], latent=["lat", 0], strength=1.0, bypass=False),
        "kf1": N("LTXVAddGeneratedKeyframes", positive=["cond", 0], negative=["cond", 1], vae=["vae", 0], latent=["i2v1", 0], interval_frames=24, frame_indices=""),
        "av1": N("LTXVConcatAVLatent", video_latent=["kf1", 2], audio_latent=["alat", 0]),
        "g1": N("CFGGuider", model=["unet", 0], positive=["kf1", 0], negative=["kf1", 1], cfg=1.0),
        "smp": N("KSamplerSelect", sampler_name="euler"),
        "n1": N("RandomNoise", noise_seed=SEED), "sg1": N("ManualSigmas", sigmas=LTX25["sigmas"]),
        "s1": N("SamplerCustomAdvanced", noise=["n1", 0], guider=["g1", 0], sampler=["smp", 0], sigmas=["sg1", 0], latent_image=["av1", 0]),
        "sep1": N("LTXVSeparateAVLatent", av_latent=["s1", 0]),
        "kfs1": N("LTXVSeparateGeneratedKeyframes", positive=["kf1", 0], negative=["kf1", 1], latent=["sep1", 0], keyframes_to_batch=False),
        "upv": N("LTXVLatentUpsampler", samples=["kfs1", 2], upscale_model=["ups", 0], vae=["vae", 0]),
        "upk": N("LTXVLatentUpsampler", samples=["kfs1", 3], upscale_model=["ups", 0], vae=["vae", 0]),
        "i2v2": N("LTXVImgToVideoInplace", vae=["vae", 0], image=["imgq", 0], latent=["upv", 0], strength=1.0, bypass=False),
        "kf2": N("LTXVAddGeneratedKeyframes", positive=["kfs1", 0], negative=["kfs1", 1], vae=["vae", 0], latent=["i2v2", 0], interval_frames=24,
                 keyframes=["upk", 0], frame_indices=""),
        "lg": N("LTXVAddLatentGuide", positive=["kf2", 0], negative=["kf2", 1], vae=["vae", 0], latent=["kf2", 2], guiding_latent=["kfs1", 2], latent_idx=0, strength=1.0),
        "av2": N("LTXVConcatAVLatent", video_latent=["lg", 2], audio_latent=["sep1", 1]),
        "g2": N("CFGGuider", model=["lora", 0], positive=["lg", 0], negative=["lg", 1], cfg=1.0),
        "n2": N("RandomNoise", noise_seed=SEED + 1), "sg2": N("ManualSigmas", sigmas="0.909375, 0.725, 0.421875, 0.0"),
        "s2": N("SamplerCustomAdvanced", noise=["n2", 0], guider=["g2", 0], sampler=["smp", 0], sigmas=["sg2", 0], latent_image=["av2", 0]),
        "sep2": N("LTXVSeparateAVLatent", av_latent=["s2", 0]),
        "kfs2": N("LTXVSeparateGeneratedKeyframes", positive=["lg", 0], negative=["lg", 1], latent=["sep2", 0], keyframes_to_batch=False),
        "crop2": N("LTXVCropGuides", positive=["kfs2", 0], negative=["kfs2", 1], latent=["kfs2", 2]),
        "tup": N("LTXVLatentUpsampler", samples=["crop2", 2], upscale_model=["upt", 0], vae=["vae", 0]),
        "i2v3": N("LTXVImgToVideoInplace", vae=["vae", 0], image=["imgq", 0], latent=["tup", 0], strength=1.0, bypass=False),
        "kg": N("LTXVGeneratedKeyframesToGuides", positive=["crop2", 0], negative=["crop2", 1], vae=["vae", 0], latent=["i2v3", 0], keyframes=["kfs2", 3],
                strength=0.95, override_frame_indices=""),
        "kf3": N("LTXVAddGeneratedKeyframes", positive=["kg", 0], negative=["kg", 1], vae=["vae", 0], latent=["kg", 2], interval_frames=24, keyframes=["i2v3", 0],
                 frame_indices=""),
        "cond3": N("LTXVConditioning", positive=["kf3", 0], negative=["kf3", 1], frame_rate=48.0),
        "frz": N("LTXVFreezeLatent", latent=["sep2", 1]),
        "av3": N("LTXVConcatAVLatent", video_latent=["kf3", 2], audio_latent=["frz", 0]),
        "g3": N("CFGGuider", model=["lora", 0], positive=["cond3", 0], negative=["cond3", 1], cfg=1.0),
        "n3": N("RandomNoise", noise_seed=SEED + 2), "sg3": N("ManualSigmas", sigmas="0.975, 0.909375, 0.725, 0.421875, 0.0"),
        "s3": N("SamplerCustomAdvanced", noise=["n3", 0], guider=["g3", 0], sampler=["smp", 0], sigmas=["sg3", 0], latent_image=["av3", 0]),
        "sep3": N("LTXVSeparateAVLatent", av_latent=["s3", 0]),
        "kfs3": N("LTXVSeparateGeneratedKeyframes", positive=["kf3", 0], negative=["kf3", 1], latent=["sep3", 0], keyframes_to_batch=False),
        "crop3": N("LTXVCropGuides", positive=["kfs3", 0], negative=["kfs3", 1], latent=["kfs3", 2]),
        "dec": N("VAEDecodeTiled", samples=["crop3", 2], vae=["vae", 0], tile_size=512, overlap=64, temporal_size=64, temporal_overlap=8),
        "save": N("SaveImage", images=["dec", 0], filename_prefix=prefix),
    }
    return g, "save"


def grey_small(im: Image.Image) -> np.ndarray:
    return np.asarray(im.convert("L").resize((96, 54)), dtype=np.float32)


def find_cuts(frames: list[Image.Image], k: int = 2) -> dict:
    gs = [grey_small(f) for f in frames]
    d = np.array([0.0] + [float(np.abs(gs[i] - gs[i - 1]).mean()) for i in range(1, len(gs))])
    order = np.argsort(-d)
    picked: list[int] = []
    for i in order:
        if all(abs(int(i) - p) > 20 for p in picked):
            picked.append(int(i))
        if len(picked) == k:
            break
    med = float(np.median(d[1:])) + 1e-6
    return {"cuts_at": sorted(picked), "cut_strength": [round(float(d[p]) / med, 1) for p in sorted(picked)]}


def sharpness(im: Image.Image) -> float:
    a = np.asarray(im.convert("L").filter(ImageFilter.FIND_EDGES), dtype=np.float32)
    return round(float(a.var()), 1)


def main() -> int:
    ap = argparse.ArgumentParser()
    # enhance is not run by default: Gemma-4 E2B's text generation faulted the GPU on 2026-11-17 15:22–15:33 and the next job crashed the machine
    ap.add_argument("--cases", default="duration,draft,multishot,dfr")
    ap.add_argument("--only", default="", help="dfr2: run only these names")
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
    enhanced: dict[str, str] = {}
    for f in OUT.glob("enh_e2b_*.txt"):                 # written by e68h_enhance_cpu.py (the enhancer on the CPU, never on this GPU)
        t = f.read_text(encoding="utf-8").partition("\n\nOUT: ")[2].strip()
        head = t[:80]
        if head and t.find(head, 1) > 0:                # E2B at temperature 0.01 wrote its paragraph twice (no stop): the first copy is the prompt
            t = t[:t.find(head, 1)].strip()
        if t and t != "None":
            enhanced[f.stem] = t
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

        def job(name: str, g: dict, limit: float = 7200) -> tuple[dict | None, dict]:
            log(f"== {name}")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=limit)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:600]}")
                # a timeout, a dead engine or a reported fault: never send another job to this GPU
                _write({"case": "abort", "name": name, "error": f"{type(ex).__name__}: {str(ex)[:600]}"})
                log("  stopping the spike, no further job"); raise GpuFault(name) from ex
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                full = json.dumps(h["status"].get("messages", []))
                msg = full[-900:]; log(f"  FAILED {name}: {msg}")
                if any(m in full for m in GPU_FAULT):
                    # 2026-11-17 15:33: a job sent to a faulted GPU took the machine down — stop here, the finally stops the engine
                    log("  GPU FAULT — stopping the spike, no further job"); _write({"case": "abort", "name": name, "error": msg})
                    raise GpuFault(name)
                return None, {"error": msg}
            return h, {"exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        def gen(name: str, g: dict, node: str, fps: int = 24, limit: float = 7200) -> tuple[list[Image.Image] | None, dict]:
            h, info = job(name, g, limit)
            if h is None:
                return None, info
            fr = [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / name)]
            write_video(fr, OUT / f"{name}.mp4", fps)
            log(f"  {name}: {len(fr)} f {fr[0].size} in {info['exec_s']:.0f} s, VRAM {info['vram_peak_gb']} GB")
            return fr, {"frames": len(fr), "size": list(fr[0].size), **info}

        def emb(im: Image.Image, k: str):
            p = OUT / "score" / f"fs-{tag}-{k}.png"; p.parent.mkdir(parents=True, exist_ok=True); im.save(p)
            return largest_face(fs, p)

        def faces(frames: list[Image.Image], src: Path, every: int = 12) -> float | None:
            hero = largest_face(fs, src)
            vals = [fs.similarity(hero, v) for k, im in enumerate(frames[::every]) if hero is not None and (v := emb(im, f"f{k}")) is not None]
            return round(float(np.mean(vals)), 3) if vals else None

        def shot_scores(frames: list[Image.Image], bounds: list[tuple[int, int]]) -> dict:
            close = largest_face(fs, FRAMES / SHOTS[2][0])
            own, ident = [], []
            for s, ((still, _), (a0, a1)) in enumerate(zip(SHOTS, bounds)):
                ref = largest_face(fs, FRAMES / still)
                o, c = [], []
                for k in range(a0 + 4, a1, 8):
                    v = emb(frames[k], f"s{s}-{k}")
                    if v is None:
                        continue
                    if ref is not None:
                        o.append(fs.similarity(ref, v))
                    if close is not None:
                        c.append(fs.similarity(close, v))
                own.append(round(float(np.mean(o)), 3) if o else None)
                ident.append(round(float(np.mean(c)), 3) if c else None)
            return {"facesim_own_still": own, "facesim_to_closeup": ident}

        cases = set(a.cases.split(","))
        if "enhance" in cases:
            s01, s05 = up(FRAMES / SHOTS[0][0], "en01"), up(FRAMES / SHOTS[2][0], "en05")
            jobs = [("enh_e2b_01", E2B, tasks["01"]["prompt"], s01), ("enh_e2b_05", E2B, tasks["05"]["prompt"], s05), ("enh_e2b_ms", E2B, MS_PROMPT, s01),
                    ("enh_12b_01", LTX25["te"], tasks["01"]["prompt"], s01)]
            for name, clip, prompt, img in jobs:
                h, info = job(name, textgen(clip, prompt, img))
                text = preview_text(h, "5") if h else None
                if text:
                    enhanced[name] = text
                (OUT / f"{name}.txt").write_text(f"IN: {prompt}\n\nOUT: {text}\n", encoding="utf-8")
                row = {"case": "enhance", "name": name, "clip": clip, **info, "words_in": len(prompt.split()), "words_out": len(text.split()) if text else None, "text": text}
                _write(row); log(f"  {name}: {info} → {(text or '')[:300]}")
        if "duration" in cases:
            ids = ["01", "02", "03", "04", "05"]
            g, outs = duration_graph([tasks[i]["prompt"] for i in ids] + [MS_PROMPT])
            h, info = job("duration", g)
            secs = {k: preview_text(h, o) for k, o in zip(ids + ["ms"], outs)} if h else {}
            _write({"case": "duration", **info, "seconds": secs}); log(f"  duration: {info} {secs}")
        if "draft" in cases:
            for tid, still in (("01", SHOTS[0][0]), ("05", SHOTS[2][0])):
                src = FRAMES / still
                start = up(src, f"d{tid}")
                variants = [("plain", tasks[tid]["prompt"], None)]
                if tid == "01":
                    variants.append(("conv", tasks[tid]["prompt"], CONV_VAE))
                if enhanced.get(f"enh_e2b_{tid}"):
                    variants.append(("enh", enhanced[f"enh_e2b_{tid}"], None))
                for v, prompt, vae in variants:
                    name = f"d{tid}_{v}"
                    g, node = draft25(roster, prompt, start, f"e68h/{name}")
                    if vae:
                        g["3"]["inputs"]["vae_name"] = vae
                    fr, info = gen(name, g, node)
                    row = {"case": "draft", "name": name, **info}
                    if fr:
                        row["facesim"] = faces(fr, src)
                        row["sharpness_mid"] = sharpness(fr[len(fr) // 2])
                        rows.append((f"{name} · LTX-2.5 Draft · {info['exec_s']} s · VRAM {info['vram_peak_gb']} GB · FaceSim {row['facesim']} · edges {row['sharpness_mid']}", pick(fr, 6)))
                    _write(row); log(f"  {name}: {row}")
        if "multishot" in cases:
            stills = [up(FRAMES / s, f"ms{k}") for k, (s, _) in enumerate(SHOTS)]
            sep: list[Image.Image] = []
            t_sep, ok = 0.0, True
            for k, (still, prompt) in enumerate(SHOTS):
                g, node = draft25(roster, prompt, stills[k], f"e68h/ms_sep{k}", n=81)
                fr, info = gen(f"ms_sep{k}", g, node)
                if not fr:
                    ok = False; break
                sep += fr; t_sep += info["exec_s"]
            if ok:
                write_video(sep, OUT / "ms_sep.mp4", 24)
                row = {"case": "multishot", "name": "ms_sep", "frames": len(sep), "exec_s": round(t_sep, 1), **find_cuts(sep),
                       **shot_scores(sep, [(0, 81), (81, 162), (162, 243)])}
                _write(row); log(f"  ms_sep: {row}")
                rows.append((f"ms_sep · three separate clips (today) · {row['exec_s']} s · per shot to its still {row['facesim_own_still']} · to the close-up {row['facesim_to_closeup']}", pick(sep, 6)))
            for name, extra in (("ms_prompt", False), ("ms_guided", True)):
                g, node = draft25(roster, MS_PROMPT, stills[0], f"e68h/{name}", n=241)
                if extra:
                    g = with_cut_guides(g, stills[1:])
                fr, info = gen(name, g, node)
                row = {"case": "multishot", "name": name, **info}
                if fr:
                    row.update(find_cuts(fr)); row.update(shot_scores(fr, [(0, 80), (80, 160), (160, len(fr))]))
                    rows.append((f"{name} · one pass, {'each still at its cut' if extra else 'the first still + the screenplay'} · {info['exec_s']} s · VRAM {info['vram_peak_gb']} GB · "
                                 f"cuts at {row['cuts_at']} · per shot {row['facesim_own_still']} · to the close-up {row['facesim_to_closeup']}", pick(fr, 6)))
                _write(row); log(f"  {name}: {row}")
            if enhanced.get("enh_e2b_ms"):
                g, node = draft25(roster, enhanced["enh_e2b_ms"], stills[0], "e68h/ms_guided_enh", n=241)
                g = with_cut_guides(g, stills[1:])
                fr, info = gen("ms_guided_enh", g, node)
                row = {"case": "multishot", "name": "ms_guided_enh", **info}
                if fr:
                    row.update(find_cuts(fr)); row.update(shot_scores(fr, [(0, 80), (80, 160), (160, len(fr))]))
                    rows.append((f"ms_guided_enh · each still at its cut, the enhanced screenplay · {info['exec_s']} s · cuts at {row['cuts_at']} · per shot {row['facesim_own_still']}", pick(fr, 6)))
                _write(row); log(f"  ms_guided_enh: {row}")
        if "takes" in cases:
            # D200 as Episode's finishing pass (the author, 2026-11-17 20:00): the takes exist and are approved, so the pass is guided by the takes'
            # own frames rather than the stills; each piece is scored against its take (drift in grey levels, FaceSim at the same frame) and
            # across the cuts (FaceSim to the close-up still). The takes are ms_sep0–2 (81 f each, LTX-2.5 Draft, journal 18:35).
            takes = [[Image.open(p).convert("RGB") for p in sorted((OUT / f"ms_sep{s}").glob("*.png"))] for s in range(3)]
            if any(len(t) < 81 for t in takes):
                log("  takes skipped: ms_sep0–2 frames missing"); _write({"case": "takes", "skipped": "ms_sep frames missing"})
            else:
                def take_up(s: int, j: int) -> str:
                    p = OUT / "inputs" / f"take{s}-{j}-{tag}.png"; p.parent.mkdir(parents=True, exist_ok=True)
                    takes[s][j].save(p)
                    return e.upload(p)

                def fidelity(frames: list[Image.Image]) -> dict:
                    drift, face = [], []
                    for s in range(3):
                        d, f = [], []
                        for j in range(4, 80, 8):
                            if 80 * s + j >= len(frames):
                                break
                            d.append(float(np.abs(grey_small(frames[80 * s + j]) - grey_small(takes[s][j])).mean()))
                            a, b = emb(takes[s][j], f"t{s}-{j}"), emb(frames[80 * s + j], f"p{s}-{j}")
                            if a is not None and b is not None:
                                f.append(fs.similarity(a, b))
                        drift.append(round(float(np.mean(d)), 1) if d else None)
                        face.append(round(float(np.mean(f)), 3) if f else None)
                    return {"drift_to_take": drift, "facesim_to_take": face}

                base = sorted((OUT / "ms_guided").glob("*.png"))
                if base:                                  # the stills-guided pass (journal 18:35) scored the same way, no GPU
                    bf = [Image.open(p).convert("RGB") for p in base]
                    row = {"case": "takes", "name": "ms_guided (stills, 18:35)", **fidelity(bf), **shot_scores(bf, [(0, 80), (80, 160), (160, len(bf))])}
                    _write(row); log(f"  baseline: {row}")
                start = take_up(0, 0)
                variants = {"tk_ends": [(take_up(1, 0), 80), (take_up(2, 0), 160), (take_up(0, 72), 72), (take_up(1, 72), 152), (take_up(2, 72), 232)],
                            "tk_dense": [(take_up(1, 0), 80), (take_up(2, 0), 160)] + [(take_up(s, j), 80 * s + j) for s in range(3) for j in (24, 48, 72)]}
                for name, guides in variants.items():
                    g, node = draft25(roster, MS_PROMPT, start, f"e68h/{name}", n=241)
                    g = with_guides(g, guides)
                    fr, info = gen(name, g, node)
                    row = {"case": "takes", "name": name, "guides": len(guides), **info}
                    if fr:
                        row.update(find_cuts(fr)); row.update(fidelity(fr)); row.update(shot_scores(fr, [(0, 80), (80, 160), (160, len(fr))]))
                        rows.append((f"{name} · one pass guided by the takes' frames ({len(guides)}) · {info['exec_s']} s · cuts at {row['cuts_at']} · drift to take "
                                     f"{row['drift_to_take']} · face to take {row['facesim_to_take']} · to the close-up {row['facesim_to_closeup']}", pick(fr, 6)))
                    _write(row); log(f"  {name}: {row}")
        if "dfr2" in cases:
            # 2026-11-18, the settings researched: the ComfyUI template's own size (0.87 MP ≈ 1280×704, not 1080p — at 1080p the guide and
            # keyframe tokens spilled past 16 GB: 24 min a step) and Lightricks' DFR pipeline strength for the detailing IC-LoRA (0.5; the
            # template 1.0); against the plain two-stage at the same size (E68e's route). A job past 30 min is stopped.
            from e68e_ltx25 import hd_graph
            src = FRAMES / SHOTS[0][0]
            start = up(src, "dfr2")
            g_half, _ = draft25(roster, tasks["01"]["prompt"], start, "e68h/hd720_half", n=121, w=640, h=352)
            runs = [("hd720_plain", hd_graph(g_half, start, "e68h/hd720_plain"), 24)]
            runs += [(f"dfr720_l{int(s * 10):02d}", dfr_graph(tasks["01"]["prompt"], start, f"e68h/dfr720_l{int(s * 10):02d}", w=1280, h=704, lora=s), 48) for s in (0.5, 1.0)]
            if a.only:                                    # 10:04: both strengths dolly in where the words ask a handheld hold — stage 1's picture
                keep = set(a.only.split(","))             # at the template's quarter size (320×176) suspected: half (stage 1's own size) tried
                runs = [r for r in runs if r[0] in keep]
            runs.append(("dfr720_l05_img2", dfr_graph(tasks["01"]["prompt"], start, "e68h/dfr720_l05_img2", w=1280, h=704, lora=0.5, img_div=2), 48))
            if a.only:
                runs = [r for r in runs if r[0] in keep]
            for name, (g, node), fps in runs:
                fr, info = gen(name, g, node, fps=fps, limit=1800)
                row = {"case": "dfr2", "name": name, **info}
                if fr:
                    row["facesim"] = faces(fr, src, every=24 if fps == 48 else 12)
                    row["sharpness_mid"] = sharpness(fr[len(fr) // 2])
                    rows.append((f"{name} · {fr[0].size[0]}×{fr[0].size[1]} @ {fps} fps · {info['exec_s']} s · VRAM {info['vram_peak_gb']} GB · FaceSim {row['facesim']} · edges {row['sharpness_mid']}", pick(fr, 6)))
                _write(row); log(f"  {name}: {row}")
        if "dfr_draft" in cases:
            # 21:07: at 1920×1088 stage 2 took 72 min for 3 steps — the size loom2 would use is Draft (stage 2 at 1024×576), with a hard limit
            src = FRAMES / SHOTS[0][0]
            start = up(src, "dfrd01")
            g, node = dfr_graph(tasks["01"]["prompt"], start, "e68h/dfrd01", w=1024, h=576)
            fr, info = gen("dfrd01", g, node, fps=48, limit=1800)
            row = {"case": "dfr_draft", "name": "dfrd01", **info}
            if fr:
                row["facesim"] = faces(fr, src, every=24)
                row["sharpness_mid"] = sharpness(fr[len(fr) // 2])
                rows.append((f"dfrd01 · DFR at Draft 1024×576 @ 48 fps · {info['exec_s']} s · VRAM {info['vram_peak_gb']} GB · FaceSim {row['facesim']} · edges {row['sharpness_mid']}", pick(fr, 6)))
            _write(row); log(f"  dfrd01: {row}")
        if "dfr" in cases:
            if not (MODELS / "loras" / IC_LORA).exists():
                log("  dfr skipped: the pixel IC-LoRA is not on disk (gated repository — the author's access owed)")
                _write({"case": "dfr", "skipped": "IC-LoRA missing (gated)"})
            else:
                src = FRAMES / SHOTS[0][0]
                start = up(src, "dfr01")
                g, node = dfr_graph(tasks["01"]["prompt"], start, "e68h/dfr01")
                fr, info = gen("dfr01", g, node, fps=48)
                row = {"case": "dfr", "name": "dfr01", **info}
                if fr:
                    row["facesim"] = faces(fr, src, every=24)
                    row["sharpness_mid"] = sharpness(fr[len(fr) // 2])
                    rows.append((f"dfr01 · DFR 1920×1088 @ 48 fps · {info['exec_s']} s · VRAM {info['vram_peak_gb']} GB · FaceSim {row['facesim']} · edges {row['sharpness_mid']}", pick(fr, 6)))
                _write(row); log(f"  dfr01: {row}")
        if rows:
            sheet(rows, OUT / "sheet.jpg")
            log(f"sheet → {OUT / 'sheet.jpg'}")
    except GpuFault:
        if rows:
            sheet(rows, OUT / "sheet.jpg")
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


def _write(row: dict) -> None:
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


if __name__ == "__main__":
    sys.exit(main())
