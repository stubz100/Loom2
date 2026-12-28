"""KY7 rig (D278, proto04_keys 04 / 09): *Clip from references* through the app (frontend/e2e/rigs/ky7.rig.ts) on the real engine — this rig's
orchestrator on the scratch copy, alone on the GPU, one case a run so each clip can be looked at before the next.

  who    the red-haired woman alone, from two pictures (E91's r_quay: the pictures, words, size and seed run by hand on 2026-12-27)
  shop   the same woman in a place, from a third picture (bench/world/bookshop.jpg). E91's r_shop missed the likeness bar (0.34, a face in 10 of 16
         frames: she came in with her back to the camera); the words here ask for a closer view with her face to the camera. The bars are E91's.
  more   what the node offers and nobody measured, sent as jobs: 1024×576, the pictures read at their full size, nine pictures, pictures named
         in the list instead of the words

Bars (set before the first run), for `who` and `shop`:

- One clip job, no error, ≤ 200 s, cold model loads included; what the node said before it ran (124 frames at 24 fps, 864×480); its sound kept.
- A face in ≥ 75 % of the sampled frames (every 8th), FaceSim to her portrait: mean ≥ 0.45.
- By eye: her and her cloak, and in `shop` the bookshop of the picture.
`more`: each ends without an error; its time and memory are what is learnt (past 600 s it is not offered without a word about it).

The licence confirmation is ticked in the scratch copy for the run and put back after it.

    orchestrator/.venv/Scripts/python.exe scripts/ky7_rig.py --project <scratch project> --state <scratch state> --case who|shop|more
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
from PIL import Image, ImageDraw, ImageOps

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts")]
PORT, TOKEN = 8799, "devtoken"
OUT = ROOT / "engine" / "spikes" / "out" / "ky7"
FRAMES = ROOT / "bench" / "i2v" / "frames"
PORTRAIT, CLOAK, SHOP = FRAMES / "portrait-grief_s20261004.png", FRAMES / "alley-rain_s20261004.png", ROOT / "bench" / "world" / "bookshop.jpg"
SEED, SIZE = 20261216, (864, 480)
QUAY = ("Medium close-up of the woman from <Picture 1>, wearing the green hooded cloak from <Picture 2>. She walks slowly toward the camera along a wooden "
        "harbour quay at dusk, her face turned to the camera the whole time, lanterns glowing behind her, light rain; the camera moves back with her.")
CASES = {
    "who": ([PORTRAIT, CLOAK], QUAY),
    "shop": ([PORTRAIT, CLOAK, SHOP],
             "Medium close-up of the woman from <Picture 1>, wearing the green hooded cloak from <Picture 2>, inside the bookshop from <Picture 3>. She stands "
             "among the shelves, her face turned to the camera the whole time, and slowly smiles; the bookshop is all around her; the camera holds still."),
}


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--case", required=True, choices=[*CASES, "more"])
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    out = OUT / a.case
    out.mkdir(parents=True, exist_ok=True)
    results: dict = {"case": a.case, "stamp": time.strftime("%Y-%m-%d %H:%M"), "failures": []}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            results["failures"].append(text)
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT) or port_busy(1420):
        raise SystemExit("the engine's, the orchestrator's or the preview's port is busy — one GPU job at a time (rule 10)")
    from loom2.tools.facesim import FaceSim
    fs = FaceSim(Path(os.environ.get("LOOM2_MODELS", "F:/loom2-models")))

    def face(p: Path) -> np.ndarray | None:
        im = np.asarray(Image.open(p).convert("RGB"))
        found = fs.detect(im)
        return fs.embed(im, max(found, key=lambda x: x.area).kps) if found else None
    hero = face(PORTRAIT)
    api = httpx.Client(base_url=f"http://127.0.0.1:{PORT}", headers={"X-Loom-Token": TOKEN}, timeout=120)
    log = (out / "orchestrator.log").open("w", encoding="utf-8")
    orch = subprocess.Popen([str(ROOT / "orchestrator" / ".venv" / "Scripts" / "python.exe"), "-m", "loom2.main", "--port", str(PORT), "--state", a.state, "--project", a.project],
                            cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN}, stdout=log, stderr=subprocess.STDOUT)
    was = None

    def look(clip_id: str, name: str, paths: list[Path]) -> dict:
        """The clip's frames read against her portrait, its file and a sheet: the pictures it was made from, then eight of its frames."""
        clip = api.get(f"/clips/{clip_id}").raise_for_status().json()
        at = sorted({*range(0, clip["frames"], 8), clip["frames"] - 1})
        items = {x["params"]["frame_index"]: Path(a.project) / x["path"] for x in api.post(f"/clips/{clip_id}/extract", json={"frames": at}).raise_for_status().json()["items"]}
        every = range(0, clip["frames"], 8)
        sims = {n: (None if (e := face(items[n])) is None else round(float(fs.similarity(hero, e)), 3)) for n in every}
        vals = [v for v in sims.values() if v is not None]
        (out / f"{name}.mp4").write_bytes(api.get(f"/clips/{clip_id}/proxy.mp4").raise_for_status().content)
        w, h = 432, 240
        shown = [at[round(i)] for i in np.linspace(0, len(at) - 1, 8)]
        rows = (len(paths) + 3) // 4
        sheet = Image.new("RGB", (4 * w, (rows + 2) * (h + 20)), (24, 24, 24))
        d = ImageDraw.Draw(sheet)
        cells = [(i // 4, i % 4, f"<Picture {i + 1}>", p, True) for i, p in enumerate(paths)] + [(rows + i // 4, i % 4, f"frame {n}", items[n], False) for i, n in enumerate(shown)]
        for y, x, label, p, whole in cells:
            im = Image.open(p).convert("RGB")
            im = ImageOps.pad(im, (w - 4, h), color=(24, 24, 24)) if whole else im.resize((w - 4, h))
            d.text((x * w + 6, y * (h + 20) + 4), label, fill=(240, 180, 60))
            sheet.paste(im, (x * w, y * (h + 20) + 20))
        sheet.save(out / f"{name}_sheet.jpg", quality=88)
        return {"clip": clip_id, "frames": clip["frames"], "fps": clip["fps"], "size": Image.open(items[0]).size, "sound": clip.get("sound_path"),
                "sims": sims, "with_face": len(vals), "sampled": len(sims), "mean": round(float(np.mean(vals)), 3) if vals else None}
    try:
        for _ in range(120):
            try:
                api.get("/project").raise_for_status()
                break
            except Exception:  # noqa: BLE001
                time.sleep(1)
        was = api.get("/settings").json()["h3_licence_confirmed"]
        api.put("/settings", json={"h3_licence_confirmed": True}).raise_for_status()
        api.post("/queue/unpause").raise_for_status()                         # a stall pauses it, and the pause is kept

        def up(paths: list[Path]) -> list[str]:
            return [api.post("/assets/import", json={"paths": [str(p)]}).raise_for_status().json()["items"][0]["id"] for p in paths]
        if a.case == "more":
            model = api.get("/capabilities").json()["i2v"]["references"]["model_id"]
            nine = [PORTRAIT, CLOAK, SHOP, *[p for p in sorted(FRAMES.glob("*.png")) if p not in (PORTRAIT, CLOAK)], ROOT / "bench" / "mesh" / "01.jpg", ROOT / "bench" / "mesh" / "02.jpg"][:9]
            three, shop_words = CASES["shop"]
            named = "<Picture 1> shows the woman. <Picture 2> shows the green hooded cloak she wears. "
            todo = [("hd", [PORTRAIT, CLOAK], QUAY, {"width": 1024, "height": 576}), ("max", three, shop_words, {"reference_size": "max"}), ("nine", nine, shop_words, {}),
                    ("named", [PORTRAIT, CLOAK], named + "Medium close-up: the woman walks slowly toward the camera along a wooden harbour quay at dusk, her face turned to the camera "
                     "the whole time; the camera moves back with her.", {})]
            for name, paths, words, kw in todo:
                recipe = {"kind": "i2v", "model_id": model, "references": [{"asset_id": x} for x in up(paths)], "prompt_text": words, "frames": 124, "fps": 24,
                          "width": SIZE[0], "height": SIZE[1], "preset": "draft", "seeds": [SEED], **kw}
                jid = api.post("/jobs", json={"recipe": recipe}).raise_for_status().json()["jobs"][0]["id"]
                while (j := api.get(f"/jobs/{jid}").json())["status"] not in ("done", "failed", "cancelled"):
                    time.sleep(1)
                row = {"status": j["status"], "wall_s": j["wall_s"], "vram_peak_gb": j.get("vram_peak_gb"), "error": j["error"], "pictures": len(paths), **kw}
                check(j["status"] == "done", f"{name}: {j['status']} in {j['wall_s']} s · {j.get('vram_peak_gb')} GB {j['error'] or ''}")
                results[name] = row
                if j["status"] != "done":
                    break                                                     # no further job after one that failed
                row |= look(j["result"]["clip_id"], name, paths)
                print(f"     likeness {row['mean']}, a face in {row['with_face']} of {row['sampled']}", flush=True)
        else:
            paths, words = CASES[a.case]
            pics = up(paths)
            shot = api.post("/story/flow/shots", json={"title": f"KY7 {a.case} {time.strftime('%H%M')}", "scene": "new"}).raise_for_status().json()["shot_id"]
            plan = {"shot": shot, "pics": pics, "words": words, "seed": SEED, "before": [j["id"] for j in api.get("/jobs").json()["items"]]}
            env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 0}), "RIG_OUT": str(out), "RIG_PLAN": json.dumps(plan)}
            t0 = time.time()
            pw = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.ky7"], cwd=str(ROOT / "frontend"), env=env, timeout=1200)
            check(pw.returncode == 0, f"the app was driven to its end ({round(time.time() - t0)} s)")
            r = json.loads((out / "browser.json").read_text(encoding="utf-8"))
            made = [j for j in api.get("/jobs").json()["items"] if j["id"] not in plan["before"] and j["recipe"]["kind"] == "i2v"]
            check(len(made) == 1, f"one clip job and no other: {len(made)}")
            job = made[0]
            results["clip_job"] = {"status": job["status"], "wall_s": job["wall_s"], "vram_peak_gb": job.get("vram_peak_gb"), "error": job["error"], "model": job["recipe"]["model_id"]}
            check(job["status"] == "done" and (job["wall_s"] or 9e9) <= 200, f"the clip: {job['status']} in {job['wall_s']} s, asked ≤ 200 {job['error'] or ''}")
            got = look(r["clip"], a.case, paths)
            check((got["frames"], got["fps"], tuple(got["size"])) == (124, 24, SIZE), f"as the node said ({r['runs']}): {got['frames']} frames at {got['fps']} fps, {got['size']}")
            check(bool(got["sound"]), f"its sound kept: {got['sound']}")
            check(got["with_face"] >= 0.75 * got["sampled"], f"a face in {got['with_face']} of {got['sampled']} frames, asked ≥ 75 %")
            check((got["mean"] or 0) >= 0.45, f"her likeness: mean {got['mean']}, asked ≥ 0.45 · {got['sims']}")
            results |= {"read": got, "runs": r["runs"], "words": r["words"]}
    finally:
        for step in ([lambda: api.put("/settings", json={"h3_licence_confirmed": was})] if was is not None else []) + [lambda: api.post("/engine/stop")]:
            try:
                step()
            except Exception:  # noqa: BLE001
                pass
        try:
            orch.terminate()
            orch.wait(timeout=30)
        except Exception:  # noqa: BLE001
            orch.kill()
        log.close()
        (out / "results.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"{len(results['failures'])} failure(s)", flush=True)
    return 1 if results["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
