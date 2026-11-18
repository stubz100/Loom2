"""E69 (2026-11-18, the author's idea): a clay shot animated from a few key poses instead of by hand — the clay posed at a few moments, a still of
each (in the build: Clay's Still, refined), and a video model fills the motion between them, steered by the shot's words.

Keys (one woman, the bench's rooftop): K0 crouching (bench 03 start), K1 standing (bench 03 end), K2 turned to point across the city (an edit by
instruction of K1 — Qwen-Image-Edit 2509, the product's Instruct). 5 s, the keys at its start, middle and end.

  ltx23_beats   LTX-2.3 Draft (the product's I2V builder), K1 and K2 as beats at 56 / 120, words describing the movement
  ltx23_bare    the same with bare words — how much the words steer between the keys
  ltx25_guides  LTX-2.5 Draft, K1 / K2 as guides at the same frames (E68h's guide chain without cuts)
  wan_chain     Wan 2.2 first + last frame (the product's builder), K0→K1 then K1→K2, 41 frames each at 16 fps, joined

Scored: the pose at each key's frame against the key's own (SDPose wholebody, PCK at 0.1 of the figure), the figure between the keys (one
person found, the keypoints' mean confidence every 8th frame — a morph loses limbs), jumps (the largest frame-to-frame change over the median),
time and VRAM peak; a sheet. One job at a time; the first GPU fault, error or timeout stops the run and the engine.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e69_clay_keys.py [--cases keys,ltx23_beats,ltx23_bare,ltx25_guides,wan_chain]
"""
from __future__ import annotations

import argparse
import json
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageOps

REPO = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, sheet  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault, draft25, find_cuts, with_guides  # noqa: E402
from loom2.engine.graphs import build_i2v, build_instruct  # noqa: E402
from loom2.recipes import I2V, Beat, Instruct  # noqa: E402
from loom2.roster import Roster  # noqa: E402

OUT = REPO / "engine" / "spikes" / "out" / "e69"
RESULTS = OUT / "results.jsonl"
FRAMES = REPO / "bench" / "i2v" / "frames"
MODELS = Path("F:/loom2-models")
SEED = 20261118
K0, K1 = FRAMES / "rooftop-night_s20261004.png", FRAMES / "rooftop-standing_s20261004.png"
K2 = OUT / "keys" / "k2_point.png"
POINT = ("Make her turn her body to the left and point across the city with her right arm stretched out, the hood and the cloak unchanged, "
         "the rooftop, the night and the camera unchanged.")
WORDS = ("She rises from her crouch and stands at the roof edge, then turns to her left and points across the city with her right arm "
         "outstretched; her cloak moves in the wind, the camera holds still.")
BARE = "a woman on a rooftop at night, the wind in her cloak"
LTX23, WAN = "ltx23-distilled-fp8", "wan22-i2v-high-fp8"
KEYS_LTX, KEYS_WAN = (0, 56, 120), (0, 40, 80)


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def sdpose_graph(image_name: str) -> dict:                 # E10's scorer
    return {"1": {"class_type": "CheckpointLoaderSimple", "inputs": {"ckpt_name": "sdpose_wholebody_fp16.safetensors"}},
            "2": {"class_type": "UNETLoader", "inputs": {"unet_name": "rt_detr_v4-x-hgnet_fp16.safetensors", "weight_dtype": "default"}},
            "3": {"class_type": "LoadImage", "inputs": {"image": image_name}},
            "4": {"class_type": "RTDETR_detect", "inputs": {"model": ["2", 0], "image": ["3", 0], "threshold": 0.4, "class_name": "person", "max_detections": 6}},
            "5": {"class_type": "SDPoseKeypointExtractor", "inputs": {"model": ["1", 0], "vae": ["1", 2], "image": ["3", 0], "batch_size": 1, "bboxes": ["4", 0]}},
            "6": {"class_type": "PreviewAny", "inputs": {"source": ["5", 0]}}}


def body(person: dict) -> np.ndarray:
    return np.array(person["pose_keypoints_2d"], dtype=float).reshape(-1, 3)


def pck(gt: np.ndarray, pred: np.ndarray, alpha: float = 0.1) -> float | None:
    vis = gt[:, 2] >= 0.3
    if vis.sum() < 4:
        return None
    span = max(np.ptp(gt[vis, 0]), np.ptp(gt[vis, 1]))
    ok = vis & (pred[:, 2] >= 0.3)
    hit = int((np.linalg.norm(pred[ok, :2] - gt[ok, :2], axis=1) <= alpha * span).sum())
    return round(hit / int(vis.sum()), 3)


def fit(img: Image.Image, size: tuple[int, int]) -> Image.Image:
    return ImageOps.fit(img.convert("RGB"), size, Image.LANCZOS, centering=(0.5, 0.5))   # as ImageScale's centre crop


def jumps(frames: list[Image.Image]) -> float:
    g = [np.asarray(f.convert("L").resize((96, 54)), dtype=np.float32) for f in frames]
    d = np.array([np.abs(g[i] - g[i - 1]).mean() for i in range(1, len(g))])
    return round(float(d.max() / (np.median(d) + 1e-6)), 1)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="keys,ltx23_beats,ltx23_bare,ltx25_guides,wan_chain")
    a = ap.parse_args()
    cases = a.cases.split(",")
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    roster = Roster(MODELS, [], "full").scan()
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    rows: list[tuple[str, list[Image.Image]]] = []
    tag = time.strftime("%H%M%S")
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)

        def job(name: str, g: dict, limit: float = 1800) -> tuple[dict, dict]:
            log(f"== {name}")
            watch = VramWatch(e); watch.start()
            try:
                h, wall, exec_s = e.run(g, timeout=limit)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); log(f"  FAILED {name}: {type(ex).__name__}: {str(ex)[:500]} — stopping, no further job")
                write({"case": "abort", "name": name, "error": str(ex)[:500]}); raise GpuFault(name) from ex
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                full = json.dumps(h["status"].get("messages", []))
                log(f"  FAILED {name}: {full[-700:]} — stopping, no further job")
                write({"case": "abort", "name": name, "error": full[-700:], "gpu_fault": any(m in full for m in GPU_FAULT)}); raise GpuFault(name)
            return h, {"exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        def up(img: Image.Image, name: str) -> str:
            p = OUT / "inputs" / f"{name}-{tag}.png"; p.parent.mkdir(parents=True, exist_ok=True)
            img.save(p)
            return e.upload(p)

        def frames_of(h: dict, node: str, name: str) -> list[Image.Image]:
            return [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / name)]

        def pose(img: Image.Image, name: str) -> tuple[np.ndarray | None, int]:
            h, _ = job(f"pose {name}", sdpose_graph(up(img, f"pose-{name}")), 300)
            people = json.loads(h["outputs"]["6"]["text"][0])[0]["people"]
            if not people:
                return None, 0
            best = max(people, key=lambda p: body(p)[:, 2].sum())
            return body(best), len(people)

        if "keys" in cases or not K2.exists():                  # K2 from K1 by an instruction (the product's Instruct graph)
            src = Image.open(K1)
            r = Instruct(prompt_text=POINT, seeds=[SEED])
            c = build_instruct(r, roster, SEED, "e69/k2", up(src, "k1"))
            h, info = job("k2 (instruction)", c.graph, 600)
            out = next(o for n in h["outputs"].values() for o in n.get("images", []))
            raw = e.http.get("/view", params={"filename": out["filename"], "subfolder": out.get("subfolder", ""), "type": "output"}).content
            K2.parent.mkdir(parents=True, exist_ok=True)
            (OUT / "keys" / "k2_raw.png").write_bytes(raw)
            fit(Image.open(OUT / "keys" / "k2_raw.png"), src.size).save(K2)
            write({"case": "keys", **info, "instruction": POINT})
            log(f"  k2: {info['exec_s']} s")
        keys = [Image.open(K0).convert("RGB"), Image.open(K1).convert("RGB"), Image.open(K2).convert("RGB")]
        rows.append(("keys: K0 crouch @ 0 · K1 stand @ 2.3 s · K2 point @ 5 s", keys))

        def score(name: str, fr: list[Image.Image], at: tuple[int, ...], info: dict, extra: dict) -> None:
            size = fr[0].size
            key_pck, between = [], []
            for k, idx in enumerate(at):
                gt, _ = pose(fit(keys[k], size), f"{name}-key{k}")
                pr, _ = pose(fr[min(idx, len(fr) - 1)], f"{name}-f{idx}")
                key_pck.append(pck(gt, pr) if gt is not None and pr is not None else None)
            for i in range(4, len(fr) - 1, 8):
                if i in at:
                    continue
                pr, n = pose(fr[i], f"{name}-b{i}")
                between.append((n, float(pr[:, 2].mean()) if pr is not None else 0.0))
            one = sum(1 for n, _ in between if n == 1)
            row = {"case": name, **info, **extra, "frames": len(fr), "size": list(size), "key_pck": key_pck,
                   "between_one_person": f"{one}/{len(between)}", "between_conf": round(float(np.mean([c for _, c in between])), 3) if between else None,
                   "jump_ratio": jumps(fr), **find_cuts(fr, 1)}
            write(row); log(f"  {name}: {row}")
            pick_at = sorted({0, at[1] // 2, at[1], (at[1] + at[2]) // 2, len(fr) - 1})
            rows.append((f"{name} · {info.get('exec_s')} s · VRAM {info.get('vram_peak_gb')} GB · pose at the keys {key_pck} · one figure between {one}/{len(between)} · jumps ×{row['jump_ratio']}",
                         [fr[i] for i in pick_at]))

        names = {}
        if any(c in cases for c in ("ltx23_beats", "ltx23_bare", "ltx25_guides", "wan_chain")):
            names = {"k0": up(keys[0], "k0"), "k1": up(keys[1], "k1u"), "k2": up(keys[2], "k2u")}
        for name, words in (("ltx23_beats", WORDS), ("ltx23_bare", BARE)):
            if name not in cases:
                continue
            r = I2V(start_asset="k0", model_id=LTX23, prompt_text=words, frames=121, fps=24, width=1024, height=576, preset="draft",
                    beats=[Beat(frame=KEYS_LTX[1], asset_id="k1"), Beat(frame=KEYS_LTX[2], asset_id="k2")], seeds=[SEED])
            c = build_i2v(r, roster, SEED, f"e69/{name}", names["k0"], None, {"k1": names["k1"], "k2": names["k2"]})
            node = next(k for k, n in c.graph.items() if n["class_type"] == "SaveImage")
            h, info = job(name, c.graph)
            fr = frames_of(h, node, name)
            write_video(fr, OUT / f"{name}.mp4", 24)
            score(name, fr, KEYS_LTX, info, {"words": words})
        if "ltx25_guides" in cases:
            g, node = draft25(roster, WORDS, names["k0"], "e69/ltx25_guides", n=121)
            g = with_guides(g, [(names["k1"], KEYS_LTX[1]), (names["k2"], KEYS_LTX[2])])
            h, info = job("ltx25_guides", g)
            fr = frames_of(h, node, "ltx25_guides")
            write_video(fr, OUT / "ltx25_guides.mp4", 24)
            score("ltx25_guides", fr, KEYS_LTX, info, {"words": WORDS})
        if "wan_chain" in cases:
            parts = [("wan_a", "k0", "k1", "She rises from her crouch and stands at the roof edge; her cloak moves in the wind, the camera holds still."),
                     ("wan_b", "k1", "k2", "She turns to her left and points across the city with her right arm outstretched; her cloak moves in the wind, the camera holds still.")]
            fr_all: list[Image.Image] = []
            secs, peak = 0.0, 0.0
            for pname, s, t, words in parts:
                r = I2V(start_asset=s, end_asset=t, model_id=WAN, prompt_text=words, frames=41, fps=16, width=832, height=480, preset="draft", seeds=[SEED])
                c = build_i2v(r, roster, SEED, f"e69/{pname}", names[s], names[t])
                node = next(k for k, n in c.graph.items() if n["class_type"] == "SaveImage")
                h, info = job(pname, c.graph)
                fr = frames_of(h, node, pname)
                fr_all += fr if not fr_all else fr[1:]          # the shared key once
                secs += info["exec_s"]; peak = max(peak, info["vram_peak_gb"] or 0)
            write_video(fr_all, OUT / "wan_chain.mp4", 16)
            score("wan_chain", fr_all, KEYS_WAN, {"exec_s": round(secs, 1), "vram_peak_gb": peak}, {"words": "per segment"})
        if rows:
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
