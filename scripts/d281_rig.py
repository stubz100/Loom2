"""D281 rig (proto04_world 06, D277 (2)): a place's skies made with World's own tools (frontend/e2e/rigs/d281.rig.ts) on the real engine — this
rig's orchestrator on the scratch copy, alone on the GPU, stopped on the first fault.

One place: a sky all round from words, put on as a dome; its ends' band painted again and put on; a wide sky from Make's framing on two image
models, each put on as a band; the place shown in a shot's Clay with the band, then with the dome.

Bars (set before the run):

- Every job ends without an error, and only the four asked for run.
- Seconds, cold model loads included: the sky all round ≤ 120, its ends ≤ 60, a wide one ≤ 180.
- Closes (the step across the ends over the usual step) ≤ 2.0 after the ends are painted.
- A wide sky is 1536×640 and its horizon lies between 0.65 and 0.85 of its height (the band is put on with 0.75).
- The scene that shows the place shows each sky put on it.
- Added after the first run, whose two wide skies missed the horizon asked (0.86 and 0.96): a band is put on within 0.02 of the horizon the picture
  itself has (`--again`: the first run's pictures, and the dome's ends painted once more with a band of 640 px, its edges over 128).
- By eye (the author's): a sky and no more, no break at the ends, the band's edges fading and its horizon on the scene's.

    orchestrator/.venv/Scripts/python.exe scripts/d281_rig.py --project <scratch project> --state <scratch state> [--again | --look]
    … --look     no job: the mended dome turned 0° and 180°, in World and in Clay (a turn past 90° was drawn as none until this run's find)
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
OUT = ROOT / "engine" / "spikes" / "out" / "d281"
LIMIT = {"dome": 120, "ends": 60, "wide": 180}
WORDS = "a wide evening sky over a bare moor, tall broken storm clouds lit orange from the low sun on one side, deep blue-grey on the other"
BAND = "the same evening sky running on, broken storm clouds, a bare level moor, a low straight horizon"
WIDE = "low grey rain clouds with a strip of pale light over the horizon, bare moorland far below"
MODELS = ["klein-9b", "zimage-bf16"]


def horizon(im: Image.Image) -> float:
    """Where the land begins, as a part of the height: per column the strongest smoothed step in lightness below the picture's middle, their median."""
    g = np.asarray(im.convert("L"), np.float32)
    h, k = g.shape[0], max(4, g.shape[0] // 40)
    c = np.cumsum(np.vstack([np.zeros((1, g.shape[1]), np.float32), g]), 0)
    rows = np.arange(h // 2, h - k)
    step = np.abs((c[rows + k] - c[rows]) - (c[rows] - c[rows - k])) / k
    return round(float(np.median(rows[step.argmax(0)])) / h, 3)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--again", action="store_true")
    ap.add_argument("--look", action="store_true")
    a = ap.parse_args()
    a.again = a.again or a.look
    sys.stdout.reconfigure(encoding="utf-8")
    from loom2 import panorama
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT) or port_busy(1420):
        raise SystemExit("the engine's, the orchestrator's or the preview's port is busy — one GPU job at a time (rule 10)")
    OUT.mkdir(parents=True, exist_ok=True)
    first = json.loads((OUT / "browser.json").read_text(encoding="utf-8")) if a.again else {}
    wider = json.loads((OUT / "again.json").read_text(encoding="utf-8"))["made"]["wider"] if a.look else None
    if not a.look:
        (OUT / ("again.json" if a.again else "browser.json")).unlink(missing_ok=True)
    results: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "failures": []}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            results["failures"].append(text)

    api = httpx.Client(base_url=f"http://127.0.0.1:{PORT}", headers={"X-Loom-Token": TOKEN}, timeout=120)
    log = (OUT / ("again.log" if a.again else "orchestrator.log")).open("w", encoding="utf-8")
    orch = subprocess.Popen([str(ROOT / "orchestrator" / ".venv" / "Scripts" / "python.exe"), "-m", "loom2.main", "--port", str(PORT), "--state", a.state, "--project", a.project],
                            cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN}, stdout=log, stderr=subprocess.STDOUT)
    try:
        for _ in range(120):
            try:
                api.get("/project").raise_for_status()
                break
            except Exception:  # noqa: BLE001
                time.sleep(1)
        stamp = time.strftime("%H%M")
        if a.again:
            pid = api.get(f"/assets/{first['made']['klein-9b']}").raise_for_status().json()["origin"]["ref"]
        else:
            pid = api.post("/story/profiles", json={"name": f"Moor sky {stamp}", "cls": "place", "appearance": "a bare moor"}).raise_for_status().json()["id"]
        shot = api.post("/story/flow/shots", json={"title": f"D281 rig {stamp}", "scene": "new"}).raise_for_status().json()["shot_id"]
        stage = api.get(f"/story/shots/{shot}").json()["versions"][0]["stage_id"]
        env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 0}), "RIG_OUT": str(OUT),
               "RIG_PLAN": json.dumps({"place": pid, "words": WORDS, "band": BAND, "wide": WIDE, "models": MODELS, "shot": shot, "stage": stage,
                                       "band_px": 640, "band_soft_px": 128, "dome": first.get("made", {}).get("dome"), "wider": wider, "wides": {m: first["made"][m] for m in MODELS} if a.again else {}})}
        t0 = time.time()
        pw = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "again.d281" if a.again else "rigs.d281"], cwd=str(ROOT / "frontend"), env=env, timeout=2400)
        results["browser_exit"], results["seconds"] = pw.returncode, round(time.time() - t0)
        check(pw.returncode == 0, f"the app was driven to its end ({results['seconds']} s)")
        jobs = api.get("/jobs").json()["items"]

        def pixels(aid: str) -> Image.Image:
            return Image.open(Path(a.project) / api.get(f"/assets/{aid}").json()["path"]).convert("RGB")
        if a.look:
            a0, a180 = (np.asarray(Image.open(OUT / f"again_clay_turned_{d}.png").convert("L"), np.float32)[216:380, 430:1300] for d in (0, 180))
            check(float(np.abs(a0 - a180).mean()) > 5, f"the turned dome shows its other side in the scene: {np.abs(a0 - a180).mean():.1f} levels")
            return 1 if results["failures"] else 0
        if a.again:
            after = json.loads((OUT / "again.json").read_text(encoding="utf-8")) if (OUT / "again.json").exists() else {"horizon": {}, "made": {}}
            results.update(after)
            for m in MODELS:
                has = horizon(pixels(first["made"][m]))
                check(abs(after["horizon"].get(m, 9) - has) <= 0.02, f"{m}: put on at {after['horizon'].get(m)}, its picture's horizon {has}")
            if after["made"].get("wider"):
                im = pixels(after["made"]["wider"])
                im.save(OUT / "wider.png")
                results["closes"] = round(float(panorama.closes(np.asarray(im))), 2)
                check(results["closes"] <= 2.0, f"the wider band's ends meet: {results['closes']}")
            return 1 if results["failures"] else 0
        tiles, results["steps"] = [], []
        mine = sorted((j for j in jobs if (j.get("origin") or {}).get("ref") == pid), key=lambda j: j["created_at"])
        for j in mine:
            rc, pay = j["recipe"], (j["origin"].get("payload") or {})
            name = "dome" if pay.get("step") == "sky" else "ends" if pay.get("step") == "seam" else rc.get("model_id")
            row = {"name": name, "status": j["status"], "wall_s": j["wall_s"], "model": rc.get("model_id"), "seeds": rc.get("seeds"), "error": j["error"]}
            results["steps"].append(row)
            limit = LIMIT.get(name, LIMIT["wide"])
            check(j["status"] == "done", f"{name}: {j['status']} in {j['wall_s']} s {j['error'] or ''}")
            check((j["wall_s"] or 0) <= limit, f"{name}: within {limit} s: {j['wall_s']}")
            aid = (j["result"].get("asset_ids") or [None])[0]
            if not aid:
                continue
            im = pixels(aid)
            im.save(OUT / f"{name}.png")
            row["size"] = list(im.size)
            if name in ("dome", "ends"):
                row["closes"] = round(float(panorama.closes(np.asarray(im))), 2)
                note = f"closes {row['closes']}"
            else:
                row["horizon"] = horizon(im)
                note = f"horizon {row['horizon']}"
                check(im.size == (1536, 640) and 0.65 <= row["horizon"] <= 0.85, f"{name}: a wide sky, its horizon where it is asked: {im.size} {note}")
            tiles.append((f"{name} · {j['wall_s']} s · {note}", im))
        check([s["name"] for s in results["steps"]] == ["dome", "ends", *MODELS], f"the jobs asked for and no other: {[s['name'] for s in results['steps']]}")
        ends = next((s for s in results["steps"] if s["name"] == "ends"), {})
        check(ends.get("closes", 99) <= 2.0, f"the dome's ends meet: {ends.get('closes')}")
        if tiles:
            W, y = 1400, 0
            rows = [(t, im.resize((W, round(W * im.height / im.width)))) for t, im in tiles]
            sheet = Image.new("RGB", (W, sum(im.height + 24 for _, im in rows)), (20, 20, 20))
            d2 = ImageDraw.Draw(sheet)
            for t, im in rows:
                d2.text((6, y + 6), t, fill=(230, 230, 230))
                sheet.paste(im, (0, y + 24))
                y += im.height + 24
            sheet.save(OUT / "sheet.jpg", quality=88)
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
        (OUT / ("look_results.json" if a.look else "again_results.json" if a.again else "results.json")).write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"{len(results['failures'])} failure(s)", flush=True)
    return 0 if not results["failures"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
