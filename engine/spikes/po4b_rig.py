"""PO4b (D224; proto02 08 §7.20): the rig — Widen over everything below on the card, one GPU job, on a copy of the FB4 rig's project (Followed
shot 2's Post, 161 frames at 1216×704). The sides even at +25 % (152 px left and right, 88 px up and down): a 1520×880 canvas, VACE at
832×480 in three pieces of 81 frames.

  run    (GPU)   the Widen step from the stack's top layer down; the first failure stops; VRAM sampled every 2 s; the step's layer placed
  sheet  (no GPU) the step's frames (the grown canvas, the frame's edge drawn) at 0 / 4.5 / 9.5 s; the seam (the picture's edge band against
                  the room just beyond it, and against the picture just inside it); the composition's frame against the one before (must match)

    orchestrator/.venv/Scripts/python.exe engine/spikes/po4b_rig.py run|sheet
Outputs under engine/spikes/out/po4b/ (git-ignored)."""
from __future__ import annotations

import io
import json
import os
import shutil
import sys
import threading
import time
import urllib.request
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

SP = ROOT / "engine" / "spikes" / "out"
FB4 = SP / "fb4"
OUT = SP / "po4b"
PROJ = OUT / "proj"
FID = "fin_3dfcdecf"
SIDES = [152, 88, 152, 88]
WORDS = "the same street continuing on both sides, the sky above, the pavement below"
LINK = {".png", ".mp4", ".exr", ".wav", ".jpg", ".jpeg", ".webp", ".safetensors"}


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def copy_project() -> None:
    if PROJ.exists():
        shutil.rmtree(PROJ)
    for src in (FB4 / "proj").rglob("*"):
        to = PROJ / src.relative_to(FB4 / "proj")
        if src.is_dir():
            to.mkdir(parents=True, exist_ok=True)
            continue
        to.parent.mkdir(parents=True, exist_ok=True)
        if src.suffix.lower() in LINK:
            os.link(src, to)
        else:
            shutil.copy2(src, to)


class VramWatch(threading.Thread):
    def __init__(self) -> None:
        super().__init__(daemon=True)
        self.samples: list[tuple[float, float]] = []
        self.stop = threading.Event()

    def run(self) -> None:
        while not self.stop.is_set():
            try:
                with urllib.request.urlopen("http://127.0.0.1:8188/system_stats", timeout=5) as r:
                    d = (json.loads(r.read()).get("devices") or [{}])[0]
                if d.get("vram_total") and d.get("vram_free") is not None:
                    self.samples.append((time.time(), (d["vram_total"] - d["vram_free"]) / 2**30))
            except Exception:
                pass
            self.stop.wait(2.0)


def cmd_run() -> None:
    import e28_props as P
    OUT.mkdir(parents=True, exist_ok=True)
    log("copying the FB4 rig's project (pictures linked) …")
    copy_project()
    P.OUT = OUT
    made: dict = {"final": FID, "sides": SIDES}

    def save() -> None:
        (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")

    app = P.App(PROJ)
    watch = VramWatch()
    watch.start()
    try:
        c = P.api("GET", f"/finals/{FID}/composition")
        layers = P.api("GET", f"/finals/{FID}/composition/layers")["items"]
        ours = {cl["layer"]: cl["id"] for cl in c["layers"]}                 # the Post's own layers (not a laid line's audio)
        top = min((l for l in layers if l["id"] in ours), key=lambda l: l["index"])
        point = ours[top["id"]]
        made["before"] = {"point": point, "top": top["name"]}
        (OUT / "before.png").write_bytes(P.api("GET", f"/finals/{FID}/composition/frame?t={80 / 16}&side=0", raw=True))
        log(f"Widen from {top['name']} ({point}) down, sides {SIDES} …")
        t0 = time.time()
        jid = P.api("POST", f"/finals/{FID}/layers/{point}/pass", {"preset": "widen", "scope": "below", "widen": SIDES, "words": WORDS})["job_id"]
        j = P.wait_job(jid, timeout=3600)
        made["job"] = {"id": jid, "status": j["status"], "wall_s": j.get("wall_s"), "s": round(time.time() - t0, 1), "error": j.get("error"), "log": j.get("log_tail", [])[-4:]}
        save()
        if j["status"] != "done":
            raise RuntimeError(f"Widen {jid} {j['status']}: {j.get('error')} — stopping (one GPU job at a time)")
        log(f"done in {made['job']['s']} s (wall {j.get('wall_s')})")
        P.api("POST", f"/finals/{FID}/composition/sync")
        c = P.api("GET", f"/finals/{FID}/composition")
        pid = next(p["id"] for p in P.api("GET", f"/finals/{FID}")["processing"] if p["preset"] == "widen" and p["job_id"] == jid)
        lid = c["processing"][pid]
        props = {p["path"]: p["value"] for p in P.api("GET", f"/finals/{FID}/composition/layers/{lid}")["properties"]}
        made["step"] = {"pid": pid, "layer": lid, "anchor": props.get("transform/anchor"), "position": props.get("transform/position")}
        (OUT / "after.png").write_bytes(P.api("GET", f"/finals/{FID}/composition/frame?t={80 / 16}&side=0", raw=True))
        log(f"step {pid} as layer {lid}: anchor {made['step']['anchor']}, position {made['step']['position']}")
        save()
    finally:
        watch.stop.set()
        made["vram"] = watch.samples
        made["vram_peak_gb"] = round(max((v for _, v in watch.samples), default=0.0), 2)
        save()
        app.close()


def cmd_sheet() -> None:
    made = json.loads((OUT / "made.json").read_text(encoding="utf-8"))
    pid = made["step"]["pid"]
    frames = sorted((PROJ / "finals" / FID / "processing" / pid / "frames").glob("*.png"))
    l, t, r, b = SIDES
    rows, seams = [], []
    for k in (0, 72, 152):
        im = Image.open(frames[k]).convert("RGB")
        a = np.asarray(im, dtype=np.float32)
        W, H = im.width - l - r, im.height - t - b
        band = 6
        # the seam: across the picture's left and right edges, the step between the last picture column and the first room column,
        # against the same step one band further in (the picture's own texture)
        for x_in, x_out in ((l, l - 1), (l + W - 1, l + W)):
            edge = np.abs(a[t:t + H, x_in] - a[t:t + H, x_out]).mean()
            inner = np.abs(a[t:t + H, x_in + (band if x_in == l else -band)] - a[t:t + H, x_in + (band + 1 if x_in == l else -band - 1)]).mean()
            seams.append((k, round(float(edge), 1), round(float(inner), 1)))
        d = ImageDraw.Draw(im)
        d.rectangle((l, t, l + W - 1, t + H - 1), outline=(255, 160, 40), width=3)
        rows.append(im.resize((im.width // 2, im.height // 2)))
    sheet = Image.new("RGB", (rows[0].width, sum(x.height for x in rows) + 10 * (len(rows) - 1)), (20, 20, 20))
    y = 0
    for x in rows:
        sheet.paste(x, (0, y)); y += x.height + 10
    sheet.save(OUT / "po4b_sheet.jpg", quality=88)
    bef = np.asarray(Image.open(OUT / "before.png").convert("RGB"), dtype=np.int16)
    aft = np.asarray(Image.open(OUT / "after.png").convert("RGB"), dtype=np.int16)
    same = round(float(np.abs(bef - aft).mean()), 2) if bef.shape == aft.shape else None
    made["sheet"] = {"seams": seams, "frame_vs_before": same}
    (OUT / "made.json").write_text(json.dumps(made, indent=1), encoding="utf-8")
    print("seams (frame, |picture edge − room| levels, the picture's own step inside):", seams)
    print("the composition's frame against the one before (levels):", same)
    print(OUT / "po4b_sheet.jpg")


if __name__ == "__main__":
    {"run": cmd_run, "sheet": cmd_sheet}[sys.argv[1]]()
