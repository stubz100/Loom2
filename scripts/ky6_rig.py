"""KY6 rig (D278, proto04_keys 04 / 09): H3 as *From keys*' third model, driven through the app (frontend/e2e/rigs/ky6.rig.ts) on the real engine —
this rig's orchestrator on the scratch copy, alone on the GPU, stopped on the first fault.

One shot, three keys at 0 / 56 / 112 taken in Clay, each given its drawn picture from the Bin (E85's first shot, the pictures, words, size and seed
E91 ran by hand), *From keys*, H3 picked on the clip node, *Render the stale*. The poses are then read by the app's own keypoints job.

Bars (set before the first run):

- The clip job ends without an error in ≤ 300 s, cold model loads included, and is the only clip made.
- It is what the node said before it ran: 124 frames at 24 fps, 1024×576, its keys at 56 and 112 held in full; its sound kept.
- The pose at each key (SDPose, PCK at 0.1 against the key's picture): mean of the three ≥ 0.90 (E91: 1.0).
- One figure in each of four frames between the keys.
- By eye (the author's): she moves from key to key without a cut or a morph.

The licence confirmation is ticked in the scratch copy for the run and put back after it.

    orchestrator/.venv/Scripts/python.exe scripts/ky6_rig.py --project <scratch project> --state <scratch state> [--read]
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
OUT, KEYS = ROOT / "engine" / "spikes" / "out" / "ky6", ROOT / "engine" / "spikes" / "out" / "e85" / "keys"
AT, BETWEEN = (0, 56, 112), (14, 42, 70, 98)
FILES = ("s0_k0.png", "s0_k1_edited.png", "s0_k2.png")
WORDS = ("A young woman in a hooded raincoat crouches on the grey floor of a bare concrete room, then slowly rises to stand, then lifts her right "
         "arm and points straight toward the camera; the camera holds still.")
SEED, SIZE = 20261216, (1024, 576)


def pck(gt: np.ndarray, pred: np.ndarray, alpha: float = 0.1) -> float | None:
    """As E69 / E91 measured it: the points found near where the key's picture has them, within a tenth of the body."""
    vis = gt[:, 2] >= 0.3
    if vis.sum() < 4:
        return None
    span = max(np.ptp(gt[vis, 0]), np.ptp(gt[vis, 1]))
    ok = vis & (pred[:, 2] >= 0.3)
    return round(int((np.linalg.norm(pred[ok, :2] - gt[ok, :2], axis=1) <= alpha * span).sum()) / int(vis.sum()), 3)


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--read", action="store_true", help="the last run's clip measured again; no clip is made")
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    OUT.mkdir(parents=True, exist_ok=True)
    results: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "failures": []}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            results["failures"].append(text)
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT) or port_busy(1420):
        raise SystemExit("the engine's, the orchestrator's or the preview's port is busy — one GPU job at a time (rule 10)")
    api = httpx.Client(base_url=f"http://127.0.0.1:{PORT}", headers={"X-Loom-Token": TOKEN}, timeout=120)
    log = (OUT / "orchestrator.log").open("w", encoding="utf-8")
    orch = subprocess.Popen([str(ROOT / "orchestrator" / ".venv" / "Scripts" / "python.exe"), "-m", "loom2.main", "--port", str(PORT), "--state", a.state, "--project", a.project],
                            cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN}, stdout=log, stderr=subprocess.STDOUT)
    was = None
    try:
        for _ in range(120):
            try:
                api.get("/project").raise_for_status()
                break
            except Exception:  # noqa: BLE001
                time.sleep(1)
        was = api.get("/settings").json()["h3_licence_confirmed"]
        api.put("/settings", json={"h3_licence_confirmed": True}).raise_for_status()
        api.post("/queue/unpause").raise_for_status()                     # a stall pauses it, and the pause is kept
        if a.read:
            plan = json.loads((OUT / "plan.json").read_text(encoding="utf-8"))
        else:
            pics = [api.post("/assets/import", json={"paths": [str(KEYS / f)]}).raise_for_status().json()["items"][0]["id"] for f in FILES]
            shot = api.post("/story/flow/shots", json={"title": f"KY6 rig {time.strftime('%H%M')}", "scene": "new"}).raise_for_status().json()["shot_id"]
            plan = {"shot": shot, "pics": pics, "at": AT, "words": WORDS, "seed": SEED, "size": SIZE,
                    "before": [j["id"] for j in api.get("/jobs").json()["items"]]}
            (OUT / "plan.json").write_text(json.dumps(plan), encoding="utf-8")
            env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 0}), "RIG_OUT": str(OUT), "RIG_PLAN": json.dumps(plan)}
            t0 = time.time()
            pw = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.ky6"], cwd=str(ROOT / "frontend"), env=env, timeout=1500)
            check(pw.returncode == 0, f"the app was driven to its end ({round(time.time() - t0)} s)")
        r = json.loads((OUT / "browser.json").read_text(encoding="utf-8"))
        made = [j for j in api.get("/jobs").json()["items"] if j["id"] not in plan["before"] and j["recipe"]["kind"] == "i2v"]
        check(len(made) == 1, f"one clip job and no other: {len(made)}")
        job = made[0]
        results["clip_job"] = {"status": job["status"], "wall_s": job["wall_s"], "vram_peak_gb": job.get("vram_peak_gb"), "error": job["error"], "model": job["recipe"]["model_id"]}
        check(job["status"] == "done" and (job["wall_s"] or 9e9) <= 300, f"the clip: {job['status']} in {job['wall_s']} s, asked ≤ 300 {job['error'] or ''}")
        clip = api.get(f"/clips/{r['clip']}").raise_for_status().json()
        beats = [(b["frame"], b["strength"]) for b in clip["beats"]]
        check((clip["frames"], clip["fps"]) == (124, 24) and beats == [(56, 1.0), (112, 1.0)] and "minimax" in clip["model_id"],
              f"as the node said ({r['runs']}): {clip['frames']} frames at {clip['fps']} fps, keys {beats}, {clip['model_id']}")
        check(bool(clip.get("sound_path")), f"its sound kept: {clip.get('sound_path')}")

        def people(aid: str) -> list[np.ndarray]:
            jid = api.post("/jobs", json={"recipe": {"kind": "keypoints", "asset_id": aid}}).raise_for_status().json()["jobs"][0]["id"]
            while (j := api.get(f"/jobs/{jid}").json())["status"] not in ("done", "failed", "cancelled"):
                time.sleep(0.5)
            if j["status"] != "done":
                raise SystemExit(f"a pose read failed: {j['error']} — no further job")
            return [np.array(p["pose_keypoints_2d"], dtype=float).reshape(-1, 3) for p in j["result"]["people"]]
        # the keys as the clip saw them (cut to its shape), so both poses are in the same pixels
        fits = []
        for i, f in enumerate(FILES):
            p = OUT / f"key{i}_fit.png"
            ImageOps.fit(Image.open(KEYS / f).convert("RGB"), SIZE, Image.LANCZOS, centering=(0.5, 0.5)).save(p)
            fits.append(str(p))
        want = [api.post("/assets/import", json={"paths": [p]}).raise_for_status().json()["items"][0]["id"] for p in fits]
        frames = {x["params"]["frame_index"]: x for x in api.post(f"/clips/{r['clip']}/extract", json={"frames": sorted({*AT, *BETWEEN, 123})}).raise_for_status().json()["items"]}
        size = Image.open(Path(a.project) / frames[0]["path"]).size
        check(size == SIZE, f"its size: {size}")
        got = []
        for w, n in zip(want, AT):
            gt, pr = people(w), people(frames[n]["id"])
            got.append(pck(gt[0], pr[0]) if gt and pr else 0.0)
        check(float(np.mean([g or 0 for g in got])) >= 0.90, f"the pose at each key: {got}, mean asked ≥ 0.90")
        ones = {n: len(people(frames[n]["id"])) for n in BETWEEN}
        check(all(v == 1 for v in ones.values()), f"one figure between the keys: {ones}")
        results |= {"pck": got, "between": ones, "runs": r["runs"]}
        w, h = 512, 288
        rows = [("the keys", [(f"{n}", Image.open(p)) for n, p in zip(AT, fits)]),
                ("the clip", [(f"{n}", Image.open(Path(a.project) / frames[n]["path"])) for n in sorted(frames)])]
        sheet = Image.new("RGB", (4 * w, 3 * (h + 20)), (24, 24, 24))
        d = ImageDraw.Draw(sheet)
        cells = [(0, i, f"key · frame {t}", im) for i, (t, im) in enumerate(rows[0][1])] + [(1 + i // 4, i % 4, f"H3 · frame {t}", im) for i, (t, im) in enumerate(rows[1][1])]
        for y, x, label, im in cells:
            d.text((x * w + 6, y * (h + 20) + 4), label, fill=(240, 180, 60))
            sheet.paste(im.convert("RGB").resize((w - 4, h)), (x * w, y * (h + 20) + 20))
        sheet.save(OUT / "sheet.jpg", quality=88)
        (OUT / "clip.mp4").write_bytes(api.get(f"/clips/{r['clip']}/proxy.mp4").raise_for_status().content)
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
        (OUT / "results.json").write_text(json.dumps(results, indent=1), encoding="utf-8")
    print(f"{len(results['failures'])} failure(s)", flush=True)
    return 1 if results["failures"] else 0


if __name__ == "__main__":
    raise SystemExit(main())
