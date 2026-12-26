"""D267 F3 rig (proto04_UI 06): one Layered shot made in Draft — its layers rendered in the browser, its plate, the starter's prepared
figure, *Render the stale ▶* (Wan Animate performance, matte, composition) — through the app driven in Edge (frontend/e2e/rigs/d267.rig.ts)
against this rig's orchestrator on the scratch copy, alone on the GPU, stopped on the first fault.

Bars (journal, set before the run):

- Layers: a final for the shot, made from Draft, with the plate and the character's layer and their passes.
- Plate: done, every frame.
- Starter: an *Animate figure* node for the character, its placed reference and pose video named, no take before the run.
- Run: ends with no error; the figure's take has the final's frame count; its matte and the composition (*Over*) are made, the
  composition with the final's frame count.

    orchestrator/.venv/Scripts/python.exe scripts/d267_rig.py --project <scratch project> --state <scratch state> [--shot sht_…] [--end 47]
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

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts")]
PORT, TOKEN = 8799, "devtoken"
OUT = ROOT / "engine" / "spikes" / "out" / "d267"


def main() -> int:
    ap = argparse.ArgumentParser()
    ap.add_argument("--project", required=True)
    ap.add_argument("--state", required=True)
    ap.add_argument("--shot", default="sht_a4234517")                      # E85 B — she walks and waves (char01)
    ap.add_argument("--end", type=int, default=47)                          # 2 s at 24 fps: one Wan Animate batch at F16
    a = ap.parse_args()
    sys.stdout.reconfigure(encoding="utf-8")
    from m1_acceptance import port_busy
    if port_busy(8188) or port_busy(PORT) or port_busy(1420):
        raise SystemExit("the engine's, the orchestrator's or the preview's port is busy — one GPU job at a time (rule 10)")
    OUT.mkdir(parents=True, exist_ok=True)
    results: dict = {"stamp": time.strftime("%Y-%m-%d %H:%M"), "shot": a.shot, "failures": []}

    def check(ok: bool, text: str) -> None:
        print(("ok   " if ok else "FAIL ") + text, flush=True)
        if not ok:
            results["failures"].append(text)

    def save() -> None:
        (OUT / "results.json").write_text(json.dumps(results, indent=1), encoding="utf-8")

    api = httpx.Client(base_url=f"http://127.0.0.1:{PORT}", headers={"X-Loom-Token": TOKEN}, timeout=120)
    log = (OUT / "orchestrator.log").open("a", encoding="utf-8")
    orch = subprocess.Popen([str(ROOT / "orchestrator" / ".venv" / "Scripts" / "python.exe"), "-m", "loom2.main", "--port", str(PORT), "--state", a.state, "--project", a.project],
                            cwd=str(ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": TOKEN}, stdout=log, stderr=subprocess.STDOUT)
    try:
        for _ in range(120):
            try:
                api.get("/project").raise_for_status()
                break
            except Exception:  # noqa: BLE001
                time.sleep(1)
        env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 0}), "RIG_SHOT": a.shot, "RIG_OUT": str(OUT),
               "RIG_END": str(a.end)}
        npx = "npx.cmd" if os.name == "nt" else "npx"
        t0 = time.time()
        pw = subprocess.run([npx, "playwright", "test", "-c", "playwright.rig.config.ts", "d267"], cwd=str(ROOT / "frontend"), env=env)
        results["browser_exit"], results["seconds"] = pw.returncode, round(time.time() - t0)
        browser = json.loads((OUT / "browser.json").read_text(encoding="utf-8")) if (OUT / "browser.json").is_file() else {}
        results["browser"] = browser
        save()
        finals = [f for f in api.get("/finals").json()["items"] if f.get("shot_id") == a.shot]
        f = max(finals, key=lambda x: x["created_at"]) if finals else None
        check(f is not None and any(x["kind"] == "figure" for x in f["layers"]) and all(x["passes"] for x in f["layers"] if x["kind"] in ("plate", "figure")),
              f"layers: a final with the plate and the character ({browser.get('layers_s')} s)")
        if f is None:
            return 1
        plate = next(x for x in f["layers"] if x["id"] == "plate")
        check(plate["status"] == "done" and plate["frames_done"] == f["frames"], f"plate: {plate['method']} {plate['status']} {plate['frames_done']}/{f['frames']} (at {browser.get('plate_s')} s)")
        gid = browser.get("graph")
        g = api.get(f"/graphs/{gid}").json() if gid else {"nodes": []}
        figs = [n for n in g["nodes"] if n["kind"] == "animate_figure"]
        ref = {n["id"]: n for n in g["nodes"]}
        check(bool(figs) and all(ref.get(n["inputs"]["reference"]["node"], {}).get("props", {}).get("asset_id") and ref.get(n["inputs"]["guide"]["node"], {}).get("props", {}).get("asset_id") for n in figs),
              f"starter: {len(figs)} Animate figure node(s), the placed reference and pose video named")
        run = browser.get("run") or {}
        check(browser.get("run_s") is not None and not run.get("error"), f"run: {run.get('error') or 'no error'} in {browser.get('run_s', 0) - browser.get('starter_s', 0)} s")
        for n in figs:
            take = (n["takes"] or [None])[-1]
            frames = len((take or {}).get("outputs", {}).get("out", {}).get("paths") or []) if take else 0
            check(frames == f["frames"], f"{n['label'] or n['id']}: its performance {frames} frames (the final's {f['frames']})")
        mattes = [n for n in g["nodes"] if n["kind"] == "matte_performance"]
        check(bool(mattes) and all(n["takes"] for n in mattes), f"the matte(s) made: {len(mattes)}")
        overs = [n for n in g["nodes"] if n["kind"] == "over"]
        last = overs[-1] if overs else None
        comp = (last["takes"][-1]["outputs"]["out"]["paths"] if last and last["takes"] else [])
        check(len(comp) == f["frames"], f"the composition: {len(comp)} frames")
        results["final"] = {"id": f["id"], "frames": f["frames"], "rate": f["rate"], "size": f["size"], "plate_method": plate["method"]}
        save()
        if comp and figs and figs[0]["takes"]:
            from PIL import Image, ImageDraw
            proj = Path(a.project)
            perf = figs[0]["takes"][-1]["outputs"]["out"]["paths"]
            platep = sorted((proj / "finals" / f["id"] / "plate" / "frames").glob("*.png"))
            rows = [("the plate", platep), ("the performance", [proj / p for p in perf]), ("the composition", [proj / p for p in comp])]
            n = f["frames"]
            picks = [0, n // 3, 2 * n // 3, n - 1]
            W, H, pad = 320, 180, 22
            sheet = Image.new("RGB", (W * 4, (H + pad) * 3), (20, 20, 20))
            d = ImageDraw.Draw(sheet)
            for r_, (label, paths) in enumerate(rows):
                d.text((6, r_ * (H + pad) + 4), label, fill=(230, 230, 230))
                for k, i in enumerate(picks):
                    if i < len(paths) and Path(paths[i]).is_file():
                        sheet.paste(Image.open(paths[i]).convert("RGB").resize((W, H)), (k * W, r_ * (H + pad) + pad))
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
        save()
    return 0 if not results["failures"] else 1


if __name__ == "__main__":
    raise SystemExit(main())
