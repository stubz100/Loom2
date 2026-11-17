"""E68f (.docs/video_models 03 §3): repairing inside a take and a morph-free first + last frame, on the pinned engine's own nodes, one job at
a time, 832×480 (outpaint 1120×480), 81 f at 16 fps.

  repair   U5 — Wan 2.2 Fun VACE A14B (fp8 pair + the T2V Lightning pair, 2 + 2 steps, CFG 1): RS6i's bench-01 take with the shop sign on the
           right wall painted out (a still mask over it, the masked part grey in the control video as ComfyUI's template does). Scores: the
           change outside the mask (mean abs levels against the take — should stay small) and inside it (should be large).
  outpaint U6 — the same take widened to 1120×480 (144 px each side), the sides masked. Score: the take's own 832 px kept (mean abs levels).
  flf      F2 — bench 03 (crouch → stand): Wan 2.2 Fun Inpaint A14B (fp8 pair + the I2V Lightning pair, 2 + 2) against the product's Wan 2.2
           I2V first + last frame graph (loom2's build_i2v at Draft), same seed. Scores: how near the last frame is to the end image (grey
           96×54 mean abs), the largest frame-to-frame jump against the median (a morph shows as a jump), time.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68f_repair.py [--cases repair,outpaint,flf]
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import NEG_WAN, download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, pick, sheet  # noqa: E402
from e68c_control import cover, frames_of, write_video  # noqa: E402
from loom2.engine.graphs import build_i2v  # noqa: E402
from loom2.recipes import I2V  # noqa: E402
from loom2.roster import Roster  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e68f"
RESULTS = OUT / "results.jsonl"
FRAMES = REPO / "bench" / "i2v" / "frames"
MODELS = Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models"))
W, H, N, SEED = 832, 480, 81, 20261117
PAD = 144
SIGN = (650, 40, 832, 245)                                   # the MARLOW & SONS board in the 832×480 take (with room for the take's drift)
VACE = {"high": "wan2.2_fun_vace_high_noise_14B_fp8_scaled.safetensors", "low": "wan2.2_fun_vace_low_noise_14B_fp8_scaled.safetensors",
        "lh": "wan2.2_t2v_lightx2v_4steps_lora_v1.1_high_noise.safetensors", "ll": "wan2.2_t2v_lightx2v_4steps_lora_v1.1_low_noise.safetensors"}
INP = {"high": "wan2.2_fun_inpaint_high_noise_14B_fp8_scaled.safetensors", "low": "wan2.2_fun_inpaint_low_noise_14B_fp8_scaled.safetensors",
       "lh": "Wan2.2-I2V-A14B-Lightning-4steps-high.safetensors", "ll": "Wan2.2-I2V-A14B-Lightning-4steps-low.safetensors"}
TAKE_PROMPT = "she slowly turns to face the camera and lowers the compass, rain keeps falling, a wet alley at night"


def two_experts(g: dict, m: dict) -> tuple[list, list]:
    g["1"] = {"class_type": "UNETLoader", "inputs": {"unet_name": m["high"], "weight_dtype": "default"}}
    g["2"] = {"class_type": "UNETLoader", "inputs": {"unet_name": m["low"], "weight_dtype": "default"}}
    g["3"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": m["lh"], "strength_model": 1.0}}
    g["4"] = {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["2", 0], "lora_name": m["ll"], "strength_model": 1.0}}
    g["5"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["3", 0], "shift": 8.0}}
    g["6"] = {"class_type": "ModelSamplingSD3", "inputs": {"model": ["4", 0], "shift": 8.0}}
    g["7"] = {"class_type": "CLIPLoader", "inputs": {"clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "default"}}
    g["9"] = {"class_type": "CLIPTextEncode", "inputs": {"text": NEG_WAN, "clip": ["7", 0]}}
    g["10"] = {"class_type": "VAELoader", "inputs": {"vae_name": "wan_2.1_vae.safetensors"}}
    return ["5", 0], ["6", 0]


def sample(g: dict, hi: list, lo: list, pos: list, neg: list, latent: list) -> list:
    g["15"] = {"class_type": "KSamplerAdvanced", "inputs": {"model": hi, "add_noise": "enable", "noise_seed": SEED, "steps": 4, "cfg": 1.0, "sampler_name": "euler",
                                                        "scheduler": "simple", "positive": pos, "negative": neg, "latent_image": latent,
                                                        "start_at_step": 0, "end_at_step": 2, "return_with_leftover_noise": "enable"}}
    g["16"] = {"class_type": "KSamplerAdvanced", "inputs": {"model": lo, "add_noise": "disable", "noise_seed": 0, "steps": 4, "cfg": 1.0, "sampler_name": "euler",
                                                        "scheduler": "simple", "positive": pos, "negative": neg, "latent_image": ["15", 0],
                                                        "start_at_step": 2, "end_at_step": 10000, "return_with_leftover_noise": "disable"}}
    return ["16", 0]


def vace_graph(control: str, mask: str, w: int, prompt: str, prefix: str) -> tuple[dict, str]:
    g: dict = {}
    hi, lo = two_experts(g, VACE)
    g["8"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["7", 0]}}
    g["11"] = {"class_type": "LoadVideo", "inputs": {"file": control}}
    g["12"] = {"class_type": "GetVideoComponents", "inputs": {"video": ["11", 0]}}
    g["20"] = {"class_type": "LoadImageMask", "inputs": {"image": mask, "channel": "red"}}
    g["21"] = {"class_type": "MaskToImage", "inputs": {"mask": ["20", 0]}}
    g["22"] = {"class_type": "RepeatImageBatch", "inputs": {"image": ["21", 0], "amount": N}}
    g["23"] = {"class_type": "ImageToMask", "inputs": {"image": ["22", 0], "channel": "red"}}
    g["14"] = {"class_type": "WanVaceToVideo", "inputs": {"positive": ["8", 0], "negative": ["9", 0], "vae": ["10", 0], "width": w, "height": H, "length": N,
                                                          "batch_size": 1, "strength": 1.0, "control_video": ["12", 0], "control_masks": ["23", 0]}}
    out = sample(g, hi, lo, ["14", 0], ["14", 1], ["14", 2])
    g["17"] = {"class_type": "TrimVideoLatent", "inputs": {"samples": out, "trim_amount": ["14", 3]}}
    g["18"] = {"class_type": "VAEDecode", "inputs": {"samples": ["17", 0], "vae": ["10", 0]}}
    g["19"] = {"class_type": "SaveImage", "inputs": {"images": ["18", 0], "filename_prefix": prefix}}
    return g, "19"


def inp_graph(start: str, end: str, prompt: str, prefix: str) -> tuple[dict, str]:
    g: dict = {}
    hi, lo = two_experts(g, INP)
    g["8"] = {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["7", 0]}}
    g["11"] = {"class_type": "LoadImage", "inputs": {"image": start}}
    g["12"] = {"class_type": "LoadImage", "inputs": {"image": end}}
    g["14"] = {"class_type": "WanFunInpaintToVideo", "inputs": {"positive": ["8", 0], "negative": ["9", 0], "vae": ["10", 0], "width": W, "height": H, "length": N,
                                                                "batch_size": 1, "start_image": ["11", 0], "end_image": ["12", 0]}}
    out = sample(g, hi, lo, ["14", 0], ["14", 1], ["14", 2])
    g["18"] = {"class_type": "VAEDecode", "inputs": {"samples": out, "vae": ["10", 0]}}
    g["19"] = {"class_type": "SaveImage", "inputs": {"images": ["18", 0], "filename_prefix": prefix}}
    return g, "19"


def arr(im: Image.Image) -> np.ndarray:
    return np.asarray(im.convert("RGB"), dtype=np.float32)


def grey_small(im: Image.Image) -> np.ndarray:
    return np.asarray(im.convert("L").resize((96, 54)), dtype=np.float32)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="repair,outpaint,flf")
    a = ap.parse_args()
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    tag = time.strftime("%H%M%S")
    take_src = sorted((REPO / "engine" / "spikes" / "out" / "rs6i").glob("preset_*.mp4"))[-1]
    take = frames_of(take_src, N)
    log(f"the take: {take_src.name}, {len(take)} f {take[0].size}")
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

        def up(im: Image.Image, name: str) -> str:
            p = OUT / "inputs" / f"{name}-{tag}.png"; p.parent.mkdir(parents=True, exist_ok=True); im.save(p)
            return e.upload(p)

        def gen(name: str, g: dict, node: str) -> tuple[list[Image.Image] | None, dict]:
            log(f"== {name}")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=5400)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:500]}")
                return None, {"error": f"{type(ex).__name__}: {str(ex)[:500]}"}
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                msg = json.dumps(h["status"].get("messages", []))[-700:]; log(f"  FAILED {name}: {msg}")
                return None, {"error": msg}
            fr = [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / name)]
            write_video(fr, OUT / f"{name}.mp4", 16)
            log(f"  {name}: {len(fr)} f in {exec_s:.0f} s, VRAM {watch.peak_gb()} GB")
            return fr, {"frames": len(fr), "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        cases = set(a.cases.split(","))
        if "repair" in cases:
            m = Image.new("L", (W, H), 0); ImageDraw.Draw(m).rectangle(SIGN, fill=255)
            mk = np.asarray(m, dtype=bool)
            ctrl = []
            for f in take:
                c = f.copy(); ImageDraw.Draw(c).rectangle(SIGN, fill=(127, 127, 127)); ctrl.append(c)
            g, node = vace_graph(e.upload(write_video(ctrl, OUT / "inputs" / f"repair_ctrl-{tag}.mp4", 16)), up(m.convert("RGB"), "repair_mask"), W,
                                 TAKE_PROMPT + ", a plain weathered brick wall on the right, no sign", "e68f/repair")
            fr, info = gen("repair", g, node)
            row = {"case": "repair", **info}
            if fr:
                d = [np.abs(arr(x) - arr(y)).mean(axis=2) for x, y in zip(fr, take)]
                row.update(outside=round(float(np.mean([x[~mk].mean() for x in d])), 1), inside=round(float(np.mean([x[mk].mean() for x in d])), 1))
                rows.append((f"repair · VACE, the sign painted out · {info['exec_s']} s · outside the mask {row['outside']} levels, inside {row['inside']}",
                             [take[0], ctrl[0]] + pick(fr, 4)))
            _write(row); log(f"  repair: {row}")
        if "outpaint" in cases:
            ww = W + 2 * PAD
            m = Image.new("L", (ww, H), 255); ImageDraw.Draw(m).rectangle((PAD, 0, PAD + W - 1, H - 1), fill=0)
            ctrl = []
            for f in take:
                c = Image.new("RGB", (ww, H), (127, 127, 127)); c.paste(f, (PAD, 0)); ctrl.append(c)
            g, node = vace_graph(e.upload(write_video(ctrl, OUT / "inputs" / f"outpaint_ctrl-{tag}.mp4", 16)), up(m.convert("RGB"), "outpaint_mask"), ww,
                                 TAKE_PROMPT + ", the wide alley on both sides", "e68f/outpaint")
            fr, info = gen("outpaint", g, node)
            row = {"case": "outpaint", "width": ww, **info}
            if fr:
                kept = [np.abs(arr(x.crop((PAD, 0, PAD + W, H))) - arr(y)).mean() for x, y in zip(fr, take)]
                row["centre_kept"] = round(float(np.mean(kept)), 1)
                rows.append((f"outpaint · VACE, 832 → {ww} px · {info['exec_s']} s · the take's centre changed by {row['centre_kept']} levels", [ctrl[0]] + pick(fr, 5)))
            _write(row); log(f"  outpaint: {row}")
        if "flf" in cases:
            task = next(t for t in json.loads((REPO / "bench" / "i2v" / "tasks.json").read_text(encoding="utf-8"))["tasks"] if t["id"].startswith("03"))
            s_im = cover(Image.open(FRAMES / "rooftop-night_s20261004.png").convert("RGB"), W, H)
            e_im = cover(Image.open(FRAMES / "rooftop-standing_s20261004.png").convert("RGB"), W, H)
            s_name, e_name = up(s_im, "flf_start"), up(e_im, "flf_end")
            roster = Roster(MODELS, [], "full").scan()
            rec = I2V(start_asset="a", end_asset="b", prompt_text=task["prompt"], frames=N, fps=16, width=W, height=H, preset="draft")
            wan = build_i2v(rec, roster, SEED, "e68f/flf_wan", s_name, e_name).graph
            out_node = next(k for k, n in wan.items() if n["class_type"] == "SaveImage")
            for name, (g, node) in (("flf_wan", (wan, out_node)), ("flf_inp", inp_graph(s_name, e_name, task["prompt"], "e68f/flf_inp"))):
                fr, info = gen(name, g, node)
                row = {"case": name, **info}
                if fr:
                    gs = [grey_small(x) for x in fr]
                    jumps = [float(np.abs(b - a2).mean()) for a2, b in zip(gs, gs[1:])]
                    row.update(end_dist=round(float(np.abs(gs[-1] - grey_small(e_im)).mean()), 1), max_jump=round(max(jumps), 1),
                               median_jump=round(float(np.median(jumps)), 2))
                    rows.append((f"{name} · {'the product Wan 2.2 FLF' if name == 'flf_wan' else 'Wan 2.2 Fun Inpaint'} · {info['exec_s']} s · last frame to the end {row['end_dist']} · "
                                 f"largest jump {row['max_jump']} (median {row['median_jump']})", [e_im] + pick(fr, 5)))
                _write(row); log(f"  {name}: {row}")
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
