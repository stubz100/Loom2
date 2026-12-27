"""D279 rig (proto04_world 06, D277): a place all round made with World's own tools (frontend/e2e/rigs/d279.rig.ts) on the real engine — this
rig's orchestrator on the scratch copy, alone on the GPU, stopped on the first fault.

Two places: a bookshop from words (4 steps), its ends' band painted again; an alley round a photograph (its lens read by its button, 20 steps),
its ends' band painted again. Each picture's depth read, the surface stood, looked round in 3D; the bookshop then shown in a shot's Clay.

Bars (set before the run, from E-W1's measures):

- Every step's job ends without an error; none starts another's.
- Seconds, warm: words and band ≤ 60, round a photograph ≤ 240, depth ≤ 120.
- Closes (the step across the ends over the usual step) ≤ 2.0 after its band is painted.
- The photograph is kept: found again where it was laid in, correlation ≥ 0.90.
- The ground under the camera is flat to 5 cm (median); the surface of the picture kept stands in the place, and a scene shows it.
- By eye (the author's): the same place all round, no break at the ends, nothing torn from the middle.

    orchestrator/.venv/Scripts/python.exe scripts/d279_rig.py --project <scratch project> --state <scratch state>
    … --scene <place id>      a place made before, only shown in a shot's Clay (no job; its pictures in out/d279/scene)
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
OUT = ROOT / "engine" / "spikes" / "out" / "d279"
LIMIT = {"words": 60, "seam": 60, "around": 240, "depth": 120, "lens": 120}
PLACES = [
    {"key": "bookshop", "photo": None, "words": "the inside of an old second-hand bookshop, tall dark wooden shelves full of books along every wall, a reading table with a brass lamp, "
     "a worn wooden floor, a window onto the street, warm afternoon light, no people", "band": "a wall of tall dark wooden shelves full of old books, the shelves running on unbroken, a worn wooden floor"},
    {"key": "alley", "photo": str(ROOT / "bench" / "sets" / "street.jpg"), "words": "a narrow old town alley, stone house walls on both sides, a cobbled ground, daylight, no people",
     "band": "the alley running on, stone house walls on both sides, a cobbled ground"},
]


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--scene")
    a = ap.parse_args()
    global OUT
    if a.scene:
        OUT = OUT / "scene"
    sys.stdout.reconfigure(encoding="utf-8")
    from loom2 import panorama
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT) or port_busy(1420):
        raise SystemExit("the engine's, the orchestrator's or the preview's port is busy — one GPU job at a time (rule 10)")
    OUT.mkdir(parents=True, exist_ok=True)
    (OUT / "browser.json").unlink(missing_ok=True)
    results: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "failures": [], "places": {}}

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
        stamp, plan = time.strftime("%H%M"), []
        for x in PLACES if not a.scene else []:
            pid = api.post("/story/profiles", json={"name": f"{x['key'].title()} all round {stamp}", "cls": "place"}).raise_for_status().json()["id"]
            photo = api.post("/assets/import", json={"paths": [x["photo"]]}).raise_for_status().json()["items"][0]["id"] if x["photo"] else None
            if photo:
                api.put(f"/story/profiles/{pid}/versions/v1/panorama", json={"photo_asset_id": photo}).raise_for_status()
            plan.append({"key": x["key"], "id": pid, "photo": photo, "words": x["words"], "band": x["band"]})
        shot = api.post("/story/flow/shots", json={"title": f"D279 rig {stamp}", "scene": "new"}).raise_for_status().json()["shot_id"]
        stage = api.get(f"/story/shots/{shot}").json()["versions"][0]["stage_id"]
        env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 0}), "RIG_OUT": str(OUT),
               "RIG_PLAN": json.dumps({"places": plan, "scene": a.scene or plan[0]["id"], "shot": shot, "stage": stage})}
        t0 = time.time()
        pw = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "d279"], cwd=str(ROOT / "frontend"), env=env, timeout=3600)
        results["browser_exit"], results["seconds"] = pw.returncode, round(time.time() - t0)
        check(pw.returncode == 0, f"the app was driven to its end ({results['seconds']} s)")
        jobs = api.get("/jobs").json()["items"]

        def pixels(aid: str) -> Image.Image:
            return Image.open(Path(a.project) / api.get(f"/assets/{aid}").json()["path"]).convert("RGB")
        tiles = []
        for x in plan:
            v = api.get(f"/story/profiles/{x['id']}").json()["versions"][0]
            pano, r = v.get("pano") or {}, results["places"].setdefault(x["key"], {"steps": []})
            mine = sorted((j for j in jobs if (j.get("origin") or {}).get("ref") == x["id"]), key=lambda j: j["created_at"])
            for j in mine:
                step = j["recipe"].get("step") or ("lens" if "lens" in j["origin"]["surface"] else "depth")
                r["steps"].append({"step": step, "status": j["status"], "wall_s": j["wall_s"], "model": j["recipe"].get("model_id"), "error": j["error"]})
                check(j["status"] == "done", f"{x['key']} · {step}: {j['status']} in {j['wall_s']} s {j['error'] or ''}")
                if j["status"] == "done" and (j["wall_s"] or 0) > LIMIT[step]:
                    r.setdefault("slow", []).append([step, j["wall_s"]])
                aid = (j["result"].get("asset_ids") or [None])[0]
                if step in ("words", "around", "seam") and aid:
                    im = pixels(aid)
                    r[f"closes_{step}"] = round(float(panorama.closes(np.asarray(im))), 2)
                    im.save(OUT / f"{x['key']}_{step}.png")
                    if step == "around":                                             # the photograph where it was laid in, its soft edge left out
                        rc = j["recipe"]
                        laid, there = panorama.lay_in(pixels(x["photo"]), im.width, rc["lens_deg"], rc["heading_deg"], rc["tilt_deg"])
                        inside = panorama.around_mask(there, rc["edge_px"]) == 0
                        r["kept"] = round(float(np.corrcoef(laid.mean(-1)[inside], np.asarray(im, np.float32).mean(-1)[inside])[0, 1]), 3)
                        check(r["kept"] >= 0.9, f"{x['key']}: the photograph is kept: {r['kept']} at a lens of {rc['lens_deg']}°")
                    tiles.append((f"{x['key']} · {step} · {j['wall_s']} s · closes {r[f'closes_{step}']}", im))
            want = ["words", "seam", "depth"] if not x["photo"] else ["lens", "around", "seam", "depth"]
            check([s["step"] for s in r["steps"]] == want, f"{x['key']}: the jobs asked for and no other: {[s['step'] for s in r['steps']]}")
            check(r.get("closes_seam", 99) <= 2.0, f"{x['key']}: its ends meet: {r.get('closes_seam')}")
            r["lens_deg"] = (pano.get("around") or {}).get("lens_deg")
            piece = next((p for p in v.get("pieces") or [] if p["id"] == pano.get("piece_id")), None)
            rel = (api.get(f"/assets/{pano['relief_asset_id']}").json().get("params") or {}).get("relief") if pano.get("relief_asset_id") else None
            r["piece"], r["relief"] = (piece or {}).get("transform"), rel
            ground = {k: rel[k] for k in ("drop", "slope_deg", "flat_cm") if k in rel} if rel else {}   # on the surface itself
            check(bool(ground) and ground.get("flat_cm", 99) <= 5, f"{x['key']}: its ground is flat: {ground}")
            check(piece is not None and pano.get("relief_from") == pano.get("picture_asset_id"), f"{x['key']}: the surface of its picture stands: {(piece or {}).get('transform')}")
        if tiles:
            W = 1400
            rows = [(t, im.resize((W, W // 2))) for t, im in tiles]
            sheet = Image.new("RGB", (W, len(rows) * (W // 2 + 24)), (20, 20, 20))
            d2 = ImageDraw.Draw(sheet)
            for i, (t, im) in enumerate(rows):
                d2.text((6, i * (W // 2 + 24) + 6), t, fill=(230, 230, 230))
                sheet.paste(im, (0, i * (W // 2 + 24) + 24))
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
        (OUT / "results.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"{len(results['failures'])} failure(s)", flush=True)
    return 0 if not results["failures"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
