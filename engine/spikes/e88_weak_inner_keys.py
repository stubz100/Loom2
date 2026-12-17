"""E88 (2026-12-17, .docs/proto04_keys 05 KQ8 / D251): a multishot pass with each shot's first key at its cut (full strength) and the shot's
inner keys at a lower strength — do the cuts hold (E85 e) while the inner keys steer the movement (E85 d lost the cuts)?

The same three shots and drawn keys as E85 (engine/spikes/out/e85/keys, the edited key in its place), the same screenplay, one LTX-2.5 pass
of 241 frames, the cuts at 80 / 160, keys at each shot's 0 / 40 / 79 as in E85 d:

  w3   first keys 1.0, the inner keys (40, 79) at 0.3
  w6   the inner keys at 0.6
  m10  first keys and the middle keys at 1.0, no last key (is the key one frame before a cut what blurred E85 d's cuts?)

Scored as E85 (the cuts and their strength; the pose at each key's frame against the key, SDPose PCK at 0.1; one figure between the keys;
the largest jump); time and VRAM per job. One job at a time; the first fault stops the run and the engine.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e88_weak_inner_keys.py [--cases w3,w6,m10]

E89 (2026-12-17, the second run, on good keys): `--keys e87 --last 75 --out e89 --cases f0,w6` — E87's keys of the same three shots, each
shot drawn with one seed (D248; the close-up framed right), no edited key; f0 the first keys only (E85 e) beside w6 in one engine session,
a shot's last key at its frame 75 (the cuts land ≈ 2 frames early, E88).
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
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, sheet  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault, draft25, find_cuts  # noqa: E402
from e69_clay_keys import body, fit, jumps, pck, sdpose_graph  # noqa: E402
from e85_clay_keys import EDITS, SCREENPLAY  # noqa: E402
from loom2.roster import Roster  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
KEYS = REPO / "engine" / "spikes" / "out" / "e85" / "keys"
E87_ASSETS = Path("C:/Users/stubz/AppData/Local/Temp/claude/s/984971126484/scratchpad/rigui/proj/assets/2026-12")
E87_KEYS = [["ast_1a466e00", "ast_2519438a", "ast_08e62791"], ["ast_4748949e", "ast_fcc60872", "ast_6e8f4a49"],
            ["ast_5f9d541c", "ast_6cde938f", "ast_36006a51"]]   # E87's "alone": each key drawn with the one seed 20261217
OUT = REPO / "engine" / "spikes" / "out" / "e88"
RESULTS = OUT / "results.jsonl"
MODELS = Path("F:/loom2-models")
PASS_N, PASS_SHOT, FPS = 241, 80, 24
CASES = {   # name: (strength of the middle key, strength of the last key; 0 = not placed)
    "f0": (0.0, 0.0),
    "w3": (0.3, 0.3),
    "w6": (0.6, 0.6),
    "m10": (1.0, 0.0),
}


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def with_guides(g: dict, guides: list[tuple[str, int, float]]) -> dict:
    """E68h's guide chain (LTXVAddGuide per still), each guide at its own strength."""
    g = copy.deepcopy(g)
    prev = "8"
    for k, (still, frame, strength) in enumerate(guides):
        b = 30 + 5 * k
        g[str(b)] = {"class_type": "LoadImage", "inputs": {"image": still}}
        g[str(b + 1)] = {"class_type": "ImageScale", "inputs": {"image": [str(b), 0], "upscale_method": "lanczos", "width": 1024, "height": 576, "crop": "center"}}
        g[str(b + 2)] = {"class_type": "LTXVPreprocess", "inputs": {"image": [str(b + 1), 0], "img_compression": 35}}
        g[str(b + 3)] = {"class_type": "LTXVAddGuide", "inputs": {"positive": [prev, 0], "negative": [prev, 1], "vae": ["3", 0], "latent": [prev, 2],
                                                                 "image": [str(b + 2), 0], "frame_idx": frame, "strength": strength}}
        prev = str(b + 3)
    g["13"]["inputs"]["video_latent"] = [prev, 2]
    g["14"]["inputs"]["conditioning"] = [prev, 0]
    g["20"]["inputs"]["positive"] = [prev, 0]
    g["20"]["inputs"]["negative"] = [prev, 1]
    return g


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="w3,w6,m10")
    ap.add_argument("--keys", default="e85", choices=["e85", "e87"])
    ap.add_argument("--last", type=int, default=PASS_SHOT - 1, help="a shot's last key at this frame of the shot")
    ap.add_argument("--out", default="e88")
    a = ap.parse_args()
    cases = a.cases.split(",")
    global OUT, RESULTS
    OUT = REPO / "engine" / "spikes" / "out" / a.out
    RESULTS = OUT / "results.jsonl"
    drawn: list[list[Image.Image]] = []
    for si in range(3):
        if a.keys == "e87":
            drawn.append([Image.open(E87_ASSETS / f"{aid}.png").convert("RGB") for aid in E87_KEYS[si]])
            continue
        row = [Image.open(KEYS / f"s{si}_k{ki}.png").convert("RGB") for ki in range(3)]
        ei = EDITS[si][0]
        row[ei] = Image.open(KEYS / f"s{si}_k{ei}_edited.png").convert("RGB")
        drawn.append(row)
    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    roster = Roster(MODELS, [], "full").scan()
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    tag = time.strftime("%H%M%S")
    pass_rows: list = []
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
                write({"case": "abort", "name": name, "error": full[-700:], "gpu_fault": any(x in full for x in GPU_FAULT)}); raise GpuFault(name)
            return h, {"exec_s": round(exec_s, 1), "vram_peak_gb": watch.peak_gb()}

        def up(img: Image.Image, name: str) -> str:
            p = OUT / "inputs" / f"{name}-{tag}.png"; p.parent.mkdir(parents=True, exist_ok=True)
            img.save(p)
            return e.upload(p)

        def pose(img: Image.Image, name: str) -> tuple[np.ndarray | None, int]:
            h, _ = job(f"pose {name}", sdpose_graph(up(img, f"pose-{name}")), 300)
            people = json.loads(h["outputs"]["6"]["text"][0])[0]["people"]
            if not people:
                return None, 0
            best = max(people, key=lambda p: body(p)[:, 2].sum())
            return body(best), len(people)

        def score(name: str, fr: list[Image.Image], keys: list[Image.Image], at: tuple[int, ...], info: dict, extra: dict) -> dict:
            size = fr[0].size
            key_pck, between = [], []
            for k, idx in enumerate(at):
                gt, _ = pose(fit(keys[k], size), f"{name}-key{k}")
                pr, _ = pose(fr[min(idx, len(fr) - 1)], f"{name}-f{idx}")
                key_pck.append(pck(gt, pr) if gt is not None and pr is not None else None)
            for i in range(4, len(fr) - 1, 12):
                if i in at:
                    continue
                pr, n = pose(fr[i], f"{name}-b{i}")
                between.append((n, float(pr[:, 2].mean()) if pr is not None else 0.0))
            one = sum(1 for n, _ in between if n == 1)
            row = {"case": name, **info, **extra, "frames": len(fr), "key_pck": key_pck, "between_one_person": f"{one}/{len(between)}",
                   "between_conf": round(float(np.mean([c for _, c in between])), 3) if between else None, "jump_ratio": jumps(fr)}
            write(row); log(f"  {name}: {row}")
            pick_at = sorted({0, at[1] // 2, at[1], (at[1] + at[-1]) // 2, len(fr) - 1})
            pass_rows.append((f"{name} · {info.get('exec_s')} s · {info.get('vram_peak_gb')} GB · cuts {extra.get('cuts_at')} ×{extra.get('cut_strength')} · PCK at the keys {key_pck} · one figure {one}/{len(between)}",
                              [fr[i] for i in pick_at]))
            return row

        for case in cases:
            mid_s, last_s = CASES[case]
            names = [[up(k, f"{case}s{si}k{i}") for i, k in enumerate(drawn[si])] for si in range(3)]
            g, node = draft25(roster, SCREENPLAY, names[0][0], f"{a.out}/{case}", n=PASS_N)
            guides: list[tuple[str, int, float]] = []
            for si in range(3):
                off = si * PASS_SHOT
                if off > 0:
                    guides.append((names[si][0], off, 1.0))
                if mid_s > 0:
                    guides.append((names[si][1], off + PASS_SHOT // 2, mid_s))
                if last_s > 0:
                    guides.append((names[si][2], off + a.last, last_s))
            g = with_guides(g, guides)
            h, info = job(case, g)
            fr = [Image.open(p).convert("RGB") for p in download_frames(e, h, node, OUT / case)]
            write_video(fr, OUT / f"{case}.mp4", FPS)
            cuts = find_cuts(fr, 2)
            write({"case": case, **info, "guides": len(guides), "mid_strength": mid_s, "last_strength": last_s, "keys": a.keys, "last": a.last, **cuts})
            for si in range(3):
                off = si * PASS_SHOT
                score(f"{case}_s{si}", fr[off: off + PASS_SHOT], drawn[si], (0, PASS_SHOT // 2, a.last), info, {"shot": si, **cuts})
            sheet(pass_rows, OUT / "sheet_pass.jpg", n=5)
    except GpuFault:
        if pass_rows:
            sheet(pass_rows, OUT / "sheet_pass.jpg", n=5)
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
