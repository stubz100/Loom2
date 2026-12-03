"""K8e (D216, proto03 18 §4.2): the late entrant on the GPU — E76c's two passers-by (the camera pulls back past them: the woman comes into
view at frame 82, the man at 113 of 161) performed again through the product's route, now from their first frame in view.

On the K7d rig's copy of Followed (E76c's final `fin_0c88ffa2`), its files first copied for real (they were hard-linked to E76's, and a
layer's guide is re-encoded in place). Each passer's layer: *perform* (`POST /finals/{fid}/layers/{lid}/run`), its batches and matte on the
engine one job at a time; the time and the VRAM of each job; a sheet of each layer before (E76c's: the reference picture standing in the
frame) and after, at frames around its start and later.

    orchestrator/.venv/Scripts/python.exe engine/spikes/k8e_rig.py run [layer ids] | sheet
Ports 8188 and 8792 must be free. Outputs under engine/spikes/out/k8e/ (git-ignored)."""
from __future__ import annotations

import json
import os
import shutil
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
sys.stdout.reconfigure(encoding="utf-8")

OUT = ROOT / "engine" / "spikes" / "out" / "k8e"
PROJ = ROOT / "engine" / "spikes" / "out" / "k7d" / "proj"
FID = "fin_0c88ffa2"
PASSERS = {"fig_sacw1gbj": "Woman with shopping", "fig_uzxq4e4m": "Man with a newspaper"}
SHOW = (0.35, 0.5, 0.75, 1.0)                                      # where the sheet looks: fractions of the frames from the layer's start


def log(s: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {s}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "log.txt").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def unlink_final() -> None:
    """The final's files as files of their own (a hard link's inode is E76's)."""
    d = PROJ / "finals" / FID
    n = 0
    for p in d.rglob("*"):
        if p.is_file() and os.stat(p).st_nlink > 1:
            tmp = p.with_name(p.name + ".own")
            shutil.copy2(p, tmp)
            os.replace(tmp, p)
            n += 1
    log(f"unlinked {n} files of {FID}")


def keep_before() -> None:
    for lid in PASSERS:
        src = PROJ / "finals" / FID / lid / "frames"
        dst = OUT / "before" / lid
        if src.is_dir() and not dst.is_dir():
            shutil.copytree(src, dst)


def cmd_run() -> None:
    import e28_props as P
    from k5e_rig import JobVram, port_busy
    for port, what in ((8188, "the engine"), (8792, "the rig's orchestrator")):
        if port_busy(port):
            raise SystemExit(f"port {port} is busy — {what}; one GPU job at a time")
    OUT.mkdir(parents=True, exist_ok=True)
    unlink_final()
    keep_before()
    P.OUT = OUT
    app = P.App(PROJ)
    vram = JobVram(P)
    vram.start()
    res: dict = json.loads((OUT / "results.json").read_text(encoding="utf-8")) if (OUT / "results.json").is_file() else {}
    only = sys.argv[2:] or list(PASSERS)
    try:
        for lid, name in ((k, v) for k, v in PASSERS.items() if k in only):
            t0 = time.time()
            r = P.api("POST", f"/finals/{FID}/layers/{lid}/run", {})
            log(f"{name}: queued — start {r['start']}, {r['batches']} batch(es), placed {r['placed']}, window ×{r.get('window')}")
            while True:
                time.sleep(5)
                lay = next(x for x in P.api("GET", f"/finals/{FID}")["layers"] if x["id"] == lid)
                live = [j for j in P.api("GET", "/jobs")["items"] if j["id"] in (lay.get("job_ids") or []) and j["status"] in ("queued", "running", "preparing")]
                if lay["status"] in ("done", "failed") and not live:
                    break
                if time.time() - t0 > 3600:
                    raise SystemExit(f"{name}: not done in an hour")
            jobs = [j for j in P.api("GET", "/jobs")["items"] if j["id"] in (lay.get("job_ids") or [])]
            res[lid] = {"name": name, "start": r["start"], "batches": r["batches"], "placed": r["placed"], "status": lay["status"], "error": lay.get("error"),
                        "s": round(time.time() - t0, 1), "jobs": [{"id": j["id"], "kind": j["recipe"]["kind"], "status": j["status"], "wall_s": j.get("wall_s"),
                                                                   "vram_peak_gb": vram.peak.get(j["id"])} for j in jobs]}
            log(f"{name}: {json.dumps(res[lid])}")
            (OUT / "results.json").write_text(json.dumps(res, indent=1), encoding="utf-8")
    finally:
        vram.stop.set()
        app.close()
    cmd_sheet()


def cmd_sheet() -> None:
    from PIL import Image, ImageDraw
    res = json.loads((OUT / "results.json").read_text(encoding="utf-8"))
    w, h = 424, 240
    rows = [(lid, k) for lid in PASSERS for k in ("before", "after")]
    sheet = Image.new("RGB", (190 + 5 * (w + 6), len(rows) * (h + 6) + 30), (24, 24, 24))
    d = ImageDraw.Draw(sheet)
    final = json.loads((PROJ / "finals" / FID / "final.json").read_text(encoding="utf-8"))
    n = final["frames"]
    for r, (lid, k) in enumerate(rows):
        start = res[lid]["start"]
        picks = [max(0, start - 1)] + [min(n - 1, start + round((n - 1 - start) * t)) for t in SHOW]
        src = OUT / "before" / lid if k == "before" else PROJ / "finals" / FID / lid / "frames"
        d.text((8, 30 + r * (h + 6) + h // 2), f"{PASSERS[lid]}\n{k}", fill=(225, 225, 225))
        for c, i in enumerate(picks):
            p = src / f"{i:04d}.png"
            if p.is_file():
                sheet.paste(Image.open(p).convert("RGB").resize((w, h)), (190 + c * (w + 6), 30 + r * (h + 6)))
            if r % 2 == 0:
                d.text((190 + c * (w + 6) + 4, 8 + r * (h + 6)), f"frame {i}{' (before its start)' if c == 0 else ''}", fill=(225, 225, 225))
    sheet.save(OUT / "k8e_sheet.png")
    log(f"sheet: {OUT / 'k8e_sheet.png'}")


if __name__ == "__main__":
    {"run": cmd_run, "sheet": cmd_sheet}[sys.argv[1]]()
