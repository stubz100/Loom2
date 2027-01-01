"""S2 (D315, .docs/proto05/19 §6): is a scene that was there before still the same picture? Draws some scenes of the rigs' working copy with two builds
of the app and compares every pass dot by dot; a third time with the figures' old turns put under their joints' names. On the processor: no model, no
engine, nothing kept (what the page would save is held back).

    python scripts/s2_same_rig.py draw old F:/…/dist-s1     the build before (any folder `vite build --mode e2e --outDir …` wrote)
    python scripts/s2_same_rig.py draw new                  frontend/dist-e2e
    python scripts/s2_same_rig.py draw named                the same build, every figure renamed first
    python scripts/s2_same_rig.py compare                   old against new, old against named
    python scripts/s2_same_rig.py arm before|calm           for the author's eyes (S3c, 22): an arm raised and let down, as before and by calm curves, every second frame
    python scripts/s2_same_rig.py look                      for the author's eyes: an arm raised half way through a shot of the copy, before and after; undone again
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time
from pathlib import Path

ROOT = Path(__file__).resolve().parents[1]
sys.path[:0] = [str(ROOT / "orchestrator"), str(ROOT / "scripts")]
OUT, PROJECT = ROOT / "engine/spikes/out/s2same", ROOT / "engine/spikes/out/w5/proj"
PORT, TOKEN, SIZE = 8799, "s2same", (640, 360)
# a shot with hands turned in its keys; somebody who rises, looks and points; two people seen from above; keyframes' clay with turned hands
SCENES = [("stg_fe066d05", [0, 37, 119]), ("stg_303becfe", [0, 50, 90]), ("stg_7c1e5cdc", [20, 70]), ("stg_74d34716", [0, 60]), ("stg_0ad0f614", [0]), ("stg_f55c5df6", [0]), ("stg_eeecc318", [0])]


def draw(name: str, dist: str | None, rig: str = "rigs.s2") -> None:
    from loom2.config import AppState
    from m1_acceptance import port_busy
    if port_busy(PORT) or port_busy(8766) or port_busy(1420):
        raise SystemExit("loom2 or another rig is running")
    out = OUT / name
    out.mkdir(parents=True, exist_ok=True)
    state = OUT / "state"
    AppState(state).update_settings({"models_root": "F:/loom2-models", "mounted_model_trees": [], "variant": "full", "engine": {"port": 8189}})
    with (OUT / f"server_{name}.log").open("w", encoding="utf-8") as f:
        p = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(PORT), "--state", str(state), "--project", str(PROJECT)], cwd=ROOT / "orchestrator",
                             env={**os.environ, "LOOM2_TOKEN": TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=f, stderr=subprocess.STDOUT)
    try:
        for _ in range(120):
            if p.poll() is not None:
                raise SystemExit(f"the server stopped: see {OUT / f'server_{name}.log'}")
            if port_busy(PORT):
                break
            time.sleep(0.5)
        shot = json.loads((ROOT / "engine/spikes/out/t6/clay_rig/state.json").read_text(encoding="utf-8"))["shot"]
        plan = {"shot": shot, "w": SIZE[0], "h": SIZE[1], "scenes": [{"id": i, "frames": f} for i, f in SCENES]}
        env = {**os.environ, "LOOM2_E2E": json.dumps({"port": PORT, "token": TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(out), "RIG_PLAN": json.dumps(plan), "RIG_CPU": "1", "RIG_NAME": name, "RIG_LOOK": "1" if name == "look" else "",
               **({"RIG_DIST": dist} if dist else {}), **({"RIG_NAMED": "1"} if name == "named" else {})}
        r = subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", rig], cwd=str(ROOT / "frontend"), env=env, timeout=900)
        if r.returncode:
            raise SystemExit("the scenes were not all drawn")
    finally:
        p.terminate()
        p.wait(30)


def compare() -> None:
    import numpy as np
    from PIL import Image
    want = sorted(x.name for x in (OUT / "old").glob("*.png"))
    for name in ("new", "named"):
        have = {x.name for x in (OUT / name).glob("*.png")}
        if not have:
            continue
        same, worst = 0, []
        for f in want:
            if f not in have:
                worst.append((1e9, f, "missing"))
                continue
            a, b = (np.asarray(Image.open(OUT / n / f).convert("RGB"), dtype=np.int16) for n in ("old", name))
            d = np.abs(a - b).max(axis=2) if a.shape == b.shape else np.full(a.shape[:2], 255)
            if d.max() == 0:
                same += 1
            else:
                worst.append((int((d > 8).sum()), f, f"{(d > 0).mean():.3%} of the dots differ, {int((d > 8).sum())} by more than 8 of 255, at most {d.max()}"))
        print(f"{name}: {same} of {len(want)} pictures the same in every dot")
        was, now = (json.loads((OUT / n / "points.json").read_text(encoding="utf-8")) for n in ("old", name))
        far = [(float(np.abs(np.asarray(was[k], float)[..., :2] - np.asarray(now[k], float)[..., :2]).max()) if np.asarray(was[k]).size else 0.0, k) for k in was]
        print(f"   the openpose joints: at most {max(far)[0]:.2g} dots apart ({max(far)[1]})")
        for _, f, say in sorted(worst, reverse=True)[:24]:
            print("  ", f, say)


if __name__ == "__main__":
    sys.stdout.reconfigure(encoding="utf-8")
    if sys.argv[1] == "compare":
        compare()
    elif sys.argv[1] == "arm":
        draw(sys.argv[2], None, "rigs.s3c")
    else:
        draw(sys.argv[2] if sys.argv[1] == "draw" else "look", sys.argv[3] if len(sys.argv) > 3 else None)
