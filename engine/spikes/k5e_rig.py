"""K5e (proto03 15): the sketch layer's rig — a shot boarded with strokes only (no figures, no set), drawn through the product with the
mouse, its sketch pass read by Redraw on the GPU (D212: Klein 9B), then its clip. One GPU job at a time (rule 10): the browser draws on
SwiftShader (the CPU), the engine on 8188 runs the two jobs in turn.

  run    (GPU)    a fresh project on a private orchestrator (8792) with the engine, the e2e build served on 1420; the driver
                  (frontend/e2e/spikes/k5e.run.mjs, headless Edge) opens the shot's Clay, looks through its camera, draws E81's board with the
                  mouse (the street, the shop fronts, three stick figures — the same strokes, wobbled the same way), makes Draft's *From a
                  sketch*, writes the words into the still and the clip, renders the stale; the jobs' times and VRAM, the still and the
                  clip's frames kept
  sheet  (no GPU) the sketch pass · the still · three frames of the clip

    orchestrator/.venv/Scripts/python.exe engine/spikes/k5e_rig.py run|sheet
Outputs under engine/spikes/out/k5e/ (git-ignored)."""
from __future__ import annotations

import json
import os
import random
import shutil
import subprocess
import sys
import threading
import time
import urllib.request
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

OUT = ROOT / "engine" / "spikes" / "out" / "k5e"
PROJ = OUT / "proj"
FRONT = ROOT / "frontend"
WORDS = ("A cobbled street of old shops in soft morning light; three people walk towards the camera: an old man reading a newspaper, a young "
         "woman in a long green coat, an old woman in a red coat.")
CLIP_WORDS = ("Three people walk slowly towards the camera along a cobbled street of old shops in soft morning light: an old man reading a "
              "newspaper, a young woman in a long green coat, an old woman in a red coat. The camera holds still.")


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "log.txt").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def board_strokes() -> list[list[list[float]]]:
    """E81's board as the mouse will draw it: each stroke's points (wobbled as E81 wobbled them, seed 7) in 0–1 of the frame."""
    import e81_scribble as E

    class Pen:                                                          # E81's drawing calls, kept as polylines instead of pixels
        def __init__(self) -> None:
            self.lines: list[list[tuple[float, float]]] = []

        def line(self, pts, **_kw) -> None:
            self.lines.append(list(pts))

    pen = Pen()
    real = E.ImageDraw.Draw
    E.ImageDraw.Draw = lambda im: pen                                    # board() draws through the pen
    try:
        E.board()
    finally:
        E.ImageDraw.Draw = real
    clamp = lambda t: min(0.995, max(0.005, t))                         # a wobbled end inside the frame: the press stays on the viewport  # noqa: E731
    return [[[round(clamp(x / E.W), 4), round(clamp(y / E.H), 4)] for x, y in ln] for ln in pen.lines]


class JobVram(threading.Thread):
    """The engine's VRAM in use (system_stats, every second) kept per running job — the device's, the browser draws on the CPU."""
    def __init__(self, P) -> None:
        super().__init__(daemon=True)
        self.P, self.stop, self.peak = P, threading.Event(), {}

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                running = [x["id"] for x in self.P.api("GET", "/jobs")["items"] if x["status"] == "running"]
                with urllib.request.urlopen("http://127.0.0.1:8188/system_stats", timeout=5) as r:
                    d = json.loads(r.read())["devices"][0]
                used = (d["vram_total"] - d["vram_free"]) / 2**30
                for jid in running:
                    self.peak[jid] = round(max(self.peak.get(jid, 0.0), used), 2)
            except Exception:
                pass
            self.stop.wait(1.0)


def port_busy(port: int) -> bool:
    from m1_acceptance import port_busy as busy
    return busy(port)


def cmd_run() -> None:
    import e28_props as P
    for port, what in ((8188, "the engine"), (8792, "the rig's orchestrator"), (1420, "the app's origin (a dev server or the author's app)")):
        if port_busy(port):
            raise SystemExit(f"port {port} is busy — {what}; one GPU job at a time, and 1420 is the only origin the orchestrator allows")
    OUT.mkdir(parents=True, exist_ok=True)
    if PROJ.exists():
        shutil.rmtree(PROJ)
    strokes = board_strokes()
    (OUT / "strokes.json").write_text(json.dumps(strokes), encoding="utf-8")
    log(f"run: {len(strokes)} strokes of E81's board")
    npx = "npx.cmd" if os.name == "nt" else "npx"
    subprocess.run([("npm.cmd" if os.name == "nt" else "npm"), "run", "build:e2e"], cwd=FRONT, check=True, stdout=subprocess.DEVNULL)
    preview = subprocess.Popen([npx, "vite", "preview", "--outDir", "dist-e2e", "--host", "127.0.0.1", "--port", "1420", "--strictPort"], cwd=FRONT,
                               stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)
    P.OUT = OUT
    app = None
    try:
        t0 = time.time()
        while time.time() - t0 < 60:
            try:
                urllib.request.urlopen("http://127.0.0.1:1420/", timeout=2); break
            except Exception:
                time.sleep(0.5)
        app = P.App(PROJ)
        made = P.api("POST", "/story/flow/shots", {"title": "Board", "scene": "new"})
        shot = made["shot_id"]
        v = P.api("GET", f"/story/shots/{shot}")["versions"][0]
        st = P.api("GET", f"/stages/{v['stage_id']}")
        log(f"run: shot {shot}, scene {st['id']} — objects {[o.get('kind') for o in st['objects']]}, cameras {[c['id'] for c in st['cameras']]}")
        env = {**os.environ, "K5E_PORT": str(P.PORT), "K5E_TOKEN": P.TOKEN, "K5E_SHOT": shot, "K5E_STAGE": st["id"], "K5E_OUT": str(OUT),
               "K5E_WORDS": WORDS, "K5E_CLIP_WORDS": CLIP_WORDS}
        t1 = time.time()
        vram = JobVram(P)
        vram.start()
        try:
            r = subprocess.run(["node", "e2e/spikes/k5e.run.mjs"], cwd=FRONT, env=env)
        finally:
            vram.stop.set()
        log(f"run: the driver ended ({r.returncode}) after {time.time() - t1:.0f} s")
        if r.returncode:
            raise SystemExit("the driver failed — see the log")
        drv = json.loads((OUT / "driver.json").read_text(encoding="utf-8"))
        g = P.api("GET", f"/graphs/{drv['graph']}")
        by = {n["id"]: n for n in g["nodes"]}
        res: dict = {"shot": shot, "stage": st["id"], "graph": drv["graph"], "strokes": len(strokes), "driver": drv}
        for nid in ("still", "clip"):
            take = by[nid]["takes"][-1]
            jid = take["job_ids"][0]
            j = P.api("GET", f"/jobs/{jid}")
            res[nid] = {"job": jid, "kind": j["recipe"]["kind"], "model_id": j["recipe"].get("model_id"), "seconds": take.get("seconds"),
                        "vram_peak_gb": vram.peak.get(jid), "seed": take.get("seed"), "size": [j["recipe"].get("width"), j["recipe"].get("height")],
                        "prompt": j["recipe"].get("prompt_text"), "refs": [x.get("asset_id") for x in j["recipe"].get("refs") or []]}
            out = take["outputs"]["out"]
            if nid == "still":
                shutil.copyfile(PROJ / out["paths"][0], OUT / "still.png")
            else:
                ps = out["paths"]
                for k, i in (("first", 0), ("mid", len(ps) // 2), ("last", len(ps) - 1)):
                    shutil.copyfile(PROJ / ps[i], OUT / f"clip_{k}.png")
                res[nid]["frames"] = len(ps)
                if out.get("asset_id"):
                    a = P.api("GET", f"/assets/{out['asset_id']}")
                    shutil.copyfile(PROJ / a["path"], OUT / "clip.mp4")
            log(f"run: {nid} {res[nid]}")
        sp = by["sketch_pass"]["props"]["asset_id"]
        shutil.copyfile(PROJ / P.api("GET", f"/assets/{sp}")["path"], OUT / "sketch_pass.png")
        res["sketch_pass"] = sp
        res["image1_is_the_sketch"] = res["still"]["refs"][:1] == [sp]
        (OUT / "results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    finally:
        if app is not None:
            app.close()
        subprocess.run(["taskkill", "/F", "/T", "/PID", str(preview.pid)], stdout=subprocess.DEVNULL, stderr=subprocess.DEVNULL)   # the tree first: npx's node child holds 1420
        preview.kill()
    cmd_sheet()


def cmd_sheet() -> None:
    from PIL import Image, ImageDraw
    tiles = [("the sketch pass (drawn with the mouse)", "sketch_pass.png"), ("the still (Klein 9B)", "still.png"),
             ("the clip · first", "clip_first.png"), ("the clip · middle", "clip_mid.png"), ("the clip · last", "clip_last.png")]
    w, h = 640, 360
    sheet = Image.new("RGB", (w * 3, (h + 24) * 2), (24, 24, 24))
    d = ImageDraw.Draw(sheet)
    for i, (label, name) in enumerate(tiles):
        p = OUT / name
        if not p.is_file():
            continue
        x, y = (i % 3) * w, (i // 3) * (h + 24)
        sheet.paste(Image.open(p).convert("RGB").resize((w, h)), (x, y + 24))
        d.text((x + 8, y + 6), label, fill=(230, 230, 230))
    sheet.save(OUT / "k5e_sheet.png")
    log(f"sheet: {OUT / 'k5e_sheet.png'}")


if __name__ == "__main__":
    {"run": cmd_run, "sheet": cmd_sheet}[sys.argv[1]]()
