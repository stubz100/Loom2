"""Spike E73 (2026-11-19, the author's ask after PO5b's rig): Followed shot 2's plate changes three times — its LTX clip runs through three
key pictures (frames 0, 80, 160) that were each generated on their own from that frame's clay (D184's hybrid), so the street, its shops and
the two passers-by are re-invented at every key. Two remedies, compared on a copy of the walk project (one GPU job at a time):

  O  the original plate (clp_5f35dc61) as it is
  K  keys from the first — the stage shots at 80 and 160 again (the same clay, words and seeds) with frame 0's picture as reference image 2
     ("the same street"), then the same LTX-2.3 clip (start, depth guide, beats at full strength) through the new keys
  P  projected and filled (PF1, D135) — frame 0's picture cast along the path by Stage, the keyframes' unseen pixels filled by Klein; the
     passers-by are painted into that picture, so they are projected with it (they cannot walk)

Recorded: time and VRAM per job, the keys, the plates side by side at 0 / 40 / 80 / 120 / 160 and as one video (O | K | P).

    orchestrator/.venv/Scripts/python.exe engine/spikes/e73_plate_keys.py copy     # the walk project copied (no GPU)
    orchestrator/.venv/Scripts/python.exe engine/spikes/e73_plate_keys.py keys     # K (GPU: 2 stills + 1 clip)
    orchestrator/.venv/Scripts/python.exe engine/spikes/e73_plate_keys.py pf1      # P (Vite on 1420, a visible Edge; GPU: the Fills)
    orchestrator/.venv/Scripts/python.exe engine/spikes/e73_plate_keys.py sheet    # the comparison (no GPU)
Outputs under engine/spikes/out/e73/ (git-ignored).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
import e28_props as P  # noqa: E402

OUT = ROOT / "engine" / "spikes" / "out" / "e73"
SRC = Path("F:/loom2-projects/_final-walk")
PROJ = OUT / "proj"
FID = "fin_3dfcdecf"
START = "ast_352f9c52"
KEY_JOBS = {80: "job_7512c941", 160: "job_12e40fd5"}
CLIP_JOB = "job_2498bf2f"
ORIGINAL_CLIP = "clp_5f35dc61"
NOTE = ("the same street from where the camera stood at the start: image 1 is further along this street — keep its shops, shop fronts, "
        "awnings, signs, houses, colours and light exactly as image 2 shows them")
PF1_PROMPT = ("Cobbled street: a narrow cobblestone street in an old European town, gently curving, lined on both sides with small storefronts, "
              "striped awnings, painted wooden shop signs, lit shop windows; three-storey plastered houses above the shops, shutters, iron balconies; "
              "late afternoon sun, long soft shadows, muted warm colours")


def log(m: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {m}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def record(row: dict) -> None:
    with (OUT / "results.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


class Vram(threading.Thread):
    def __init__(self) -> None:
        super().__init__(daemon=True)
        self.stop, self.peak = threading.Event(), 0.0

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                with urllib.request.urlopen("http://127.0.0.1:8188/system_stats", timeout=5) as r:
                    d = json.loads(r.read())["devices"][0]
                self.peak = max(self.peak, (d["vram_total"] - d["vram_free"]) / 2**30)
            except Exception:
                pass
            self.stop.wait(2.0)


def run_job(recipe: dict, what: str) -> dict:
    v = Vram(); v.start()
    t0 = time.time()
    jid = P.api("POST", "/jobs", {"recipe": recipe})["jobs"][0]["id"]
    j = P.wait_job(jid, timeout=3600)
    v.stop.set()
    s = round(time.time() - t0, 1)
    row = {"what": what, "job": jid, "status": j["status"], "s": s, "vram_peak_gb": round(v.peak, 2), "error": j.get("error")}
    record(row); log(f"{what}: {row}")
    if j["status"] != "done":
        txt = json.dumps(j.get("log_tail") or []) + str(j.get("error"))
        if any(m in txt for m in ("hipError", "AcceleratorError", "launch failure", "aimdo", "device lost")):
            log("a GPU fault — stopping, nothing more is sent")
        raise RuntimeError(f"{what} failed: {j.get('error')}")
    return j


def copy() -> None:
    if PROJ.exists():
        log(f"{PROJ} exists — kept"); return
    t0 = time.time()
    shutil.copytree(SRC, PROJ, ignore=shutil.ignore_patterns("_temp"))
    log(f"copied the walk project in {time.time() - t0:.0f} s")


def originals() -> dict:
    q = json.loads((PROJ / "jobs" / "queue.json").read_text(encoding="utf-8"))
    return {j["id"]: j for j in q["jobs"]}


def keys() -> None:
    jobs = originals()
    P.OUT = OUT
    app = P.App(PROJ)
    state = {}
    try:
        beats = []
        for frame, jid in KEY_JOBS.items():
            rec = dict(jobs[jid]["recipe"])
            seed = jobs[jid].get("seed")
            rec["refs"] = [*rec.get("refs", []), {"asset_id": START, "note": NOTE}]
            if seed is not None:
                rec["seeds"] = [int(seed)]
            j = run_job(rec, f"K key {frame} (stage shot + frame 0 as image 2)")
            aid = ((j.get("result") or {}).get("asset_ids") or [None])[0]
            if not aid:
                raise RuntimeError(f"key {frame}: the job made no picture")
            log(f"key {frame}: {aid}")
            state[f"key_{frame}"] = aid
            beats.append({"frame": frame, "asset_id": aid, "strength": 1.0})
        clip = dict(jobs[CLIP_JOB]["recipe"])
        clip["beats"] = beats
        if jobs[CLIP_JOB].get("seed") is not None:
            clip["seeds"] = [int(jobs[CLIP_JOB]["seed"])]
        j = run_job(clip, "K clip (LTX-2.3 through the new keys)")
        res = j.get("result") or {}
        state["clip"] = res.get("clip_id")
        state["clip_job"] = j["id"]
        state["result"] = res
        (OUT / "keys.json").write_text(json.dumps(state, indent=1), encoding="utf-8")
        log(f"K done: {state}")
    finally:
        app.close()


def pf1() -> None:
    P.OUT = OUT
    app = P.App(PROJ)
    try:
        f = P.api("GET", f"/finals/{FID}")
        if next(x for x in f["layers"] if x["id"] == "plate")["method"] != "filled":     # a resumed run keeps the keyframes made
            f = P.api("PUT", f"/finals/{FID}/layers/plate/method", {"method": "filled", "prompt_text": PF1_PROMPT})
            P.api("PUT", f"/finals/{FID}/layers/plate/heal", {"heal": False})
        v = Vram(); v.start()
        t0 = time.time()
        r = subprocess.run(["node", str(ROOT / "engine" / "spikes" / "e73_pf1_browser.cjs"), f["stage_id"], FID, f["shot_id"]], cwd=str(ROOT / "frontend"), capture_output=True, text=True,
                           encoding="utf-8", env={**os.environ, "NODE_PATH": str(ROOT / "frontend" / "node_modules")}, timeout=4000)
        v.stop.set()
        (OUT / "pf1_browser.log").write_text(r.stderr, encoding="utf-8")
        if r.returncode != 0:
            raise RuntimeError(r.stderr[-2000:])
        f = P.api("GET", f"/finals/{FID}")
        plate = next(x for x in f["layers"] if x["id"] == "plate")
        keys_ = [{"frame": k["frame"], "filled": k.get("filled"), "job": k.get("job_id")} for k in plate.get("keys") or []]
        row = {"what": "P projected and filled", "s": round(time.time() - t0), "vram_peak_gb": round(v.peak, 2), "status": plate["status"], "keys": keys_,
               "frames_done": plate.get("frames_done"), "browser": json.loads(r.stdout.strip().splitlines()[-1])}
        record(row); log(f"P: {row}")
    finally:
        app.close()


def video_frames(path: Path) -> list[Image.Image]:
    import av
    with av.open(str(path)) as c:
        return [fr.to_image().convert("RGB") for fr in c.decode(video=0)]


def sheet() -> None:
    import av
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    W, H = 848, 480
    o = [im.resize((W, H)) for im in video_frames(PROJ / "clips" / ORIGINAL_CLIP / "proxy.mp4")]
    st = json.loads((OUT / "keys.json").read_text(encoding="utf-8")) if (OUT / "keys.json").is_file() else {}
    k = [im.resize((W, H)) for im in video_frames(PROJ / "clips" / st["clip"] / "proxy.mp4")] if st.get("clip") else []
    pd = FinalStore(Workspace(PROJ)).frames_dir(FID, "plate")
    pf = [Image.open(p).convert("RGB").resize((W, H)) for p in sorted(pd.glob("*.png"))] if pd.is_dir() else []
    rows = [("O · the original (three keys made apart)", o), ("K · keys from the first", k), ("P · projected and filled (PF1)", pf)]
    rows = [(n, fr) for n, fr in rows if fr]
    pick = [0, 40, 80, 120, 160]
    tw, th = 424, 240
    sh = Image.new("RGB", (tw * len(pick), (th + 22) * len(rows)), (18, 18, 20))
    d = ImageDraw.Draw(sh)
    for r_, (name, fr) in enumerate(rows):
        for c_, i in enumerate(pick):
            sh.paste(fr[min(i, len(fr) - 1)].resize((tw, th)), (c_ * tw, r_ * (th + 22) + 22))
        d.text((6, r_ * (th + 22) + 5), f"{name} — frames {', '.join(map(str, pick))}", fill=(235, 235, 235))
    sh.save(OUT / "sheet.jpg", quality=88)
    n = min(len(fr) for _, fr in rows)
    with av.open(str(OUT / "e73_plates.mp4"), "w") as c:
        s = c.add_stream("libx264", rate=16)
        s.width, s.height, s.pix_fmt = W, H * len(rows), "yuv420p"
        s.options = {"crf": "18"}
        for i in range(n):
            im = Image.new("RGB", (W, H * len(rows)))
            for r_, (name, fr) in enumerate(rows):
                im.paste(fr[i], (0, r_ * H))
                ImageDraw.Draw(im).text((8, r_ * H + 6), name, fill=(255, 230, 120))
            for p in s.encode(av.VideoFrame.from_image(im)):
                c.mux(p)
        for p in s.encode():
            c.mux(p)
    # how steady each plate is: the median and the worst change frame to frame (a re-invented street moves more than the camera does)
    for name, fr in rows:
        a = [np.asarray(x.resize((212, 120)), np.float32) for x in fr]
        dd = [float(np.abs(a[i + 1] - a[i]).mean()) for i in range(len(a) - 1)]
        record({"what": f"steadiness {name}", "median": round(float(np.median(dd)), 2), "p95": round(float(np.percentile(dd, 95)), 2), "max": round(max(dd), 2)})
    log(f"sheet → {OUT / 'sheet.jpg'}, video → {OUT / 'e73_plates.mp4'}")


if __name__ == "__main__":
    step = sys.argv[1] if len(sys.argv) > 1 else ""
    {"copy": copy, "keys": keys, "pf1": pf1, "sheet": sheet}[step]()
