"""D201 acceptance: Enhance words on the rig — LTX's prompt enhancer through loom2's own queue, against a running dev orchestrator with the real
engine (rule 10: every job takes its turn; nothing runs beside it).

1. The soak: bench i2v tasks 01–05, each enhanced twice (ten jobs, ten starts and stops of the enhancer's own plain-path engine, loom2's engine
   stopped for them). Each job finishes with text longer than the words, no paragraph written twice, the same text both times (near-greedy),
   and the queue never halts. Seconds per job recorded.
2. The clip: bench 05 made on LTX-2.3 at Draft with its plain words and with the enhanced words — loom2's engine comes back after the enhancer,
   and the words drive the clip; FaceSim of each clip to the start frame (advisory; E68h on LTX-2.5: 0.81 vs 0.75).
Results in engine/spikes/out/d201/ (results.jsonl, the texts, a sheet).

    LOOM2_TOKEN=devtoken python scripts/d201_acceptance.py --port 8766 [--project F:/loom2-projects/m6-acceptance] [--skip-clip]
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
OUT = REPO / "engine" / "spikes" / "out" / "d201"
RESULTS = OUT / "results.jsonl"
LTX = "ltx23-distilled-fp8"


def write(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with RESULTS.open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "when": time.strftime("%Y-%m-%d %H:%M:%S")}) + "\n")


def frames(proxy: Path) -> list[Image.Image]:
    with av.open(str(proxy)) as c:
        return [fr.to_image().convert("RGB") for fr in c.decode(video=0)]


def facesim(start: Path, clip: list[Image.Image], tag: str) -> float | None:
    sys.path.insert(0, str(REPO / "orchestrator"))
    sys.path.insert(0, str(REPO / "engine" / "spikes"))
    from e18_lipsync import largest_face  # noqa: E402
    from loom2.tools.facesim import FaceSim  # noqa: E402
    fs = FaceSim(Path("F:/loom2-models"))
    hero = largest_face(fs, start)
    vals = []
    for k, im in enumerate(clip[::12]):
        p = OUT / "score" / f"{tag}-{k}.png"
        p.parent.mkdir(parents=True, exist_ok=True)
        im.save(p)
        v = largest_face(fs, p)
        if hero is not None and v is not None:
            vals.append(fs.similarity(hero, v))
    return round(float(np.mean(vals)), 3) if vals else None


def sheet(rows: list[tuple[str, list[Image.Image]]], path: Path) -> None:
    tw, th, lab = 320, 180, 24
    n = max(len(r[1]) for r in rows)
    img = Image.new("RGB", (n * (tw + 6) + 6, len(rows) * (th + lab + 6) + 6), (28, 28, 28))
    d = ImageDraw.Draw(img)
    for r, (label, ims) in enumerate(rows):
        y = 6 + r * (th + lab + 6)
        d.text((10, y + 5), label, fill=(240, 240, 240))
        for k, im in enumerate(ims):
            img.paste(im.resize((tw, th), Image.LANCZOS), (6 + k * (tw + 6), y + lab))
    img.save(path)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--port", type=int, default=8766)
    ap.add_argument("--project", default="F:/loom2-projects/m6-acceptance")
    ap.add_argument("--rounds", type=int, default=2)
    ap.add_argument("--skip-clip", action="store_true")
    a = ap.parse_args()
    base = f"http://127.0.0.1:{a.port}"
    results: list[tuple[str, bool, str]] = []

    def check(name: str, ok: bool, info: str = "") -> bool:
        results.append((name, bool(ok), info))
        print(f"  [{'ok' if ok else 'FAIL'}] {name}{(' — ' + info) if info else ''}", flush=True)
        return bool(ok)

    proj = call(base, "GET", "/project")
    if not proj.get("open") or not str(proj.get("path", "")).replace("\\", "/").lower().startswith(a.project.lower()):
        try:
            call(base, "POST", "/project/open", {"path": a.project})
        except Exception:
            call(base, "POST", "/project", {"path": a.project, "name": "M6 acceptance", "size_cap_gb": 50})
    call(base, "POST", "/queue/unpause")
    caps = call(base, "GET", "/capabilities")
    enh = (caps["i2v"]["models"].get(LTX) or {}).get("recipes", {}).get("enhancer")
    tool = caps.get("tools", {}).get(enh or "", {})
    if not check("LTX names its enhancer and /capabilities lists it present", bool(enh) and tool.get("health") in ("present", "verified"), f"{enh} · {tool.get('health')}"):
        return 1
    tasks = {t["id"][:2]: t for t in json.loads((BENCH / "tasks.json").read_text(encoding="utf-8"))["tasks"]}
    starts = {k: call(base, "POST", "/assets/import", {"paths": [str(BENCH / t["start"])]})["items"][0]["id"] for k, t in tasks.items()}

    # 1. the soak — all submitted at once, the queue runs them one at a time
    print("\n== the soak", flush=True)
    jobs = []
    for r in range(a.rounds):
        for k in sorted(tasks):
            rec = {"kind": "enhance_words", "words": tasks[k]["prompt"], "asset_id": starts[k]}
            jobs.append((k, r, call(base, "POST", "/jobs", {"recipe": rec})["jobs"][0]["id"]))
    texts: dict[str, list[str]] = {}
    t0 = time.time()
    for k, r, jid in jobs:
        j = wait_job(base, jid, 900)
        res = j.get("result") or {}
        text = res.get("text") or ""
        head = text[:80]
        twice = len(head) >= 40 and text.find(head, 1) > 0
        ok = j["status"] == "done" and len(text.split()) > len(tasks[k]["prompt"].split()) and not twice
        check(f"bench {k} round {r + 1}: enhanced", ok, f"{res.get('words_in')} → {res.get('words_out')} words · {res.get('exec_s')} s generating · {j.get('wall_s')} s the job"
              + ("" if j["status"] == "done" else f" · {j.get('error')}"))
        texts.setdefault(k, []).append(text)
        write({"part": "soak", "task": k, "round": r + 1, "status": j["status"], "error": j.get("error"), "wall_s": j.get("wall_s"), "exec_s": res.get("exec_s"),
               "words_in": res.get("words_in"), "words_out": res.get("words_out"), "text": text})
        (OUT / f"enh_{k}_r{r + 1}.txt").write_text(f"IN: {tasks[k]['prompt']}\n\nOUT: {text}\n", encoding="utf-8")
    soak_s = round(time.time() - t0, 1)
    for k, ts in sorted(texts.items()):
        if len(ts) > 1:
            check(f"bench {k}: the same text both rounds", len(set(ts)) == 1)
    q = call(base, "GET", "/queue")
    check("the queue never halted", not q.get("halted") and not q.get("paused"), f"{len(jobs)} jobs in {soak_s} s")

    # 2. the clip — loom2's engine back after the enhancer; plain words against the enhanced words
    if not a.skip_clip and texts.get("05"):
        print("\n== the clip (bench 05, LTX-2.3 Draft)", flush=True)
        t5 = tasks["05"]
        rows: list[tuple[str, list[Image.Image]]] = [("bench 05 start frame", [Image.open(BENCH / t5["start"]).convert("RGB")])]
        for name, words in (("plain", t5["prompt"]), ("enhanced", texts["05"][0])):
            rec = {"kind": "i2v", "model_id": LTX, "start_asset": starts["05"], "prompt_text": words, "frames": 121, "fps": 24, "width": 1024, "height": 576,
                   "preset": "draft", "seeds": [SEED]}
            watch = VramWatch(base); watch.start()
            j = wait_job(base, call(base, "POST", "/jobs", {"recipe": rec})["jobs"][0]["id"], 1800)
            watch.stop.set()
            if not check(f"{name}: clip done", j["status"] == "done", f"{j.get('wall_s')} s · lowest free VRAM {watch.min_free} GB" + ("" if j["status"] == "done" else f" · {j.get('error')}")):
                continue
            cid = j["result"]["clip_id"]
            proxy = OUT / f"clip_{name}_{cid}.mp4"
            proxy.write_bytes(call(base, "GET", f"/clips/{cid}/proxy.mp4", raw=True))
            fr = frames(proxy)
            fs = facesim(BENCH / t5["start"], fr, name)
            check(f"{name}: FaceSim to the start frame (advisory)", True, f"{fs}")
            write({"part": "clip", "name": name, "wall_s": j.get("wall_s"), "facesim": fs, "frames": len(fr), "words": words})
            rows.append((f"{name} words · FaceSim {fs} · {j.get('wall_s')} s", [fr[i] for i in (0, 30, 60, 90, len(fr) - 1)]))
        sheet(rows, OUT / "d201_sheet.jpg")
        print(f"sheet → {OUT / 'd201_sheet.jpg'}")
    q = call(base, "GET", "/queue")
    check("the queue is not halted at the end", not q.get("halted"))
    bad = [r for r in results if not r[1]]
    print(f"\nD201 acceptance: {len(results) - len(bad)}/{len(results)} checks passed")
    return 0 if not bad else 1


if __name__ == "__main__":
    sys.exit(main())
