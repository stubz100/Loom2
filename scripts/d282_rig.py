"""D282 rig (proto04_world 06, D277 (3)): a prop's model from four pictures, made with World's own tools (frontend/e2e/rigs/d282.rig.ts) on the real
engine — this rig's orchestrator on the scratch copy, alone on the GPU, stopped on the first fault.

Two props, in two steps, for the pictures between them are picked by eye:

  make    A petrol pump that exists nowhere. Its front in Make's *front side*, its left and right each a quarter turn of the front, its back twice:
          a quarter turn of the left, and in Make's *back side* with the front as a reference.
  build   The pump with the back named (--back turned|made): the four framed alike, then built. And a chest whose four pictures are right — rendered
          from a model that exists (E-W2's), each here at its own size on its own grey, as an author's own pictures come — picked from the Bin, framed, built.
  look    No job and no engine: both models rendered from eight sides (Vite on 1420 needed: npx vite), measured, set beside their pictures.

Bars (set before the first run):

- Every job ends without an error, and only those asked for run.
- Seconds, cold model loads included: a picture in Make ≤ 180, a turn ≤ 120, a framing ≤ 60, a model ≤ 900.
- Framed: each picture 1024², its corners black, one height in all four within 2 %.
- The chest, from eight sides (four of them never given): silhouettes against the real chest ≥ 0.90 on average. (Called a boat until the first
  run's pictures showed which of E-W2's it is; the bar was not moved. E-W2 had 0.99 from pictures already at one scale; this chest stands tilted in
  its pictures, so its sides are not of one height and *One height* scales them a little apart.)
- The pump, from its four sides: silhouettes against the four pictures it was given ≥ 0.85 on average.
- At most 50 000 triangles each; the prop shows the model as built from four sides, and Clay places it standing (its height the prop's).
- By eye (the author's): each side is that side, nothing doubled or crumpled; worth the wait beside a model from one picture.

    orchestrator/.venv/Scripts/python.exe scripts/d282_rig.py make  --project <scratch project> --state <scratch state>
    … build --back turned|made · … look
"""
from __future__ import annotations

import argparse
import json
import os
import subprocess
import sys
import time
from datetime import datetime, timezone
from pathlib import Path

import httpx
import numpy as np
from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts"), str(ROOT / "engine" / "spikes")]
PORT, TOKEN = 8799, "devtoken"
OUT, EW2 = ROOT / "engine" / "spikes" / "out" / "d282", ROOT / "engine" / "spikes" / "out" / "ew2"
SIDES = {"front": 0, "left": 90, "back": 180, "right": 270}
PUMP = ("a tall vintage petrol pump, a red enamelled steel body with chrome trim, a round white glass globe on top, a round dial on the front, "
        "a black rubber hose with a brass nozzle hanging on its left side, a square steel base")
LIMIT = {"make": 180, "turn": 120, "frame": 60, "model": 900}
SIZES = {"front": (1400, 1000, 0.80), "left": (900, 1200, 0.55), "back": (1024, 1024, 0.95), "right": (1600, 900, 0.70)}   # an author's own: no two alike


def own_pictures() -> dict[str, str]:
    """The chest's four right pictures as an author might have them: another size, another scale, a grey of its own."""
    out = {}
    for i, (side, az) in enumerate(SIDES.items()):
        w, h, part = SIZES[side]
        im = Image.open(EW2 / "views" / f"truth_03_az{az}.png").convert("RGBA")
        n = round(min(w, h) * part)
        im = im.resize((n, n), Image.LANCZOS)
        bg = Image.new("RGB", (w, h), (188 + 8 * i,) * 3)
        bg.paste(im.convert("RGB"), ((w - n) // 2, (h - n) // 2), im.getchannel("A"))
        p = OUT / f"chest_{side}.png"
        bg.save(p)
        out[side] = str(p)
    return out


def box(im: Image.Image) -> tuple[int, int]:
    ys = np.nonzero((np.asarray(im.convert("RGB")).max(-1) > 12).any(1))[0]
    return int(ys.min()), int(ys.max()) + 1


def look(results: dict, check) -> None:
    from e14_mesh import iou_aligned
    from ew2_views import EIGHT, FOV, rig_shots, sil
    r = json.loads((OUT / "browser.json").read_text(encoding="utf-8"))
    jobs = [{"tag": k, "path": str(OUT / f"{k}.glb"), "w": 512, "h": 512, "fov": FOV, "unit": True, "alpha": True, "shots": rig_shots(EIGHT)} for k in ("chest", "pump")]
    (OUT / "shots.json").write_text(json.dumps(jobs), encoding="utf-8")
    subprocess.run(["node", "e2e/spikes/pw5.run.mjs", "d282"], cwd=str(ROOT / "frontend"), check=True, timeout=300)
    info, V = json.loads((OUT / "views" / "views.json").read_text(encoding="utf-8")), OUT / "views"
    for k in ("chest", "pump"):
        check(info[k].get("faces", 10**9) <= 50_000, f"{k}: {info[k].get('faces')} triangles")
    chest = {k: round(iou_aligned(sil(EW2 / "views" / f"truth_03_{k}.png"), sil(V / f"chest_{k}.png")), 3) for k in EIGHT}
    pump = {s: round(iou_aligned(np.asarray(Image.open(OUT / f"pump_{s}_framed.png").convert("L").resize((512, 512))) > 8, sil(V / f"pump_az{az}.png")), 3) for s, az in SIDES.items()}
    results.update(chest=chest, pump=pump, made=r["made"])
    check(float(np.mean(list(chest.values()))) >= 0.90, f"the chest from eight sides: {np.mean(list(chest.values())):.3f} · {chest}")
    check(float(np.mean(list(pump.values()))) >= 0.85, f"the pump against its pictures: {np.mean(list(pump.values())):.3f} · {pump}")
    c = 330
    for k in ("chest", "pump"):
        rows = [("the pictures, framed", [OUT / f"{k}_{s}_framed.png" for s in SIDES]), ("the model, the same sides", [V / f"{k}_az{a}.png" for a in SIDES.values()]),
                ("the model, between them", [V / f"{k}_az{a}.png" for a in (45, 135, 225, 315)])]
        sheet = Image.new("RGB", (4 * c, len(rows) * (c + 22)), (24, 24, 24))
        d = ImageDraw.Draw(sheet)
        for y, (label, files) in enumerate(rows):
            d.text((6, y * (c + 22) + 5), label, fill=(240, 180, 60))
            for x, f in enumerate(files):
                im = Image.open(f).convert("RGBA").resize((c - 4, c - 4), Image.LANCZOS)
                bg = Image.new("RGB", im.size, (64, 64, 66))
                bg.paste(im.convert("RGB"), (0, 0), im.getchannel("A"))
                sheet.paste(bg, (x * c, y * (c + 22) + 22))
        sheet.save(OUT / f"sheet_{k}.jpg", quality=88)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("step", choices=["make", "build", "look"])
    ap.add_argument("--project")
    ap.add_argument("--state")
    ap.add_argument("--read", action="store_true", help="the step's results read again from the scratch copy; nothing is made")
    ap.add_argument("--back", choices=["turned", "made"], default="turned")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    OUT.mkdir(parents=True, exist_ok=True)
    results: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "failures": []}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            results["failures"].append(text)
    if a.step == "look":
        look(results, check)
        (OUT / "look.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
        return 1 if results["failures"] else 0
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT) or port_busy(1420):
        raise SystemExit("the engine's, the orchestrator's or the preview's port is busy — one GPU job at a time (rule 10)")
    first = {} if a.step == "make" and not a.read else json.loads((OUT / "browser.json").read_text(encoding="utf-8"))
    api = httpx.Client(base_url=f"http://127.0.0.1:{PORT}", headers={"X-Loom-Token": TOKEN}, timeout=120)
    log = (OUT / f"{a.step}.log").open("w", encoding="utf-8")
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

        def prop(name: str, words: str) -> str:
            return api.post("/story/profiles", json={"name": f"{name} {stamp}", "cls": "prop", "appearance": words}).raise_for_status().json()["id"]
        plan: dict = {"step": a.step}
        if a.read:
            plan = json.loads((OUT / f"plan_{a.step}.json").read_text(encoding="utf-8"))
        elif a.step == "make":
            plan["pump"] = prop("Pump", PUMP)
        else:
            plan |= {"pump": first["pump"], "back": first["made"]["back_" + a.back], "chest": prop("Chest", "an old wooden chest with iron bands and a padlock")}
            shot = api.post("/story/flow/shots", json={"title": f"D282 rig {stamp}", "scene": "new"}).raise_for_status().json()["shot_id"]
            sides = api.get(f"/story/profiles/{first['pump']}").json()["versions"][0]["sides"] or {}
            plan["framed"] = all((sides.get(s) or {}).get("from_asset_id") for s in SIDES)
            plan |= {"shot": shot, "stage": api.get(f"/story/shots/{shot}").json()["versions"][0]["stage_id"]}
            own = own_pictures()
            plan["own"] = {s: api.post("/assets/import", json={"paths": [p]}).raise_for_status().json()["items"][0]["id"] for s, p in own.items()}
        env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 0}), "RIG_OUT": str(OUT), "RIG_PLAN": json.dumps(plan)}
        plan.setdefault("since", datetime.now(timezone.utc).isoformat())   # only this run's jobs are judged
        (OUT / f"plan_{a.step}.json").write_text(json.dumps(plan), encoding="utf-8")
        api.post("/queue/unpause").raise_for_status()                     # a stall pauses it, and the pause is kept
        t0 = time.time()
        pw = None if a.read else subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.d282"], cwd=str(ROOT / "frontend"), env=env, timeout=4200)
        results["seconds"] = round(time.time() - t0)
        check(pw is None or pw.returncode == 0, f"the app was driven to its end ({results['seconds']} s)")
        r = json.loads((OUT / "browser.json").read_text(encoding="utf-8"))

        def asset(aid: str) -> Path:
            return Path(a.project) / api.get(f"/assets/{aid}").raise_for_status().json()["path"]
        pids = {plan["pump"]: "pump"} | ({plan["chest"]: "chest"} if "chest" in plan else {})
        mine = sorted((j for j in api.get("/jobs").json()["items"] if (j.get("origin") or {}).get("ref") in pids and datetime.fromisoformat(j["created_at"].replace("Z", "+00:00")) >= datetime.fromisoformat(plan["since"])), key=lambda j: j["created_at"])
        what = {"reangle": "turn", "frame_sides": "frame", "image_to_mesh": "model"}
        results["jobs"] = [{"prop": pids[j["origin"]["ref"]], "what": what.get(j["recipe"]["kind"], "make"), "status": j["status"], "wall_s": j["wall_s"], "model": j["recipe"].get("model_id"),
                            "error": j["error"]} for j in mine]
        for row in results["jobs"]:
            check(row["status"] == "done" and (row["wall_s"] or 9e9) <= LIMIT[row["what"]], f"{row['prop']} {row['what']} ({row['model']}): {row['status']} in {row['wall_s']} s, asked ≤ {LIMIT[row['what']]} {row['error'] or ''}")
        asked = ["make", "turn", "turn", "turn", "make"] if a.step == "make" else ["frame", "model"]
        kept = {"pump": ["model"]} if plan.get("framed") else {}         # the pump framed by a run that stopped after it
        for name in ("pump",) if a.step == "make" else ("pump", "chest"):
            got = [x["what"] for x in results["jobs"] if x["prop"] == name]
            check(got == kept.get(name, asked), f"{name}: the jobs asked for and no other: {got}")
        if a.step == "make":
            sheet = Image.new("RGB", (5 * 400, 424), (24, 24, 24))
            for i, k in enumerate(("front", "left", "right", "back_turned", "back_made")):
                im = Image.open(asset(r["made"][k])).convert("RGB")
                im.save(OUT / f"pump_{k}.png")
                sheet.paste(im.resize((396, 396)), (i * 400, 24))
                ImageDraw.Draw(sheet).text((i * 400 + 6, 6), k.replace("_", " · "), fill=(240, 180, 60))
            sheet.save(OUT / "sheet_made.jpg", quality=88)
        else:
            import shutil
            for name, pid in (("pump", plan["pump"]), ("chest", plan["chest"])):
                v = api.get(f"/story/profiles/{pid}").json()["versions"][0]
                tall = []
                for s in SIDES:
                    im = Image.open(asset(v["sides"][s]["asset_id"])).convert("RGB")
                    im.save(OUT / f"{name}_{s}_framed.png")
                    y0, y1 = box(im)
                    tall.append(y1 - y0)
                    check(im.size == (1024, 1024) and all(max(im.getpixel(c)) < 12 for c in ((0, 0), (1023, 0), (0, 1023), (1023, 1023))), f"{name} {s}: a square on black, {im.size}")
                check(max(tall) - min(tall) <= 0.02 * max(tall), f"{name}: one height in all four: {tall}")
                check(sorted(v["model_sides"]) == sorted(SIDES), f"{name}: built from {sorted(v['model_sides'])}")
                shutil.copyfile(asset(v["model_asset_id"]), OUT / f"{name}.glb")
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
        (OUT / f"{a.step}.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"{len(results['failures'])} failure(s)", flush=True)
    return 1 if results["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
