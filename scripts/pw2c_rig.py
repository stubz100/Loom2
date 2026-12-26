"""PW2c rig (proto04_world 06, D273): blocks' faces painted from words by Fill, through the app (frontend/e2e/rigs/pw2c.rig.ts) on the real
engine — this rig's orchestrator on the scratch copy, alone on the GPU, stopped on the first fault.

Bars (set before the run):

- Every face: painted, its picture the size of its texels, its job without an error; the scene saved with it.
- The wall: what the cast reached is the cast's own (a mean difference under 3 of 255, 24 px away from the paint); what it did not is painted.
- Looks, by eye: each face reads as its words, flat and filling its face; the wall's paint continues the photograph.

    orchestrator/.venv/Scripts/python.exe scripts/pw2c_rig.py --project <scratch project> --state <scratch state>
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from pathlib import Path

import httpx
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts")]
PORT, TOKEN = 8799, "devtoken"
OUT = ROOT / "engine" / "spikes" / "out" / "pw2c"


def block(oid: str, name: str, pos: list[float], size: list[float], colour: int) -> dict:
    return {"id": oid, "kind": "prop", "name": name, "transform": {"pos": pos, "rot": [0, 0, 0], "scale": size}, "colour_id": colour}


BLOCKS = [block("obj_wall", "Wall", [0, 0, -7], [16, 3.5, 0.2], 1), block("obj_ground", "Lot", [0, -0.05, -3.5], [8, 0.05, 6], 2),
          block("obj_seat", "Seat", [-1.4, 0.42, -2.2], [1.6, 0.08, 0.5], 3), block("obj_shelf", "Shelf", [1.5, 0, -3.4], [1.8, 2.0, 0.4], 4)]
FACES = [{"id": "obj_seat", "face": "top", "words": "weathered oak planks, lengthwise"}, {"id": "obj_ground", "face": "top", "words": "dark asphalt with white painted parking lines"},
         {"id": "obj_shelf", "face": "front", "words": "a wooden bookshelf packed with old book spines"}]
WALL = {"id": "obj_wall", "words": "an old red brick wall"}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--photo", default=str(OUT / "photo.png"))
    ap.add_argument("--only", help="one face again, as obj_ground.top (the wall and its cast left out)")
    a = ap.parse_args()
    faces = [f for f in FACES if not a.only or f"{f['id']}.{f['face']}" == a.only]
    wall = None if a.only else WALL
    sys.stdout.reconfigure(encoding="utf-8")
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT) or port_busy(1420):
        raise SystemExit("the engine's, the orchestrator's or the preview's port is busy — one GPU job at a time (rule 10)")
    OUT.mkdir(parents=True, exist_ok=True)
    results: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "failures": [], "faces": {}}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            results["failures"].append(text)

    api = httpx.Client(base_url=f"http://127.0.0.1:{PORT}", headers={"X-Loom-Token": TOKEN}, timeout=120)
    log = (OUT / "orchestrator.log").open("w", encoding="utf-8")
    orch = subprocess.Popen([str(ROOT / "orchestrator" / ".venv" / "Scripts" / "python.exe"), "-m", "loom2.main", "--port", str(PORT), "--state", a.state, "--project", a.project],
                            cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN}, stdout=log, stderr=subprocess.STDOUT)
    try:
        for _ in range(120):
            try:
                api.get("/project").raise_for_status()
                break
            except Exception:  # noqa: BLE001
                time.sleep(1)
        photo = api.post("/assets/import", json={"paths": [a.photo]}).raise_for_status().json()["items"][0]["id"]
        shot = api.post("/story/flow/shots", json={"title": f"PW2c rig {time.strftime('%H%M')}", "scene": "new"}).raise_for_status().json()["shot_id"]
        sid = api.get(f"/story/shots/{shot}").json()["versions"][0]["stage_id"]
        st = api.get(f"/stages/{sid}").json()
        st["objects"] = BLOCKS
        st["cameras"][0].update({"pos": [0, 1.7, 3.2], "target": [0, 1.1, -4], "focal_mm": 28})
        api.put(f"/stages/{sid}", json=st).raise_for_status()
        env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 0}), "RIG_OUT": str(OUT), "RIG_STAGE": sid,
               "RIG_PLAN": json.dumps({"shot": shot, "photo": photo, "faces": faces, "wall": wall})}
        t0 = time.time()
        pw = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "pw2c"], cwd=str(ROOT / "frontend"), env=env, timeout=3000)
        results["browser_exit"], results["seconds"] = pw.returncode, round(time.time() - t0)
        br = json.loads((OUT / "browser.json").read_text(encoding="utf-8")) if (OUT / "browser.json").is_file() else {}
        jobs = {j["id"]: j for j in api.get("/jobs").json()["items"]}

        def pixels(aid: str) -> Image.Image:
            rec = api.get(f"/assets/{aid}").json()
            return Image.open(Path(a.project) / rec["path"]).convert("RGB")
        tiles = []
        sizes = {b["id"]: b["transform"]["scale"] for b in BLOCKS}
        for f in [*([{**wall, "face": "front"}] if wall else []), *faces]:
            key = f"{f['id']}.{f['face']}"
            got = (br.get("times") or {}).get(key) or {}
            if got.get("kind") != "painted" or not got.get("asset_id"):
                check(False, f"{key}: not painted ({got})")
                continue
            rec = api.get(f"/assets/{got['asset_id']}").json()
            job = jobs.get(rec["job_id"], {})
            im = pixels(got["asset_id"])
            w, h, d = sizes[f["id"]]
            fw, fh = (w, d) if f["face"] == "top" else (w, h)
            tx = rec["params"]["texel_m"]
            check(abs(im.width - fw / tx) <= 1 and abs(im.height - fh / tx) <= 1 and job.get("status") == "done", f"{key}: {im.width}×{im.height} at {tx * 100:g} cm, {job.get('wall_s')} s, {job.get('error') or 'no error'}")
            results["faces"][key] = {"words": f["words"], "px": [im.width, im.height], "wall_s": job.get("wall_s"), "prompt": (job.get("recipe") or {}).get("prompt_text"), "asset": got["asset_id"]}
            tiles.append((f"{key} — {f['words']} ({job.get('wall_s')} s)", im))
            if f["id"] == "obj_wall" and br.get("cast"):
                cast = np.asarray(pixels(br["cast"]).resize(im.size), np.int16)
                bare = np.abs(cast - 0x9A).max(-1) <= 2                              # the bake's clay where the picture does not reach
                grown = np.asarray(Image.fromarray((bare * 255).astype(np.uint8)).resize(im.size)).copy() > 0
                from loom2.place_sets import _grow
                keep = ~_grow(grown, 24)
                diff = np.abs(np.asarray(im, np.int16) - cast).mean(-1)
                results["wall"] = {"kept_share": round(float(keep.mean()), 3), "kept_diff": round(float(diff[keep].mean()), 2), "painted_diff": round(float(diff[bare].mean()), 1), "bare_share": round(float(bare.mean()), 3)}
                check(keep.mean() > 0.2 and diff[keep].mean() < 3, f"the wall keeps the cast: {results['wall']}")
                check(bare.mean() > 0.1 and diff[bare].mean() > 10, "the wall is painted where the cast did not reach")
        check(sum("painted" in x.values() for _, x in br.get("saved") or []) == len(faces) + bool(wall), f"saved with the scene: {br.get('saved')}")
        if tiles:
            W = 900
            rows = [(t, im.resize((W, max(40, round(im.height * W / im.width))))) for t, im in tiles]
            sheet = Image.new("RGB", (W, sum(im.height + 24 for _, im in rows)), (20, 20, 20))
            d2, y = ImageDraw.Draw(sheet), 0
            for t, im in rows:
                d2.text((6, y + 5), t, fill=(230, 230, 230))
                sheet.paste(im, (0, y + 24))
                y += im.height + 24
            sheet.save(OUT / ("sheet_only.jpg" if a.only else "sheet.jpg"), quality=90)
    finally:
        try:
            api.post("/engine/stop")
        except Exception:  # noqa: BLE001
            pass
        try:
            orch.terminate()
            orch.wait(timeout=30)
        except Exception:  # noqa: BLE001
            orch.kill()
        log.close()
        (OUT / ("results_only.json" if a.only else "results.json")).write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"{len(results['failures'])} failure(s)", flush=True)
    return 0 if not results["failures"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
