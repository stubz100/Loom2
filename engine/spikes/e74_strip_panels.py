"""Spike E74 (2026-11-20, the author's idea after E73): the plate's key pictures made together, as one comic strip, so they are one place.

E73 found the cause of Followed shot 2's changing street: the scene's street (a built set, 30 m) ends 1 m behind Nora, the camera starts 5 m
from that end wall (frame 0's clay is a grey wall), and every key picture was invented on its own. Here, on a fresh copy of the walk project:

  1  the street lengthened to 60 m (its end 20 m further away; the whole camera path inside it) — the scene fixed, nothing else changed
  B  the product's own way on the fixed scene: Make the final shot… in place, Make the plate ▶ (D184: Klein stills at 0, 80, 160 made apart,
     LTX-2.3 through them on the bare set's depth, the passers-by on the plate)
  S  the strip: the plate's clay at frames 0, 53, 107, 160 tiled 2×2 (white gutters) as one stage shot — one Klein generation for all four —
     cut back into four keys, then the same LTX clip from panel 0 through 53, 107, 160 (S1 at the keys' full strength, S2 at 0.6)

Recorded: time and VRAM per job; the clay, the keys and the plates side by side at 0 / 40 / 80 / 120 / 160 and as one video (O | B | S1 | S2,
O = the plate as it was); how much each plate changes frame to frame.

    orchestrator/.venv/Scripts/python.exe engine/spikes/e74_strip_panels.py copy     # copy + lengthen (no GPU)
    orchestrator/.venv/Scripts/python.exe engine/spikes/e74_strip_panels.py base     # B (Vite on 1420, a visible Edge; GPU: 3 stills + 1 clip)
    orchestrator/.venv/Scripts/python.exe engine/spikes/e74_strip_panels.py strip    # S1, S2 (GPU: 1 still + 2 clips)
    orchestrator/.venv/Scripts/python.exe engine/spikes/e74_strip_panels.py sheet    # the comparison (no GPU)
Outputs under engine/spikes/out/e74/ (git-ignored).
"""
from __future__ import annotations

import json
import os
import shutil
import subprocess
import sys
import time
from pathlib import Path

import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[2]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
import e28_props as P  # noqa: E402
from e73_plate_keys import Vram, video_frames  # noqa: E402

sys.stdout.reconfigure(encoding="utf-8")

OUT = ROOT / "engine" / "spikes" / "out" / "e74"
SRC = Path("F:/loom2-projects/_final-walk")
PROJ = OUT / "proj"
SHOT, STAGE, SET_PROFILE = "sht_9c8ebc78", "stg_387698e9", "prf_fb4f5959"
ORIGINAL_CLIP = "clp_5f35dc61"
LENGTH = 60.0
PANELS = [0, 53, 107, 160]
GUTTER = 32
STRIP_WORDS = ("Image 1 is four views of this one shot in a 2×2 grid, the camera moving back along the street from the top left view to the "
               "bottom right one. Render all four as the same street at the same moment of the day: the same shops, shop fronts, awnings, signs, "
               "houses, colours and light, and the same people where the clay shows them; keep the white lines between the four views.")


def log(m: str) -> None:
    line = f"{time.strftime('%Y-%m-%d %H:%M:%S')} {m}"
    print(line, flush=True)
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "run.log").open("a", encoding="utf-8") as f:
        f.write(line + "\n")


def record(row: dict) -> None:
    OUT.mkdir(parents=True, exist_ok=True)
    with (OUT / "results.jsonl").open("a", encoding="utf-8") as f:
        f.write(json.dumps({**row, "stamp": time.strftime("%Y-%m-%d %H:%M")}) + "\n")


def state() -> dict:
    p = OUT / "state.json"
    return json.loads(p.read_text(encoding="utf-8")) if p.is_file() else {}


def save(s: dict) -> None:
    (OUT / "state.json").write_text(json.dumps(s, indent=1), encoding="utf-8")


def run_job(recipe: dict, what: str) -> dict:
    v = Vram(); v.start()
    t0 = time.time()
    jid = P.api("POST", "/jobs", {"recipe": recipe})["jobs"][0]["id"]
    j = P.wait_job(jid, timeout=3600)
    v.stop.set()
    row = {"what": what, "job": jid, "status": j["status"], "s": round(time.time() - t0, 1), "vram_peak_gb": round(v.peak, 2), "error": j.get("error")}
    record(row); log(f"{what}: {row}")
    if j["status"] != "done":
        raise RuntimeError(f"{what} failed: {j.get('error')} — stopping (one GPU job at a time; check the engine log before anything else)")
    return j


def copy() -> None:
    if PROJ.exists():
        log(f"{PROJ} exists — kept")
    else:
        shutil.copytree(SRC, PROJ, ignore=shutil.ignore_patterns("_temp"))
    p = PROJ / "story" / "profiles" / f"{SET_PROFILE}.json"
    d = json.loads(p.read_text(encoding="utf-8"))
    for v in d["versions"]:
        if v.get("place_set"):
            log(f"{d['name']} {v['id']}: length {v['place_set']['sizes']['length']} → {LENGTH} m")
            v["place_set"]["sizes"]["length"] = LENGTH
    p.write_text(json.dumps(d, indent=1, ensure_ascii=False), encoding="utf-8")


def plate_of(fid: str) -> dict:
    return next(x for x in P.api("GET", f"/finals/{fid}")["layers"] if x["id"] == "plate")


def base() -> None:
    P.OUT = OUT
    app = P.App(PROJ)
    s = state()
    try:
        v = Vram(); v.start()
        t0 = time.time()
        r = subprocess.run(["node", str(ROOT / "engine" / "spikes" / "e74_browser.cjs"), SHOT, STAGE], cwd=str(ROOT / "frontend"), capture_output=True, text=True,
                           encoding="utf-8", env={**os.environ, "NODE_PATH": str(ROOT / "frontend" / "node_modules")}, timeout=1800)
        (OUT / "browser.log").write_text(r.stderr, encoding="utf-8")
        if r.returncode != 0:
            raise RuntimeError(r.stderr[-2000:])
        out = json.loads(r.stdout.strip().splitlines()[-1])
        fid = s["final_id"] = out["final_id"]
        save(s)
        log(f"made again in place: {out}")
        while True:                                                              # the still, the keys, the clip — the product's chain
            pl = plate_of(fid)
            if pl["status"] in ("done", "failed") or pl.get("clip_id"):
                break
            if P.api("GET", "/queue").get("paused"):
                raise RuntimeError("the queue paused (a fault?) — stopping")
            time.sleep(5)
        v.stop.set()
        jobs = {j["id"]: j for j in P.api("GET", "/jobs")["items"]}
        mine = [jobs[j] for j in pl.get("job_ids") or [] if j in jobs]
        row = {"what": "B the product's plate on the fixed scene", "status": pl["status"], "s": round(time.time() - t0), "vram_peak_gb": round(v.peak, 2), "clip": pl.get("clip_id"),
               "still": pl.get("still_asset_id"), "beats": pl.get("beats"), "jobs": [(j["id"], j["kind"], j["status"], j.get("wall_s")) for j in mine], "error": pl.get("error")}
        record(row); log(f"B: {row}")
        s.update(b_clip=pl.get("clip_id"), b_still=pl.get("still_asset_id"), b_beats=pl.get("beats"),
                 b_still_job=next((j["id"] for j in mine if j["kind"] == "stage_shot"), None), b_clip_job=next((j["id"] for j in mine if j["kind"] == "i2v"), None))
        save(s)
        if pl["status"] == "failed":
            raise RuntimeError(f"the plate failed: {pl.get('error')}")
    finally:
        app.close()


def clay_frames(fid: str) -> list[Path]:
    from loom2.finals import FinalStore
    from loom2.workspace import Workspace
    return sorted(FinalStore(Workspace(PROJ)).pass_dir(fid, "plate", "clay").glob("*.png"))


def import_files(paths: list[Path]) -> list[str]:
    return [a["id"] for a in P.api("POST", "/assets/import", {"paths": [str(p) for p in paths], "suite": "stage"})["items"]]


def strip() -> None:
    P.OUT = OUT
    s = state()
    fid = s["final_id"]
    clay = clay_frames(fid)
    pw, ph = 1024, 576
    grid = Image.new("RGB", (2 * pw + GUTTER, 2 * ph + GUTTER), (255, 255, 255))
    for k, fr in enumerate(PANELS):
        with Image.open(clay[fr]) as im:
            grid.paste(im.convert("RGB").resize((pw, ph), Image.LANCZOS), ((k % 2) * (pw + GUTTER), (k // 2) * (ph + GUTTER)))
    (OUT / "work").mkdir(parents=True, exist_ok=True)
    grid.save(OUT / "work" / "clay_grid.png")
    app = P.App(PROJ)
    try:
        jobs = {j["id"]: j for j in P.api("GET", "/jobs")["items"]}
        still = dict(jobs[s["b_still_job"]]["recipe"])
        clip = dict(jobs[s["b_clip_job"]]["recipe"])
        gid = import_files([OUT / "work" / "clay_grid.png"])[0]
        rec = {**still, "passes": {"clay": gid}, "width": grid.width, "height": grid.height, "prompt_text": (STRIP_WORDS + " " + still.get("prompt_text", "")).strip(),
               "frame": None, "seeds": [int(jobs[s["b_still_job"]].get("seed") or 0)]}
        j = run_job(rec, "S strip: one stage shot of the 2×2 clay grid")
        aid = j["result"]["asset_ids"][0]
        src = next(p for p in (PROJ / "assets").rglob(f"{aid}.*") if p.suffix != ".json")
        with Image.open(src) as im:
            g = im.convert("RGB")
        sx, sy = g.width / grid.width, g.height / grid.height
        paths = []
        for k, fr in enumerate(PANELS):
            x0, y0 = (k % 2) * (pw + GUTTER) * sx, (k // 2) * (ph + GUTTER) * sy
            p = OUT / "work" / f"panel_{fr:03d}.png"
            g.crop((round(x0), round(y0), round(x0 + pw * sx), round(y0 + ph * sy))).resize((pw, ph), Image.LANCZOS).save(p)
            paths.append(p)
        panels = import_files(paths)
        s["s_grid"], s["s_panels"] = aid, dict(zip(map(str, PANELS), panels))
        save(s)
        for name, strength in (("S1", 1.0), ("S2", 0.6)):
            rc = {**clip, "start_asset": panels[0], "beats": [{"frame": fr, "asset_id": a, "strength": strength} for fr, a in zip(PANELS[1:], panels[1:])],
                  "seeds": [int(jobs[s["b_clip_job"]].get("seed") or 0)]}
            j = run_job(rc, f"{name} clip: LTX-2.3 from panel 0 through the strip's keys at {strength}")
            s[f"{name.lower()}_clip"] = j["result"]["clip_id"]
            save(s)
    finally:
        app.close()


def sheet() -> None:
    import av
    s = state()
    W, H = 848, 480
    rows = [("O · as it was (the street ends behind Nora; keys made apart)", ORIGINAL_CLIP), ("B · the street lengthened; keys made apart (the product)", s.get("b_clip")),
            ("S1 · the street lengthened; keys from one strip, full strength", s.get("s1_clip")), ("S2 · … the strip's keys at 0.6", s.get("s2_clip"))]
    rows = [(n, [im.resize((W, H)) for im in video_frames(PROJ / "clips" / c / "proxy.mp4")]) for n, c in rows if c]
    clay = [Image.open(p).convert("RGB").resize((W, H)) for p in clay_frames(s["final_id"])]
    pick = [0, 40, 80, 120, 160]
    tw, th = 424, 240
    allrows = [("the plate's clay on the lengthened street", clay)] + rows
    sh = Image.new("RGB", (tw * len(pick), (th + 22) * len(allrows)), (18, 18, 20))
    d = ImageDraw.Draw(sh)
    for r_, (name, fr) in enumerate(allrows):
        for c_, i in enumerate(pick):
            sh.paste(fr[min(i, len(fr) - 1)].resize((tw, th)), (c_ * tw, r_ * (th + 22) + 22))
        d.text((6, r_ * (th + 22) + 5), f"{name} — frames {', '.join(map(str, pick))}", fill=(235, 235, 235))
    sh.save(OUT / "sheet.jpg", quality=88)
    if s.get("s_grid"):
        src = next(p for p in (PROJ / "assets").rglob(f"{s['s_grid']}.*") if p.suffix != ".json")
        Image.open(src).convert("RGB").save(OUT / "strip_still.jpg", quality=88)
    n = min(len(fr) for _, fr in rows)
    with av.open(str(OUT / "e74_plates.mp4"), "w") as c:
        st = c.add_stream("libx264", rate=16)
        cols = 2
        st.width, st.height, st.pix_fmt = W * cols, H * ((len(rows) + 1) // cols), "yuv420p"
        st.options = {"crf": "18"}
        for i in range(n):
            im = Image.new("RGB", (st.width, st.height))
            for r_, (name, fr) in enumerate(rows):
                im.paste(fr[i], ((r_ % cols) * W, (r_ // cols) * H))
                ImageDraw.Draw(im).text(((r_ % cols) * W + 8, (r_ // cols) * H + 6), name, fill=(255, 230, 120))
            for p in st.encode(av.VideoFrame.from_image(im)):
                c.mux(p)
        for p in st.encode():
            c.mux(p)
    for name, fr in rows:
        a = [np.asarray(x.resize((212, 120)), np.float32) for x in fr]
        dd = [float(np.abs(a[i + 1] - a[i]).mean()) for i in range(len(a) - 1)]
        record({"what": f"steadiness {name}", "median": round(float(np.median(dd)), 2), "p95": round(float(np.percentile(dd, 95)), 2), "max": round(max(dd), 2)})
    log(f"sheet and video written under {OUT}")


if __name__ == "__main__":
    {"copy": copy, "base": base, "strip": strip, "sheet": sheet}[sys.argv[1]]()
