"""E91 (2026-12-27; the author: "We should have a model that creates an animation from multiple images … H3 could be included there"): MiniMax H3 as
From keys' third model, and its reference model with a face toward the camera. The pinned engine's own H3 nodes, one GPU job at a time.

  k0 k1 k2   H3 (first + last frame transformer, 8 turbo steps) on E85's three shots: the same drawn keys at the same frames (0 / 56 / 112), the
             same words and size (1024×576); 124 frames (H3's 17k + 5 grid). The first key is the start picture, the others `MiniMaxH3AddGuide`.
             Set beside E85's own rows on those keys: a_* = LTX-2.3 beats, b_* = LTX-2.5 guides (not run again).
  long       four keys over 10 s (243 frames, 864×480): shot 1's three at 0 / 81 / 162 and the first again at 242 — E68a's 10 s from a start frame
             alone drifted after 5 s; do keys hold it?
  r_quay     H3's reference model (Ref2VA, 4 turbo steps), no start picture: E68a's two pictures of the red-haired woman, her face to the camera —
             the run E68a left owed.
  r_shop     the same woman's two pictures and a third of a place (bench/world/bookshop.jpg): is it her, and is it that place?

Pass bars (set before the first run):
  keys: 1. no OOM, <= 300 s a clip at 1024x576; 2. the pose at each key (SDPose PCK at 0.1): mean over the nine keys >= 0.90 and not under LTX-2.3's
        (0.981) by more than 0.05; 3. one figure in >= 24 of 27 frames between; 4. by eye: moves between the keys without a cut or a morph on 2 of 3,
        at least as good as LTX-2.3 on 2 of 3.
  long: PCK >= 0.8 at all four keys; by eye the face and the room hold to the end.
  refs: 1. <= 200 s; 2. a face in >= 75 % of the sampled frames; 3. FaceSim to her portrait: mean >= 0.45 (E68a 0.23 from the side; a Wan clip from a
        still of her 0.38; H3 from her portrait as the start 0.73); 4. by eye her, and in r_shop the bookshop.

    orchestrator/.venv/Scripts/python.exe -u engine/spikes/e91_h3_keys_refs.py --state <scratch state> [--cases k0,k1,k2,long,r_quay,r_shop]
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

sys.path.insert(0, str(Path(__file__).resolve().parent))
import e68a_h3 as h3  # noqa: E402
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames, largest_face  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, facesims, log, sheet  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault  # noqa: E402
from e69_clay_keys import body, fit, jumps, pck, sdpose_graph  # noqa: E402
from e85_clay_keys import KEYS_AT, WORDS  # noqa: E402
from loom2.tools.facesim import FaceSim  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
OUT = REPO / "engine" / "spikes" / "out" / "e91"
RESULTS = OUT / "results.jsonl"
KEYS = REPO / "engine" / "spikes" / "out" / "e85" / "keys"
FRAMES = REPO / "bench" / "i2v" / "frames"
EDITED = 1                                                              # E85: the second key of each shot is the one edited by instruction
SEED, FPS = 20261216, 24                                                # E85's seed
REFS = {
    "r_quay": ([FRAMES / "portrait-grief_s20261004.png", FRAMES / "alley-rain_s20261004.png"],
               "Medium close-up of the woman from <Picture 1>, wearing the green hooded cloak from <Picture 2>. She walks slowly toward the camera along a "
               "wooden harbour quay at dusk, her face turned to the camera the whole time, lanterns glowing behind her, light rain; the camera moves "
               "back with her."),
    "r_shop": ([FRAMES / "portrait-grief_s20261004.png", FRAMES / "alley-rain_s20261004.png", REPO / "bench" / "world" / "bookshop.jpg"],
               "Medium shot of the woman from <Picture 1>, wearing the green hooded cloak from <Picture 2>, inside the bookshop from <Picture 3>. She stands "
               "facing the camera before the desk and the window, picks up a book, opens it, then looks up into the camera; the camera holds still."),
}


def write(row: dict) -> None:
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def shot_keys(si: int) -> list[Image.Image]:
    return [Image.open(KEYS / (f"s{si}_k{k}_edited.png" if k == EDITED else f"s{si}_k{k}.png")).convert("RGB") for k in range(3)]


def keys_graph(names: list[str], at: list[int], words: str, length: int, size: tuple[int, int], prefix: str) -> tuple[dict, str]:
    g: dict = {}
    model = h3.loaders(g, h3.FL2VA)
    g["6"] = {"class_type": "LoadImage", "inputs": {"image": names[0]}}
    g["8"] = {"class_type": "MiniMaxH3ImageToVideo", "inputs": {"clip": ["3", 0], "vae": ["4", 0], "prompt": words, "width": size[0], "height": size[1],
                                                               "length": length, "first_frame": ["6", 0]}}
    cond: list = ["8", 0]
    for i, (n, f) in enumerate(zip(names[1:], at[1:])):
        a, b = str(100 + 2 * i), str(101 + 2 * i)
        g[a] = {"class_type": "LoadImage", "inputs": {"image": n}}
        g[b] = {"class_type": "MiniMaxH3AddGuide", "inputs": {"positive": cond, "vae": ["4", 0], "latent": ["8", 1], "image": [a, 0], "frame_idx": f}}
        cond = [b, 0]
    return g, h3.sample(g, model, cond, ["8", 1], h3.FL2VA["steps"], prefix)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--state", required=True, help="a scratch app state: the engine never writes into the author's")
    ap.add_argument("--cases", default="k0,k1,k2,long,r_quay,r_shop")
    ap.add_argument("--dry", action="store_true", help="check the inputs and the graphs against the engine's fixture; no engine")
    a = ap.parse_args()
    cases = a.cases.split(",")
    OUT.mkdir(parents=True, exist_ok=True)
    if a.dry:
        info = json.loads((REPO / "orchestrator" / "tests" / "fixtures" / "object_info.json").read_text(encoding="utf-8"))["object_info"]
        g, _ = keys_graph(["a", "b", "c"], list(KEYS_AT), WORDS[0], 124, (1024, 576), "x")
        r, _ = h3.ref_graph(["a", "b", "c"], "w", 124, "x")
        for n in (*g.values(), *r.values()):
            spec = info.get(n["class_type"])
            need = set((spec or {}).get("input", {}).get("required", {}))
            print(f"{n['class_type']:28} {'not in the fixture' if spec is None else 'missing ' + str(sorted(need - {k.split('.')[0] for k in n['inputs']}))}")
        print([k.size for si in range(3) for k in shot_keys(si)], [p.exists() for v in REFS.values() for p in v[0]], h3.frames_for(5), h3.frames_for(10))
        return 0
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1"), "-State", a.state], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    tag = time.strftime("%H%M%S")
    krows: list = []
    rrows: list = []
    try:
        t0 = time.time()
        while time.time() - t0 < 180 and not engine_up():
            time.sleep(1.0)
        if not engine_up():
            print("the engine did not come up"); return 1
        e = Engine(ENGINE)

        def job(name: str, g: dict, limit: float) -> tuple[dict, dict]:
            watch = VramWatch(e); watch.start()
            try:
                h, _, exec_s = e.run(g, timeout=limit)
            except Exception as ex:  # noqa: BLE001
                watch.stop.set(); write({"case": "abort", "name": name, "error": str(ex)[:500]})
                log(f"  FAILED {name}: {str(ex)[:500]} — stopping, no further job"); raise GpuFault(name) from ex
            watch.stop.set()
            if h.get("status", {}).get("status_str") == "error":
                full = json.dumps(h["status"].get("messages", []))
                write({"case": "abort", "name": name, "error": full[-700:], "gpu_fault": any(x in full for x in GPU_FAULT)})
                log(f"  FAILED {name}: {full[-700:]} — stopping, no further job"); raise GpuFault(name)
            return h, {"exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        def up(img: Image.Image, name: str) -> str:
            p = OUT / "inputs" / f"{name}-{tag}.png"; p.parent.mkdir(parents=True, exist_ok=True)
            img.convert("RGB").save(p)
            return e.upload(p)

        def pose(img: Image.Image, name: str) -> tuple[np.ndarray | None, int]:
            h, _ = job(f"pose {name}", sdpose_graph(up(img, f"pose-{name}")), 300)
            people = json.loads(h["outputs"]["6"]["text"][0])[0]["people"]
            best = max(people, key=lambda p: body(p)[:, 2].sum()) if people else None
            return (body(best) if best is not None else None), len(people)

        def keyed(name: str, keys: list[Image.Image], at: list[int], words: str, length: int, size: tuple[int, int], limit: float) -> None:
            log(f"== {name}: {len(keys)} keys at {at}, {length} frames, {size[0]}x{size[1]}")
            g, node = keys_graph([up(fit(k, size), f"{name}k{i}") for i, k in enumerate(keys)], at, words, length, size, f"e91/{name}")
            h, info = job(name, g, limit)
            fr = [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / name)]
            write_video(fr, OUT / f"{name}.mp4", FPS)
            grey = [np.asarray(f.convert("L").resize((96, 54)), dtype=np.float32) for f in fr]
            pcks, near = [], []
            for i, f in enumerate(at):
                gt, _ = pose(fit(keys[i], fr[0].size), f"{name}-key{i}")
                pr, _ = pose(fr[f], f"{name}-f{f}")
                pcks.append(pck(gt, pr) if gt is not None and pr is not None else None)
                want = np.asarray(fit(keys[i], fr[0].size).convert("L").resize((96, 54)), dtype=np.float32)
                near.append([f, int(np.argmin([np.abs(x - want).mean() for x in grey])), round(float(np.abs(grey[f] - want).mean()), 1)])
            between = [pose(fr[i], f"{name}-b{i}")[1] for i in range(4, at[-1], 12) if i not in at]
            row = {"case": name, **info, "frames": len(fr), "at": at, "key_pck": pcks, "asked_closest_dist": near,
                   "between_one_person": f"{sum(n == 1 for n in between)}/{len(between)}", "jump_ratio": jumps(fr)}
            write(row); log(f"  {row}")
            mids = sorted({*at, *[(x + y) // 2 for x, y in zip(at, at[1:])]})
            krows.append((f"H3 {name} · {info['exec_s']} s · {info['vram_peak_gb']} GB · PCK {pcks} · one figure {row['between_one_person']}", [fr[i] for i in mids]))

        for si in range(3):
            if f"k{si}" in cases:
                keyed(f"k{si}", shot_keys(si), list(KEYS_AT), WORDS[si], h3.frames_for(5), (1024, 576), 1500)
        if "long" in cases:
            k = shot_keys(0)
            keyed("long", [k[0], k[1], k[2], k[0]], [0, 81, 162, 242],
                  WORDS[0].replace("; the camera holds still.", ", then lowers it and crouches down again; the camera holds still."), h3.frames_for(10), (864, 480), 2400)
        refs = [c for c in cases if c in REFS]
        if refs:
            fs = FaceSim(h3.MODELS)
            hero = largest_face(fs, h3.FACE)
            for name in refs:
                paths, words = REFS[name]
                log(f"== {name}: {len(paths)} reference pictures")
                g, node = h3.ref_graph([up(Image.open(p), f"{name}r{i}") for i, p in enumerate(paths)], words, h3.frames_for(5), f"e91/{name}")
                h, info = job(name, g, 1500)
                files = download_frames(e, h, node, OUT / name)
                fr = [Image.open(p).convert("RGB") for p in files]
                write_video(fr, OUT / f"{name}.mp4", FPS)
                row = {"case": name, **info, "frames": len(fr), "facesim": facesims(fs, hero, files), "words": words, "jump_ratio": jumps(fr)}
                write(row); log(f"  {row}")
                rrows.append((f"{name} · {info['exec_s']} s · {info['vram_peak_gb']} GB · FaceSim {row['facesim']}",
                              [Image.open(p).convert("RGB") for p in paths] + [fr[i] for i in np.linspace(0, len(fr) - 1, 8 - len(paths)).astype(int)]))
    except GpuFault:
        return 3
    finally:
        if krows:
            sheet(krows, OUT / "sheet_keys.jpg", n=7)
        if rrows:
            sheet(rrows, OUT / "sheet_refs.jpg", n=8)
        subprocess.run(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-stop.ps1")], capture_output=True, timeout=60)
        try:
            eng.wait(timeout=30)
        except Exception:
            eng.kill()
    return 0


if __name__ == "__main__":
    sys.exit(main())
