"""S3 (D316, D317): the joints in a 3D body, on real ones — on the scratch copy an earlier rig made (engine/spikes/out/w5), never on a project.

    python scripts/s3_skeleton_rig.py look     the screens: the browser draws on the processor, no job runs (the joints of the trial are put in first)
    … others   the screens beside it with the joints as they stand: the points over the picture, the surface, today's own screens, a shot's clay with its openpose
    … hands    four hands in six shapes and two feet rolling, side by side
    … read     on the card: both bodies read through loom2 itself, one job at a time; stops at the first fault. Mark, written before the run: both are read
               in at most two minutes, nothing is lost, and nine joints of ten stand within 1 cm of where the trial (out/s3a) had them
    … compare  the numbers of that
"""
from __future__ import annotations

import json
import os
import subprocess
import sys
import time

import t2_consistency_rig as t2

SPIKES = t2.ROOT / "engine" / "spikes" / "out"
OUT, COPY = SPIKES / "s3", SPIKES / "w5"
WHO = {"walter": ("prf_28c451ab", "ast_00823ec8"), "char01": ("prf_0e484e9e", "ast_84a34581")}


def put_in() -> None:
    """The joints the trial read (out/s3a), on the copy's own people."""
    sys.path.insert(0, str(t2.ROOT / "orchestrator"))
    from loom2.story import StoryStore
    from loom2.workspace import Workspace
    store = StoryStore(Workspace.open(COPY / "proj"))
    for name, (pid, of) in WHO.items():
        p = store.profile(pid)
        v = next(x for x in p.versions if x.shell_asset_id == of)
        s = json.loads((SPIKES / "s3a" / f"{name}_skeleton.json").read_text(encoding="utf-8"))
        store.set_model_joints(pid, v.id, of, s["joints"], None, {"at": "trial", "off_cm": s.get("off_cm") or {}, "sides": s.get("sides") or {}, "lost": []})


def compare() -> int:
    import numpy as np
    for name, (pid, of) in WHO.items():
        p = json.loads((COPY / "proj" / "story" / "profiles" / f"{pid}.json").read_text(encoding="utf-8"))
        v = next(x for x in p["versions"] if x["shell_asset_id"] == of)
        s, r, was = v["body"]["skeleton"], v["skeleton_read"], json.loads((SPIKES / "s3a" / f"{name}_skeleton.json").read_text(encoding="utf-8"))["joints"]
        cm = v["body"]["height_m"] * 100
        off = {j: float(np.linalg.norm(np.array(s["joints"][j]) - was[j])) * cm for j in was}
        said = r["off_cm"]
        print(name, r["at"], "lost", r["lost"], f"| {len(off)} joints, from the trial: middle {np.median(list(off.values())):.2f} cm, nine of ten within {np.percentile(list(off.values()), 90):.2f} cm,",
              "furthest", sorted(((round(x, 1), j) for j, x in off.items()), reverse=True)[:5])
        print("   sides apart: middle", round(float(np.median(list(said.values()))), 2), "cm, most", sorted(((x, j) for j, x in said.items()), reverse=True)[:5])
    return 0


def main() -> int:
    from m1_acceptance import port_busy
    what = sys.argv[1]
    if any(port_busy(p) for p in (8188, t2.PORT, 1420)):
        raise SystemExit("a port is busy — is loom2 open?")
    OUT.mkdir(parents=True, exist_ok=True)
    if what == "compare":
        return compare()
    if what == "look" and "--as-it-is" not in sys.argv:
        put_in()
    with (OUT / f"server.log").open("w", encoding="utf-8") as log:
        server = subprocess.Popen([sys.executable, "-m", "loom2.main", "--port", str(t2.PORT), "--state", str(COPY / "state_dir"), "--project", str(COPY / "proj")],
                                  cwd=str(t2.ROOT / "orchestrator"), env={**os.environ, "LOOM2_TOKEN": t2.TOKEN, "PYTHONIOENCODING": "utf-8"}, stdout=log, stderr=log)
        try:
            for _ in range(120):
                if port_busy(t2.PORT):
                    break
                time.sleep(0.25)
            env = {**os.environ, "LOOM2_E2E": json.dumps({"port": t2.PORT, "token": t2.TOKEN, "variant": "full", "assets": 1}), "RIG_OUT": str(OUT), "RIG_CPU": "1"}
            return subprocess.run(["npx.cmd" if os.name == "nt" else "npx", "playwright", "test", "-c", "playwright.rig.config.ts", "rigs.s3", "-g", f"s3 ({what})"],
                                  cwd=str(t2.ROOT / "frontend"), env=env, timeout=400).returncode
        finally:
            server.terminate()
            server.wait(20)


if __name__ == "__main__":
    sys.exit(main())
