"""D198 acceptance: Wan 2.2's LoRA slots on the rig, against a running dev orchestrator with the real engine.

The PhysAlign pair (yrlyrl/wan2.2-i2v-a14b-physalign-lora, Apache-2.0; renamed to ComfyUI's Wan keys by scripts/wan_lora_convert.py) under
loras/d198/: GET /loras offers both for Wan 2.2; the preview names the slots; bench task 02 (the walk toward the camera, 832×480 × 81 @ 16) at one
seed without and with the pair — high file on the high expert, low on the low — one after the other (rule 10); the engine's log shows no
"lora key not loaded" while the LoRA clip ran; the clips differ; LTX refuses a slot (422, no job). A frame sheet lands in
engine/spikes/out/d198/.

    LOOM2_TOKEN=devtoken python scripts/d198_acceptance.py --port 8766 [--state .loom2_state] [--strength 1.0]
"""
from __future__ import annotations

import argparse
import json
import sys
import time
import urllib.error
from pathlib import Path

import numpy as np

sys.path.insert(0, str(Path(__file__).resolve().parent))
from m6_acceptance import BENCH, SEED, VramWatch, call, wait_job  # noqa: E402
from rs6i_acceptance import all_frames, frames_of  # noqa: E402

from PIL import Image, ImageDraw  # noqa: E402

REPO = Path(__file__).resolve().parents[1]
OUT = REPO / "engine" / "spikes" / "out" / "d198"
RESULTS = OUT / "d198_results.jsonl"
HIGH, LOW = "file:d198/physalign-high-comfy.safetensors", "file:d198/physalign-low-comfy.safetensors"
PICKS = [0, 27, 54, 80]


def sheet(rows: list[tuple[str, dict[int, Image.Image]]]) -> Path:
    tw, th, lab = 384, 222, 26
    img = Image.new("RGB", (len(PICKS) * (tw + 6) + 6, len(rows) * (th + lab + 6) + 6), (28, 28, 28))
    d = ImageDraw.Draw(img)
    for r, (label, fr) in enumerate(rows):
        y = 6 + r * (th + lab + 6)
        d.text((10, y + 6), label, fill=(240, 240, 240))
        for k, i in enumerate(PICKS):
            if i in fr:
                x = 6 + k * (tw + 6)
                img.paste(fr[i].resize((tw, th), Image.LANCZOS), (x, y + lab))
                d.text((x + 6, y + lab + 6), f"frame {i}", fill=(255, 230, 120))
    OUT.mkdir(parents=True, exist_ok=True)
    p = OUT / "d198_compare.png"
    img.save(p)
    return p


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--project", default="F:/loom2-projects/m6-acceptance")
    ap.add_argument("--state", default=str(REPO / ".loom2_state"))
    ap.add_argument("--strength", type=float, default=1.0)
    ap.add_argument("--task", default="02")
    ap.add_argument("--timeout", type=float, default=1800)
    a = ap.parse_args()
    base = f"http://127.0.0.1:{a.port}"
    results: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, info: str = "") -> None:
        results.append((name, bool(ok), info))
        print(f"  [{'ok' if ok else 'FAIL'}] {name}{(' — ' + info) if info else ''}", flush=True)

    proj = call(base, "GET", "/project")
    if not proj.get("open") or not str(proj.get("path", "")).replace("\\", "/").lower().startswith(a.project.lower()):
        call(base, "POST", "/project/open", {"path": a.project})
    call(base, "POST", "/queue/unpause")
    model = "wan22-i2v-high-fp8"
    offered = {o["id"]: o for o in call(base, "GET", f"/loras?model_id={model}")["items"]}
    check("GET /loras offers the pair for Wan 2.2", all(offered.get(x, {}).get("fits") for x in (HIGH, LOW)), ", ".join(x for x in (HIGH, LOW) if x in offered))
    task = next(t for t in json.loads((BENCH / "tasks.json").read_text(encoding="utf-8"))["tasks"] if t["id"].startswith(a.task))
    start = call(base, "POST", "/assets/import", {"paths": [str(BENCH / task["start"])]})["items"][0]
    base_rec = {"kind": "i2v", "model_id": model, "start_asset": start["id"], "prompt_text": task["prompt"], "frames": 81, "fps": 16, "width": 832, "height": 480,
                "preset": "draft", "seeds": [SEED]}
    slots = [{"model_id": HIGH, "strength": a.strength, "expert": "high"}, {"model_id": LOW, "strength": a.strength, "expert": "low"}]
    # LTX refuses a slot (T8: never ignored), no job
    try:
        call(base, "POST", "/recipes/preview", {"recipe": {**base_rec, "model_id": "ltx23-distilled-fp8", "frames": 121, "fps": 24, "width": 1024, "height": 576, "loras": slots[:1]}})
        check("LTX refuses a LoRA slot", False, "the preview answered")
    except urllib.error.HTTPError as e:
        check("LTX refuses a LoRA slot", e.code == 422, f"{e.code} {e.read().decode()[:140]}")
    def engine_log() -> Path | None:                                     # the supervisor's own log, one per engine start (state/logs/engine-*.log)
        logs = sorted((Path(a.state) / "logs").glob("engine-*.log"))
        return logs[-1] if logs else None
    rows: list[tuple[str, dict[int, Image.Image]]] = [(f"start frame (bench {task['id'][:2]})", {0: Image.open(BENCH / task["start"]).convert("RGB")})]
    clips: dict[str, np.ndarray] = {}
    for name, rec in (("without", base_rec), ("with the pair", {**base_rec, "loras": slots})):
        print(f"\n== {name}", flush=True)
        pv = call(base, "POST", "/recipes/preview", {"recipe": rec})
        if name != "without":
            check(f"{name}: the preview names the slots", pv["label"].endswith("· 2 LoRA"), pv["label"])
        log = engine_log()
        mark = log.stat().st_size if log else 0
        watch = VramWatch(base); watch.start()
        t0 = time.time()
        job = call(base, "POST", "/jobs", {"recipe": rec})["jobs"][0]
        j = wait_job(base, job["id"], a.timeout)
        watch.stop.set()
        ok = j["status"] == "done"
        check(f"{name}: job done", ok, f"{j.get('wall_s')} s engine wall · {round(time.time() - t0, 1)} s total · lowest free VRAM {watch.min_free} GB" + ("" if ok else f" · {j.get('error')}"))
        row = {"when": time.strftime("%Y-%m-%d %H:%M:%S"), "label": name, "recipe": rec, "status": j["status"], "wall_s": j.get("wall_s"), "min_vram_free_gb": watch.min_free}
        if ok:
            cp = (j.get("result") or {}).get("compiled") or {}
            if name != "without":
                got = [(x.get("lora_name"), x.get("expert")) for x in cp.get("loras", [])]
                check(f"{name}: the job ran each file on its expert", [e for _, e in got] == ["high", "low"], str(got))
                now = engine_log()                                       # the engine may have started with this job: then its whole log
                text = (now.read_bytes()[mark if now == log else 0:].decode("utf-8", "replace")) if now else ""
                missed, ran = text.count("lora key not loaded"), text.count("Prompt executed")
                check(f"{name}: every LoRA key loaded", now is not None and ran >= 1 and missed == 0,
                      f"{missed} 'lora key not loaded' lines while the job ran ({ran} prompt executed in {now.name if now else 'no engine log'})")
            cid = j["result"]["clip_id"]
            proxy = OUT / f"{name.replace(' ', '_')}_{cid}.mp4"
            OUT.mkdir(parents=True, exist_ok=True)
            proxy.write_bytes(call(base, "GET", f"/clips/{cid}/proxy.mp4", raw=True))
            arr = all_frames(proxy)
            clips[name] = arr
            motion = float(np.abs(np.diff(arr, axis=0)).mean())
            row |= {"clip_id": cid, "motion": round(motion, 2)}
            if name != "without" and "without" in clips:
                diff = float(np.abs(arr - clips["without"]).mean())
                row["diff"] = round(diff, 2)
                check(f"{name}: differs from the clip without", diff > 1.0, f"mean |Δ| {diff:.2f} levels · frame-to-frame motion {motion:.2f} (without {float(np.abs(np.diff(clips['without'], axis=0)).mean()):.2f})")
            rows.append((f"{name} · {pv['label']} · {j.get('wall_s')} s", frames_of(proxy, PICKS)))
        with RESULTS.open("a", encoding="utf-8") as f:
            f.write(json.dumps(row, ensure_ascii=False) + "\n")
    print(f"\n  sheet → {sheet(rows)}")
    passed = sum(1 for _, ok, _ in results if ok)
    print(f"\nD198 acceptance: {passed}/{len(results)} checks passed · results in {RESULTS}")
    return 0 if passed == len(results) else 1


if __name__ == "__main__":
    sys.exit(main())
