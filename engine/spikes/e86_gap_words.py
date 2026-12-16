"""E86 (2026-12-16, .docs/proto04_keys 06 §3): the words of each gap between the keys, three ways, on E85's two full-figure shots.

E85's drawn keys (engine/spikes/out/e85/keys, the middle key the edited one) at the clip's frames 0 / 56 / 112, the same seed. Per shot
(GPU, one job at a time; an error that is not a GPU fault is recorded and the run goes on, a GPU fault stops it):

  w0     E85's one sentence per shot, LTX-2.3 beats (E85 case a — re-read from its mp4, no job)
  w1_23  W1: each gap's line joined in order ("First … Then …"), LTX-2.3 beats
  w1_25  W1 on LTX-2.5 guides
  w2     W2: a clip per gap — gap 1 from key 0 to key 1 (57 frames, its line), gap 2 from gap 1's last frame to key 2; joined (113)
  w3     W3: LTX-2.3 beats in context windows (LTXVContextWindows, 65 frames, overlap 16, static), each window its gap's line
  w3c    w3 with one text (E85's sentence): the windows alone, the control

Scored as E85 (SDPose PCK at 0.1 at the keys, one figure between, the largest jump over the median) plus the seam (the change across
frame 56 over the median) and each gap's evenness (the share of the gap's change in its five largest frame steps; lower = more even).

    orchestrator/.venv/Scripts/python.exe engine/spikes/e86_gap_words.py [--cases w0,w1_23,w1_25,w2,w3,w3c]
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
from PIL import Image

sys.path.insert(0, str(Path(__file__).resolve().parent))
from e12_angles import Engine  # noqa: E402
from e18_lipsync import download_frames  # noqa: E402
from e68a_h3 import ENGINE, VramWatch, engine_up, log, sheet  # noqa: E402
from e68c_control import write_video  # noqa: E402
from e68h_ltx25_more import GPU_FAULT, GpuFault, draft25, with_guides  # noqa: E402
from e69_clay_keys import body, fit, jumps, pck, sdpose_graph  # noqa: E402
from loom2.engine.graphs import build_i2v  # noqa: E402
from loom2.recipes import I2V, Beat  # noqa: E402
from loom2.roster import Roster  # noqa: E402

REPO = Path(__file__).resolve().parents[2]
E85 = REPO / "engine" / "spikes" / "out" / "e85"
OUT = REPO / "engine" / "spikes" / "out" / "e86"
RESULTS = OUT / "results.jsonl"
MODELS = Path("F:/loom2-models")
SEED = 20261216                                     # E85's
LTX23 = "ltx23-distilled-fp8"
W, H, N, FPS = 1024, 576, 113, 24
KEYS_AT = (0, 56, 112)
GAP_N = 57                                          # a gap of W2: 8n + 1 frames, its last at the next key
SCENE = "A young woman in a hooded raincoat in a bare grey concrete room, soft daylight; the camera holds still."
E85_WORDS = [
    "A young woman in a hooded raincoat crouches on the grey floor of a bare concrete room, then slowly rises to stand, then lifts her right "
    "arm and points straight toward the camera; the camera holds still.",
    "A young woman in a hooded raincoat stands in a bare concrete room, then takes a step forward, then raises her right arm high above her "
    "head and waves; the camera holds still.",
]
GAPS = [   # each shot's two gaps, as the author would write them on the keys (the middle key is E85's edited one)
    ("she rises slowly out of her crouch to stand and pulls the hood of her raincoat back from her head with both hands",
     "she lowers her hands, then lifts her right arm and points straight toward the camera"),
    ("she takes one slow step forward, closed red umbrellas in her hands",
     "she stops, raises her right arm high above her head and waves"),
]


def joined(si: int) -> str:
    g1, g2 = GAPS[si]
    return f"{SCENE} First, {g1}. Then, {g2}."


def one_gap(si: int, gi: int) -> str:
    return f"{SCENE} {GAPS[si][gi][0].upper()}{GAPS[si][gi][1:]}."


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def steps(frames: list[Image.Image]) -> np.ndarray:
    g = [np.asarray(f.convert("L").resize((96, 54)), dtype=np.float32) for f in frames]
    return np.array([np.abs(g[i] - g[i - 1]).mean() for i in range(1, len(g))])      # d[i-1] = change from frame i-1 to i


def seam_and_evenness(frames: list[Image.Image]) -> dict:
    d = steps(frames)
    med = float(np.median(d)) + 1e-6
    k = KEYS_AT[1]
    seam = round(float(max(d[k - 1], d[k])) / med, 1)                                 # into and out of the middle key's frame
    even = []
    for a, b in ((KEYS_AT[0], KEYS_AT[1]), (KEYS_AT[1], KEYS_AT[2])):
        gd = np.sort(d[a:b])[::-1]
        even.append(round(float(gd[:5].sum() / (gd.sum() + 1e-6)), 3))
    return {"seam": seam, "gap_top5_share": even}


def read_mp4(p: Path) -> list[Image.Image]:
    with av.open(str(p)) as c:
        return [f.to_image().convert("RGB") for f in c.decode(video=0)]


def with_windows(g: dict, texts: list[str] | None) -> dict:
    """W3: the LTX-2.3 graph sampled in context windows; with `texts`, one conditioning per window (split by the window's place)."""
    g = json.loads(json.dumps(g))
    g["cw"] = {"class_type": "LTXVContextWindows", "inputs": {
        "model": ["1", 0], "context_length": 65, "context_overlap": 16, "context_schedule": "standard_static", "fuse_method": "pyramid",
        "freenoise": True, "retain_first_frame": False, "split_conds_to_windows": bool(texts), "context_stride": 1, "closed_loop": False}}
    g["14"]["inputs"]["model"] = ["cw", 0]
    if texts:
        g["5"]["inputs"]["text"] = texts[0]
        g["5b"] = {"class_type": "CLIPTextEncode", "inputs": {"text": texts[1], "clip": ["2", 0]}}
        g["5c"] = {"class_type": "ConditioningCombine", "inputs": {"conditioning_1": ["5", 0], "conditioning_2": ["5b", 0]}}
        g["7"]["inputs"]["positive"] = ["5c", 0]
    return g


class JobError(Exception):
    """A job that failed without a GPU fault: recorded, the run goes on."""


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--cases", default="w0,w1_23,w1_25,w2,w3,w3c")
    ap.add_argument("--dry", action="store_true", help="build every graph without an engine and stop")
    a = ap.parse_args()
    cases = a.cases.split(",")
    roster = Roster(MODELS, [], "full").scan()
    keys = [[Image.open(E85 / "keys" / (f"s{si}_k{ki}_edited.png" if ki == 1 else f"s{si}_k{ki}.png")).convert("RGB") for ki in range(3)]
            for si in range(2)]

    def i2v(si: int, text: str, n: int, beats: list[tuple[int, str]], start: str, prefix: str) -> tuple[dict, str]:
        r = I2V(start_asset="k0", model_id=LTX23, prompt_text=text, frames=n, fps=FPS, width=W, height=H, preset="draft",
                beats=[Beat(frame=f, asset_id=f"k{i + 1}") for i, (f, _) in enumerate(beats)], seeds=[SEED])
        c = build_i2v(r, roster, SEED, prefix, start, None, {f"k{i + 1}": nm for i, (_, nm) in enumerate(beats)}, None)
        return c.graph, next(k for k, nd in c.graph.items() if nd["class_type"] == "SaveImage")

    if a.dry:
        for si in range(2):
            g, _ = i2v(si, joined(si), N, [(56, "a.png"), (112, "b.png")], "s.png", "dry")
            w = with_windows(g, [one_gap(si, 0), one_gap(si, 1)])
            assert w["14"]["inputs"]["model"] == ["cw", 0] and w["7"]["inputs"]["positive"] == ["5c", 0]
            g25, _ = draft25(roster, joined(si), "s.png", "dry", n=N)
            with_guides(g25, [("a.png", 56), ("b.png", 112)])
            i2v(si, one_gap(si, 0), GAP_N, [(56, "a.png")], "s.png", "dry")
            print(f"shot {si}: joined = {joined(si)!r}")
        print("dry: every graph built"); return 0

    if engine_up():
        print("an engine is already listening on 8188 — stop it first"); return 2
    OUT.mkdir(parents=True, exist_ok=True)
    eng_log = (OUT / "engine.log").open("a", encoding="utf-8")
    eng = subprocess.Popen(["pwsh", "-NoProfile", "-File", str(REPO / "scripts" / "engine-start.ps1")], stdout=eng_log, stderr=subprocess.STDOUT, text=True)
    tag = time.strftime("%H%M%S")
    rows: list = []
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
                fault = any(x in full for x in GPU_FAULT)
                write({"case": "error", "name": name, "error": full[-900:], "gpu_fault": fault})
                if fault:
                    log(f"  GPU FAULT {name}: {full[-700:]} — stopping, no further job"); raise GpuFault(name)
                log(f"  error (no GPU fault) {name}: {full[-500:]} — recorded, going on"); raise JobError(name)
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

        def score(name: str, si: int, fr: list[Image.Image], info: dict, extra: dict) -> None:
            size = fr[0].size
            key_pck, between = [], []
            for k, idx in enumerate(KEYS_AT):
                gt, _ = pose(fit(keys[si][k], size), f"{name}-key{k}")
                pr, _ = pose(fr[min(idx, len(fr) - 1)], f"{name}-f{idx}")
                key_pck.append(pck(gt, pr) if gt is not None and pr is not None else None)
            for i in range(4, len(fr) - 1, 12):
                if i in KEYS_AT:
                    continue
                pr, n = pose(fr[i], f"{name}-b{i}")
                between.append((n, float(pr[:, 2].mean()) if pr is not None else 0.0))
            one = sum(1 for n, _ in between if n == 1)
            se = seam_and_evenness(fr)
            row = {"case": name, "shot": si, **info, **extra, "frames": len(fr), "key_pck": key_pck, "between_one_person": f"{one}/{len(between)}",
                   "jump_ratio": jumps(fr), **se}
            write(row); log(f"  {name}: {row}")
            pick = [0, 28, 56, 84, len(fr) - 1]
            rows.append((f"{name} · {info.get('exec_s', '-')} s · PCK {key_pck} · one figure {one}/{len(between)} · jumps ×{row['jump_ratio']} · "
                         f"seam ×{se['seam']} · gaps' top-5 share {se['gap_top5_share']}", [fr[i] for i in pick]))

        for si in range(2):
            names = [up(k, f"s{si}k{i}") for i, k in enumerate(keys[si])]
            for case in ("w0", "w1_23", "w1_25", "w2", "w3", "w3c"):
                if case not in cases:
                    continue
                name = f"{case}_s{si}"
                try:
                    if case == "w0":
                        fr = read_mp4(E85 / f"a_s{si}.mp4")
                        score(name, si, fr, {"exec_s": "E85"}, {"words": E85_WORDS[si]})
                        continue
                    if case == "w2":
                        g, node = i2v(si, one_gap(si, 0), GAP_N, [(56, names[1])], names[0], f"e86/{name}a")
                        h, i1 = job(f"{name} gap 1", g)
                        f1 = frames_of(h, node, f"{name}a")
                        mid = up(f1[-1], f"{name}-mid")
                        g, node = i2v(si, one_gap(si, 1), GAP_N, [(56, names[2])], mid, f"e86/{name}b")
                        h, i2 = job(f"{name} gap 2", g)
                        f2 = frames_of(h, node, f"{name}b")
                        fr = f1 + f2[1:]
                        info = {"exec_s": round(i1["exec_s"] + i2["exec_s"], 1), "vram_peak_gb": max(i1["vram_peak_gb"], i2["vram_peak_gb"])}
                        words = [one_gap(si, 0), one_gap(si, 1)]
                    elif case == "w1_25":
                        g, node = draft25(roster, joined(si), names[0], f"e86/{name}", n=N)
                        g = with_guides(g, [(names[1], KEYS_AT[1]), (names[2], KEYS_AT[2])])
                        h, info = job(name, g); fr = frames_of(h, node, name); words = joined(si)
                    else:
                        text = joined(si) if case == "w1_23" else E85_WORDS[si]
                        g, node = i2v(si, text, N, [(56, names[1]), (112, names[2])], names[0], f"e86/{name}")
                        if case == "w3":
                            g = with_windows(g, [one_gap(si, 0), one_gap(si, 1)]); words = [one_gap(si, 0), one_gap(si, 1)]
                        elif case == "w3c":
                            g = with_windows(g, None); words = text
                        else:
                            words = text
                        h, info = job(name, g); fr = frames_of(h, node, name)
                    write_video(fr, OUT / f"{name}.mp4", FPS)
                    score(name, si, fr, info, {"words": words})
                except JobError:
                    rows.append((f"{name} · failed (no GPU fault; see results.jsonl)", [keys[si][0]] * 5))
            if rows:
                sheet(rows, OUT / "sheet.jpg", n=5)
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
