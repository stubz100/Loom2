"""RS6i acceptance (D197 G2, proto02 05 B13): Wan 2.2's preset values the author may now change — the experts' split, the low expert's CFG,
the Lightning LoRA on each expert — run on the rig as told, against a running dev orchestrator with the real engine.

Bench task 01 (the character turn, 832×480 × 81 f @ 16 fps), one seed, three clips one after another (rule 10):
  preset   Draft as shipped — 4 steps, split 2, CFG 1 / 1, Lightning on both experts
  split    Draft with the split moved to 3 (the high-noise expert runs three of the four steps)
  mixed    6 steps, split 3, the high expert undistilled at CFG 3.5 (Lightning off on it), the low expert's Lightning kept at CFG 1
For each: the preview's label names what was changed, the job finishes, the compiled graph runs the LoRAs and the split asked for, the clip
decodes at 81 frames; the changed clips differ from the preset's (mean absolute frame difference); time and lowest free VRAM recorded.
One comparison sheet (a row per clip, four frames each) lands in engine/spikes/out/rs6i/.

    LOOM2_TOKEN=devtoken python scripts/rs6i_acceptance.py --port 8766 [--project F:/loom2-projects/m6-acceptance]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
from pathlib import Path

import av
import numpy as np
from PIL import Image, ImageDraw

sys.path.insert(0, str(Path(__file__).resolve().parent))
from m6_acceptance import BENCH, SEED, VramWatch, call, wait_job  # noqa: E402

REPO = Path(__file__).resolve().parents[1]
OUT = REPO / "engine" / "spikes" / "out" / "rs6i"
RESULTS = OUT / "rs6i_results.jsonl"
RUNS = [
    ("preset", {}, (2, 2)),
    ("split", {"split": 3}, (2, 3)),
    ("mixed", {"steps": 6, "split": 3, "cfg": 3.5, "lora_high": False}, (1, 3)),
]
PICKS = [0, 27, 54, 80]


def frames_of(proxy: Path, picks: list[int]) -> dict[int, Image.Image]:
    got: dict[int, Image.Image] = {}
    with av.open(str(proxy)) as c:
        for i, fr in enumerate(c.decode(video=0)):
            if i in picks:
                got[i] = fr.to_image()
    return got


def all_frames(proxy: Path) -> np.ndarray:
    with av.open(str(proxy)) as c:
        return np.stack([np.asarray(fr.to_image().convert("L"), dtype=np.float32) for fr in c.decode(video=0)])


def compare_sheet(rows: list[tuple[str, dict[int, Image.Image]]]) -> Path:
    tw, th, lab = 384, 222, 26
    img = Image.new("RGB", (len(PICKS) * (tw + 6) + 6, len(rows) * (th + lab + 6) + 6), (28, 28, 28))
    d = ImageDraw.Draw(img)
    for r, (label, fr) in enumerate(rows):
        y = 6 + r * (th + lab + 6)
        d.text((10, y + 6), label, fill=(240, 240, 240))
        for k, i in enumerate(PICKS):
            x = 6 + k * (tw + 6)
            if i in fr:
                img.paste(fr[i].resize((tw, th), Image.LANCZOS), (x, y + lab))
                d.text((x + 6, y + lab + 6), f"frame {i}", fill=(255, 230, 120))
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / "rs6i_compare.png"
    img.save(p)
    return p


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--project", default="F:/loom2-projects/m6-acceptance")
    ap.add_argument("--timeout", type=float, default=1800)
    a = ap.parse_args()
    base = f"http://127.0.0.1:{a.port}"
    results: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, info: str = "") -> None:
        results.append((name, bool(ok), info))
        print(f"  [{'ok' if ok else 'FAIL'}] {name}{(' — ' + info) if info else ''}", flush=True)

    proj = call(base, "GET", "/project")
    if not proj.get("open") or not str(proj.get("path", "")).replace("\\", "/").lower().startswith(a.project.lower()):
        try:
            call(base, "POST", "/project/open", {"path": a.project})
        except Exception:
            call(base, "POST", "/project", {"path": a.project, "name": "M6 acceptance", "size_cap_gb": 50})
    call(base, "POST", "/queue/unpause")
    task = next(t for t in json.loads((BENCH / "tasks.json").read_text(encoding="utf-8"))["tasks"] if t["id"].startswith("01"))
    start = call(base, "POST", "/assets/import", {"paths": [str(BENCH / task["start"])]})["items"][0]
    rows: list[tuple[str, dict[int, Image.Image]]] = [("start frame (bench 01)", {0: Image.open(BENCH / task["start"]).convert("RGB")})]
    clips: dict[str, np.ndarray] = {}
    for name, over, (loras, split) in RUNS:
        rec = {"kind": "i2v", "model_id": "wan22-i2v-high-fp8", "start_asset": start["id"], "prompt_text": task["prompt"], "frames": 81, "fps": 16,
               "width": 832, "height": 480, "preset": "draft", "seeds": [SEED], **over}
        print(f"\n== {name} {over or '(the preset as shipped)'}", flush=True)
        pv = call(base, "POST", "/recipes/preview", {"recipe": rec})
        changed = [k for k in ("split", "cfg_low", "lora_high", "lora_low") if k in over]
        check(f"{name}: the preview names what was changed", ("changed" in pv["label"]) == bool(changed) and all(k in pv["label"] for k in changed), pv["label"])
        watch = VramWatch(base); watch.start()
        t0 = time.time()
        job = call(base, "POST", "/jobs", {"recipe": rec})["jobs"][0]
        j = wait_job(base, job["id"], a.timeout)
        watch.stop.set()
        wall = round(time.time() - t0, 1)
        ok = j["status"] == "done"
        check(f"{name}: job done", ok, f"{j.get('wall_s')} s engine wall · {wall} s total · lowest free VRAM {watch.min_free} GB" + ("" if ok else f" · {j.get('error')}"))
        row = {"when": time.strftime("%Y-%m-%d %H:%M:%S"), "label": name, "recipe": rec, "preview_label": pv["label"], "status": j["status"], "wall_s": j.get("wall_s"),
               "total_s": wall, "min_vram_free_gb": watch.min_free, "error": j.get("error")}
        if ok:
            cp = (j.get("result") or {}).get("compiled") or {}                       # the plan the graph was compiled from (queue.py: the summary)
            n_lora = int(bool(cp.get("lora_high"))) + int(bool(cp.get("lora_low")))
            check(f"{name}: the job ran {loras} Lightning LoRA(s), split at {split}", n_lora == loras and cp.get("split") == split,
                  f"steps {cp.get('steps')} · split {cp.get('split')} · CFG {cp.get('cfg_high')} / {cp.get('cfg_low')} · Lightning high {cp.get('lora_high')} low {cp.get('lora_low')}")
            row["compiled"] = cp
            cid = j["result"]["clip_id"]
            clip = call(base, "GET", f"/clips/{cid}")
            proxy = OUT / f"{name}_{cid}.mp4"
            OUT.mkdir(parents=True, exist_ok=True)
            proxy.write_bytes(call(base, "GET", f"/clips/{cid}/proxy.mp4", raw=True))
            arr = all_frames(proxy)
            check(f"{name}: clip decodes", arr.shape[0] == 81 and clip["frames"] == 81, f"{arr.shape[0]} frames · {clip['w']}×{clip['h']}")
            clips[name] = arr
            motion = float(np.abs(np.diff(arr, axis=0)).mean())
            row |= {"clip_id": cid, "motion": round(motion, 2)}
            if name != "preset" and "preset" in clips:
                diff = float(np.abs(arr - clips["preset"]).mean())
                row["diff_vs_preset"] = round(diff, 2)
                check(f"{name}: differs from the preset's clip", diff > 2.0, f"mean |Δ| {diff:.2f} levels vs the preset · frame-to-frame motion {motion:.2f} (preset {float(np.abs(np.diff(clips['preset'], axis=0)).mean()):.2f})")
            rows.append((f"{name} · {pv['label']} · {j.get('wall_s')} s", frames_of(proxy, PICKS)))
        with RESULTS.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    p = compare_sheet(rows)
    print(f"\n  sheet → {p}")
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\nRS6i acceptance: {passed}/{len(results)} checks passed · results in {RESULTS}")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
