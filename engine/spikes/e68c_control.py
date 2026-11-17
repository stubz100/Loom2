"""E68c (.docs/video_models 03 §3): Clay's passes driving other models — Wan 2.2 Fun Control and H3's Fun ControlNet Union 2.0 against what the
product runs today, on the passes of Followed's market walk (propo02-followed, final fin_3dfcdecf), the first 5 s of each, one job at a time.

  C1  a character's performance in its window (F8 / F7, 480×848): the placed reference and the window's pose pass.
        fun   Wan 2.2 Fun Control A14B fp8 pair, the reference as its image, the pose as the control video; the Wan 2.2 I2V Lightning pair at
              2 + 2 steps, CFG 1, shift 8 (ComfyUI's template), 81 f at 16 fps
        h3    H3 Ref2VA (fp8, the 4-step turbo) with the reference as <Picture 1> and the ControlNet Union 2.0 (bf16) on the pose, 124 f at 24
              fps, 480×832 (H3's 32-pixel grid: the window's 848 cropped by 8 at top and bottom)
        base  the product's own Wan Animate take of that layer (its window frames, made 2026-11-04)
      Scores: PCK@0.1 every 8th frame — SDPose against the layer's keypoints moved into its window (finals.to_window) — and FaceSim to the
      reference.
  C2  the plate along the path (F13 / F12, the scene's camera): the plate's still and the bare set's depth pass.
        fun   Fun Control on the depth, 832×480, 81 f at 16 fps
        h3    H3 Ref2VA with the still as <Picture 1> and the ControlNet on the depth, 864×480, 124 f at 24 fps
        base  the product's LTX-2.3 plate clip (depth IC-LoRA + anchor stills, made 2026-11-04)
      Score: how the clip's own depth follows the guide — Depth Anything 3 on every 8th frame against the depth pass at the same moment,
      Spearman ρ (E10's metric; its sign taken from DA3 on the still against the pass's first frame).

Clips, results.jsonl and sheet.jpg to engine/spikes/out/e68c/.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e68c_control.py [--cases c1,c2] [--methods fun,h3]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from fractions import Fraction
from pathlib import Path

import av
import numpy as np
from PIL import Image

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e10_stage import da3_graph, gray_small, pck, sdpose_graph, spearman  # noqa: E402
from e12_angles import Engine  # noqa: E402
from e18_lipsync import NEG_WAN, download_frames, largest_face  # noqa: E402
from e68a_h3 import ENGINE, MODELS, VramWatch, engine_up, log, pick, sheet  # noqa: E402
from loom2.finals import to_window  # noqa: E402
from loom2.tools.facesim import FaceSim  # noqa: E402

PROJ = Path("F:/loom2-projects/propo02-followed")
FIN = PROJ / "finals" / "fin_3dfcdecf"
FIG = FIN / "fig_7pe3mq4s"
OUT = REPO / "engine" / "spikes" / "out" / "e68c"
RESULTS = OUT / "results.jsonl"
SEED = 20261117
N16 = 81                                                     # 5 s at the final's 16 fps
N24 = 124                                                    # H3's 5 s grid at 24 fps
FUN = {"high": "wan2.2_fun_control_high_noise_14B_fp8_scaled.safetensors", "low": "wan2.2_fun_control_low_noise_14B_fp8_scaled.safetensors",
       "lh": "Wan2.2-I2V-A14B-Lightning-4steps-high.safetensors", "ll": "Wan2.2-I2V-A14B-Lightning-4steps-low.safetensors"}
H3 = {"unet": "minimax_h3_ref2va_pruned_fp8_scaled.safetensors", "lora": "minimax_h3_ref2v_turbo_4step_v0.1_comfyui_bf16.safetensors",
      "cn": "minimax_h3_fun_controlnet_union_2.0_pruned_bf16.safetensors", "steps": 4}
P_C1 = "A young woman in a long coat walks through a busy market street, natural steps, steady camera"
P_C2 = "The place has only the people the clay shows, no one else and no objects. The people walk as the sequence shows; the camera moves slowly through the place."


def frames_of(path: Path, n: int) -> list[Image.Image]:
    with av.open(str(path)) as c:
        out = []
        for f in c.decode(video=0):
            out.append(f.to_image().convert("RGB"))
            if len(out) >= n:
                break
    return out


def cover(img: Image.Image, w: int, h: int) -> Image.Image:
    s = max(w / img.width, h / img.height)
    r = img.resize((round(img.width * s), round(img.height * s)), Image.LANCZOS)
    x, y = (r.width - w) // 2, (r.height - h) // 2
    return r.crop((x, y, x + w, y + h))


def at24(frames16: list[Image.Image], n24: int) -> list[Image.Image]:
    """The 16 fps pass at H3's 24 fps: each 24 fps frame takes the pass frame at the same moment."""
    return [frames16[min(len(frames16) - 1, round(j * 16 / 24))] for j in range(n24)]


def write_video(frames: list[Image.Image], path: Path, fps: int) -> Path:
    path.parent.mkdir(parents=True, exist_ok=True)
    with av.open(str(path), "w") as out:
        v = out.add_stream("libx264", rate=fps)
        v.width, v.height, v.pix_fmt, v.time_base = frames[0].width, frames[0].height, "yuv420p", Fraction(1, fps)
        v.options = {"crf": "12"}
        for im in frames:
            for pkt in v.encode(av.VideoFrame.from_image(im)):
                out.mux(pkt)
        for pkt in v.encode():
            out.mux(pkt)
    return path


def fun_graph(start: str, control: str, w: int, h: int, prompt: str, prefix: str) -> tuple[dict, str]:
    g = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": FUN["high"], "weight_dtype": "default"}},
        "2": {"class_type": "UNETLoader", "inputs": {"unet_name": FUN["low"], "weight_dtype": "default"}},
        "3": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": FUN["lh"], "strength_model": 1.0}},
        "4": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["2", 0], "lora_name": FUN["ll"], "strength_model": 1.0}},
        "5": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["3", 0], "shift": 8.0}},
        "6": {"class_type": "ModelSamplingSD3", "inputs": {"model": ["4", 0], "shift": 8.0}},
        "7": {"class_type": "CLIPLoader", "inputs": {"clip_name": "umt5_xxl_fp8_e4m3fn_scaled.safetensors", "type": "wan", "device": "default"}},
        "8": {"class_type": "CLIPTextEncode", "inputs": {"text": prompt, "clip": ["7", 0]}},
        "9": {"class_type": "CLIPTextEncode", "inputs": {"text": NEG_WAN, "clip": ["7", 0]}},
        "10": {"class_type": "VAELoader", "inputs": {"vae_name": "wan_2.1_vae.safetensors"}},
        "11": {"class_type": "LoadImage", "inputs": {"image": start}},
        "12": {"class_type": "LoadVideo", "inputs": {"file": control}},
        "13": {"class_type": "GetVideoComponents", "inputs": {"video": ["12", 0]}},
        "14": {"class_type": "Wan22FunControlToVideo", "inputs": {"positive": ["8", 0], "negative": ["9", 0], "vae": ["10", 0], "width": w, "height": h, "length": N16,
                                                                 "batch_size": 1, "ref_image": ["11", 0], "control_video": ["13", 0]}},
        "15": {"class_type": "KSamplerAdvanced", "inputs": {"model": ["5", 0], "add_noise": "enable", "noise_seed": SEED, "steps": 4, "cfg": 1.0, "sampler_name": "euler",
                                                            "scheduler": "simple", "positive": ["14", 0], "negative": ["14", 1], "latent_image": ["14", 2],
                                                            "start_at_step": 0, "end_at_step": 2, "return_with_leftover_noise": "enable"}},
        "16": {"class_type": "KSamplerAdvanced", "inputs": {"model": ["6", 0], "add_noise": "disable", "noise_seed": 0, "steps": 4, "cfg": 1.0, "sampler_name": "euler",
                                                            "scheduler": "simple", "positive": ["14", 0], "negative": ["14", 1], "latent_image": ["15", 0],
                                                            "start_at_step": 2, "end_at_step": 10000, "return_with_leftover_noise": "disable"}},
        "17": {"class_type": "VAEDecode", "inputs": {"samples": ["16", 0], "vae": ["10", 0]}},
        "18": {"class_type": "SaveImage", "inputs": {"images": ["17", 0], "filename_prefix": prefix}},
    }
    return g, "18"


def h3_graph(ref: str, control: str, w: int, h: int, prompt: str, prefix: str) -> tuple[dict, str]:
    g = {
        "1": {"class_type": "UNETLoader", "inputs": {"unet_name": H3["unet"], "weight_dtype": "default"}},
        "2": {"class_type": "LoraLoaderModelOnly", "inputs": {"model": ["1", 0], "lora_name": H3["lora"], "strength_model": 1.0}},
        "3": {"class_type": "CLIPLoader", "inputs": {"clip_name": "qwen3vl_32b_minimax_h3_bf16.safetensors", "type": "minimax", "device": "default"}},
        "4": {"class_type": "VAELoader", "inputs": {"vae_name": "minimax_h3_video_vae_fp16.safetensors"}},
        "5": {"class_type": "VAELoader", "inputs": {"vae_name": "minimax_h3_audio_vae_fp32.safetensors"}},
        "6": {"class_type": "LoadImage", "inputs": {"image": ref}},
        "7": {"class_type": "LoadVideo", "inputs": {"file": control}},
        "8": {"class_type": "GetVideoComponents", "inputs": {"video": ["7", 0]}},
        "20": {"class_type": "ModelPatchLoader", "inputs": {"name": H3["cn"]}},
        "21": {"class_type": "MiniMaxH3FunControlNetApply", "inputs": {"model": ["2", 0], "model_patch": ["20", 0], "vae": ["4", 0], "strength": 1.0, "start_percent": 0.0,
                                                                       "end_percent": 1.0, "control_video": ["8", 0]}},
        "22": {"class_type": "MiniMaxH3ReferenceToVideo", "inputs": {"clip": ["3", 0], "vae": ["4", 0], "audio_vae": ["5", 0], "prompt": prompt, "width": w, "height": h,
                                                                     "length": N24, "ref_image_size": "match", "ref_images.ref_image_0": ["6", 0]}},
        "9": {"class_type": "RandomNoise", "inputs": {"noise_seed": SEED}},
        "10": {"class_type": "BasicGuider", "inputs": {"model": ["21", 0], "conditioning": ["22", 0]}},
        "11": {"class_type": "KSamplerSelect", "inputs": {"sampler_name": "res_multistep"}},
        "12": {"class_type": "BasicScheduler", "inputs": {"model": ["21", 0], "scheduler": "simple", "steps": H3["steps"], "denoise": 1.0}},
        "13": {"class_type": "SamplerCustomAdvanced", "inputs": {"noise": ["9", 0], "guider": ["10", 0], "sampler": ["11", 0], "sigmas": ["12", 0], "latent_image": ["22", 1]}},
        "14": {"class_type": "VAEDecode", "inputs": {"samples": ["13", 0], "vae": ["4", 0]}},
        "15": {"class_type": "SaveImage", "inputs": {"images": ["14", 0], "filename_prefix": prefix}},
    }
    return g, "15"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="c1,c2")
    ap.add_argument("--methods", default="fun,h3")
    a = ap.parse_args()
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    tag = time.strftime("%H%M%S")
    fin = json.loads((FIN / "final.json").read_text(encoding="utf-8"))
    layer = next(l for l in fin["layers"] if l["id"] == FIG.name)
    kps = json.loads((FIG / "keypoints.json").read_text(encoding="utf-8"))["frames"]
    win = layer["window"]
    pose16 = [Image.open(p).convert("RGB") for p in sorted((FIG / "window" / "pose").glob("*.png"))[:N16]]
    ref = Image.open(FIG / "reference.png").convert("RGB")
    base1 = [Image.open(p).convert("RGB") for p in sorted((FIG / "window" / "frames").glob("*.png"))[:N16]]
    depth16 = frames_of(PROJ / "assets" / "2026-11" / "ast_87719ab8.mp4", N16)
    still = Image.open(PROJ / "assets" / "2026-11" / "ast_352f9c52.png").convert("RGB")
    plate = fin["layers"][0]["clip_id"]
    base2 = [Image.open(p).convert("RGB") for p in sorted((PROJ / "clips" / plate / "master").glob("*.png"))[:N16]]
    log(f"inputs: pose {len(pose16)} f {pose16[0].size}, depth {len(depth16)} f {depth16[0].size}, LTX plate {len(base2)} f, Animate take {len(base1)} f")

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

        def up_img(im: Image.Image, name: str) -> str:
            p = OUT / "inputs" / f"{name}-{tag}.png"
            p.parent.mkdir(parents=True, exist_ok=True)
            im.save(p)
            return e.upload(p)

        def up_vid(frames: list[Image.Image], name: str, fps: int) -> str:
            return e.upload(write_video(frames, OUT / "inputs" / f"{name}-{tag}.mp4", fps))

        def gen(name: str, g: dict, node: str) -> tuple[list[Path] | None, dict]:
            log(f"== {name}")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=5400)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set()
                log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:500]}")
                return None, {"error": f"{type(ex).__name__}: {str(ex)[:500]}"}
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                msg = json.dumps(h["status"].get("messages", []))[-700:]
                log(f"  FAILED {name}: {msg}")
                return None, {"error": msg}
            fr = download_frames(e, h, node, OUT / name)
            log(f"  {name}: {len(fr)} frames in {exec_s:.0f} s, VRAM peak {watch.peak_gb()} GB")
            return fr, {"frames": len(fr), "exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        def pck_of(frames: list[Image.Image], fps: int, dy: float) -> float | None:
            hit = tot = 0
            for j in range(0, len(frames), 8 if fps == 16 else 12):
                i = min(len(kps) - 1, round(j * 16 / fps))                   # the pass frame at the same moment
                gt = [[u, v - dy, vis] for u, v, vis in to_window(kps[i], win[i])]
                p = OUT / "score" / f"pk-{tag}-{len(rows)}-{j}.png"
                p.parent.mkdir(parents=True, exist_ok=True)
                frames[j].save(p)
                hp, _, _ = e.run(sdpose_graph(e.upload(p)))
                people = json.loads(hp["outputs"]["6"]["text"][0])[0]["people"]
                h_, t_ = pck([gt], people)
                hit += h_; tot += t_
            return round(hit / tot, 3) if tot else None

        def face_of(frames: list[Image.Image]) -> float | None:
            hero = largest_face(fs, FIG / "reference.png")
            vals = []
            for k, im in enumerate(frames[::8]):
                p = OUT / "score" / f"fs-{tag}-{k}.png"; p.parent.mkdir(parents=True, exist_ok=True); im.save(p)
                emb = largest_face(fs, p)
                if hero is not None and emb is not None:
                    vals.append(fs.similarity(hero, emb))
            return round(float(np.mean(vals)), 3) if vals else None

        def da3(im: Image.Image) -> np.ndarray:
            p = OUT / "score" / f"da3-{tag}-{time.time_ns()}.png"; p.parent.mkdir(parents=True, exist_ok=True); im.save(p)
            hd, _, _ = e.run(da3_graph(e.upload(p)))
            return gray_small(e.image(hd, "5"))

        sign = None

        def depth_of(frames: list[Image.Image], fps: int) -> float | None:
            nonlocal sign
            if sign is None:
                ceiling = spearman(gray_small(depth16[0]), da3(still))
                sign = 1.0 if ceiling >= 0 else -1.0
                log(f"  depth metric ceiling (DA3 on the still vs the pass's frame 0): rho {sign * ceiling:.3f}")
            rhos = []
            for j in range(0, len(frames), 8 if fps == 16 else 12):
                i = min(N16 - 1, round(j * 16 / fps))
                rhos.append(sign * spearman(gray_small(depth16[i]), da3(frames[j])))
            return round(float(np.mean(rhos)), 3) if rhos else None

        cases = set(a.cases.split(","))
        methods = [m for m in a.methods.split(",") if m]
        if "c1" in cases:
            row = {"case": "c1", "method": "base (Wan Animate take)", "pck": pck_of(base1, 16, 0.0), "facesim": face_of(base1)}
            _write(row); log(f"  c1 base: PCK {row['pck']}, FaceSim {row['facesim']}")
            rows.append((f"C1 base · the product's Wan Animate take · PCK {row['pck']} · FaceSim {row['facesim']}", [ref] + pick(base1, 5)))
            if "fun" in methods:
                g, node = fun_graph(up_img(ref, "ref"), up_vid(pose16, "pose16", 16), 480, 848, P_C1, "e68c/c1_fun")
                fr, info = gen("c1_fun", g, node)
                row = {"case": "c1", "method": "fun", **info}
                if fr:
                    ims = [Image.open(p).convert("RGB") for p in fr]
                    row.update(pck=pck_of(ims, 16, 0.0), facesim=face_of(ims))
                    write_video(ims, OUT / "c1_fun.mp4", 16)
                    rows.append((f"C1 fun · Wan 2.2 Fun Control on the pose · {info['exec_s']} s · PCK {row['pck']} · FaceSim {row['facesim']}", [pose16[40]] + pick(ims, 5)))
                _write(row); log(f"  c1 fun: {row}")
            if "h3" in methods:
                pose24 = [cover(im, 480, 832) for im in at24(pose16, N24)]
                g, node = h3_graph(up_img(ref, "ref"), up_vid(pose24, "pose24", 24), 480, 832, "<Picture 1> " + P_C1, "e68c/c1_h3")
                fr, info = gen("c1_h3", g, node)
                row = {"case": "c1", "method": "h3", **info}
                if fr:
                    ims = [Image.open(p).convert("RGB") for p in fr]
                    row.update(pck=pck_of(ims, 24, 8.0), facesim=face_of(ims))
                    write_video(ims, OUT / "c1_h3.mp4", 24)
                    rows.append((f"C1 h3 · H3 Ref2VA + ControlNet on the pose · {info['exec_s']} s · PCK {row['pck']} · FaceSim {row['facesim']}", [pose24[60]] + pick(ims, 5)))
                _write(row); log(f"  c1 h3: {row}")
        if "c2" in cases:
            row = {"case": "c2", "method": "base (LTX plate)", "depth_rho": depth_of(base2, 16)}
            _write(row); log(f"  c2 base: depth rho {row['depth_rho']}")
            rows.append((f"C2 base · the product's LTX plate · depth rho {row['depth_rho']}", [depth16[40]] + pick(base2, 5)))
            if "fun" in methods:
                d832 = [cover(im, 832, 480) for im in depth16]
                g, node = fun_graph(up_img(cover(still, 832, 480), "still"), up_vid(d832, "depth16", 16), 832, 480, P_C2, "e68c/c2_fun")
                fr, info = gen("c2_fun", g, node)
                row = {"case": "c2", "method": "fun", **info}
                if fr:
                    ims = [Image.open(p).convert("RGB") for p in fr]
                    row["depth_rho"] = depth_of(ims, 16)
                    write_video(ims, OUT / "c2_fun.mp4", 16)
                    rows.append((f"C2 fun · Fun Control on the depth · {info['exec_s']} s · depth rho {row['depth_rho']}", [still] + pick(ims, 5)))
                _write(row); log(f"  c2 fun: {row}")
            if "h3" in methods:
                d864 = [cover(im, 864, 480) for im in at24(depth16, N24)]
                g, node = h3_graph(up_img(still, "still"), up_vid(d864, "depth24", 24), 864, 480, "The place in <Picture 1>. " + P_C2, "e68c/c2_h3")
                fr, info = gen("c2_h3", g, node)
                row = {"case": "c2", "method": "h3", **info}
                if fr:
                    ims = [Image.open(p).convert("RGB") for p in fr]
                    row["depth_rho"] = depth_of(ims, 24)
                    write_video(ims, OUT / "c2_h3.mp4", 24)
                    rows.append((f"C2 h3 · H3 Ref2VA + ControlNet on the depth · {info['exec_s']} s · depth rho {row['depth_rho']}", [still] + pick(ims, 5)))
                _write(row); log(f"  c2 h3: {row}")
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
